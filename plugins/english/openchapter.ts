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
//  * Book page : /<code>/<slug>   (code = 7 letters/digits)
//  * Reader    : /reader/<code>   (rendered client-side, no usable markup)
//
// Every OpenChapter book is a Project Gutenberg ebook and the numeric
// Gutenberg number is exposed on the book page (cover / og:image URLs look
// like ".../book/17396/meta.jpg"). Chapters are therefore built from the
// Gutenberg HTML edition of that book (split at its headings), which is plain
// server-rendered HTML. If a book has no usable Gutenberg number the old
// best-effort parsing of the reader page is used instead.
//
// A chapter path is "reader/<code>#pg<gutenbergId>:<headingIndex|txt>", or
// "reader/<code>[?query]" / "reader/<code>#<headingIndex>" for the fallback.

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

const PG = 'https://www.gutenberg.org';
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

function pgTextToHtml(text: string): string {
  let body = text.replace(/\r\n?/g, '\n');
  const start = body.search(
    /\*\*\* ?START OF (?:THE|THIS) PROJECT GUTENBERG[^\n]*/i,
  );
  if (start >= 0) body = body.slice(body.indexOf('\n', start) + 1);
  const end = body.search(/\*\*\* ?END OF (?:THE|THIS) PROJECT GUTENBERG/i);
  if (end >= 0) body = body.slice(0, end);
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return body
    .split(/\n{2,}/)
    .map(block => clean(block))
    .filter(Boolean)
    .map(block => '<p>' + escape(block) + '</p>')
    .join('\n');
}

/** The Gutenberg number: OpenChapter's asset URLs are ".../book/<id>/...". */
function gutenbergId(html: string): string {
  const meta = html.match(
    /property=["']og:image["'][^>]*content=["'][^"']*\/book\/(\d+)\//i,
  );
  if (meta) return meta[1];
  const any = html.match(/\/book\/(\d+)\/[^"'\s]*/i);
  return any ? any[1] : '';
}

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
      if (!text) return;
      // <p><span>x</span></p> would otherwise be counted twice.
      for (let k = 0; k < parts.length; k++) {
        if (parts[k].indexOf(text) >= 0) return;
        if (text.indexOf(parts[k]) >= 0) {
          parts[k] = text;
          return;
        }
      }
      parts.push(text);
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
  version = '2.2.0';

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

  /** Chapters from the Gutenberg HTML edition; null if it can't be read. */
  private async gutenbergChapters(
    code: string,
    gid: string,
  ): Promise<Plugin.ChapterItem[] | null> {
    const base = 'reader/' + code + '#pg' + gid + ':';
    try {
      const response = await fetchApi(
        PG + '/cache/epub/' + gid + '/pg' + gid + '-images.html',
      );
      if (response.status === 404) {
        const txt = await fetchApi(
          PG + '/cache/epub/' + gid + '/pg' + gid + '.txt',
        );
        return txt.ok
          ? [{ name: 'Full text', path: base + 'txt', chapterNumber: 1 }]
          : null;
      }
      if (!response.ok) return null;
      const $ = parseHTML(await response.text());
      const sections = findSections($);
      if (!sections.length) {
        return [{ name: 'Full text', path: base + '0', chapterNumber: 1 }];
      }
      return sections.map((section, index) => ({
        name: section.name,
        path: base + index,
        chapterNumber: index + 1,
      }));
    } catch (e) {
      return null;
    }
  }

  private async parseChapterList(
    bookPath: string,
    gid: string,
  ): Promise<Plugin.ChapterItem[]> {
    const id = bookPath.split('/')[0];
    const base = 'reader/' + id;
    const single = [{ name: 'Read', path: base, chapterNumber: 1 }];
    if (gid) {
      const fromGutenberg = await this.gutenbergChapters(id, gid);
      if (fromGutenberg) return fromGutenberg;
    }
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
    const bookHtml = await response.text();
    const gid = gutenbergId(bookHtml);
    const $ = parseHTML(bookHtml);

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

    novel.chapters = await this.parseChapterList(path, gid);
    return novel;
  }

  private async gutenbergChapter(gid: string, index: string): Promise<string> {
    if (index === 'txt') {
      const response = await fetchApi(
        PG + '/cache/epub/' + gid + '/pg' + gid + '.txt',
      );
      checkResponse(response, { notFoundCode: PluginError.ChapterNotFound });
      const html = pgTextToHtml(await response.text());
      if (!html) throw createPluginError(PluginError.EmptyContent);
      return html;
    }
    const response = await fetchApi(
      PG + '/cache/epub/' + gid + '/pg' + gid + '-images.html',
    );
    checkResponse(response, { notFoundCode: PluginError.ChapterNotFound });
    const $ = parseHTML(await response.text());
    const output = renderSection($, parseInt(index, 10) || 0, gid);
    const probe = parseHTML('<div>' + output + '</div>');
    if (!clean(probe('div').text()) && probe('img').length === 0) {
      throw createPluginError(PluginError.EmptyContent);
    }
    return output;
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

    const pg = fragment.match(/^pg(\d+):(txt|\d+)$/);
    if (pg) return this.gutenbergChapter(pg[1], pg[2]);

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
