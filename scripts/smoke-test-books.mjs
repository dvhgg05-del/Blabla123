// Smoke-tests the COMPILED gutenberg + openchapter bundles in .dist with
// fixtures modelled on the real pages (Secret Garden = Gutenberg #17396).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const baseDir = path.resolve(process.env.BASE_DIR ?? 'base');
const cheerio = createRequire(path.join(baseDir, 'package.json'))('cheerio');

// ---------------------------------------------------------------- fixtures
const SUMMARY =
  '"The Secret Garden" by Frances Hodgson Burnett is a children\'s novel first published in 1911. ' +
  'It follows Mary Lennox, an orphan who finds a locked garden.';

const bibrec = `
<table class="bibrec">
  <tr><th>Author</th><td><a href="/ebooks/author/1">Burnett, Frances Hodgson, 1849-1924</a></td></tr>
  <tr><th>Title</th><td>The Secret Garden</td></tr>
  <tr><th>Credits</th><td>Produced by Jason Isbell</td></tr>
  <tr><th>Language</th><td>English</td></tr>
  <tr><th>Subject</th><td><a href="/s/1">Orphans -- Juvenile fiction</a></td></tr>
  <tr><th>Subject</th><td><a href="/s/2">Gardens -- Juvenile fiction</a></td></tr>
  <tr><th>Release Date</th><td>Dec 26, 2005</td></tr>
</table>`;

const summaryBlocks = {
  // class names mention "summary"
  classed: `<div class="summary-text-container"><div><strong>QR code</strong></div>
    <span class="summary-text">${SUMMARY} (This is an automatically generated summary.)</span>
    <a href="#">... Read more</a> <a href="#">Show less</a></div>`,
  // no usable class names, only the note text
  note: `<div><div><b>QR code</b></div><p>${SUMMARY} (This is an automatically generated summary.) ... Read more Show less</p></div>`,
  none: '',
};

const bookPage = block =>
  `<html><body><h1>The Secret Garden by Frances Hodgson Burnett</h1>${block}
   <a href="/cache/epub/17396/pg17396-images.html">Read online now</a>
   <h2>Download for free</h2><p>For your e-reader or reading app — Kindle, Kobo, Apple Books, Calibre etc.</p>
   ${bibrec}</body></html>`;

const rdf = `<?xml version="1.0"?><rdf:RDF><pgterms:ebook>
  <pgterms:marc520>${SUMMARY.replace(/"/g, '&quot;').replace(/'/g, '&apos;')} (This is an automatically generated summary.)</pgterms:marc520>
</pgterms:ebook></rdf:RDF>`;

const chapter = (roman, title, n) =>
  `<h2><a id="c${n}"></a>CHAPTER ${roman}</h2><h3>${title}</h3><p>Text of chapter ${roman}. ` +
  `${'Lorem ipsum dolor sit amet. '.repeat(5)}[Pg ${n}]</p><p>Second paragraph ${roman}.</p>`;

const pgBook =
  `<html><body><section id="pg-header"><h2>The Project Gutenberg eBook</h2></section>` +
  `<h2>CONTENTS</h2><table><tr><td>I</td></tr></table>` +
  `<h2>THE SECRET GARDEN</h2>` +
  chapter('I', 'THERE IS NO ONE LEFT', 1) +
  chapter('II', 'MISTRESS MARY QUITE CONTRARY', 10) +
  chapter('III', 'ACROSS THE MOOR', 23) +
  `<section id="pg-footer"><h2>End of the Project Gutenberg EBook</h2></section></body></html>`;

const ocBookPage = `<html><head>
  <meta property="og:image" content="https://assets.openchapter.io/book/17396/meta.jpg">
  </head><body><nav><a href="/category/poetry">Poetry</a></nav>
  <img alt="The Secret Garden by Frances Hodgson Burnett" src="https://sp-assets.s3.us-west-004.backblazeb2.com/book/17396/The_Secret_Garden_cover.jpg">
  <h1>The Secret Garden</h1>
  <h2>By <a href="/author/frances-hodgson-burnett-wu7c0bz">Frances Hodgson Burnett</a></h2>
  <p>An orphaned girl unlocks more than just a garden.</p>
  <div>Genres <a href="/category/children-and-young-adult-reading">Children &amp; Young Adult Reading</a>
  <a href="/category/literature">Literature</a></div>
  <h2>Summary</h2><p>"The Secret Garden" is a story about transformation and healing.</p>
  <h2>About the Author</h2><p>Frances Eliza Hodgson Burnett was a British-American novelist.</p>
  </body></html>`;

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
    '@libs/filterInputs': { FilterTypes: { Picker: 'Picker' } },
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

const strip = s => s.replace(/\s*\(This is an automatically generated summary\.\)/, '');
const EXPECTED = strip(SUMMARY);

// ---------------------------------------------------------------- gutenberg
const gutFile = '.dist/plugins/english/gutenberg.js';
const gutRoutes = ({ block, withRdf }) => url => {
  if (url.endsWith('/ebooks/17396')) return { body: bookPage(block) };
  if (url.endsWith('pg17396-images.html')) return { body: pgBook };
  if (url.endsWith('pg17396.rdf')) return withRdf ? { body: rdf } : undefined;
  return undefined;
};

for (const [label, block, withRdf] of [
  ['RDF summary', summaryBlocks.none, true],
  ['classed DOM summary', summaryBlocks.classed, false],
  ['note-only DOM summary', summaryBlocks.note, false],
]) {
  const g = load(gutFile, gutRoutes({ block, withRdf }));
  const novel = await g.parseNovel('17396');
  assert.strictEqual(novel.summary, EXPECTED, `[gutenberg:${label}] summary was: ${novel.summary}`);
  assert.strictEqual(novel.author, 'Frances Hodgson Burnett');
  assert.ok(/Orphans/.test(novel.genres), 'genres');
  assert.ok(/pg17396\.cover\.medium\.jpg$/.test(novel.cover), 'cover fallback: ' + novel.cover);
}

{
  // No summary anywhere: a description is built from the catalogue data.
  const g = load(gutFile, gutRoutes({ block: summaryBlocks.none, withRdf: false }));
  const novel = await g.parseNovel('17396');
  assert.ok(novel.summary.startsWith('The Secret Garden by Frances Hodgson Burnett.'), novel.summary);
  assert.ok(/Subjects:/.test(novel.summary));

  const names = novel.chapters.map(c => c.name);
  assert.deepStrictEqual(names.slice(1), [
    'CHAPTER I: THERE IS NO ONE LEFT',
    'CHAPTER II: MISTRESS MARY QUITE CONTRARY',
    'CHAPTER III: ACROSS THE MOOR',
  ]);
  assert.ok(!names.some(n => /contents/i.test(n)), 'contents heading leaked');

  const html = await g.parseChapter(novel.chapters[2].path);
  assert.ok(/Text of chapter II\./.test(html), 'chapter body');
  assert.ok(!/Text of chapter III/.test(html), 'bled into the next chapter');
}

// -------------------------------------------------------------- openchapter
const ocFile = '.dist/plugins/english/openchapter.js';
const ocRoutes = withPg => url => {
  if (url.endsWith('/vMVkDGo/the-secret-garden')) return { body: ocBookPage };
  if (url.endsWith('pg17396-images.html')) return withPg ? { body: pgBook } : { status: 500 };
  return undefined; // /reader/... -> 404
};

{
  const oc = load(ocFile, ocRoutes(true));
  const novel = await oc.parseNovel('vMVkDGo/the-secret-garden');
  assert.strictEqual(novel.name, 'The Secret Garden');
  assert.strictEqual(novel.author, 'Frances Hodgson Burnett');
  assert.ok(/Literature/.test(novel.genres) && !/Poetry/.test(novel.genres), 'genres: ' + novel.genres);
  assert.ok(/transformation and healing/.test(novel.summary), 'summary: ' + novel.summary);
  assert.ok(novel.chapters.length >= 3, 'chapters came back empty/single: ' + JSON.stringify(novel.chapters));
  assert.strictEqual(novel.chapters[1].name, 'CHAPTER I: THERE IS NO ONE LEFT');
  assert.strictEqual(novel.chapters[1].path, 'reader/vMVkDGo#pg17396:1');

  const html = await oc.parseChapter(novel.chapters[2].path);
  assert.ok(/Text of chapter II\./.test(html), 'openchapter chapter body');
  assert.strictEqual(
    oc.resolveUrl(novel.chapters[2].path, false),
    'https://openchapter.io/reader/vMVkDGo',
  );
}

{
  // Gutenberg unreachable: falls back to a single "Read" entry instead of failing.
  const oc = load(ocFile, ocRoutes(false));
  const novel = await oc.parseNovel('vMVkDGo/the-secret-garden');
  assert.strictEqual(novel.chapters.length, 1);
  assert.strictEqual(novel.chapters[0].path, 'reader/vMVkDGo');
}

console.log('books smoke test: OK');
