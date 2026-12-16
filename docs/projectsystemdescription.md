# Project System Description — Blabla123

**Version:** 2.2.4
**Last updated:** 2026-12-16
**Reflects repo state:** `main` after v2.2.4 (release `v2.1.0` = `3fc27d9`; v2.0.0 = `ef06ff6`; v1.0.0 baseline = `c0fb196`)
**Companion file:** `docs/projectfullreport.md` (v2.2.1)
**Repo:** https://github.com/dvhgg05-del/Blabla123

---

## 1. Architecture and system design

**What it is:** a custom **LNReader plugin repository**. It hosts hand-written TypeScript scraper plugins for English-language novel/ebook sites. GitHub Actions compiles them with the *upstream* LNReader build environment and publishes compiled JS + icons + a manifest into `.dist/`, which the LNReader Android app reads through `raw.githubusercontent.com`.

```
 Author pushes .ts / icon        GitHub Actions: "Build plugins"                     LNReader app
┌───────────────────────┐   ┌────────────────────────────────────────────────┐   ┌──────────────────────┐
│ plugins/english/*.ts  │   │ checkout this repo + LNReader/lnreader-plugins │   │ adds repo manifest   │
│ public/static/src/en/ │──▶│ npm ci → inject sources → build:compile →      │──▶│ downloads plugin .js │
│ scripts/*.mjs         │   │ build:manifest → rewrite-manifest → smoke tests│   │ + icon, runs plugin  │
└───────────────────────┘   │ → bot commits .dist/ to main                   │   │ in Hermes runtime    │
                            └────────────────────────────────────────────────┘   └──────────────────────┘
```

Manifest URL to add in the app: `https://raw.githubusercontent.com/dvhgg05-del/Blabla123/main/.dist/plugins.min.json` (pretty copy: `plugins.json`).

## 2. Tech stack and dependencies

| Layer | Technology |
|---|---|
| Plugin language | TypeScript, compiled to **ES5 / CommonJS** (Hermes / React Native host) |
| Plugin API | `Plugin.PluginBase` from upstream `@/types/plugin`; helpers `@libs/fetch`, `@libs/filterInputs`, `@libs/novelStatus`, `@libs/storage`, `@libs/pluginError`, (`@libs/defaultCover` no longer used since 2.1.0) |
| HTML parsing | `cheerio` (`load`) |
| Build env (external) | `LNReader/lnreader-plugins` **pinned** to `a01cc12…` (upstream master of 2026-12-10), Node 22, `npm ci`, `tsc` (`tsconfig.production.json`) |
| Repo scripts | Node ESM `.mjs` (`rewrite-manifest.mjs`, `smoke-test*.mjs`) |
| CI | GitHub Actions, `ubuntu-latest`, `actions/checkout@v4`, `actions/setup-node@v4` |
| Hosting | GitHub raw content (`.dist/` committed on `main`) |
| Repo-local runtime deps | **None** (no `package.json`; cheerio is taken from the upstream checkout during CI) |
| Vendored code | `pako` (inflate only, minified) embedded in `plugins/english/libgenEpub.ts`: the plugin host has no zlib, and EPUB entries are deflate-compressed |

## 3. Folder / file tree

| Path | Purpose |
|---|---|
| `plugins/english/*.ts` | The 7 plugin sources (file name = plugin id). `fenrealmblabla.ts` and `ranobeapp.ts` were removed in 2.0.0 |
| ~~`plugins/english/no.txt`~~ | Removed in 2.1.0 (empty placeholder) |
| `public/static/src/en/<id>/icon.png` | Plugin icon sources (96x96); copied into `.dist` by CI |
| ~~`public/static/src/en/*/{j,icn,f,G}.txt`~~ | Removed in 2.0.0 / 2.1.0 (empty placeholders) |
| `scripts/rewrite-manifest.mjs` | Publishes only this repo's plugins into `.dist/` and writes `plugins.json` / `plugins.min.json` |
| `scripts/smoke-test.mjs` | Stub-fetch test of compiled `novelpiaglobal.js` and `cmellesecondson.js` |
| ~~`scripts/smoke-test-fenrealmblabla.mjs`~~ | **Removed in 2.0.0** with the Fenrir plugin |
| `scripts/smoke-test-books.mjs` | Real-page fixture test of gutenberg / openchapter / standardebooks bundles (run by CI since 2.1.0) |
| `scripts/smoke-test-libgen.mjs` | Stub-fetch test of compiled `libgenEpub.js` with an EPUB built in memory and served with HTTP Range semantics; imported at the end of `smoke-test-books.mjs` so CI runs it without a workflow change (added 2.2.0) |
| `scripts/fixtures/*.html` | Saved real pages used by the books smoke test |
| ~~`scripts/G.txt`~~ | Removed in 2.1.0 |
| `.github/workflows/build.yml` | "Build plugins": build, publish, smoke tests, bot commit of `.dist` |
| `.github/workflows/live-check.yml` | Manual: upstream live-site check of this repo's plugins (added 2.1.0) |
| `.github/workflows/release.yml` | Tags + GitHub Release for the project version in `docs/projectfullreport.md` (added 2.1.0) |
| ~~`.github/f.txt`, `.github/workflows/Gggfbuild.txt`~~ | Removed in 2.1.0 |
| `.dist/plugins.json`, `.dist/plugins.min.json` | **Generated** manifest (committed by bot) |
| `.dist/plugins/english/*.js` | **Generated** compiled plugins |
| `.dist/static/src/en/<id>/icon.png` | **Generated** icon copies |
| `docs/projectfullreport.md` | Project memory: history, versions, feature status |
| `docs/projectsystemdescription.md` | This file |
| `whole structure and format/structure.md` | Reference on how LNReader plugins are written (learned from upstream) |

Never hand-edit `.dist/`; it is deleted and regenerated on every build.

## 4. Components

| ID | Component | Responsibility | Inputs → Outputs | Depends on | Features |
|---|---|---|---|---|---|
| C-001 | `cmellesecondson.ts` | Single-novel WordPress blog source ("How to Survive as the Second Son of a Mage Family") | blog HTML → NovelItem / SourceNovel / chapter HTML | C-009, `cheerio` | F-001 |
| C-002 | ~~`fenrealmblabla.ts`~~ **(REMOVED in 2.0.0)** | Fenrir Realm JSON-API source incl. read-token + AES-GCM chapter decryption, decoy/honeypot cleaning, TipTap → HTML | `fenrirealm.com/api/new/v2/*` JSON → novels/chapters/HTML | C-009, `@libs/storage`, `@libs/defaultCover` | F-002, F-003 (removed) |
| C-003 | `gutenberg.ts` | Project Gutenberg catalogue + book metadata; splits the single HTML edition into chapters at `<h2>`/`<h3>` (and `div.chapter`/`h5` layouts) | gutenberg.org HTML/RDF → novels, chapters | C-009, `@libs/pluginError` | F-004 |
| C-004 | `novelpiaglobal.ts` | Novelpia Global listings (ranking, all, originals, edited, completed), tag include/exclude, episodes + viewer tickets (the viewer page's anonymous `USERKEY` cookie is forwarded to the content API), optional login cookies | site HTML + `api-global.novelpia.com` JSON → novels/chapters | C-009, `@libs/storage` | F-005 |
| C-005 | `openchapter.ts` | OpenChapter lists/categories; chapters built from the matching Project Gutenberg HTML edition (fallback: reader page) | openchapter.io HTML + gutenberg.org HTML → novels/chapters | C-009, `@libs/pluginError` (shares the Gutenberg-edition parsing approach with C-003; no code import) | F-006 |
| C-006 | ~~`ranobeapp.ts`~~ **(REMOVED in 2.0.0)** | Ranobe (staging) library; needs user Cookie; reads a volume by downloading its EPUB and extracting text (optional illustrations) | site HTML + EPUB → novels/volume-chapters | C-009, `@libs/storage`, `@libs/defaultCover` | F-007 (removed) |
| C-007 | `standardebooks.ts` | Standard Ebooks catalogue (sort + subject filters); chapters from text TOC or single-page edition; endnote tidy | standardebooks.org HTML → novels/chapters | C-009, `@libs/pluginError` | F-008 |
| C-008 | `toastytranslations.ts` | Toasty Translations (WordPress.com): catalogue parse, per-novel TOC, optional unlinked-post feed | site HTML → novels/chapters | C-009, `@libs/storage` | F-009 |
| C-009 | Icons (`public/static/src/en/*`) | Plugin artwork | PNG → `.dist/static/...` | C-011 | F-001…F-009, F-016 |
| C-010 | `.github/workflows/build.yml` | Orchestrates build, publish, smoke tests (Novelpia/CMelle + ebooks), bot commit; one run at a time (`concurrency` group `build`), 10-min timeout | push to `main` (ignores `.dist/**`, `docs/**`, `whole structure and format/**`) / manual → `.dist` commit | C-011, C-012, C-013, C-016 | F-010 |
| C-011 | `scripts/rewrite-manifest.mjs` | Filters upstream manifest to this repo's ids, copies built JS + icons, rewrites `url`/`iconUrl` (`?v=<version>`) | `BASE_MANIFEST`, `BASE_DIST`, `GITHUB_REPOSITORY`, `PUBLISH_REF` → `.dist/` | C-016 | F-010, F-011 |
| C-012 | `scripts/smoke-test.mjs` (+ `smoke-test-fenrealmblabla.mjs`, removed in 2.0.0) | Runs compiled Novelpia and CMelle bundles with stubbed `fetch` to catch ES5-compile bugs, incl. the Novelpia anonymous-`USERKEY` chapter regression | `.dist/plugins/english/{novelpiaglobal,cmellesecondson}.js` → pass/fail | C-004, C-001 | F-012 |
| C-013 | `scripts/smoke-test-books.mjs` + `scripts/fixtures/` | Real-page tests for the three ebook plugins | fixtures + bundles → pass/fail | C-003, C-005, C-007 | F-012 |
| C-014 | `.dist/` (generated) | Published artifact set consumed by the app | — | C-010 | F-010 |
| C-015 | `docs/` + `whole structure and format/` | Project memory and upstream-format reference | — | — | F-013 |
| C-016 | Upstream build env (external) | `npm ci`, `build:compile`, `build:manifest`, supplies `@libs/*` and `cheerio` | upstream `master` | GitHub | F-010 |
| C-017 | `.github/workflows/live-check.yml` | Manual live-site check (15-min timeout; upstream `live-check-plugin.js`): popularNovels, search, parseNovel, parseChapter per plugin; result in run summary and as job annotations (readable via the API) | input `plugins` (ids, empty = all) → PASS/FAIL/INCONCLUSIVE | C-016 | F-015 |
| C-019 | `libgenEpub.ts` | LibGen (`libgen.li`) search parser (EPUB rows only) + remote EPUB reader: finds the ZIP directory with `Range` requests, inflates single entries (vendored pako), reads title/author/summary from the OPF and chapter titles from nav/NCX, returns chapter XHTML cleaned to HTML. `popularNovels` is empty | search HTML → novels; `file.php?id=` ranged bytes → novel details / chapters / chapter HTML | C-009, `@libs/fetch` (needs `Response.arrayBuffer()`), `cheerio` | F-016 |
| C-020 | `scripts/smoke-test-libgen.mjs` | Builds a small EPUB in memory (stored + deflated entries, nav titles, non-linear nav item, UTF-8) and runs the compiled libgenEpub bundle against a Range-capable fetch stub, plus a no-Range mirror error case | `.dist/plugins/english/libgenEpub.js` → pass/fail | C-019, C-013 (imported from it) | F-012, F-016 |
| C-018 | `.github/workflows/release.yml` | Creates tag `vX.Y.Z` + GitHub Release (5-min timeout; notes from report changelog, attaches `.dist/plugins*.json`) when the project version is new | `docs/projectfullreport.md` version → release | C-010, C-014 | F-014 |

## 5. Data flow — how the system works

**Build/publish (on push to `main` unless only `.dist/**` changed; skipped for `github-actions[bot]` actor):**

1. Checkout this repo; checkout `LNReader/lnreader-plugins` at the pinned SHA into `base/`; Node 22; `npm ci` in `base/`.
2. Inject: copy `plugins/english/*.ts` → `base/plugins/english/`, `public/static/src/en/.` → `base/public/static/src/en/`.
3. `npm run build:compile` (→ `base/.js/plugins/english/*.js`) and `npm run build:manifest` (→ `base/.dist/plugins.json`, includes all upstream plugins).
4. `node scripts/rewrite-manifest.mjs`: delete `./.dist`; for each `plugins/english/<id>.ts` copy built `<id>.js` and `icon.png`; emit `plugins.json` + `plugins.min.json` with raw.githubusercontent URLs.
5. `node scripts/smoke-test.mjs` (Novelpia + CMelle) and `node scripts/smoke-test-books.mjs` (Gutenberg, OpenChapter, Standard Ebooks; it ends by importing `smoke-test-libgen.mjs` for libgenEpub); cheerio taken from `BASE_DIR`. (The Fenrir step was removed in 2.0.0.)
6. Bot commits `.dist` as `build: plugins` and pushes to `main`.

**Release (after a successful "Build plugins" run, or manually):** `release.yml` reads `**Version:**` from `docs/projectfullreport.md`; if tag `v<version>` does not exist it creates the release at current `main` (so it includes the bot's `.dist` commit) with the matching changelog section as notes. Docs-only version bumps do not trigger a build, so start `release.yml` manually in that case.

**Live check (manual):** `live-check.yml` repeats the inject step and runs upstream `scripts/live-check-plugin.js` on the chosen plugins against the real sites; INCONCLUSIVE means blocked/unreachable, not a plugin bug (e.g. openchapter: Cloudflare drops Node's request while a normal client gets through). The report is also published as job annotations because the sandbox that maintains these docs cannot download run logs.

**Runtime (in the LNReader app):** manifest → user installs plugin → app downloads `url` JS, evaluates it, shows `iconUrl`. Calls per screen: `popularNovels` (browse/filters) → `parseNovel` (details + chapter list) → `parseChapter` (HTML to render); `searchNovels` for search. Plugin settings live in the app's per-plugin `storage`.

**Per-plugin patterns:**
- HTML scrapers (C-001, C-003, C-005, C-007, C-008, C-004 listings): `fetchApi` → `cheerio` → map to Plugin types.
- JSON-API sources (C-004 chapters; C-002 before removal): `fetchApi(...).json()` with retry/rate-limit handling.
- Book sources (C-003, C-005, C-007): one HTML edition per book split into chapters; chapter path encodes the section index so `parseNovel` and `parseChapter` stay in sync.
- Remote-EPUB reader (C-019): `resolveDownload` first opens `ads.php?md5=…` and takes its `get.php?md5=…&key=…` link (`file.php` is only a details page, KI-017). `RemoteZipReader` then probes `Range: bytes=0-0`, reads the ZIP end-of-central-directory and central directory by range, then fetches and inflates only the requested entry (chapter paths carry the entry name). ZIP64 and encrypted entries are rejected. A server that ignores Range (or hides `Content-Range`) triggers one full download kept in memory (≤80 MB, ≤2 books cached). HTML interstitials, a missing GET link or non-EPUB data give errors quoting HTTP status, content type and the first characters.
- Auth-dependent (C-004 optional tokens; C-006 cookie before removal): values read from `storage` at call time.

## 6. Data models, APIs, configuration

**Plugin contract** (upstream `Plugin.PluginBase`): `id, name, icon, site, version, filters?, pluginSettings?, imageRequestInit?, popularNovels, parseNovel, parseChapter, searchNovels, resolveUrl?` — full detail in `whole structure and format/structure.md`.

**Published manifest entry:** `{ id, name, site, lang:"English", version, url, iconUrl }`.

**Path formats (per plugin):**

| Plugin | Novel path | Chapter path |
|---|---|---|
| cmellesecondson | `/how-to-survive-as-the-second-son-of-a-mage-family-7/` (fixed single novel) | site-relative post path (via `toPath`) |
| ~~fenrealmblabla~~ (removed 2.0.0) | `series/<slug>` | `<slug>[/<volume>]/<chapter-slug>~~<id>` (legacy bare-number paths repaired in `resolveUrl`) |
| gutenberg | `<bookId>` (→ `/ebooks/<id>`) | `<bookId>/<headingIndex>` (single "Full text" chapter: `<bookId>/0` or `<bookId>/txt`) |
| libgenEpub | `libgenepub/n/` + URL-encoded JSON `{editionId,fileId,md5,title,author,publisher,year,editionUrl,cover}` | `libgenepub/c/` + URL-encoded JSON `{fileId,md5,editionUrl,entryName,chapterNumber}` |
| novelpiaglobal | `/novel/<id>` | `/viewer/<episodeNo>` (parsed by `novelIdFromPath` / `episodeIdFromPath`) |
| openchapter | `/<code>/<slug>` | `reader/<code>#pg<gutenbergId>:<headingIndex\|txt>` (fallback `reader/<code>[?q]`) |
| ~~ranobeapp~~ (removed 2.0.0) | `/novel/<id>` | `/reader/<volumeId>` (one chapter per volume, EPUB-backed) |
| standardebooks | `ebooks/<author>/<title>[/<translator>]` | `ebooks/<book>/text/<file>` |
| toastytranslations | `/<novel-slug>/` | dated post path `/YYYY/MM/DD/<slug>/` |

**Plugin settings / filters:**

| Plugin | Settings (`pluginSettings`) | Filters |
|---|---|---|
| ~~fenrealmblabla~~ (removed 2.0.0) | `hideLocked` (Switch) | status, sort, genres (CheckboxGroup) |
| gutenberg | — | sort, language (Pickers) |
| libgenEpub | — | — |
| novelpiaglobal | `loginAt`, `userKey`, `tKey` (Text, optional) | browse (Picker), tags (ExcludableCheckboxGroup) |
| openchapter | — | category (Picker) |
| ~~ranobeapp~~ (removed 2.0.0) | `cookie` (required), `epubUrl`, `includeImages` (Switch) | genre, tag, status (TextInput) |
| standardebooks | — | sort (Picker), subjects (CheckboxGroup) |
| toastytranslations | `includeUnlinked` (Switch) | — |
| cmellesecondson | — | — |

**CI configuration:** workflow env `BASE_MANIFEST`, `BASE_DIST`, `GITHUB_REPOSITORY`, `PUBLISH_REF=main`, `BASE_DIR`; permissions `contents: write`; triggers `workflow_dispatch` and `push` to `main` (paths-ignore `.dist/**`, `docs/**`, `whole structure and format/**`); job guard `github.actor != 'github-actions[bot]'`.

## 7. Design decisions and reasoning

| # | Decision | Reason |
|---|---|---|
| D-1 | Borrow upstream build env in CI instead of vendoring it | Repo stays tiny; compiles against a pinned upstream snapshot (see D-11) |
| D-2 | Publish only ids found in `plugins/english/*.ts` | Upstream manifest contains hundreds of plugins; this repo must expose only its own |
| D-3 | File name = plugin id | `rewrite-manifest.mjs` derives ids from file names |
| D-4 | Commit generated `.dist/` to `main` | App reads straight from raw.githubusercontent.com; no Pages/Releases needed |
| D-5 | Bot-commit loop guard (actor check + `paths-ignore: .dist/**`) | Prevents the build from re-triggering itself |
| D-6 | Smoke-test the **compiled** bundle | ES5 emit without `downlevelIteration` makes `[...Set]` silently `[]`; source-level tests miss it |
| D-7 | No Set/Map/iterator spread; self-contained UTF-8/base64/AES/SHA helpers in plugins (the AES/SHA helpers lived in the now-removed `fenrealmblabla.ts`) | Android plugin host is not a browser; may lack `TextEncoder`/`atob` |
| D-8 | `?v=<version>` on `iconUrl` | Forces the app to refetch icons when a plugin version changes (added 2026-12-11) |
| D-9 | Ebook plugins read online HTML, not EPUB (commit `49e2fb1`, 2026-12-09: openchapter 2.0.0, standardebooks 2.0.0, gutenberg fix) | Simpler, faster, no EPUB unzip on device. (Ranobe is the exception: its text is only in an EPUB) |
| D-10 | Docs in `/docs` as two linked Markdown files with F-/C- IDs | Memory across chat sessions; features ↔ components cross-reference |
| D-11 | Pin the upstream checkout to a commit SHA (`a01cc12…`) in `build.yml` and `live-check.yml` | Reproducible builds; upstream changes cannot break CI unannounced. Update the SHA deliberately and re-run |
| D-12 | Release is driven by the version in the docs, idempotent by tag | One source of truth for the version; every successful build is a safe no-op unless the version is new |
| D-13 | Live check is manual, not part of the build | Third-party sites fail or block runners at random; INCONCLUSIVE results must not block publishing |
| D-14 | Omit `cover` when a site has none (no `defaultCover`) | Upstream removed the helper; the app shows its own placeholder |
| D-15 | Novelpia chapter requests forward the `USERKEY` cookie issued by the viewer page (user's own `userKey` setting wins) | The chapter ticket is bound to that cookie; without it the content API answers HTTP 400 (found via live check, 2.2.2). Runtimes without a shared cookie jar (Node, some app builds) need it sent explicitly |
| D-16 | `timeout-minutes` on every workflow job; `build.yml` runs serialized (`concurrency: build`, `cancel-in-progress: false`) | A hung step must not burn the 360-min default; the build ends with a bot push to `main`, so overlapping runs could race and cancelling mid-commit is unsafe. Timeouts set ~10× the measured median (build 10, live-check 15, release 5 min) |
| D-17 | libgenEpub reads the EPUB itself (HTTP Range + vendored pako) instead of a site HTML view | LibGen only offers files; this is the exception to D-9. Range requests avoid downloading whole books on a phone. Cost: depends on host `arrayBuffer()` and mirror Range support (KI-014) |
| D-18 | `smoke-test-libgen.mjs` is chained from `smoke-test-books.mjs` instead of a new `build.yml` step | Keeps `.github/workflows` untouched (project rule: run CI Optimizer before editing workflows; not available in this session). Move to its own step when workflows are next reviewed |
| D-19 | libgenEpub paths use `libgenepub/n/…` and `libgenepub/c/…` and the decoder searches for the prefix anywhere (also in URL-decoded form) | The app (Tsundoku, QuickJS runtime) returned a stored `libgenepub:` path altered, giving `Invalid source item path` (KI-016); scheme-like prefixes are risky and the exact alteration is unknown, so decoding is tolerant and the error shows the received path |
| D-21 | libgenEpub asks for `covers=on&showch=on` and parses result rows by content, not column index | Covers are only in the results when LibGen's form options are on (seen on the owner's saved form page). `showch` adds markup that was not seen, so the parser relies on links, the `epub` cell and `md5=` instead of positions. Seen on the real covers-on page: an extra cover cell at column 0 (10 cells vs 9), so author/publisher/year are located relative to the title cell (the first cell with a text edition link) |
| D-22 | `libgen.xyz` / `libgen.pw` mirror pages are not used for downloading | They are JavaScript-rendered (Nuxt) pages: the saved copies contain no download link, and the plugin host cannot run page scripts. Only `libgen.li` static HTML (`ads.php` → `get.php`) is used |
| D-20 | libgenEpub downloads through `ads.php` → `get.php` and falls back to a full download | Found from saved MHTML pages: the edition page's download link is `ads.php?md5=`, while `file.php?id=` is a details page. Range support on the final host is unverified, and EPUBs are small, so a full download is an acceptable fallback. Errors are written to be read from a phone screenshot (the app shows the plugin's message, as seen in KI-016/KI-017) |

## 8. Version this file reflects

System description **v2.2.0** — plugin set: cmellesecondson 1.2.3, gutenberg 1.3.1, libgenEpub 0.3.5, novelpiaglobal 2.2.2, openchapter 2.2.1, standardebooks 2.1.1, toastytranslations 1.2.1. (v1.0.0 baseline also had fenrealmblabla 1.1.3 and ranobeapp 1.2.0.)
