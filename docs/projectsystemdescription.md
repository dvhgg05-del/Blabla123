# Project System Description — Blabla123

**Version:** 2.0.0
**Last updated:** 2026-12-13
**Reflects repo state:** `main` after the v2.0.0 removal commit (v1.0.0 baseline was `main` @ `c0fb196`)
**Companion file:** `docs/projectfullreport.md` (v2.0.0)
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
| Plugin API | `Plugin.PluginBase` from upstream `@/types/plugin`; helpers `@libs/fetch`, `@libs/filterInputs`, `@libs/novelStatus`, `@libs/storage`, `@libs/pluginError`, `@libs/defaultCover` (deprecated, see report KI-002) |
| HTML parsing | `cheerio` (`load`) |
| Build env (external) | `LNReader/lnreader-plugins@master`, Node 22, `npm ci`, `tsc` (`tsconfig.production.json`) |
| Repo scripts | Node ESM `.mjs` (`rewrite-manifest.mjs`, `smoke-test*.mjs`) |
| CI | GitHub Actions, `ubuntu-latest`, `actions/checkout@v4`, `actions/setup-node@v4` |
| Hosting | GitHub raw content (`.dist/` committed on `main`) |
| Repo-local runtime deps | **None** (no `package.json`; cheerio is taken from the upstream checkout during CI) |

## 3. Folder / file tree

| Path | Purpose |
|---|---|
| `plugins/english/*.ts` | The 6 plugin sources (file name = plugin id). `fenrealmblabla.ts` and `ranobeapp.ts` were removed in 2.0.0 |
| `plugins/english/no.txt` | Empty placeholder (upload artifact) |
| `public/static/src/en/<id>/icon.png` | Plugin icon sources (96x96); copied into `.dist` by CI |
| `public/static/src/en/*/{j,icn,f}.txt` | Empty placeholders (upload artifacts); `ranobeapp/G.txt` removed in 2.0.0 |
| `scripts/rewrite-manifest.mjs` | Publishes only this repo's plugins into `.dist/` and writes `plugins.json` / `plugins.min.json` |
| `scripts/smoke-test.mjs` | Stub-fetch test of compiled `novelpiaglobal.js` |
| ~~`scripts/smoke-test-fenrealmblabla.mjs`~~ | **Removed in 2.0.0** with the Fenrir plugin |
| `scripts/smoke-test-books.mjs` | Real-page fixture test of gutenberg / openchapter / standardebooks bundles (**not run by CI**) |
| `scripts/fixtures/*.html` | Saved real pages used by the books smoke test |
| `scripts/G.txt` | Empty placeholder |
| `.github/workflows/build.yml` | The single CI workflow ("Build plugins") |
| `.github/f.txt`, `.github/workflows/Gggfbuild.txt` | Empty placeholders |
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
| C-001 | `cmellesecondson.ts` | Single-novel WordPress blog source ("How to Survive as the Second Son of a Mage Family") | blog HTML → NovelItem / SourceNovel / chapter HTML | C-009, `cheerio`, `@libs/defaultCover` | F-001 |
| C-002 | ~~`fenrealmblabla.ts`~~ **(REMOVED in 2.0.0)** | Fenrir Realm JSON-API source incl. read-token + AES-GCM chapter decryption, decoy/honeypot cleaning, TipTap → HTML | `fenrirealm.com/api/new/v2/*` JSON → novels/chapters/HTML | C-009, `@libs/storage`, `@libs/defaultCover` | F-002, F-003 (removed) |
| C-003 | `gutenberg.ts` | Project Gutenberg catalogue + book metadata; splits the single HTML edition into chapters at `<h2>`/`<h3>` (and `div.chapter`/`h5` layouts) | gutenberg.org HTML/RDF → novels, chapters | C-009, `@libs/pluginError` | F-004 |
| C-004 | `novelpiaglobal.ts` | Novelpia Global listings (ranking, all, originals, edited, completed), tag include/exclude, episodes + viewer tickets, optional login cookies | site HTML + `api-global.novelpia.com` JSON → novels/chapters | C-009, `@libs/storage`, `@libs/defaultCover` | F-005 |
| C-005 | `openchapter.ts` | OpenChapter lists/categories; chapters built from the matching Project Gutenberg HTML edition (fallback: reader page) | openchapter.io HTML + gutenberg.org HTML → novels/chapters | C-009, `@libs/pluginError` (shares the Gutenberg-edition parsing approach with C-003; no code import) | F-006 |
| C-006 | ~~`ranobeapp.ts`~~ **(REMOVED in 2.0.0)** | Ranobe (staging) library; needs user Cookie; reads a volume by downloading its EPUB and extracting text (optional illustrations) | site HTML + EPUB → novels/volume-chapters | C-009, `@libs/storage`, `@libs/defaultCover` | F-007 (removed) |
| C-007 | `standardebooks.ts` | Standard Ebooks catalogue (sort + subject filters); chapters from text TOC or single-page edition; endnote tidy | standardebooks.org HTML → novels/chapters | C-009, `@libs/pluginError` | F-008 |
| C-008 | `toastytranslations.ts` | Toasty Translations (WordPress.com): catalogue parse, per-novel TOC, optional unlinked-post feed | site HTML → novels/chapters | C-009, `@libs/storage`, `@libs/defaultCover` | F-009 |
| C-009 | Icons (`public/static/src/en/*`) | Plugin artwork | PNG → `.dist/static/...` | C-011 | F-001…F-009 |
| C-010 | `.github/workflows/build.yml` | Orchestrates build, publish, smoke tests, bot commit | push to `main` (ignores `.dist/**`) / manual → `.dist` commit | C-011, C-012, C-013, C-016 | F-010 |
| C-011 | `scripts/rewrite-manifest.mjs` | Filters upstream manifest to this repo's ids, copies built JS + icons, rewrites `url`/`iconUrl` (`?v=<version>`) | `BASE_MANIFEST`, `BASE_DIST`, `GITHUB_REPOSITORY`, `PUBLISH_REF` → `.dist/` | C-016 | F-010, F-011 |
| C-012 | `scripts/smoke-test.mjs` (+ `smoke-test-fenrealmblabla.mjs`, removed in 2.0.0) | Runs compiled Novelpia bundle with stubbed `fetch` to catch ES5-compile bugs | `.dist/plugins/english/novelpiaglobal.js` → pass/fail | C-004 | F-012 |
| C-013 | `scripts/smoke-test-books.mjs` + `scripts/fixtures/` | Real-page tests for the three ebook plugins | fixtures + bundles → pass/fail | C-003, C-005, C-007 | F-012 |
| C-014 | `.dist/` (generated) | Published artifact set consumed by the app | — | C-010 | F-010 |
| C-015 | `docs/` + `whole structure and format/` | Project memory and upstream-format reference | — | — | F-013 |
| C-016 | Upstream build env (external) | `npm ci`, `build:compile`, `build:manifest`, supplies `@libs/*` and `cheerio` | upstream `master` | GitHub | F-010 |

## 5. Data flow — how the system works

**Build/publish (on push to `main` unless only `.dist/**` changed; skipped for `github-actions[bot]` actor):**

1. Checkout this repo; checkout `LNReader/lnreader-plugins@master` into `base/`; Node 22; `npm ci` in `base/`.
2. Inject: copy `plugins/english/*.ts` → `base/plugins/english/`, `public/static/src/en/.` → `base/public/static/src/en/`.
3. `npm run build:compile` (→ `base/.js/plugins/english/*.js`) and `npm run build:manifest` (→ `base/.dist/plugins.json`, includes all upstream plugins).
4. `node scripts/rewrite-manifest.mjs`: delete `./.dist`; for each `plugins/english/<id>.ts` copy built `<id>.js` and `icon.png`; emit `plugins.json` + `plugins.min.json` with raw.githubusercontent URLs.
5. `node scripts/smoke-test.mjs` (Novelpia; cheerio taken from `BASE_DIR`). The Fenrir smoke-test step was removed in 2.0.0.
6. Bot commits `.dist` as `build: plugins` and pushes to `main`.

**Runtime (in the LNReader app):** manifest → user installs plugin → app downloads `url` JS, evaluates it, shows `iconUrl`. Calls per screen: `popularNovels` (browse/filters) → `parseNovel` (details + chapter list) → `parseChapter` (HTML to render); `searchNovels` for search. Plugin settings live in the app's per-plugin `storage`.

**Per-plugin patterns:**
- HTML scrapers (C-001, C-003, C-005, C-007, C-008, C-004 listings): `fetchApi` → `cheerio` → map to Plugin types.
- JSON-API sources (C-004 chapters; C-002 before removal): `fetchApi(...).json()` with retry/rate-limit handling.
- Book sources (C-003, C-005, C-007): one HTML edition per book split into chapters; chapter path encodes the section index so `parseNovel` and `parseChapter` stay in sync.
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
| novelpiaglobal | `loginAt`, `userKey`, `tKey` (Text, optional) | browse (Picker), tags (ExcludableCheckboxGroup) |
| openchapter | — | category (Picker) |
| ~~ranobeapp~~ (removed 2.0.0) | `cookie` (required), `epubUrl`, `includeImages` (Switch) | genre, tag, status (TextInput) |
| standardebooks | — | sort (Picker), subjects (CheckboxGroup) |
| toastytranslations | `includeUnlinked` (Switch) | — |
| cmellesecondson | — | — |

**CI configuration:** workflow env `BASE_MANIFEST`, `BASE_DIST`, `GITHUB_REPOSITORY`, `PUBLISH_REF=main`, `BASE_DIR`; permissions `contents: write`; triggers `workflow_dispatch` and `push` to `main` (paths-ignore `.dist/**`); job guard `github.actor != 'github-actions[bot]'`.

## 7. Design decisions and reasoning

| # | Decision | Reason |
|---|---|---|
| D-1 | Borrow upstream build env in CI instead of vendoring it | Repo stays tiny; always compiles against current `@libs/*` API |
| D-2 | Publish only ids found in `plugins/english/*.ts` | Upstream manifest contains hundreds of plugins; this repo must expose only its own |
| D-3 | File name = plugin id | `rewrite-manifest.mjs` derives ids from file names |
| D-4 | Commit generated `.dist/` to `main` | App reads straight from raw.githubusercontent.com; no Pages/Releases needed |
| D-5 | Bot-commit loop guard (actor check + `paths-ignore: .dist/**`) | Prevents the build from re-triggering itself |
| D-6 | Smoke-test the **compiled** bundle | ES5 emit without `downlevelIteration` makes `[...Set]` silently `[]`; source-level tests miss it |
| D-7 | No Set/Map/iterator spread; self-contained UTF-8/base64/AES/SHA helpers in plugins (the AES/SHA helpers lived in the now-removed `fenrealmblabla.ts`) | Android plugin host is not a browser; may lack `TextEncoder`/`atob` |
| D-8 | `?v=<version>` on `iconUrl` | Forces the app to refetch icons when a plugin version changes (added 2026-12-11) |
| D-9 | Ebook plugins read online HTML, not EPUB (commit `49e2fb1`, 2026-12-09: openchapter 2.0.0, standardebooks 2.0.0, gutenberg fix) | Simpler, faster, no EPUB unzip on device. (Ranobe is the exception: its text is only in an EPUB) |
| D-10 | Docs in `/docs` as two linked Markdown files with F-/C- IDs | Memory across chat sessions; features ↔ components cross-reference |

## 8. Version this file reflects

System description **v2.0.0** — plugin set: cmellesecondson 1.2.2, gutenberg 1.3.1, novelpiaglobal 1.7.0, openchapter 2.2.1, standardebooks 2.1.1, toastytranslations 1.2.0. (v1.0.0 baseline also had fenrealmblabla 1.1.3 and ranobeapp 1.2.0.)
