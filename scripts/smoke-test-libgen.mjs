// Smoke-tests the COMPILED libgenEpub bundle in .dist with stubbed network.
// A tiny EPUB is built in memory and served with HTTP Range semantics (206 +
// Content-Range), so the remote ZIP reader, the vendored inflate and the EPUB
// structure parser all run exactly as compiled (ES5) for the app.
// Run by smoke-test-books.mjs (so build.yml needs no extra step).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const baseDir = path.resolve(process.env.BASE_DIR ?? 'base');
const cheerio = createRequire(path.join(baseDir, 'package.json'))('cheerio');
const bundlePath = path.resolve('.dist/plugins/english/libgenEpub.js');

// ------------------------------------------------------------ in-memory ZIP
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const raw = Buffer.from(f.data, 'utf8');
    const method = f.store ? 0 : 8;
    const data = f.store ? raw : zlib.deflateRawSync(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc32(raw), 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc32(raw), 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += lh.length + name.length + data.length;
  }
  const central = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, eocd]);
}

const para = 'The quick brown fox jumps over the lazy dog. '.repeat(40);
const epub = buildZip([
  { name: 'mimetype', data: 'application/epub+zip', store: true },
  {
    name: 'META-INF/container.xml',
    data: '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  },
  {
    name: 'OEBPS/content.opf',
    data:
      '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      '<dc:title>Test Book</dc:title><dc:creator>Jane Doe</dc:creator><dc:description>A short caf\u00e9 story.</dc:description><dc:publisher>Acme</dc:publisher></metadata>' +
      '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' +
      '<item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>' +
      '<item id="css" href="s.css" media-type="text/css"/></manifest>' +
      '<spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="nav" linear="no"/></spine></package>',
  },
  {
    name: 'OEBPS/nav.xhtml',
    data: '<html><body><nav><ol><li><a href="ch1.xhtml">Prologue</a></li><li><a href="text/ch2.xhtml#start">The Journey</a></li></ol></nav></body></html>',
  },
  {
    name: 'OEBPS/ch1.xhtml',
    data: '<html><head><title>x</title><script>evil()</script></head><body><h1>Prologue</h1><p>Caf\u00e9 \u2014 ' + para + '</p><img src="a.png"/><a href="http://x.test/">out</a></body></html>',
  },
  { name: 'OEBPS/text/ch2.xhtml', data: '<html><body><h1>The Journey</h1><p>' + para + '</p></body></html>' },
]);

// ---------------------------------------------------------------- harness
const MD5 = '0123456789abcdef0123456789abcdef';
const row = (cells) => '<tr>' + cells.map(c => '<td>' + c + '</td>').join('') + '</tr>';
const edLink = (inner) => '<a href="https://libgen.li/edition.php?id=111">' + inner + '</a>';
const fileCell = (id) => '<nobr><a href="https://libgen.li/file.php?id=' + id + '">1 MB</a></nobr>';
const mirrors = (md5) => '<a href="https://libgen.li/ads.php?md5=' + md5 + '"><span class="badge">1</span></a>';
// Layout seen on the real page with "Show Covers" on: an extra cover cell comes first (10 cells).
// "plain" is the layout with covers off (9 cells).
function searchHtmlFor(layout) {
  const covers = layout === 'covers';
  const make = (ext, id, md5) => {
    const body = [
      edLink('Test Book <i></i>') + '<br>' + edLink('<i>isbn 123</i>') + ' <nobr><span class="badge"><a>b</a></span></nobr>',
      'Jane Doe', 'Acme', '<nobr>2020</nobr>', 'English', '10', fileCell(id), ext, mirrors(md5),
    ];
    return row(covers ? [edLink('<img src="https://libgen.li/covers/8269000/' + md5 + '_small.jpg" style="max-height:70px">')].concat(body) : body);
  };
  return '<table id="tablelibgen"><tr><th>h</th></tr>' + make('epub', 222, MD5) + make('pdf', 223, 'fedcba9876543210fedcba9876543210') +
    '<tr><td>short row</td></tr></table>';
}

function makeFetch({ mode = 'range', layout = 'covers' } = {}) {
  const log = [];
  const hdr = (map) => ({ get: n => map[n.toLowerCase()] || '' });
  const fetchApi = async (url, init = {}) => {
    url = String(url);
    log.push({ url, range: (init.headers && init.headers.Range) || '' });
    if (url.includes('/index.php?')) {
      return { ok: true, status: 200, text: async () => searchHtmlFor(layout), headers: hdr({}) };
    }
    if (url.includes('/ads.php?md5=' + MD5)) {
      const body = mode === 'noget'
        ? '<html><head><title>Just a captcha</title></head><body>nothing</body></html>'
        : '<html><head><title>ads</title></head><body><a href="get.php?md5=' + MD5 + '&amp;key=K3Y">GET</a></body></html>';
      return { ok: true, status: 200, url, text: async () => body, headers: hdr({ 'content-type': 'text/html' }) };
    }
    if (url.includes('/get.php?md5=' + MD5 + '&key=K3Y')) {
      if (mode === 'html') {
        const body = Buffer.from('<html><title>Please wait</title><body>interstitial</body></html>');
        return { ok: true, status: 200, url, headers: hdr({ 'content-type': 'text/html' }), arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
      }
      const range = /bytes=(\d+)-(\d+)/.exec((init.headers && init.headers.Range) || '');
      if (mode === 'full' || !range) {
        return { ok: true, status: 200, url, headers: hdr({ 'content-type': 'application/epub+zip' }), arrayBuffer: async () => epub.buffer.slice(epub.byteOffset, epub.byteOffset + epub.byteLength) };
      }
      const start = Number(range[1]);
      const end = Math.min(Number(range[2]), epub.length - 1);
      const slice = epub.subarray(start, end + 1);
      return {
        ok: true,
        status: 206,
        url,
        headers: hdr(mode === 'range-no-header' ? {} : { 'content-range': `bytes ${start}-${end}/${epub.length}` }),
        arrayBuffer: async () => slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength),
      };
    }
    return { ok: false, status: 404, text: async () => '', headers: hdr({}) };
  };
  return { fetchApi, log };
}

function load(opts) {
  const net = makeFetch(opts);
  const stubs = { cheerio, '@libs/fetch': { fetchApi: net.fetchApi } };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', fs.readFileSync(bundlePath, 'utf8'))(
    id => {
      if (id in stubs) return stubs[id];
      throw new Error(`Unstubbed require in bundle: ${id}`);
    },
    mod,
    mod.exports,
  );
  return { plugin: mod.exports.default, net };
}

// ------------------------------------------------------------------ tests
{
  const { plugin, net } = load();
  assert.strictEqual(plugin.id, 'libgenEpub');
  assert.deepStrictEqual(await plugin.popularNovels(1, {}), []);
  assert.deepStrictEqual(await plugin.searchNovels('   ', 1), []);

  const found = await plugin.searchNovels('test book', 1);
  assert.strictEqual(found.length, 1, 'Only the EPUB row must be listed (pdf and short rows skipped)');
  assert.strictEqual(found[0].name, 'Test Book');
  assert.strictEqual(found[0].cover, 'https://libgen.li/covers/8269000/' + MD5 + '_small.jpg', 'cover must come from the cover cell image');
  assert.strictEqual(found[0].name, 'Test Book', 'title must skip the image-only edition link');
  const rec = JSON.parse(decodeURIComponent(found[0].path.slice('libgenepub/n/'.length)));
  assert.deepStrictEqual([rec.author, rec.publisher, rec.year, rec.md5, rec.fileId], ['Jane Doe', 'Acme', '2020', MD5, '222'], 'columns must not shift when the cover cell is present');
  assert.ok(net.log[0].url.includes('req=test+book') && net.log[0].url.includes('page=1'), 'Search URL malformed');
  assert.ok(net.log[0].url.includes('covers=on') && net.log[0].url.includes('showch=on'), 'Search must ask for covers and chapters');

  const novel = await plugin.parseNovel(found[0].path);
  assert.strictEqual(novel.path, found[0].path, 'parseNovel path must equal the argument');
  assert.strictEqual(novel.name, 'Test Book');
  assert.strictEqual(novel.cover, found[0].cover, 'parseNovel must keep the cover');
  assert.strictEqual(novel.author, 'Jane Doe');
  assert.ok(novel.summary.includes('caf\u00e9'), 'UTF-8 in OPF description was mangled');
  assert.ok(!/all good/.test(novel.summary), 'Stray debug text in summary');
  assert.ok(Array.isArray(novel.chapters), 'parseNovel returned no chapters array');
  assert.deepStrictEqual(
    novel.chapters.map(c => c.name),
    ['Prologue', 'The Journey'],
    'Chapter titles must come from the nav document (non-linear nav item skipped)',
  );

  // The app may return stored paths altered: leading '/', site prefix, URL-decoded once.
  for (const variant of [p => '/' + p, p => 'https://libgen.li/' + p, p => decodeURIComponent(p)]) {
    const again = await plugin.parseNovel(variant(found[0].path));
    assert.strictEqual(again.chapters.length, 2, 'parseNovel must accept an altered path');
    const ch = await plugin.parseChapter(variant(novel.chapters[0].path));
    assert.ok(ch.includes('quick brown fox'), 'parseChapter must accept an altered path');
  }
  await assert.rejects(() => plugin.parseNovel('/something/else'), /Invalid source item path \(got: \/something\/else\)/);
  assert.ok(!/^https?:\/\/libgen\.liedition/.test(JSON.parse(decodeURIComponent(found[0].path.slice('libgenepub/n/'.length))).editionUrl), 'editionUrl lost its slash');
  assert.strictEqual(JSON.parse(decodeURIComponent(found[0].path.slice('libgenepub/n/'.length))).editionUrl, 'https://libgen.li/edition.php?id=111');

  const html = await plugin.parseChapter(novel.chapters[0].path);
  assert.ok(html.startsWith('<div class="libgen-epub-chapter">'));
  assert.ok(html.includes('Caf\u00e9'), 'UTF-8 in chapter was mangled (inflate / decode)');
  assert.ok(html.includes('quick brown fox'));
  assert.ok(!/<script|<img|evil\(\)/i.test(html), 'script/img must be stripped');
  assert.ok(!html.includes('http://x.test/'), 'external hrefs must be removed');

  const html2 = await plugin.parseChapter(novel.chapters[1].path);
  assert.ok(html2.includes('The Journey'), 'Second chapter (subfolder path) not read');
}

async function flow(mode) {
  const { plugin, net } = load({ mode });
  const [item] = await plugin.searchNovels('test book', 1);
  const novel = await plugin.parseNovel(item.path);
  assert.deepStrictEqual(novel.chapters.map(c => c.name), ['Prologue', 'The Journey'], `mode ${mode}: chapters`);
  const html = await plugin.parseChapter(novel.chapters[0].path);
  assert.ok(html.includes('Caf\u00e9') && html.includes('quick brown fox'), `mode ${mode}: chapter text`);
  return net.log;
}

{
  // covers off: 9-cell layout, no cover, same fields
  const { plugin } = load({ layout: 'plain' });
  const [item] = await plugin.searchNovels('test book', 1);
  const r = JSON.parse(decodeURIComponent(item.path.slice('libgenepub/n/'.length)));
  assert.ok(!item.cover, 'no image means no cover');
  assert.deepStrictEqual([item.name, r.author, r.publisher, r.year], ['Test Book', 'Jane Doe', 'Acme', '2020']);
}
{
  const log = await flow('range');
  assert.ok(log.some(l => l.url.includes('/ads.php?md5=')), 'must go through ads.php, not file.php');
  assert.ok(!log.some(l => l.url.includes('/file.php')), 'file.php is a details page and must not be requested as the file');
  assert.ok(log.some(l => l.url.includes('get.php') && l.range.startsWith('bytes=')), 'ranged mode must use Range requests');
  assert.ok(log.filter(l => l.url.includes('get.php')).length > 3, 'ranged mode should make several small requests');
}
{
  const log = await flow('full'); // server ignores Range -> one full download, then everything from memory
  assert.strictEqual(log.filter(l => l.url.includes('get.php')).length, 1, 'whole-file fallback must download once');
}
{
  const log = await flow('range-no-header'); // 206 but unreadable Content-Range -> plain full GET
  assert.strictEqual(log.filter(l => l.url.includes('get.php')).length, 2, 'probe + one full GET');
}
{
  const { plugin } = load({ mode: 'html' });
  const [item] = await plugin.searchNovels('test book', 1);
  await assert.rejects(() => plugin.parseNovel(item.path), /something other than an EPUB \(HTTP 200, text\/html.*Please wait/s);
}
{
  const { plugin } = load({ mode: 'noget' });
  const [item] = await plugin.searchNovels('test book', 1);
  await assert.rejects(() => plugin.parseNovel(item.path), /no GET link \(Just a captcha\)/);
}

console.log('libgenEpub smoke test: OK');
