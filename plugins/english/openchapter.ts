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

// OpenChapter (https://openchapter.io) - public-domain ebooks.
//
//  * Lists     : /top-books?view=list, /new-books?view=list, /category/<slug>
//  * Book page : /<id>/<slug>   (id = 7 letters/digits)
//  * Reader    : /reader/<id>   ("Read Now" button on the book page)
//
// The reader markup could not be inspected while this was written (the site
// blocks automated clients), so the reader is parsed without fixed selectors:
// the main text block is the element holding the most paragraph text, and a
// book is split into chapters at its headings (or at chapter links when the
// reader offers them). A chapter path is "reader/<id>[?query]" or
// "reader/<id>#<headingIndex>".

type Cheerio$ = ReturnType<typeof parseHTML>;

const SITE = 'https://openchapter.io';

const CATEGORY_OPTIONS = [
  { label: 'Top books (all categories)', value: '' },
  { label: 'Literature', value: 'literature' },
  { label: 'Poetry', value: 'poetry' },
  { label: 'Crime/Mystery', value: 'crime-mystery' },
  { label: 'Science-Fiction & Fantasy', value: 'science-fiction-and-fantasy' },
  { label: 'Humour', value: 'humour' },
  { label: 'Horror', value: 'horror' },
  { label: 'Travel & Geography', value: 'travel-and-geography' },
  { label: 'Philosophy & Ethics', value: 'philosophy-and-ethics' },
  {
    label: 'Religion & Paranormal',
    value: 'religion-spirituality-paranormal',
  },
  {
    label: 'Children & Young Adult Reading',
    value: 'children-and-young-adult-reading',
  },
] as const;

// "/vMVkDGo/the-secret-garden": a 7-character id followed by a slug.
const BOOK_PATH = /^\/([A-Za-z0-9]{7})\/([A-Za-z0-9-]+)$/;

function clean(value: unknown): string {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function relative(href: string | undefined): string {
  return String(href || '')
    .replace(/^https?:\/\/(www\.)?openchapter\.io/i, '')
    .replace(/#.*$/, '')
    .replace(/\/+$/, '');
}

function absolute(url: string | undefined): string | undefined {
  const value = clean(url);
  if (!value) return undefined;
  if (value.indexOf('//') === 0) return 'https:' + value;
  if (/^https?:\/\//i.test(value)) return value;
  return SITE + (value.charAt(0) === '/' ? '' : '/') + value;
}

function titleFromSlug(slug: string): string {
  return slug
    .split('-')
    .map(word => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

/** "The Secret Garden by Frances Hodgson Burnett" -> "The Secret Garden". */
function stripAuthor(text: string): string {
  const value = clean(text);
  const at = value.toLowerCase().lastIndexOf(' by ');
  return at > 0 ? clean(value.slice(0, at)) : value;
}

/**
 * Text that follows a heading (up to the next heading of the same level),
 * wherever the markup puts it.
 */
function textAfterHeading($: Cheerio$, label: RegExp): string {
  const all = $('*').toArray();
  const headings = $('h2, h3').toArray();
  for (let i = 0; i < headings.length; i++) {
    if (!label.test(clean($(headings[i]).text()))) continue;
    const from = all.indexOf(headings[i]);
    let to = all.length;
    for (let j = 0; j < headings.length; j++) {
      const at = all.indexOf(headings[j]);
      if (at > from) {
        to = at;
        break;
      }
    }
    const parts: string[] = [];
    $('p, div, span, li').each((_, el) => {
      const at = all.indexOf(el);
      if (at <= from || at >= to) return;
      const node = $(el);
      // Only leaf-most blocks, so nothing is counted twice.
      if (node.find('p, div, li').length) return;
      const text = clean(node.text());
      if (text) parts.push(text);
    });
    if (parts.length) return parts.join('\n\n');
  }
  return '';
}

/** The element that holds the most paragraph text: the book's body. */
function findContent($: Cheerio$): any {
  $(
    'script, style, noscript, nav, header, footer, form, button, aside, select',
  ).remove();
  let best: any = null;
  let bestScore = 0;
  $('main, article, section, div, body').each((_, el) => {
    const node = $(el);
    let score = 0;
    node.children('p').each((__, p) => {
      score += clean($(p).text()).length;
    });
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  });
  if (best && bestScore >= 200) return $(best);
  const fallback = $('#reader, .reader, #content, article, main').first();
  if (fallback.length && clean(fallback.text()).length >= 400) return fallback;
  return null;
}

function findHeadings(
  $: Cheerio$,
  container: any,
): { selector: string; elements: any[] } {
  const pick = (selector: string) =>
    container.find(selector).filter((_: number, el: any) => {
      const text = clean($(el).text());
      return text.length > 0 && text.length < 160;
    });
  const levels = ['h2', 'h3', 'h1'];
  for (let i = 0; i < levels.length; i++) {
    const found = pick(levels[i]);
    if (found.length >= 3) {
      return { selector: levels[i], elements: found.toArray() };
    }
  }
  return { selector: '', elements: [] };
}

class OpenChapterPlugin implements Plugin.PluginBase {
  id = 'openchapter';
  name = 'OpenChapter';
  icon = 'src/en/openchapter/icon.png';
  site = SITE;
  version = '2.0.0';

  filters = {
    category: {
      label: 'Category',
      type: FilterTypes.Picker,
      value: '',
      options: CATEGORY_OPTIONS,
    },
  } satisfies Filters;

  private parseList(html: string): Plugin.NovelItem[] {
    const $ = parseHTML(html);
    const novels: Plugin.NovelItem[] = [];
    const seen: Record<string, boolean> = {};
    $('a').each((_, a) => {
      const href = relative($(a).attr('href')).replace(/\?.*$/, '');
      const match = href.match(BOOK_PATH);
      if (!match || seen[match[1]]) return;
      const link = $(a);
      const image = link.find('img').first();
      const alt = clean(image.attr('alt'));

      let title = stripAuthor(
        clean(link.find('h1, h2, h3, h4, h5, h6').first().text()).replace(
          /\s+By\s+.*$/,
          '',
        ),
      );
      if (!title && / by /i.test(alt)) title = stripAuthor(alt);
      if (!title) {
        link.find('*').each((__, child) => {
          if (title) return;
          const node = $(child);
          if (node.children().length) return;
          const text = clean(node.text()).replace(/\s+By\s+.*$/, '');
          if (text && !/^by\s/i.test(text) && text.length < 200) title = text;
        });
      }
      if (!title) title = titleFromSlug(match[2]);

      seen[match[1]] = true;
      novels.push({
        name: title,
        path: match[1] + '/' + match[2],
        cover: absolute(image.attr('src') || image.attr('data-src')),
      });
    });
    return novels;
  }

  private async fetchList(url: string): Promise<Plugin.NovelItem[]> {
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
    const category = filters?.category?.value || '';
    let url: string;
    if (showLatestNovels) {
      url = SITE + '/new-books?view=list&page=' + pageNo;
    } else if (category) {
      url = SITE + '/category/' + category + '?view=list&page=' + pageNo;
    } else {
      url = SITE + '/top-books?view=list&page=' + pageNo;
    }
    return this.fetchList(url);
  }

  async searchNovels(
    searchTerm: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    return this.fetchList(
      SITE +
        '/search?q=' +
        encodeURIComponent(clean(searchTerm)) +
        '&page=' +
        pageNo,
    );
  }

  private async parseChapterList(
    bookPath: string,
  ): Promise<Plugin.ChapterItem[]> {
    const id = bookPath.split('/')[0];
    const base = 'reader/' + id;
    const single = [{ name: 'Read', path: base, chapterNumber: 1 }];
    try {
      const response = await fetchApi(SITE + '/' + base, {
        headers: { Referer: SITE + '/' + bookPath },
      });
      if (!response.ok) return single;
      const $ = parseHTML(await response.text());

      // 1. The reader links to its own chapters (/reader/<id>/2, ?chapter=2).
      const chapters: Plugin.ChapterItem[] = [];
      const seen: Record<string, boolean> = {};
      $('a').each((_, a) => {
        const raw = String($(a).attr('href') || '')
          .replace(/^https?:\/\/(www\.)?openchapter\.io/i, '')
          .replace(/#.*$/, '');
        const match = raw.match(
          /^\/(reader\/[A-Za-z0-9]{7}(?:\/[^?\s]+|\?\S+))$/,
        );
        if (!match || match[1] === base || match[1].indexOf(base) !== 0) return;
        if (seen[match[1]]) return;
        seen[match[1]] = true;
        chapters.push({
          name: clean($(a).text()) || 'Chapter ' + (chapters.length + 1),
          path: match[1],
          chapterNumber: chapters.length + 1,
        });
      });
      if (chapters.length >= 2) return chapters;

      // 2. The whole book is on the page: split it at its headings.
      const content = findContent($);
      if (content) {
        const { elements } = findHeadings($, content);
        if (elements.length) {
          return elements.map((el, index) => ({
            name: clean($(el).text()) || 'Chapter ' + (index + 1),
            path: base + '#' + index,
            chapterNumber: index + 1,
          }));
        }
      }
    } catch (e) {
      // Use the single-chapter fallback below.
    }
    return single;
  }

  async parseNovel(novelPath: string): Promise<Plugin.SourceNovel> {
    const path = relative(novelPath).replace(/^\/+/, '');
    const response = await fetchApi(SITE + '/' + path);
    checkResponse(response, { notFoundCode: PluginError.NovelNotFound });
    const $ = parseHTML(await response.text());

    const heading = $('h1').first();
    const novel: Plugin.SourceNovel = {
      path,
      name: clean(heading.text()) || titleFromSlug(path.split('/')[1] || ''),
      status: NovelStatus.Completed,
    };

    // Author and genres sit between the title and the "Summary" block; the
    // header menu above and the "More like this" lists below also link to
    // categories and authors, so those are left out by document order.
    const all = $('*').toArray();
    const start = heading.length ? all.indexOf(heading.get(0) as any) : 0;
    let end = all.length;
    $('h2').each((_, h) => {
      if (/^summary$/i.test(clean($(h).text()))) {
        const at = all.indexOf(h as any);
        if (at > start && at < end) end = at;
      }
    });
    const genres: string[] = [];
    $('a').each((_, a) => {
      const at = all.indexOf(a as any);
      if (at <= start || at >= end) return;
      const href = $(a).attr('href') || '';
      const text = clean($(a).text());
      if (!text) return;
      if (!novel.author && /\/author\//.test(href)) novel.author = text;
      if (/\/category\//.test(href) && genres.indexOf(text) < 0) {
        genres.push(text);
      }
    });
    if (genres.length) novel.genres = genres.join(',');

    // Full summary; the one-line tagline under the title is the fallback.
    const summary = textAfterHeading($, /^summary$/i);
    const tagline =
      clean($('meta[property="og:description"]').attr('content')) ||
      clean($('meta[name="description"]').attr('content'));
    if (summary || tagline) novel.summary = summary || tagline;

    const cover = $('img')
      .filter((_, img) => / by /i.test($(img).attr('alt') || ''))
      .first()
      .attr('src');
    const fallbackCover = $('meta[property="og:image"]').attr('content');
    if (cover || fallbackCover) novel.cover = absolute(cover || fallbackCover);

    const info: { label: string; value: string }[] = [];
    $('*').each((_, el) => {
      const node = $(el);
      if (node.children().length) return;
      if (/^released$/i.test(clean(node.text()))) {
        const value = clean(node.next().text());
        if (value && !info.length) info.push({ label: 'Released', value });
      }
    });
    if (info.length) novel.info = info;

    novel.chapters = await this.parseChapterList(path);
    return novel;
  }

  async parseChapter(chapterPath: string): Promise<string> {
    const raw = String(chapterPath);
    const hash = raw.indexOf('#');
    const fragment = hash >= 0 ? raw.slice(hash + 1) : '';
    const target = relative(hash >= 0 ? raw.slice(0, hash) : raw).replace(
      /^\/+/,
      '',
    );
    const id = (target.match(/reader\/([A-Za-z0-9]{7})/) || [])[1] || '';
    const response = await fetchApi(SITE + '/' + target, {
      headers: { Referer: SITE + '/' },
    });
    checkResponse(response, { notFoundCode: PluginError.ChapterNotFound });
    const $ = parseHTML(await response.text());

    let content = findContent($);
    if (!content) {
      throw createPluginError(PluginError.EmptyContent, {
        message:
          "Couldn't find the book text on OpenChapter's reader page" +
          (id ? ' (' + SITE + '/reader/' + id + ').' : '.'),
      });
    }

    if (fragment !== '' && !isNaN(parseInt(fragment, 10))) {
      const { selector, elements } = findHeadings($, content);
      const heading = elements[parseInt(fragment, 10)];
      if (heading && selector) {
        const pieces: string[] = [$.html($(heading))];
        $(heading)
          .nextUntil(selector)
          .each((_, el) => {
            pieces.push($.html($(el)));
          });
        const holder = $('<div></div>');
        holder.html(pieces.join('\n'));
        if (clean(holder.text()).length > 0) content = holder;
      }
    }

    content.find('script, style, button, form').remove();
    content.find('a').each((_: number, el: any) => {
      $(el).replaceWith($(el).html() || '');
    });
    content.find('img').each((_: number, el: any) => {
      const src = $(el).attr('src');
      if (src) $(el).attr('src', absolute(src) || src);
    });
    return content.html() || '';
  }

  resolveUrl = (path: string, isNovel?: boolean) => {
    void isNovel;
    const clean_ = String(path).replace(/#.*$/, '');
    return SITE + '/' + clean_.replace(/^\/+/, '');
  };
}

export default new OpenChapterPlugin();
