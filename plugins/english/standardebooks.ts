import { fetchApi } from '@libs/fetch';
import { Plugin } from '@/types/plugin';
import { Filters, FilterTypes } from '@libs/filterInputs';
import { NovelStatus } from '@libs/novelStatus';
import {
  PluginError,
  checkResponse,
  createPluginError,
} from '@libs/pluginError';
import { load as parseHTML } from 'cheerio';

// Standard Ebooks (https://standardebooks.org)
//
//  * Catalogue : /ebooks?query=&sort=&page=&per-page=48&tags[]=<subject>
//  * Book page : /ebooks/<author>/<title>[/<translator>]
//  * Reading   : the site's own "read online" pages are closed to automated
//                clients (robots.txt), so chapters are read from the free
//                EPUB the site offers for download:
//                /ebooks/<author>/<title>/downloads/<author>_<title>.epub
//
// A chapter path is "<bookPath>#<spineIndex>". Illustrations are left out.
// Build notes: plugins are compiled to ES5 for Hermes, so no Set/Map spreads.

// NOTE: ZIP/DEFLATE reader below is the same small, size-capped reader the
// official `bunkobon` plugin uses (Hermes has no DecompressionStream).

type ZipEntry = {
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  offset: number;
};

/** Per-entry and whole-chapter caps, so a compressed EPUB cannot exhaust memory. */
const MAX_DECOMPRESSED_BYTES = 8 * 1024 * 1024;

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67,
  83, 99, 115, 131, 163, 195, 227, 258,
];
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5,
  5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
  1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11,
  11, 12, 12, 13, 13,
];
const CODE_LENGTH_ORDER = [
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

/** Canonical Huffman table: symbols sorted by code, with a count per length. */
type Huffman = { counts: number[]; symbols: number[] };

const buildHuffman = (lengths: number[]): Huffman => {
  const counts: number[] = [];
  for (let i = 0; i <= 15; i++) counts.push(0);
  for (const length of lengths) counts[length]++;
  counts[0] = 0;
  const offsets: number[] = [0, 0];
  for (let i = 1; i < 15; i++) offsets.push(offsets[i] + counts[i]);
  const symbols: number[] = [];
  for (let i = 0; i < lengths.length; i++) {
    if (lengths[i]) symbols[offsets[lengths[i]]++] = i;
  }
  return { counts, symbols };
};

const FIXED_LITERALS = (() => {
  const lengths: number[] = [];
  for (let i = 0; i < 288; i++)
    lengths.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
  return buildHuffman(lengths);
})();
const FIXED_DISTANCES = buildHuffman(new Array<number>(30).fill(5));

/** Raw DEFLATE (RFC 1951) decoder. Hermes has no DecompressionStream. */
const inflate = (input: Uint8Array, expectedSize: number): Uint8Array => {
  if (expectedSize > MAX_DECOMPRESSED_BYTES) {
    throw new Error('Decompressed data exceeded the size limit');
  }
  const initial =
    expectedSize > 0
      ? expectedSize
      : Math.min(Math.max(input.length * 4, 1), MAX_DECOMPRESSED_BYTES);
  let out = new Uint8Array(initial);
  let outPos = 0;
  let inPos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  const bits = (n: number): number => {
    while (bitCount < n) {
      if (inPos >= input.length) throw new Error('Unexpected end of data');
      bitBuf |= input[inPos++] << bitCount;
      bitCount += 8;
    }
    const value = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCount -= n;
    return value;
  };

  const decode = (table: Huffman): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= bits(1);
      const count = table.counts[len];
      if (code - count < first) return table.symbols[index + (code - first)];
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new Error('Invalid Huffman code');
  };

  const ensure = (extra: number) => {
    if (outPos + extra > MAX_DECOMPRESSED_BYTES) {
      throw new Error('Decompressed data exceeded the size limit');
    }
    if (outPos + extra <= out.length) return;
    const grown = new Uint8Array(
      Math.min(
        Math.max(out.length * 2, outPos + extra),
        MAX_DECOMPRESSED_BYTES,
      ),
    );
    grown.set(out);
    out = grown;
  };

  const readBlock = (literals: Huffman, distances: Huffman) => {
    for (;;) {
      const symbol = decode(literals);
      if (symbol < 256) {
        ensure(1);
        out[outPos++] = symbol;
      } else if (symbol === 256) {
        return;
      } else {
        const lengthIndex = symbol - 257;
        if (lengthIndex >= 29) throw new Error('Invalid length symbol');
        const length =
          LENGTH_BASE[lengthIndex] + bits(LENGTH_EXTRA[lengthIndex]);
        const distIndex = decode(distances);
        if (distIndex >= 30) throw new Error('Invalid distance symbol');
        const distance = DIST_BASE[distIndex] + bits(DIST_EXTRA[distIndex]);
        if (distance > outPos) throw new Error('Invalid distance');
        ensure(length);
        for (let i = 0; i < length; i++) {
          out[outPos] = out[outPos - distance];
          outPos++;
        }
      }
    }
  };

  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0;
      bitCount = 0;
      const len = input[inPos] | (input[inPos + 1] << 8);
      inPos += 4;
      ensure(len);
      out.set(input.subarray(inPos, inPos + len), outPos);
      outPos += len;
      inPos += len;
    } else if (type === 1) {
      readBlock(FIXED_LITERALS, FIXED_DISTANCES);
    } else if (type === 2) {
      const literalCount = bits(5) + 257;
      const distanceCount = bits(5) + 1;
      const codeLengthCount = bits(4) + 4;
      const codeLengths: number[] = new Array<number>(19).fill(0);
      for (let i = 0; i < codeLengthCount; i++) {
        codeLengths[CODE_LENGTH_ORDER[i]] = bits(3);
      }
      const codeLengthTable = buildHuffman(codeLengths);
      const lengths: number[] = [];
      while (lengths.length < literalCount + distanceCount) {
        const symbol = decode(codeLengthTable);
        if (symbol < 16) {
          lengths.push(symbol);
        } else {
          let repeat: number;
          let value = 0;
          if (symbol === 16) {
            if (!lengths.length) throw new Error('Invalid repeat');
            value = lengths[lengths.length - 1];
            repeat = 3 + bits(2);
          } else if (symbol === 17) {
            repeat = 3 + bits(3);
          } else {
            repeat = 11 + bits(7);
          }
          for (let i = 0; i < repeat; i++) lengths.push(value);
        }
      }
      readBlock(
        buildHuffman(lengths.slice(0, literalCount)),
        buildHuffman(lengths.slice(literalCount)),
      );
    } else {
      throw new Error('Invalid block type');
    }
  }
  return out.subarray(0, outPos);
};

const decodeUtf8 = (bytes: Uint8Array): string => {
  const parts: string[] = [];
  let codes: number[] = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      codes.push(b);
      i += 1;
    } else if (b < 0xe0) {
      codes.push(((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
    } else if (b < 0xf0) {
      codes.push(
        ((b & 0x0f) << 12) |
          ((bytes[i + 1] & 0x3f) << 6) |
          (bytes[i + 2] & 0x3f),
      );
      i += 3;
    } else {
      const surrogate =
        (((b & 0x07) << 18) |
          ((bytes[i + 1] & 0x3f) << 12) |
          ((bytes[i + 2] & 0x3f) << 6) |
          (bytes[i + 3] & 0x3f)) -
        0x10000;
      codes.push(0xd800 + (surrogate >> 10), 0xdc00 + (surrogate & 0x3ff));
      i += 4;
    }
    if (codes.length >= 1024) {
      parts.push(String.fromCharCode.apply(undefined, codes));
      codes = [];
    }
  }
  if (codes.length) parts.push(String.fromCharCode.apply(undefined, codes));
  return parts.join('');
};

/** Minimal read-only ZIP reader (central directory, stored/deflate only). */
class ZipArchive {
  private entries: Record<string, ZipEntry> = {};
  private view: DataView;

  constructor(private bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    let eocd = bytes.length - 22;
    while (eocd >= 0 && this.view.getUint32(eocd, true) !== 0x06054b50) eocd--;
    if (eocd < 0) throw new Error('Not a ZIP archive');
    const count = this.view.getUint16(eocd + 10, true);
    let pos = this.view.getUint32(eocd + 16, true);
    for (let i = 0; i < count; i++) {
      if (this.view.getUint32(pos, true) !== 0x02014b50) break;
      const nameLength = this.view.getUint16(pos + 28, true);
      const extraLength = this.view.getUint16(pos + 30, true);
      const commentLength = this.view.getUint16(pos + 32, true);
      const name = decodeUtf8(bytes.subarray(pos + 46, pos + 46 + nameLength));
      this.entries[name] = {
        method: this.view.getUint16(pos + 10, true),
        compressedSize: this.view.getUint32(pos + 20, true),
        uncompressedSize: this.view.getUint32(pos + 24, true),
        offset: this.view.getUint32(pos + 42, true),
      };
      pos += 46 + nameLength + extraLength + commentLength;
    }
  }

  readText(name: string): string | undefined {
    const entry = this.entries[name];
    if (!entry) return undefined;
    const nameLength = this.view.getUint16(entry.offset + 26, true);
    const extraLength = this.view.getUint16(entry.offset + 28, true);
    const start = entry.offset + 30 + nameLength + extraLength;
    const data = this.bytes.subarray(start, start + entry.compressedSize);
    if (
      (entry.method === 0 ? data.length : entry.uncompressedSize) >
      MAX_DECOMPRESSED_BYTES
    ) {
      throw new Error('Decompressed data exceeded the size limit');
    }
    const raw =
      entry.method === 0 ? data : inflate(data, entry.uncompressedSize);
    return decodeUtf8(raw);
  }
}

/** Resolves `href` against the directory of `base` (both ZIP-style paths). */
const resolveZipPath = (base: string, href: string): string => {
  const parts = base.split('/');
  parts.pop();
  const segments = href.split('#')[0].split('/');
  for (const segment of segments) {
    if (segment === '..') parts.pop();
    else if (segment && segment !== '.') parts.push(segment);
  }
  return decodeURIComponent(parts.join('/'));
};

/* ------------------------------------------------------------------ */
/* EPUB helpers (spine -> chapters)                                     */
/* ------------------------------------------------------------------ */

type EpubSection = { index: number; path: string; title: string };

let epubCache: { url: string; zip: ZipArchive } | undefined;

function clean(value: unknown): string {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function loadEpub(url: string, referer: string): Promise<ZipArchive> {
  if (epubCache && epubCache.url === url) return epubCache.zip;
  const response = await fetchApi(url, {
    headers: { Referer: referer + '/' },
  });
  checkResponse(response, { notFoundCode: PluginError.NovelNotFound });
  const zip = new ZipArchive(new Uint8Array(await response.arrayBuffer()));
  epubCache = { url, zip };
  return zip;
}

/** Reads the OPF spine and the navigation document titles of an EPUB. */
function readEpubSections(zip: ZipArchive): EpubSection[] {
  const container = zip.readText('META-INF/container.xml') || '';
  const opfPath = parseHTML(container, { xmlMode: true })('rootfile').attr(
    'full-path',
  );
  const opf = opfPath ? zip.readText(opfPath) : undefined;
  if (!opfPath || !opf) {
    throw createPluginError(PluginError.InvalidResponse, {
      message: 'The ebook file is not a valid EPUB.',
    });
  }

  const $opf = parseHTML(opf, { xmlMode: true });
  const manifest: Record<string, { href: string; props: string }> = {};
  let navPath = '';
  $opf('manifest > item').each((_, el) => {
    const item = $opf(el);
    const id = item.attr('id') || '';
    const href = item.attr('href') || '';
    const props = item.attr('properties') || '';
    manifest[id] = { href, props };
    if (!navPath && /\bnav\b/.test(props) && href) {
      navPath = resolveZipPath(opfPath, href);
    }
  });

  const titles: Record<string, string> = {};
  const navHtml = navPath ? zip.readText(navPath) : undefined;
  if (navPath && navHtml) {
    const $nav = parseHTML(navHtml);
    let scope = $nav('nav').filter((_, el) =>
      /\btoc\b/.test($nav(el).attr('epub:type') || ''),
    );
    if (!scope.length) scope = $nav('nav');
    scope.find('a').each((_, a) => {
      const href = $nav(a).attr('href');
      if (!href) return;
      const target = resolveZipPath(navPath, href);
      const text = clean($nav(a).text());
      if (text && !titles[target]) titles[target] = text;
    });
  }

  const sections: EpubSection[] = [];
  $opf('spine > itemref').each((_, el) => {
    const entry = manifest[$opf(el).attr('idref') || ''];
    if (!entry || !entry.href || $opf(el).attr('linear') === 'no') return;
    if (/\bnav\b/.test(entry.props)) return;
    const path = resolveZipPath(opfPath, entry.href);
    sections.push({ index: sections.length, path, title: titles[path] || '' });
  });
  if (!sections.length) {
    throw createPluginError(PluginError.EmptyContent, {
      message: 'The ebook file has no readable sections.',
    });
  }
  return sections;
}

/** First heading of an XHTML file, used when the navigation has no title. */
function firstHeading(zip: ZipArchive, path: string): string {
  const xhtml = zip.readText(path);
  if (!xhtml) return '';
  const $ = parseHTML(xhtml);
  return clean($('h1, h2, h3, h4, h5, h6').first().text());
}

function epubSectionHtml(zip: ZipArchive, path: string): string {
  const xhtml = zip.readText(path);
  if (!xhtml) throw createPluginError(PluginError.ChapterNotFound);
  const $ = parseHTML(xhtml);
  // Illustrations are separate binary files inside the EPUB, so they are
  // dropped; links point inside the EPUB and would be dead in the reader.
  $('script, style, nav, img, svg, image').remove();
  $('a').each((_, el) => {
    $(el).replaceWith($(el).html() || '');
  });
  if (!clean($('body').text())) {
    throw createPluginError(PluginError.EmptyContent);
  }
  return $('body').html() || '';
}

/* ------------------------------------------------------------------ */
/* Standard Ebooks                                                      */
/* ------------------------------------------------------------------ */

const SITE = 'https://standardebooks.org';
const PER_PAGE = 48;

const SORT_OPTIONS = [
  { label: 'Newest', value: 'newest' },
  { label: 'Author (A-Z)', value: 'author-alpha' },
  { label: 'Popularity', value: 'popularity' },
  { label: 'Reading ease (easy first)', value: 'readability' },
  { label: 'Length (short first)', value: 'length' },
] as const;

const SUBJECT_OPTIONS = [
  { label: 'Adventure', value: 'adventure' },
  { label: 'Autobiography', value: 'autobiography' },
  { label: 'Biography', value: 'biography' },
  { label: "Children's", value: 'childrens' },
  { label: 'Comedy', value: 'comedy' },
  { label: 'Drama', value: 'drama' },
  { label: 'Fantasy', value: 'fantasy' },
  { label: 'Fiction', value: 'fiction' },
  { label: 'Horror', value: 'horror' },
  { label: 'Memoir', value: 'memoir' },
  { label: 'Mystery', value: 'mystery' },
  { label: 'Nonfiction', value: 'nonfiction' },
  { label: 'Philosophy', value: 'philosophy' },
  { label: 'Poetry', value: 'poetry' },
  { label: 'Satire', value: 'satire' },
  { label: 'Science Fiction', value: 'science-fiction' },
  { label: 'Shorts', value: 'shorts' },
  { label: 'Spirituality', value: 'spirituality' },
  { label: 'Travel', value: 'travel' },
] as const;

// Front/back matter that is not worth a chapter entry.
const SKIPPED_FILES =
  /(^|\/)(titlepage|halftitlepage|imprint|colophon|uncopyright|cover|loi)\.x?html?$/i;

const BOOK_LINK = /^\/ebooks\/[^/?#]+\/[^/?#]+(?:\/[^/?#]+)?$/;
const AUTHOR_LINK = /^\/ebooks\/[^/?#]+$/;

function relative(href: string | undefined): string {
  return String(href || '')
    .replace(/^https?:\/\/(www\.)?standardebooks\.org/i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '');
}

function absolute(url: string | undefined): string | undefined {
  const value = clean(url);
  if (!value) return undefined;
  if (value.indexOf('//') === 0) return 'https:' + value;
  if (/^https?:\/\//i.test(value)) return value;
  return SITE + (value.charAt(0) === '/' ? '' : '/') + value;
}

/** Accepts "ebooks/a/b", "/ebooks/a/b/" or a full URL; returns "ebooks/a/b". */
function normalizePath(path: string): string {
  return relative(String(path).split('#')[0]).replace(/^\/+/, '');
}

function epubUrl(bookPath: string): string {
  const segments = normalizePath(bookPath).replace(/^ebooks\//, '');
  return (
    SITE +
    '/ebooks/' +
    segments +
    '/downloads/' +
    segments.split('/').join('_') +
    '.epub'
  );
}

class StandardEbooksPlugin implements Plugin.PluginBase {
  id = 'standardebooks';
  name = 'Standard Ebooks';
  icon = 'src/en/standardebooks/icon.png';
  site = SITE;
  version = '1.0.0';

  filters = {
    sort: {
      label: 'Sort by',
      type: FilterTypes.Picker,
      value: 'newest',
      options: SORT_OPTIONS,
    },
    subjects: {
      label: 'Subjects',
      type: FilterTypes.CheckboxGroup,
      value: [],
      options: SUBJECT_OPTIONS,
    },
  } satisfies Filters;

  private parseList(html: string): Plugin.NovelItem[] {
    const $ = parseHTML(html);
    const novels: Plugin.NovelItem[] = [];
    const seen: Record<string, boolean> = {};
    $('li').each((_, li) => {
      let bookHref = '';
      let title = '';
      $(li)
        .find('a')
        .each((__, a) => {
          const href = relative($(a).attr('href'));
          if (!BOOK_LINK.test(href)) return;
          if (!bookHref) bookHref = href;
          if (href === bookHref && !title) title = clean($(a).text());
        });
      if (!bookHref || seen[bookHref]) return;
      const image = $(li).find('img').first();
      if (!title) title = clean(image.attr('alt')).replace(/,\s*by\s.*$/i, '');
      if (!title) return;
      seen[bookHref] = true;
      novels.push({
        name: title,
        path: bookHref.replace(/^\/+/, ''),
        cover: absolute(image.attr('src')),
      });
    });
    return novels;
  }

  private async fetchList(
    pageNo: number,
    query: string,
    sort: string,
    subjects: string[],
  ): Promise<Plugin.NovelItem[]> {
    let url =
      SITE +
      '/ebooks?page=' +
      pageNo +
      '&per-page=' +
      PER_PAGE +
      '&sort=' +
      encodeURIComponent(sort || 'newest');
    if (query) url += '&query=' + encodeURIComponent(query);
    subjects.forEach(subject => {
      url += '&tags[]=' + encodeURIComponent(subject);
    });
    const response = await fetchApi(url);
    checkResponse(response, { search: true });
    if (response.status === 404) return [];
    return this.parseList(await response.text());
  }

  async popularNovels(
    pageNo: number,
    {
      showLatestNovels,
      filters,
    }: Plugin.PopularNovelsOptions<typeof this.filters>,
  ): Promise<Plugin.NovelItem[]> {
    const sort = showLatestNovels ? 'newest' : filters?.sort?.value || 'newest';
    const subjects = filters?.subjects?.value || [];
    return this.fetchList(pageNo, '', sort, subjects);
  }

  async searchNovels(
    searchTerm: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    return this.fetchList(pageNo, clean(searchTerm), 'newest', []);
  }

  async parseNovel(novelPath: string): Promise<Plugin.SourceNovel> {
    const path = normalizePath(novelPath);
    const response = await fetchApi(SITE + '/' + path);
    checkResponse(response, { notFoundCode: PluginError.NovelNotFound });
    const html = await response.text();
    const $ = parseHTML(html);

    if (!$('a[href$=".epub"]').length && /Wanted Ebooks/i.test(html)) {
      throw createPluginError(PluginError.NovelNotFound, {
        message: 'Standard Ebooks does not have this ebook in its catalog yet.',
      });
    }

    const novel: Plugin.SourceNovel = {
      path,
      name: clean($('h1').first().text()) || 'Untitled',
      status: NovelStatus.Completed,
    };

    // The first "/ebooks/<author>" link after the title is the author.
    $('a').each((_, a) => {
      if (novel.author) return;
      if (AUTHOR_LINK.test(relative($(a).attr('href')))) {
        const text = clean($(a).text());
        if (text) novel.author = text;
      }
    });
    if (!novel.author) {
      const match = clean($('meta[property="og:title"]').attr('content')).match(
        /,\s*by\s+(.+?)(?:\s+-\s+Free ebook.*)?$/i,
      );
      if (match) novel.author = clean(match[1]);
    }

    const cover = $('meta[property="og:image"]').attr('content');
    if (cover && /cover/i.test(cover)) novel.cover = absolute(cover);

    const genres: string[] = [];
    $('a[href*="/subjects/"]').each((_, a) => {
      const text = clean($(a).text());
      if (text && genres.indexOf(text) < 0) genres.push(text);
    });
    if (genres.length) novel.genres = genres.join(',');

    const paragraphs: string[] = [];
    $('h2').each((_, h) => {
      if (paragraphs.length || !/^description$/i.test(clean($(h).text()))) {
        return;
      }
      const section = $(h).parent();
      const scope = section.is('section')
        ? section.find('p')
        : $(h).nextUntil('h2', 'p');
      scope.each((__, p) => {
        const node = $(p);
        if (
          node.closest('aside, dialog, [role="dialog"], [class*="banner"]')
            .length
        ) {
          return;
        }
        const text = clean(node.text());
        if (
          !text ||
          /^(it takes a huge amount|will you become|help us reach|close this box)/i.test(
            text,
          )
        ) {
          return;
        }
        paragraphs.push(text);
      });
    });
    if (paragraphs.length) {
      novel.summary = paragraphs.join('\n\n');
    } else {
      const meta = clean($('meta[name="description"]').attr('content'));
      const colon = meta.indexOf(': ');
      if (meta && colon >= 0) novel.summary = meta.slice(colon + 2);
    }

    const stats = clean(
      $('h1')
        .first()
        .nextAll()
        .filter((_, el) => /words/i.test($(el).text()))
        .first()
        .text(),
    );
    if (stats) novel.info = [{ label: 'Length', value: stats }];

    const zip = await loadEpub(epubUrl(path), SITE);
    const chapters: Plugin.ChapterItem[] = [];
    readEpubSections(zip).forEach(section => {
      if (SKIPPED_FILES.test(section.path)) return;
      chapters.push({
        name:
          section.title ||
          firstHeading(zip, section.path) ||
          'Section ' + (chapters.length + 1),
        path: path + '#' + section.index,
        chapterNumber: chapters.length + 1,
      });
    });
    if (!chapters.length) throw createPluginError(PluginError.EmptyContent);
    novel.chapters = chapters;
    return novel;
  }

  async parseChapter(chapterPath: string): Promise<string> {
    const hash = String(chapterPath).lastIndexOf('#');
    const book = normalizePath(
      hash >= 0 ? String(chapterPath).slice(0, hash) : chapterPath,
    );
    const index =
      hash >= 0 ? parseInt(String(chapterPath).slice(hash + 1), 10) : 0;
    const zip = await loadEpub(epubUrl(book), SITE);
    const sections = readEpubSections(zip);
    const section = sections[isNaN(index) ? 0 : index];
    if (!section) throw createPluginError(PluginError.ChapterNotFound);
    return epubSectionHtml(zip, section.path);
  }

  resolveUrl = (path: string, isNovel?: boolean) => {
    const book = normalizePath(path);
    return isNovel ? SITE + '/' + book : SITE + '/' + book + '/text';
  };
}

export default new StandardEbooksPlugin();
