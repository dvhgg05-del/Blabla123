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
  version = '2.0.0';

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
            name: clean($(a).text()) || titleFromSlug(file),
            path: book + '/text/' + file,
            chapterNumber: chapters.length + 1,
          });
        });
      }
    } catch (e) {
      // Fall through to the single-page fallback below.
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
    const response = await fetchApi(SITE + '/' + path);
    checkResponse(response, { notFoundCode: PluginError.ChapterNotFound });
    const $ = parseHTML(await response.text());

    $('script, style, noscript, nav, form, button').remove();
    $('body > header, body > footer, #site-header, #site-footer').remove();
    // Links point at other pages of the site and would be dead in the reader.
    $('a').each((_, el) => {
      $(el).replaceWith($(el).html() || '');
    });
    $('img').each((_, el) => {
      const src = $(el).attr('src');
      if (src) $(el).attr('src', absolute(src) || src);
    });

    const root = $('main').length ? $('main').first() : $('body');
    if (clean(root.text()).length < 20 && !root.find('img').length) {
      throw createPluginError(PluginError.EmptyContent);
    }
    return root.html() || '';
  }

  resolveUrl = (path: string, isNovel?: boolean) => {
    void isNovel;
    return SITE + '/' + normalizePath(path);
  };
}

export default new StandardEbooksPlugin();
