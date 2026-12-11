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
//  * Read online:
//      /ebooks/<book>/text                  table of contents
//      /ebooks/<book>/text/<file>           one chapter
//      /ebooks/<book>/text/single-page      the whole book on one page
//
// A chapter path is the site path of the chapter page, for example
// "ebooks/ann-radcliffe/the-italian/text/chapter-1".

type Cheerio$ = ReturnType<typeof parseHTML>;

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

// Front matter that is not worth a chapter entry.
const SKIPPED_FILES =
  /^(titlepage|halftitlepage|imprint|colophon|uncopyright|cover|loi|toc)$/i;

// Patron/donation banner that the site shows inside the description block.
const BANNER =
  /(patron|donat|huge amount of resources|close this box|help us reach|join the patrons)/i;

const BOOK_LINK = /^\/ebooks\/[^/?#]+\/[^/?#]+(?:\/[^/?#]+)?$/;
const AUTHOR_LINK = /^\/ebooks\/[^/?#]+$/;

function clean(value: unknown): string {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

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

function titleFromSlug(slug: string): string {
  return slug
    .replace(/\.x?html?$/i, '')
    .split('-')
    .map(word => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

/**
 * Turns a table-of-contents link into the name of a file below
 * "<book>/text/". Returns '' for links that are not chapter pages.
 */
function chapterFile(book: string, href: string): string {
  // The single-page reader's table of contents links to ".../single-page#id".
  const fragment = String(href).match(/\/text\/single-page#([^?#]+)$/);
  if (fragment) return decodeURIComponent(fragment[1]);
  const target = relative(href);
  if (!target) return '';
  let file: string;
  if (target.charAt(0) === '/') {
    const prefix = '/' + book + '/text/';
    if (target.indexOf(prefix) !== 0) return '';
    file = target.slice(prefix.length);
  } else {
    file = target.replace(/^(\.\/)+/, '').replace(/^text\//, '');
  }
  file = file.replace(/\.x?html?$/i, '').replace(/\/+$/, '');
  if (!file || file === 'single-page' || /[/:]/.test(file)) return '';
  return file;
}

/** Bare numerals in the contents ("IV", "12") become "Chapter IV". */
function chapterLabel(name: string): string {
  return /^(?:[IVXLCDM]+|\d+)\.?$/.test(name) ? 'Chapter ' + name : name;
}

/** Cleans a chapter fragment in place so it reads well in the app. */
function tidyNode($: Cheerio$, node: any) {
  const scope = $(node);
  scope.find('script, style, noscript, nav, form, button').remove();
  // Links point at other pages of the site and would be dead in the reader;
  // the "↩" links in the endnotes lead nowhere useful at all.
  scope.find('a').each((_, el) => {
    const link = $(el);
    if (/backlink/.test(link.attr('epub:type') || '')) {
      link.remove();
      return;
    }
    link.replaceWith(link.html() || '');
  });
  scope.find('img').each((_, el) => {
    const src = $(el).attr('src');
    if (src) $(el).attr('src', absolute(src) || src);
  });
}

interface BookDocument {
  book: string;
  order: { id: string; name: string }[];
  sections: Record<string, string>;
}

// The single-page edition is large (about 1 MB for a long novel), so it is
// downloaded and split into chapters only once per book.
let singlePageCache: BookDocument | null = null;

/**
 * The whole book from /text/single-page: <main> holds one
 * <section id="chapter-1"> per file, where the id is the file name below
 * /text/, plus a <nav epub:type="toc"> with the chapter names.
 */
async function loadSinglePage(book: string): Promise<BookDocument | null> {
  if (singlePageCache && singlePageCache.book === book) return singlePageCache;
  try {
    const response = await fetchApi(SITE + '/' + book + '/text/single-page');
    if (!response.ok) return null;
    const $ = parseHTML(await response.text());
    const main = $('main').first();
    const root = main.length ? main : $('body');

    const names: Record<string, string> = {};
    const tocOrder: string[] = [];
    $('nav')
      .filter((_, nav) => /\btoc\b/.test($(nav).attr('epub:type') || ''))
      .first()
      .find('a')
      .each((_, a) => {
        const id = chapterFile(book, $(a).attr('href') || '');
        const name = clean($(a).text());
        if (id && name && !names[id]) {
          names[id] = name;
          tocOrder.push(id);
        }
      });

    const sections: Record<string, string> = {};
    const found: string[] = [];
    root.children('section[id], article[id]').each((_, el) => {
      const id = $(el).attr('id') || '';
      if (!id) return;
      if (!names[id]) {
        names[id] = clean($(el).find('h1, h2, h3').first().text());
      }
      tidyNode($, el);
      sections[id] = $.html($(el));
      found.push(id);
    });

    const ids = tocOrder.length ? tocOrder : found;
    const doc: BookDocument = {
      book,
      sections,
      order: ids.map(id => ({ id, name: names[id] || titleFromSlug(id) })),
    };
    singlePageCache = doc;
    return doc;
  } catch (e) {
    return null;
  }
}

/** The "Description" block, without the patron banner shown inside it. */
function descriptionOf($: Cheerio$): string {
  const all = $('*').toArray();
  const headings = $('h2').toArray();
  const start = headings.filter(h =>
    /^description/i.test(clean($(h).text())),
  )[0];
  const paragraphs: string[] = [];
  if (start) {
    const from = all.indexOf(start);
    let to = all.length;
    for (let i = 0; i < headings.length; i++) {
      const at = all.indexOf(headings[i]);
      if (
        at > from &&
        /(read free|download|read online|history|details|sources|improve)/i.test(
          clean($(headings[i]).text()),
        )
      ) {
        to = at;
        break;
      }
    }
    $('p').each((_, p) => {
      const at = all.indexOf(p);
      if (at <= from || at >= to) return;
      const node = $(p);
      if (
        node.closest(
          'aside, dialog, [role="dialog"], [class*="banner"], [id*="banner"], [class*="patron"], [class*="donat"]',
        ).length
      ) {
        return;
      }
      const text = clean(node.text());
      if (text && !BANNER.test(text)) paragraphs.push(text);
    });
  }
  if (paragraphs.length) return paragraphs.join('\n\n');

  // Fallback: the page's own one-line blurb.
  const meta =
    clean($('meta[name="description"]').attr('content')) ||
    clean($('meta[property="og:description"]').attr('content'));
  return meta.replace(
    /^Free epub ebook download of the Standard Ebooks edition of .*?: /i,
    '',
  );
}

class StandardEbooksPlugin implements Plugin.PluginBase {
  id = 'standardebooks';
  name = 'Standard Ebooks';
  icon = 'src/en/standardebooks/icon.png';
  site = SITE;
  version = '2.1.1';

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

  private async parseChapterList(book: string): Promise<Plugin.ChapterItem[]> {
    const chapters: Plugin.ChapterItem[] = [];
    try {
      const response = await fetchApi(SITE + '/' + book + '/text');
      if (response.ok) {
        const $ = parseHTML(await response.text());
        const seen: Record<string, boolean> = {};
        $('a').each((_, a) => {
          const file = chapterFile(book, $(a).attr('href') || '');
          if (!file || seen[file] || SKIPPED_FILES.test(file)) return;
          seen[file] = true;
          chapters.push({
            name: chapterLabel(clean($(a).text())) || titleFromSlug(file),
            path: book + '/text/' + file,
            chapterNumber: chapters.length + 1,
          });
        });
      }
    } catch (e) {
      // Fall through to the single-page fallback below.
    }
    if (!chapters.length) {
      // No usable contents page: use the table of contents of the
      // single-page edition.
      const doc = await loadSinglePage(book);
      if (doc) {
        doc.order.forEach(entry => {
          if (SKIPPED_FILES.test(entry.id)) return;
          chapters.push({
            name: chapterLabel(entry.name),
            path: book + '/text/' + entry.id,
            chapterNumber: chapters.length + 1,
          });
        });
      }
    }
    if (!chapters.length) {
      chapters.push({
        name: 'Full text',
        path: book + '/text/single-page',
        chapterNumber: 1,
      });
    }
    return chapters;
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
      name:
        clean($('h1').first().text()) ||
        titleFromSlug(path.split('/')[2] || ''),
      status: NovelStatus.Completed,
    };

    // The first "/ebooks/<author>" link is the author.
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
    if (cover) novel.cover = absolute(cover);

    const genres: string[] = [];
    $('a[href*="/subjects/"]').each((_, a) => {
      const text = clean($(a).text());
      if (text && genres.indexOf(text) < 0) genres.push(text);
    });
    if (genres.length) novel.genres = genres.join(',');

    const summary = descriptionOf($);
    if (summary) novel.summary = summary;

    const length = clean(
      $('p')
        .filter((_, p) => /\bwords\b.*reading ease/i.test($(p).text()))
        .first()
        .text(),
    );
    if (length) novel.info = [{ label: 'Length', value: length }];

    novel.chapters = await this.parseChapterList(path);
    return novel;
  }

  async parseChapter(chapterPath: string): Promise<string> {
    const path = normalizePath(chapterPath);
    const match = path.match(/^(ebooks\/.+?)\/text\/([^/]+)$/);
    const book = match ? match[1] : '';
    const file = match ? match[2] : '';

    // A single chapter page, if the site serves one for this file.
    if (match && file !== 'single-page') {
      try {
        const response = await fetchApi(SITE + '/' + path);
        if (response.ok) {
          const html = this.extractPage(parseHTML(await response.text()));
          if (html) return html;
        }
      } catch (e) {
        // Fall through to the single-page edition.
      }
      const doc = await loadSinglePage(book);
      if (doc && doc.sections[file]) return doc.sections[file];
      throw createPluginError(PluginError.ChapterNotFound);
    }

    const response = await fetchApi(SITE + '/' + path);
    checkResponse(response, { notFoundCode: PluginError.ChapterNotFound });
    const $ = parseHTML(await response.text());
    // The whole book: drop the front/back matter that is not story text.
    $(
      '#titlepage, #halftitlepage, #imprint, #colophon, #uncopyright, #loi',
    ).remove();
    const html = this.extractPage($);
    if (!html) throw createPluginError(PluginError.EmptyContent);
    return html;
  }

  /** Readable HTML of a page, or '' when there is nothing to read. */
  private extractPage($: Cheerio$): string {
    $('body > header, body > footer, #site-header, #site-footer').remove();
    const root = $('main').length ? $('main').first() : $('body');
    tidyNode($, root);
    if (clean(root.text()).length < 20 && !root.find('img').length) return '';
    return root.html() || '';
  }

  resolveUrl = (path: string, isNovel?: boolean) => {
    void isNovel;
    return SITE + '/' + normalizePath(path);
  };
}

export default new StandardEbooksPlugin();
