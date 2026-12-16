// Smoke-tests the COMPILED gutenberg + openchapter bundles in .dist against
// REAL pages saved from the sites (scripts/fixtures; the pg*-images files are
// trimmed to the first few chapters).
//   gutenberg 1251  = Le Morte d'Arthur (modern <div class="chapter"> layout)
//   gutenberg 80011 = Rocambole 5 (older <h2> + <h5> layout, no summary)
//   openchapter vMVkDGo = The Secret Garden (= Gutenberg 17396)
//   standardebooks ann-radcliffe/the-italian (single-page edition trimmed to a few chapters)
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const baseDir = path.resolve(process.env.BASE_DIR ?? 'base');
const cheerio = createRequire(path.join(baseDir, 'package.json'))('cheerio');
const fx = name =>
  fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');

// ---------------------------------------------------------------- harness
function load(file, routes) {
  const respond = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  });
  const stubs = {
    cheerio,
    '@libs/novelStatus': { NovelStatus: { Ongoing: 'Ongoing', Completed: 'Completed' } },
    '@libs/filterInputs': { FilterTypes: { Picker: 'Picker', CheckboxGroup: 'CheckboxGroup' } },
    '@libs/pluginError': {
      PluginError: { NovelNotFound: 'NovelNotFound', ChapterNotFound: 'ChapterNotFound', EmptyContent: 'EmptyContent' },
      checkResponse: (res, opts = {}) => {
        if (res.status === 404 && opts.notFoundCode) throw new Error(opts.notFoundCode);
        if (!res.ok && !opts.search) throw new Error('HTTP ' + res.status);
      },
      createPluginError: (code, opts) => new Error(code + (opts?.message ? ': ' + opts.message : '')),
    },
    '@libs/fetch': {
      fetchApi: async url => {
        const hit = routes(String(url));
        return hit === undefined ? respond(404, '') : respond(hit.status ?? 200, hit.body ?? '');
      },
    },
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', fs.readFileSync(path.resolve(file), 'utf8'))(
    id => {
      if (id in stubs) return stubs[id];
      throw new Error('Unstubbed require in bundle: ' + id);
    },
    mod,
    mod.exports,
  );
  return mod.exports.default;
}


// ---------------------------------------------------------------- gutenberg
const gutFile = '.dist/plugins/english/gutenberg.js';
const book = (id, page, edition) => url => {
  if (url.endsWith('/ebooks/' + id)) return { body: fx(page) };
  if (url.endsWith(`pg${id}-images.html`)) return { body: fx(edition) };
  return undefined; // no RDF, no txt
};

{
  // Summary is split into a visible part and a hidden ".toggle-content" tail:
  // the old code returned only the tail.
  const g = load(gutFile, book('1251', 'gutenberg-ebook-1251.html', 'gutenberg-pg1251.trimmed.html'));
  const n = await g.parseNovel('1251');
  assert.ok(n.summary.startsWith('"Le Morte d\'Arthur: Volume 1" by Sir Thomas Malory is a prose compilation'), n.summary);
  assert.ok(n.summary.endsWith("influential retellings of the legend."), n.summary);
  assert.ok(!/Read more|Show less|automatically generated|QR code/i.test(n.summary), n.summary);
  assert.strictEqual(n.author, 'Malory, Thomas, Sir');
  assert.ok(/Arthurian romances/.test(n.genres), n.genres);

  const names = n.chapters.map(c => c.name);
  assert.deepStrictEqual(names.slice(0, 2), ['BIBLIOGRAPHICAL NOTE', 'PREFACE OF WILLIAM CAXTON']);
  assert.ok(names[2].startsWith('BOOK I – CHAPTER I. First, How Uther Pendragon'), names[2]);
  assert.ok(names.every(x => x.length <= 110), 'long chapter name');
  assert.ok(!names.some(x => /^contents$/i.test(x) || /^BOOK I\.?$/.test(x)), 'empty part leaked as chapter');

  const body = await g.parseChapter(n.chapters[2].path);
  assert.ok(/It befell in the days of Uther Pendragon/.test(body), 'chapter body missing');
  assert.ok(!/CHAPTER II\./.test(body), 'bled into next chapter');
}

{
  // No summary on the page: description is built from the catalogue data.
  const g = load(gutFile, book('80011', 'gutenberg-ebook-80011.html', 'gutenberg-pg80011.trimmed.html'));
  const n = await g.parseNovel('80011');
  assert.ok(n.summary.startsWith('Rocambole 5 : Turkoosi synnin tiellä by Pierre Ponson du Terrail'), n.summary);
  assert.ok(/Language: Finnish/.test(n.summary), n.summary);
  assert.ok(!/Other formats/.test(n.summary), 'download-menu text used as description');

  const names = n.chapters.map(c => c.name);
  assert.deepStrictEqual(names.slice(1, 4), ['I: SOVITTU KOHTAUS', 'II: NAISEN VALTA', 'III: KREIVIN LUONA']);
  assert.ok(!names.some(x => /sisällys/i.test(x)), 'contents leaked as chapter');
  const body = await g.parseChapter(n.chapters[1].path);
  assert.ok(/Fernand Rocher nousi/.test(body) && !/NAISEN VALTA/.test(body), 'chapter body');
}

{
  const g = load(gutFile, () => ({ body: fx('gutenberg-home.html') }));
  const list = await g.popularNovels(1, { showLatestNovels: false, filters: {} });
  assert.strictEqual(list.length, 20);
  const roc = list.find(x => x.path === '80011');
  assert.strictEqual(roc.name, 'Rocambole 5');
  assert.ok(/pg80011\.cover/.test(roc.cover));
}

// -------------------------------------------------------------- openchapter
const ocFile = '.dist/plugins/english/openchapter.js';
// OpenChapter's Secret Garden is Gutenberg 17396; the Malory edition stands in
// for that file because it is the one saved with the modern chapter layout.
const ocRoutes = gutenbergUp => url => {
  if (url.includes('/vMVkDGo/the-secret-garden')) return { body: fx('openchapter-book-vMVkDGo.html') };
  if (url.endsWith('pg17396-images.html')) return gutenbergUp ? { body: fx('gutenberg-pg1251.trimmed.html') } : { status: 500 };
  return undefined; // the JS-only /reader/ page is a 404 here
};

{
  const oc = load(ocFile, ocRoutes(true));
  const n = await oc.parseNovel('vMVkDGo/the-secret-garden');
  assert.strictEqual(n.name, 'The Secret Garden');
  assert.strictEqual(n.author, 'Frances Hodgson Burnett');
  assert.strictEqual(n.genres, 'Children & Young Adult Reading,Literature');
  assert.ok(n.summary.startsWith('"The Secret Garden" by Frances Hodgson Burnett is a story about transformation'), n.summary);
  assert.ok(/book\/17396\/The_Secret_Garden_cover\.jpg$/.test(n.cover), n.cover);
  assert.ok(n.chapters.length >= 3, JSON.stringify(n.chapters));
  assert.strictEqual(n.chapters[0].path, 'reader/vMVkDGo#pg17396:0');
  const body = await oc.parseChapter(n.chapters[2].path);
  assert.ok(/It befell in the days of Uther Pendragon/.test(body), 'chapter body');
  assert.strictEqual(oc.resolveUrl(n.chapters[2].path, false), 'https://openchapter.io/reader/vMVkDGo');
}

{
  // Gutenberg unreachable: a single "Read" entry instead of a failure.
  const oc = load(ocFile, ocRoutes(false));
  const n = await oc.parseNovel('vMVkDGo/the-secret-garden');
  assert.strictEqual(n.chapters.length, 1);
  assert.strictEqual(n.chapters[0].path, 'reader/vMVkDGo');
}


// ----------------------------------------------------------- standardebooks
const seFile = '.dist/plugins/english/standardebooks.js';
const BOOK = 'ebooks/ann-radcliffe/the-italian';
const seRoutes = extra => url => {
  const hit = extra?.(url);
  if (hit !== undefined) return hit;
  if (url.includes('/ebooks?')) return { body: fx('standardebooks-list.html') };
  if (url.endsWith('/' + BOOK)) return { body: fx('standardebooks-book-the-italian.html') };
  if (url.endsWith('/text/single-page')) return { body: fx('standardebooks-single-page.trimmed.html') };
  return undefined; // the /text contents page and chapter pages were not captured
};

{
  const se = load(seFile, seRoutes());
  const list = await se.popularNovels(1, { showLatestNovels: false, filters: {} });
  assert.strictEqual(list.length, 12);
  assert.ok(list.some(x => x.path === BOOK && x.name === 'The Italian'));

  const n = await se.parseNovel(BOOK);
  assert.strictEqual(n.name, 'The Italian');
  assert.strictEqual(n.author, 'Ann Radcliffe');
  assert.strictEqual(n.genres, 'Fiction');
  assert.ok(n.summary.startsWith('Vincentio di Vivaldi, the only son and heir'), n.summary);
  assert.ok(!/patron|donat/i.test(n.summary), 'banner text in description');

  // No contents page available: chapters come from the single-page TOC.
  const names = n.chapters.map(c => c.name);
  assert.strictEqual(names.length, 37);
  assert.deepStrictEqual(names.slice(0, 4), ['Epigraph', 'Prologue', 'Chapter I', 'Chapter II']);
  assert.strictEqual(names.at(-1), 'Endnotes');
  assert.ok(!names.some(x => /titlepage|imprint|colophon|uncopyright/i.test(x)), 'front matter listed');
  assert.strictEqual(n.chapters[2].path, BOOK + '/text/chapter-1');

  const ch1 = await se.parseChapter(n.chapters[2].path);
  assert.ok(/It was in the church of San Lorenzo at Naples/.test(ch1), 'chapter 1 text');
  assert.ok(!/Table of Contents|Colophon/.test(ch1) && !/<a[ >]/.test(ch1), 'chapter not tidied');
  const notes = await se.parseChapter(n.chapters.at(-1).path);
  assert.ok(!/\u21a9/.test(notes), 'endnote backlink left in');
  await assert.rejects(() => se.parseChapter(BOOK + '/text/no-such-file'));
}

{
  // ASSUMED markup (the real /text page was not captured): a contents page
  // that links to per-chapter pages is used when it exists.
  const se = load(seFile, seRoutes(url => {
    if (url.endsWith('/' + BOOK + '/text'))
      return { body: '<ol><li><a href="/' + BOOK + '/text/chapter-1">I</a></li><li><a href="https://standardebooks.org/' + BOOK + '/text/imprint">Imprint</a></li></ol>' };
    if (url.endsWith('/text/chapter-1'))
      return { body: '<html><body><header>Back</header><main><section id="chapter-1"><p>' + 'Page text. '.repeat(10) + '</p></section></main></body></html>' };
    return undefined;
  }));
  const n = await se.parseNovel(BOOK);
  assert.deepStrictEqual(n.chapters.map(c => c.name), ['Chapter I']);
  assert.ok(/Page text\./.test(await se.parseChapter(n.chapters[0].path)));
}

console.log('books smoke test: OK');

// libgenEpub (v2.2.0): own file, chained here so build.yml needs no extra step
await import('./smoke-test-libgen.mjs');
