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

// Project Gutenberg (https://www.gutenberg.org)
//
//  * Catalogue : /ebooks/search/?query=<q>&sort_order=<sort>&start_index=<n>
//                25 results per page, `start_index` is 1-based.
//  * Book page : /ebooks/<id>               -> metadata
//  * Text      : /cache/epub/<id>/pg<id>-images.html  (one big HTML file)
//
// A Gutenberg book is a single HTML file, so chapters are produced by
// splitting that file at its <h2> (or <h3>) headings. A chapter path is
// "<bookId>/<headingIndex>"; parseNovel and parseChapter use the same
// `findSections` helper so the indexes always agree.

const SITE = 'https://www.gutenberg.org';
const PAGE_SIZE = 25;

const SORT_OPTIONS = [
  { label: 'Popularity', value: 'downloads' },
  { label: 'Release date', value: 'release_date' },
  { label: 'Title', value: 'title' },
  { label: 'Author', value: 'authors' },
  { label: 'Random', value: 'random' },
] as const;

const LANGUAGE_OPTIONS = [
  { label: 'English', value: 'en' },
  { label: 'Any language', value: 'any' },
  { label: 'French', value: 'fr' },
  { label: 'German', value: 'de' },
  { label: 'Spanish', value: 'es' },
  { label: 'Italian', value: 'it' },
  { label: 'Portuguese', value: 'pt' },
  { label: 'Dutch', value: 'nl' },
  { label: 'Finnish', value: 'fi' },
  { label: 'Latin', value: 'la' },
  { label: 'Chinese', value: 'zh' },
  { label: 'Greek', value: 'el' },
] as const;

type Cheerio$ = ReturnType<typeof parseHTML>;

function clean(value: unknown): string {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function absolute(url: string | undefined): string | undefined {
  const value = clean(url);
  if (!value) return undefined;
  if (value.indexOf('//') === 0) return 'https:' + value;
  if (/^https?:\/\//i.test(value)) return value;
  return SITE + (value.charAt(0) === '/' ? '' : '/') + value;
}

/** Accepts "1342", "ebooks/1342", "/ebooks/1342" or a full URL. */
function bookId(path: string): string {
  const match = String(path).match(/(\d+)/);
  if (!match) throw createPluginError(PluginError.NovelNotFound);
  return match[1];
}

/** "Austen, Jane, 1775-1817" -> "Jane Austen". */
function formatAuthor(raw: string): string {
  const value = clean(raw)
    .replace(/,?\s*\d{1,4}\??\s*(?:B\.?C\.?)?\s*-\s*(?:\d{1,4}\??)?\s*$/i, '')
    .replace(/,?\s*-\s*\d{1,4}\s*$/, '')
    .trim();
  const parts = value.split(',');
  if (parts.length === 2) return clean(parts[1]) + ' ' + clean(parts[0]);
  return value;
}

// <<book-sections>> (identical in gutenberg.ts and openchapter.ts)
const CONTENTS_HEADING =
  /^(table of )?contents?\b|^sisällys|^table des mati|^inhalt|^[ií]ndice|^indice|^inhoud|^innehåll|^indhold|^sommaire|^obsah|^spis tre/i;
const PART_HEADING =
  /^(book|part|volume|vol\.|section|act|canto|livre|partie|teil|libro)\b/i;
const NUMBERED_HEADING =
  /^(chapter|ch\.|chapitre|kapitel|cap[ií]tulo|capitolo|[IVXLCDM]+\.?|\d+\.?)(\s|$)/i;

interface BookSection {
  name: string;
  render: () => string;
}

function shorten(name: string): string {
  return name.length > 110 ? name.slice(0, 107).trimEnd() + '…' : name;
}

function isBoilerplate($: Cheerio$, el: any): boolean {
  const node = $(el);
  return (
    node.is('#pg-header, #pg-footer, #pg-end-separator, #pg-machine-header') ||
    node.hasClass('pg-boilerplate') ||
    node.closest('.pg-boilerplate, #pg-header, #pg-footer').length > 0
  );
}

function headingText($: Cheerio$, el: any): string {
  const node = $(el).clone();
  node.find('br').replaceWith(' ');
  node.find('.pagenum, [class*="pagenum"]').remove();
  return clean(node.text().replace(/\{[^}]*\}/g, ' '));
}

/**
 * Modern Gutenberg HTML wraps every chapter in <div class="chapter">. Empty
 * wrappers that only hold a part title ("BOOK I.") are folded into the names
 * of the chapters that follow instead of becoming empty chapters.
 */
function sectionsFromDivs($: Cheerio$): BookSection[] {
  const sections: BookSection[] = [];
  let prefix = '';
  $('div.chapter').each((_, el) => {
    const unit = $(el);
    if (isBoilerplate($, el) || unit.parents('.chapter').length) return;
    const heading = unit.find('h1, h2, h3, h4, h5, h6').first();
    const title = heading.length ? headingText($, heading) : '';
    if (CONTENTS_HEADING.test(title)) return;
    const text = clean(unit.text());
    const hasImage = unit.find('img').length > 0;
    if (!text && !hasImage) return;
    if (title && text.length - title.length < 20 && !hasImage) {
      if (PART_HEADING.test(title)) prefix = title.replace(/[.:]\s*$/, '');
      return;
    }
    let name = title || 'Section ' + (sections.length + 1);
    if (prefix && NUMBERED_HEADING.test(name)) name = prefix + ' – ' + name;
    sections.push({ name: shorten(name), render: () => $.html(unit) });
  });
  return sections;
}

/** Older books: cut at <h2> (or <h3>) headings that are siblings of the text. */
function sectionsFromHeadings($: Cheerio$): BookSection[] {
  const collect = (selector: string) => {
    const elements: any[] = [];
    $(selector).each((_, el) => {
      if (isBoilerplate($, el)) return;
      const text = headingText($, el);
      if (!text || CONTENTS_HEADING.test(text)) return;
      elements.push(el);
    });
    return elements;
  };
  const h2 = collect('h2');
  const h3 = collect('h3');
  let selector = '';
  let elements: any[] = [];
  if (h2.length >= 3) [selector, elements] = ['h2', h2];
  else if (h3.length >= 3) [selector, elements] = ['h3', h3];
  else if (h2.length >= 2) [selector, elements] = ['h2', h2];
  else if (h3.length >= 2) [selector, elements] = ['h3', h3];
  if (!elements.length) return [];

  // Deeper headings right after the chapter number hold its title.
  const deeper = selector === 'h2' ? 'h3, h4, h5, h6' : 'h4, h5, h6';
  const nameOf = (el: any, index: number): string => {
    let name = headingText($, el);
    // Illustrated editions put the picture caption in front of the chapter
    // number ("I hope Mr. Bingley will like it. CHAPTER II."): keep the number.
    const tail = name.match(/^.+?\s+((?:CHAPTER|Chapter)\s+[IVXLCDM\d]+\.?)$/);
    if (tail) name = tail[1];
    if (PART_HEADING.test(name) || NUMBERED_HEADING.test(name)) {
      const next = $(el).next();
      if (next.length && next.is(deeper)) {
        const subtitle = headingText($, next);
        if (subtitle && subtitle.length < 140) name = name + ': ' + subtitle;
      }
    }
    return shorten(name || 'Chapter ' + (index + 1));
  };

  return elements.map((el, index) => ({
    name: nameOf(el, index),
    render: () => {
      const heading = $(el);
      const pieces: string[] = [$.html(heading)];
      let stopped = false;
      heading.nextUntil(selector).each((__, sibling) => {
        if (stopped) return;
        if (isBoilerplate($, sibling)) {
          stopped = true;
          return;
        }
        pieces.push($.html($(sibling)));
      });
      return pieces.join('\n');
    },
  }));
}

function findSections($: Cheerio$): BookSection[] {
  const byDiv = sectionsFromDivs($);
  return byDiv.length >= 2 ? byDiv : sectionsFromHeadings($);
}

/** Makes a chunk of Gutenberg HTML self-contained for the reader. */
function tidyBook($: Cheerio$, root: any, id: string) {
  const scope = $(root);
  scope.find('script, style, .pagenum, [class*="pagenum"]').remove();
  scope.find('a[href^="#"]').each((_, el) => {
    $(el).replaceWith($(el).html() || '');
  });
  scope.find('img').each((_, el) => {
    const src = $(el).attr('src');
    if (src && !/^(https?:)?\/\//i.test(src) && src.indexOf('data:') !== 0) {
      $(el).attr(
        'src',
        'https://www.gutenberg.org/cache/epub/' +
          id +
          '/' +
          src.replace(/^\.?\//, ''),
      );
    }
  });
}

/** HTML of one section (or the whole body when the book has none). */
function renderSection($: Cheerio$, index: number, id: string): string {
  const sections = findSections($);
  let html = '';
  if (!sections.length) {
    const body = $('body').clone();
    body.find('#pg-header, #pg-footer, .pg-boilerplate').remove();
    html = body.html() || '';
  } else {
    const position = Math.min(Math.max(index || 0, 0), sections.length - 1);
    html = sections[position].render();
  }
  const holder = $('<div></div>');
  holder.html(html);
  tidyBook($, holder, id);
  return holder.html() || '';
}
// <</book-sections>>

/** Removes the widgets and notes that Gutenberg mixes into the blurb. */
function cleanSummary(value: string): string {
  return clean(value)
    .replace(/^QR code\s*/i, '')
    .replace(/\(?\s*This is an automatically generated summary\.?\s*\)?/gi, '')
    .replace(/(\.\.\.|\u2026)?\s*Read more\b/gi, '')
    .replace(/\s*Show less\b/gi, '')
    .replace(/\s*Read online now\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isUsefulSummary(text: string): boolean {
  return (
    text.length >= 25 &&
    !/share on|toot\.|twitter\.com|download for free|e-?reader or reading app/i.test(
      text,
    )
  );
}

/**
 * Summary from the book's RDF record (/cache/epub/<id>/pg<id>.rdf). The
 * catalogue stores it in <pgterms:marc520>, which is far more dependable than
 * scraping the page layout.
 */
function summaryFromRdf(xml: string): string {
  const found: string[] = [];
  const pattern = /<pgterms:marc520[^>]*>([\s\S]*?)<\/pgterms:marc520>/gi;
  let match = pattern.exec(xml);
  while (match) {
    let raw = match[1].replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '');
    // Decode the XML entities (&quot; &amp; ...) the same way HTML does.
    raw = parseHTML('<p>' + raw + '</p>')('p').text();
    const text = cleanSummary(raw);
    if (isUsefulSummary(text) && found.indexOf(text) < 0) found.push(text);
    match = pattern.exec(xml);
  }
  return found.join('\n\n');
}

/**
 * Summary from the book page. The page shows the blurb inside
 * `.summary-text-container`, split in two: the visible start and a hidden
 * `.toggle-content` tail (which ends with the "automatically generated"
 * note). Reading the container gives both halves; reading only the element
 * that holds the note gives just the tail.
 */
function summaryFromPage($: Cheerio$): string {
  const container = $('.summary-text-container').first();
  if (container.length) {
    const text = cleanSummary(container.text());
    if (isUsefulSummary(text)) return text;
  }

  // Layout changed: any other sizeable element whose class/id says "summary".
  let best = '';
  $('[class], [id]').each((_, el) => {
    const node = $(el);
    const label = (node.attr('class') || '') + ' ' + (node.attr('id') || '');
    if (!/summary/i.test(label)) return;
    if (node.is('summary, details, table, tr, td, th, body, html')) return;
    if (node.closest('details, .download-section, #download_options').length)
      return;
    const text = cleanSummary(node.text());
    if (text.length >= 60 && text.length < 4000 && text.length > best.length) {
      best = text;
    }
  });
  return best;
}

function textToHtml(text: string): string {
  let body = text.replace(/\r\n?/g, '\n');
  const start = body.search(
    /\*\*\* ?START OF (?:THE|THIS) PROJECT GUTENBERG[^\n]*/i,
  );
  if (start >= 0) {
    body = body.slice(body.indexOf('\n', start) + 1);
  }
  const end = body.search(/\*\*\* ?END OF (?:THE|THIS) PROJECT GUTENBERG/i);
  if (end >= 0) body = body.slice(0, end);
  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return body
    .split(/\n{2,}/)
    .map(block => clean(block))
    .filter(Boolean)
    .map(block => '<p>' + escape(block) + '</p>')
    .join('\n');
}

class GutenbergPlugin implements Plugin.PluginBase {
  id = 'gutenberg';
  name = 'Project Gutenberg';
  icon = 'src/en/gutenberg/icon.png';
  site = SITE;
  version = '1.2.0';

  filters = {
    sort: {
      label: 'Sort by',
      type: FilterTypes.Picker,
      value: 'downloads',
      options: SORT_OPTIONS,
    },
    language: {
      label: 'Language',
      type: FilterTypes.Picker,
      value: 'en',
      options: LANGUAGE_OPTIONS,
    },
  } satisfies Filters;

  private async getHtml(url: string, notFound: string): Promise<string> {
    const response = await fetchApi(url);
    checkResponse(response, {
      notFoundCode:
        notFound === 'novel'
          ? PluginError.NovelNotFound
          : PluginError.ChapterNotFound,
    });
    return response.text();
  }

  private async getRdfSummary(id: string): Promise<string> {
    try {
      const response = await fetchApi(
        SITE + '/cache/epub/' + id + '/pg' + id + '.rdf',
      );
      if (!response.ok) return '';
      return summaryFromRdf(await response.text());
    } catch (e) {
      return '';
    }
  }

  private parseList(html: string): Plugin.NovelItem[] {
    const $ = parseHTML(html);
    const novels: Plugin.NovelItem[] = [];
    const seen: Record<string, boolean> = {};
    const add = (id: string, name: string, cover?: string) => {
      if (!id || !name || seen[id]) return;
      seen[id] = true;
      novels.push({ name, path: id, cover: absolute(cover) });
    };
    // Classic search results.
    $('li.booklink').each((_, el) => {
      const link = $(el).find('a.link').first();
      const match = (link.attr('href') || '').match(/\/ebooks\/(\d+)/);
      if (!match) return;
      add(
        match[1],
        clean(link.find('.title').first().text()),
        $(el).find('img.cover-thumb').first().attr('src'),
      );
    });
    // Card layout: <a href=".../ebooks/80011" title="Rocambole 5" ...>.
    if (!novels.length) {
      $('a[href]').each((_, el) => {
        const link = $(el);
        const match = (link.attr('href') || '').match(/\/ebooks\/(\d+)\/?$/);
        if (!match) return;
        const name = clean(
          link.attr('title') ||
            link.find('.cover_title').first().text() ||
            link.find('.title').first().text(),
        ).replace(/\s+by\s+.*$/i, '');
        add(match[1], name, link.find('img').first().attr('src'));
      });
    }
    return novels;
  }

  private async fetchList(
    query: string,
    sort: string,
    language: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    const terms: string[] = [];
    if (query) terms.push(query);
    if (language && language !== 'any') terms.push('l.' + language);
    const url =
      SITE +
      '/ebooks/search/?query=' +
      encodeURIComponent(terms.join(' ')) +
      '&sort_order=' +
      encodeURIComponent(sort || 'downloads') +
      '&start_index=' +
      ((pageNo - 1) * PAGE_SIZE + 1);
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
    const sort = showLatestNovels
      ? 'release_date'
      : filters?.sort?.value || 'downloads';
    return this.fetchList('', sort, filters?.language?.value || 'en', pageNo);
  }

  async searchNovels(
    searchTerm: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    return this.fetchList(clean(searchTerm), 'downloads', 'any', pageNo);
  }

  async parseNovel(novelPath: string): Promise<Plugin.SourceNovel> {
    const id = bookId(novelPath);
    const html = await this.getHtml(SITE + '/ebooks/' + id, 'novel');
    const $ = parseHTML(html);

    const rows: Record<string, string[]> = {};
    $('table.bibrec tr, #bibrec tr').each((_, tr) => {
      const key = clean($(tr).find('th').first().text()).toLowerCase();
      const cell = $(tr).find('td').first();
      if (!key || !cell.length) return;
      if (!rows[key]) rows[key] = [];
      if (key === 'subject' || key === 'author') {
        const link = clean(cell.find('a').first().text());
        rows[key].push(link || clean(cell.text()));
      } else {
        rows[key].push(clean(cell.text()));
      }
    });

    let name = clean(rows['title'] ? rows['title'][0] : '');
    if (!name) {
      name = clean($('h1').first().text()).replace(/\s+by\s+.*$/i, '');
    }
    if (!name) {
      name = clean($('title').text())
        .replace(/\s*\|\s*Project Gutenberg.*$/i, '')
        .replace(/\s+by\s+.*$/i, '');
    }

    const novel: Plugin.SourceNovel = {
      path: id,
      name: name || 'Untitled',
      status: NovelStatus.Completed,
    };

    const authors = (rows['author'] || []).map(formatAuthor).filter(Boolean);
    if (authors.length) novel.author = authors.join(', ');

    const subjects: string[] = [];
    (rows['subject'] || []).forEach(subject => {
      const value = clean(subject.replace(/,/g, ' -'));
      if (value && subjects.indexOf(value) < 0) subjects.push(value);
    });
    if (subjects.length) novel.genres = subjects.join(',');

    const chaptersPromise = this.parseChapterList(id);

    let summary =
      summaryFromPage($) ||
      (rows['summary'] ? cleanSummary(rows['summary'].join('\n\n')) : '');
    if (!summary) summary = await this.getRdfSummary(id);
    if (!summary) {
      // Nothing published for this book: build a short description from the
      // catalogue data so the novel page is never left blank.
      const bits: string[] = [
        novel.name + (novel.author ? ' by ' + novel.author : '') + '.',
      ];
      if (subjects.length)
        bits.push('Subjects: ' + subjects.slice(0, 6).join('; ') + '.');
      if (rows['language']) bits.push('Language: ' + rows['language'][0] + '.');
      if (rows['original publication'])
        bits.push('Originally published: ' + rows['original publication'][0]);
      if (rows['release date'])
        bits.push('Released: ' + rows['release date'][0] + '.');
      if (rows['credits']) bits.push('Credits: ' + rows['credits'][0]);
      summary = bits.join(' ');
    }
    novel.summary = summary;

    const coverSrc =
      $('img.cover-art').first().attr('src') ||
      $('meta[property="og:image"]').attr('content');
    novel.cover =
      coverSrc && /cover/i.test(coverSrc)
        ? absolute(coverSrc)
        : SITE + '/cache/epub/' + id + '/pg' + id + '.cover.medium.jpg';

    const info: { label: string; value: string }[] = [];
    if (rows['language'])
      info.push({ label: 'Language', value: rows['language'][0] });
    if (rows['release date']) {
      info.push({ label: 'Released', value: rows['release date'][0] });
    }
    if (rows['downloads']) {
      info.push({ label: 'Downloads', value: rows['downloads'][0] });
    }
    if (info.length) novel.info = info;

    novel.chapters = await chaptersPromise;
    return novel;
  }

  private async parseChapterList(id: string): Promise<Plugin.ChapterItem[]> {
    const url = SITE + '/cache/epub/' + id + '/pg' + id + '-images.html';
    const response = await fetchApi(url);
    if (response.status === 404) {
      // Text-only book: the whole book becomes one chapter.
      return [{ name: 'Full text', path: id + '/txt', chapterNumber: 1 }];
    }
    checkResponse(response, { notFoundCode: PluginError.NovelNotFound });
    const $ = parseHTML(await response.text());
    const sections = findSections($);
    if (!sections.length) {
      return [{ name: 'Full text', path: id + '/0', chapterNumber: 1 }];
    }
    return sections.map((section, index) => ({
      name: section.name,
      path: id + '/' + index,
      chapterNumber: index + 1,
    }));
  }

  async parseChapter(chapterPath: string): Promise<string> {
    const parts = String(chapterPath).split('/');
    const id = bookId(parts[0]);
    const index = parts.length > 1 ? parts[parts.length - 1] : '0';

    if (index === 'txt') {
      const text = await this.getHtml(
        SITE + '/cache/epub/' + id + '/pg' + id + '.txt',
        'chapter',
      );
      const html = textToHtml(text);
      if (!html) throw createPluginError(PluginError.EmptyContent);
      return html;
    }

    const html = await this.getHtml(
      SITE + '/cache/epub/' + id + '/pg' + id + '-images.html',
      'chapter',
    );
    const $ = parseHTML(html);
    const output = renderSection($, parseInt(index, 10) || 0, id);

    const probe = parseHTML('<div>' + output + '</div>');
    const hasText = clean(probe('div').text()).length > 0;
    if (!hasText && probe('img').length === 0) {
      throw createPluginError(PluginError.EmptyContent);
    }
    return output;
  }

  resolveUrl = (path: string, isNovel?: boolean) => {
    const parts = String(path).split('/');
    const id = parts[0].replace(/\D/g, '');
    return isNovel
      ? SITE + '/ebooks/' + id
      : SITE + '/cache/epub/' + id + '/pg' + id + '-images.html';
  };
}

export default new GutenbergPlugin();
