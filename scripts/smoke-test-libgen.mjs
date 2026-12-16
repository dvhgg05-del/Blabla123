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
const searchRow = (cells) => '<tr>' + cells.map(c => '<td>' + c + '</td>').join('') + '</tr>';
const searchHtml =
  '<table id="tablelibgen"><tr><th>h</th></tr>' +
  searchRow(['<a href="edition.php?id=111">Test Book</a>', 'Jane Doe', 'Acme', '2020', 'English', '10', '<a href="file.php?id=222">1</a>', 'EPUB', '<a href="/ads.php?md5=0123456789abcdef0123456789abcdef">m</a>']) +
  searchRow(['<a href="edition.php?id=112">Not An Epub</a>', 'Jane Doe', 'Acme', '2020', 'English', '10', '<a href="file.php?id=223">1</a>', 'pdf', '<a href="/ads.php?md5=fedcba9876543210fedcba9876543210">m</a>']) +
  '<tr><td>short row</td></tr></table>';

function makeFetch({ ranges = true } = {}) {
  const log = [];
  const fetchApi = async (url, init = {}) => {
    url = String(url);
    log.push(url);
    if (url.includes('/index.php?')) {
      return { ok: true, status: 200, text: async () => searchHtml, headers: { get: () => '' } };
    }
    if (url.includes('/file.php?id=222')) {
      const range = /bytes=(\d+)-(\d+)/.exec((init.headers && init.headers.Range) || '');
      if (!ranges || !range) return { ok: true, status: 200, headers: { get: () => '' }, arrayBuffer: async () => new ArrayBuffer(0) };
      const start = Number(range[1]);
      const end = Math.min(Number(range[2]), epub.length - 1);
      const slice = epub.subarray(start, end + 1);
      return {
        ok: true,
        status: 206,
        url,
        headers: { get: n => (n.toLowerCase() === 'content-range' ? `bytes ${start}-${end}/${epub.length}` : '') },
        arrayBuffer: async () => slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength),
      };
    }
    return { ok: false, status: 404, text: async () => '', headers: { get: () => '' } };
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
  assert.ok(!('cover' in found[0]) || !found[0].cover, 'cover must be unset (defaultCover removed upstream)');
  assert.ok(net.log[0].includes('req=test+book') && net.log[0].includes('page=1'), 'Search URL malformed');

  const novel = await plugin.parseNovel(found[0].path);
  assert.strictEqual(novel.path, found[0].path, 'parseNovel path must equal the argument');
  assert.strictEqual(novel.name, 'Test Book');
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

{
  const { plugin } = load({ ranges: false });
  const [item] = await plugin.searchNovels('test book', 1);
  await assert.rejects(() => plugin.parseNovel(item.path), /ranged EPUB/, 'Mirror without Range support must give a clear error');
}

console.log('libgenEpub smoke test: OK');
