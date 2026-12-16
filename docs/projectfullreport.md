# Project Full Report — Blabla123

**Version:** 2.2.4
**Last updated:** 2026-12-16
**Reflects repo state:** `main` after v2.2.4 (release `v2.1.0` = `3fc27d9`; v2.0.0 = `ef06ff6`; v1.0.0 baseline = `c0fb196`)
**Companion file:** `docs/projectsystemdescription.md` (v2.2.1)

---

## 1. Overview

| Item | Value |
|---|---|
| Name | Blabla123 |
| Repo | https://github.com/dvhgg05-del/Blabla123 (public, default branch `main`) |
| Purpose | Personal **LNReader plugin repository**: English novel/ebook scrapers, built by GitHub Actions with the upstream LNReader build env and published to `.dist/` for the app |
| Manifest URL | `https://raw.githubusercontent.com/dvhgg05-del/Blabla123/main/.dist/plugins.min.json` |
| Current project version | **2.2.4** |
| Plugins published | 7 (see §3); 2 removed in 2.0.0 |
| First commit | 2026-10-03 |
| Last commit | 2026-12-16 |

**Versioning policy**
- *Project version* (this file): MAJOR = breaking change (manifest URL/layout change, plugin id rename/removal); MINOR = new plugin or new feature set; PATCH = fixes / doc-only batches.
- *Plugin version* (`version` field in each `.ts`): bumped on **every** change to that plugin (patch = selector/compat fix, minor = feature/filter/setting, major = breaking site/path rewrite). Tracked per feature in §3.
- Bump the project version only when a meaningful batch is finished; log small edits under the current version.

**Status legend (§3):** Working = compiles, published in manifest, CI green at that version. Live-site behaviour is **not** re-verified unless the notes say so. Partial / Broken / Removed as named.

## 2. Version index

| Version | Date | Summary |
|---|---|---|
| 2.2.4 | 2026-12-16 | Patch: libgenEpub 0.3.5 — fixes shifted columns (author/publisher/year) when covers are on: LibGen adds a cover cell at column 0; verified on the owner's real covers-on and covers-off result pages |
| 2.2.3 | 2026-12-16 | Patch: libgenEpub 0.3.4 — search asks LibGen for covers (`covers=on&showch=on`), covers shown in the list and on the book page, row parsing no longer depends on column positions |
| 2.2.2 | 2026-12-16 | Patch: libgenEpub 0.3.3 — real download flow (`ads.php` → `get.php`; `file.php` was only a details page, KI-017), whole-file fallback when Range is unusable, detailed error messages |
| 2.2.1 | 2026-12-16 | Patch: libgenEpub 0.3.2 — fixes `Invalid source item path` when opening a book in the app (KI-016); new path prefixes + tolerant decoder; `editionUrl` slash fix |
| 2.2.0 | 2026-12-16 | Minor: new plugin `libgenEpub` 0.3.0 (F-016) imported from the owner's upload `libgen_epub_.zip` (v0.2.0, which did not parse) and fixed (KI-013); new smoke test `smoke-test-libgen.mjs`; published set now 7 plugins |
| 2.1.2 | 2026-12-16 | Patch (CI only, no plugin changes): `timeout-minutes` on all 3 workflows (build 10, live-check 15, release 5), `concurrency` group `build` on `build.yml`; found by CI Optimizer review (KI-012) |
| 2.1.1 | 2026-12-13 | Patch: first live-site check run; found and fixed Novelpia chapter reading (HTTP 400, missing anonymous `USERKEY` cookie) → novelpiaglobal 2.2.2 + regression test; live-check workflow now reports via annotations; temporary diagnostics workflow added and removed |
| 2.1.0 | 2026-12-13 | Fix batch: known issues KI-001…KI-008 addressed. `defaultCover` removed from 3 plugins (cmellesecondson 1.2.3, novelpiaglobal 2.2.1, toastytranslations 1.2.1); CI pins upstream, ignores doc-only pushes, runs the ebook smoke test; new `live-check.yml` and `release.yml` workflows; placeholder files and stale branch deleted. Published set: cmellesecondson 1.2.3, gutenberg 1.3.1, novelpiaglobal 2.2.1, openchapter 2.2.1, standardebooks 2.1.1, toastytranslations 1.2.1 |
| 2.0.0 | 2026-12-13 | **Removed** `fenrealmblabla` and `ranobeapp` plugins (sources, icons, Fenrir smoke test, CI step). Published set: cmellesecondson 1.2.2, gutenberg 1.3.1, novelpiaglobal 1.7.0, openchapter 2.2.1, standardebooks 2.1.1, toastytranslations 1.2.0 |
| 1.0.0 | 2026-12-13 | Documentation baseline: created `docs/projectfullreport.md`, `docs/projectsystemdescription.md`, `whole structure and format/structure.md`. Repo state: 8 plugins (cmellesecondson 1.2.2, fenrealmblabla 1.1.3, gutenberg 1.3.1, novelpiaglobal 1.7.0, openchapter 2.2.1, ranobeapp 1.2.0, standardebooks 2.1.1, toastytranslations 1.2.0) |

History before 1.0.0 is not versioned at project level; it is reconstructed per plugin in §4 ("Pre-baseline history").

## 3. Feature registry

| ID | Name | Status | Introduced in | Last verified in | Removed in | Components | Notes |
|---|---|---|---|---|---|---|---|
| F-001 | Plugin: CMelle – Second Son of a Mage Family (`cmellesecondson`) | Working | plugin 1.1.0 (2026-10-05) | v2.1.1 (live check 2026-12-13: 4/4 PASS; smoke test) | — | C-001, C-009 | Single-novel WordPress blog source; current plugin v1.2.3 (2.1.0: `defaultCover` removed, cover left unset when none); covered by `smoke-test.mjs` |
| F-002 | Plugin: Fenrir Realm (Blabla) (`fenrealmblabla`) — browse, search, novel + chapter list, filters (status/sort/genres), `hideLocked` setting | **Removed** | plugin 1.0.0 (2026-10-25) | v1.0.0 (build + smoke test) | 2.0.0 | C-002, C-009 | Last working plugin v1.1.3. Restore: see R-003 |
| F-003 | Fenrir encrypted-chapter reading (read-token → `fr_read` cookie → AES-GCM decrypt, TipTap→HTML, decoy/honeypot cleanup) | **Removed** | plugin 1.1.x (first in git: 1.1.1, 2026-10-25) | v1.0.0 (smoke test) | 2.0.0 | C-002, C-012 | Self-contained AES/SHA/UTF-8/base64 helpers (no TextEncoder/atob). Site may change crypto at any time |
| F-004 | Plugin: Project Gutenberg (`gutenberg`) — catalogue, sort/language filters, metadata + summary, chapters split from HTML edition | Working | plugin 1.0.0 (2026-12-09) | v2.1.1 (live check 2026-12-13: 4/4 PASS; smoke test in CI) | — | C-003, C-013, C-009 | Current plugin v1.3.1 |
| F-005 | Plugin: Novelpia Global (`novelpiaglobal`) — ranking/all/originals/edited/completed, tag include/exclude, optional login cookies | Working | plugin 1.1.0 (2026-10-03) | v2.1.1 (live check 2026-12-13 on 2.2.2: 4/4 PASS incl. chapter; 2.2.1 failed chapter, KI-010) | — | C-004, C-012, C-009 | Current plugin v2.2.2 (2.2.2: chapter fetch fixed by forwarding the anonymous `USERKEY` cookie; 2.2.1/2.1.0: `defaultCover` removed; version set above the abandoned 2.0.0–2.2.0 line so every install sees an update, KI-004) |
| F-006 | Plugin: OpenChapter (`openchapter`) — category lists, chapters built from Gutenberg edition | Working | plugin 1.0.0 (2026-12-09) | v2.1.1 (smoke test in CI; live check INCONCLUSIVE, KI-011) | — | C-005, C-013, C-009 | Current plugin v2.2.1 |
| F-007 | Plugin: Ranobe (`ranobeapp`) — needs Cookie setting; volume text from EPUB; optional illustrations | **Removed** | plugin 1.0.0 (2026-10-13) | v1.0.0 (build only) | 2.0.0 | C-006, C-009 | Last working plugin v1.2.0. Restore: see R-004 |
| F-008 | Plugin: Standard Ebooks (`standardebooks`) — sort/subject filters, TOC or single-page chapters, endnote tidy | Working | plugin 1.0.0 (2026-12-09) | v2.1.1 (live check 2026-12-13: 4/4 PASS; smoke test in CI) | — | C-007, C-013, C-009 | Current plugin v2.1.1 |
| F-009 | Plugin: Toasty Translations (`toastytranslations`) — catalogue, TOC, optional unlinked-post feed | Working | plugin 1.1.0 (2026-10-07) | v2.1.1 (live check 2026-12-13: 4/4 PASS) | — | C-008, C-009 | Current plugin v1.2.1 (2.1.0: `defaultCover` removed); no automated test (P-009) |
| F-010 | CI build & publish pipeline (`build.yml` → upstream build env → `.dist` commit) | Working | 2026-10-03 (iterated through Oct) | v2.0.0 (run green 2026-12-13) | — | C-010, C-011, C-014, C-016 | Workflow "Build plugins"; since 2.1.0 upstream is pinned to `a01cc12…` and `docs/**` pushes are ignored (KI-003 fixed) 2.1.2: `timeout-minutes: 10` and `concurrency` group `build` (queued, never cancelled). |
| F-011 | Manifest rewrite with icon cache-busting (`?v=<version>`) | Working | 2026-12-11 (`e19bba7`) | v1.0.0 | — | C-011 | Publishes only ids found in `plugins/english/*.ts` |
| F-012 | Compiled-bundle smoke tests (Novelpia + CMelle in `smoke-test.mjs`; ebook plugins in `smoke-test-books.mjs`; both run in CI since 2.1.0; Fenrir test removed 2.0.0) | Partial | 2026-10-03 (Novelpia), 2026-10-25 (Fenrir), 2026-12-09 (books, `94e8c1e`) | v1.0.0 | — | C-012, C-013, C-020 | Only toastytranslations has no test (P-009). 2.1.1 adds a Novelpia chapter regression test (anonymous `USERKEY` forwarded). Local run 2026-12-13: all pass. 2.2.0 adds `smoke-test-libgen.mjs` (libgenEpub: in-memory EPUB served over stubbed HTTP Range), chained from `smoke-test-books.mjs` |
| F-013 | Project memory docs (`/docs` + `whole structure and format/structure.md`) | Working | v1.0.0 (2026-12-13) | v2.1.0 | — | C-015 | Created in this session |
| F-014 | Release automation (`release.yml`: tag + GitHub Release from the version in this file, attaches `plugins*.json`) | Working | v2.1.0 (2026-12-13) | v2.1.0 (created release `v2.1.0` with `plugins*.json` assets) | — | C-018 | Runs after each successful build or manually; skips if the tag exists 2.1.2: `timeout-minutes: 5`. |
| F-015 | Manual live-site check (`live-check.yml` → upstream `check:plugin` for each plugin) | Working | v2.1.0 (2026-12-13) | v2.1.1 (ran 2026-12-13; report published as job annotations) | — | C-017 | Run logs are on a host the doc-session sandbox cannot reach, hence annotations. openchapter reports INCONCLUSIVE (KI-011) 2.1.2: `timeout-minutes: 15`. |
| F-016 | Plugin: LibGen EPUB (`libgenEpub`) — search-only (browse list is empty), reads an EPUB remotely via HTTP Range + vendored inflate, chapters from the EPUB spine/nav titles | Partial | v2.2.0 (2026-12-16; plugin 0.3.0, ported from upload 0.2.0) | v2.2.2 (tested only against stubs and the real saved search page; in-app re-test of 0.3.3 pending, P-013). v2.2.1 (in-app 2026-12-16 on 0.3.0/0.3.1: search works, opening a book failed = KI-016, fixed in 0.3.2, re-test pending). v2.2.0 (CI build green 2026-12-16 incl. `smoke-test-libgen.mjs`; release `v2.2.0` created, `.dist` published by bot `3bd444a`; live site and in-app behaviour NOT yet verified: KI-014, P-013) | — | C-019, C-020, C-009 | Current plugin v0.3.5 (covers from search results). No filters/settings. Download goes `ads.php?md5=` → `get.php?md5=&key=`; ranged reads, else one whole-file download; needs an app build whose `fetchApi` response exposes `arrayBuffer()` (KI-014). `popularNovels` returns `[]` (KI-015) |

## 4. Changelog

### v2.2.4 — 2026-12-16
- **Fixed:** with `covers=on` LibGen puts a cover cell first (10 cells instead of 9), so 0.3.4 read the title as author, the author as publisher and the publisher as year. The title cell is now detected (first cell whose edition link has text) and author/publisher/year are the three cells after it.
- **Changed:** plugin 0.3.4 → 0.3.5; `smoke-test-libgen.mjs` fixtures now use the real 10-cell covers layout plus the 9-cell plain layout and assert the fields do not shift. Cover URLs confirmed to be absolute (`https://libgen.li/covers/<dir>/<md5>_small.jpg` or `/fictioncovers/...`).
- **Verified:** compiled plugin run on both real saved pages (`Library_Genesis (3)` covers on: 2 EPUB results with covers and correct fields; earlier results page covers off: 5 results).
- **Added / Removed:** none.

### v2.2.3 — 2026-12-16
- **Added:** covers. Search URL now sends `covers=on&showch=on` (the two options the owner switched on in LibGen's search form, seen in saved page `Library_Genesis (2)`); the first usable `<img>` of a result row becomes `cover` (also kept in the novel path and returned by `parseNovel`). Without an image the cover stays unset.
- **Changed:** `parseSearchResults` reads a row by content (direct `td` children, the cell whose text is `epub`, edition/file links, `md5=` anywhere in the row) instead of fixed column numbers; the title is the first edition link that has text (with covers on the first link may wrap only the image). Plugin 0.3.3 → 0.3.4; smoke test checks the cover, the title and the new URL parameters.
- **Fixed / Removed:** none.

### v2.2.2 — 2026-12-16
- **Fixed:** KI-017 — the plugin range-requested `file.php?id=…`, which is LibGen's details page (HTML), so every book failed with "did not provide a ranged EPUB response". It now opens `ads.php?md5=…`, reads the `get.php?md5=…&key=…` link and downloads from that (Referer = ads page).
- **Fixed:** an unreadable/missing `Content-Range` header threw instead of falling back (found by the new test).
- **Added:** fallback to one full download (kept in memory, max 80 MB, max 2 books cached) when the server ignores Range; errors now say what came back (`HTTP status, content type, size, first characters`) for HTML interstitials, missing GET link or non-EPUB data.
- **Changed:** plugin 0.3.2 → 0.3.3; `smoke-test-libgen.mjs` now covers ranged, full-download, header-less 206, HTML interstitial and missing-GET-link cases and asserts `file.php` is never requested as the file.
- **Removed:** nothing.

### v2.2.1 — 2026-12-16
- **Fixed:** KI-016 — in the app (Tsundoku, QuickJS) opening a search result threw `Invalid source item path`. `decodeToken` now finds the prefix anywhere in the returned path (leading `/`, site prefix, once URL-decoded) and accepts encoded or raw JSON; error text now shows the received path. Path prefixes changed from scheme-like `libgenepub:` / `libgenepub-chapter:` to `libgenepub/n/` / `libgenepub/c/`. `editionUrl` is built with a slash (`https://libgen.li/edition.php?id=…`; before it could be `https://libgen.liedition.php…`).
- **Changed:** plugin 0.3.0 → 0.3.2 (the owner had published 0.3.1 as a version-only bump without a fix; 0.3.2 makes the app see an update). `smoke-test-libgen.mjs` now also opens novel/chapter with altered paths.
- **Added / Removed:** none.

### v2.2.0 — 2026-12-16
- **Added:** plugin `libgenEpub` 0.3.0 (`plugins/english/libgenEpub.ts`, icon `public/static/src/en/libgenEpub/icon.png` resized 128→96 px); `scripts/smoke-test-libgen.mjs` (run via an `import` at the end of `smoke-test-books.mjs`, so `build.yml` is unchanged).
- **Changed:** source ported from the uploaded compiled `libgenEpub.js` (0.2.0) to TypeScript (`implements Plugin.PluginBase`, `export default`, class fields); version 0.2.0 → 0.3.0.
- **Fixed:** KI-013 (upload could not run: duplicated tail after `module.exports`, undefined `chapter` in `parseNovel`, `TextDsecoder` typo, stray debug text in the summary, `@libs/defaultCover` import, `for…of` over `Map.entries()` that is empty after the ES5 compile).
- **Removed:** nothing from the repo. Not imported from the zip: `configure.py`, `plugins.min.json`, duplicate `icon.png` (R-008).

### v2.1.2 — 2026-12-16
- **Added:** `timeout-minutes` on `build.yml` (10), `live-check.yml` (15), `release.yml` (5); `concurrency` group `build` (`cancel-in-progress: false`) on `build.yml`.
- **Changed:** workflows only; no plugin, script or `.dist` source changes. Timeouts set from measured run times (build median 47 s / max 70 s over 16 green runs; live-check ~80 s; release ~11 s).
- **Fixed:** KI-012.
- **Removed:** nothing.

### v2.1.1 — 2026-12-13
- **Added:** regression test in `scripts/smoke-test.mjs` (Novelpia `parseChapter` must forward the viewer page's anonymous `USERKEY`; fails on 2.2.1, passes on 2.2.2).
- **Changed:** `novelpiaglobal` 2.2.1 → 2.2.2 (`requestHeaders`, `getJson`, `parseChapter`, new `cookieFromResponse`); `live-check.yml` publishes its report as job annotations.
- **Fixed:** KI-010 — Novelpia `parseChapter` failed with "did not return chapter … (HTTP 400)" for anonymous readers. Cause (found with the live check + request probes): the viewer page issues an anonymous `USERKEY` cookie and the chapter ticket is bound to it; the content API returns 400 without that cookie, 200 with it.
- **Removed:** temporary `.github/workflows/diag-temp.yml` (R-007).

### v2.1.0 — 2026-12-13
- **Added:** `.github/workflows/live-check.yml` (manual live check), `.github/workflows/release.yml` (auto release by project version); `smoke-test-books.mjs` step in `build.yml`.
- **Changed:** `build.yml` — upstream checkout pinned to `a01cc1294cd51377d105aa1ec859a481ed392e2b`, `paths-ignore` extended with `docs/**` and `whole structure and format/**`. Plugins: cmellesecondson 1.2.2 → 1.2.3, novelpiaglobal 1.7.0 → 2.2.1, toastytranslations 1.2.0 → 1.2.1 (all: `@libs/defaultCover` removed, `cover` omitted when the site has none; novelpia version deliberately above the old 2.x line). `scripts/smoke-test.mjs`: dropped `defaultCover` stubs.
- **Fixed:** KI-001, KI-002, KI-003, KI-004, KI-005, KI-006, KI-007 (see §6).
- **Removed:** 7 whitespace-only placeholder files; stale branch `dvhgg05-del-patch-1` (R-005, R-006).

### v2.0.0 — 2026-12-13
- **Added:** nothing.
- **Changed:** `.github/workflows/build.yml` — removed the "Smoke-test the fenrealmblabla bundle" step; `whole structure and format/structure.md` v1.0.1 — example references to the removed plugins now point at git history.
- **Fixed:** none.
- **Removed:** F-002, F-003 (`fenrealmblabla` 1.1.3), F-007 (`ranobeapp` 1.2.0): `plugins/english/fenrealmblabla.ts`, `plugins/english/ranobeapp.ts`, `public/static/src/en/fenrealmblabla/icon.png`, `public/static/src/en/ranobeapp/{icon.png,G.txt}`, `scripts/smoke-test-fenrealmblabla.mjs`. The two plugins disappear from `.dist/` when CI rebuilds (`rewrite-manifest.mjs` regenerates `.dist` from `plugins/english/*.ts`).

### v1.0.0 — 2026-12-13
- **Added:** `docs/projectfullreport.md`, `docs/projectsystemdescription.md`, `whole structure and format/structure.md`.
- **Changed:** none (no plugin, script or workflow edited).
- **Fixed:** none.
- **Removed:** none.

### Pre-baseline history (reconstructed from git; not project versions)

**Plugin versions seen in git** (dates = first commit containing that version):

| Plugin | Version → date (commit) |
|---|---|
| cmellesecondson | 1.1.0 → 10-05 (`d68cb31`) · 1.2.0 → 10-18 (`45c8f0d`) · 1.2.1 → 10-18 (`53b8de3`) · 1.2.2 → 10-19 (`16e725d`) |
| fenrealmblabla | 1.0.0 → 10-25 (`e040e01`) · 1.1.1 → 10-25 (`ab5b649`) · 1.1.2 → 10-25 (`3f8be63`) · 1.1.3 → 10-25 (`e0fbe97`). 1.1.0 never committed |
| gutenberg | 1.0.0 → 12-09 (`22363b4`) · 1.1.0 → 12-09 (`37c41b1`) · 1.2.0 → 12-09 (`94e8c1e`) · 1.3.0 → 12-10 (`2a5fab5`) · 1.3.1 → 12-11 (`e19bba7`) |
| novelpiaglobal | 1.1.0 → 10-03 (`24fe48b`) · 1.1.1 · 1.3.0 · 1.3.2 · 1.4.0 · 1.4.1 · 1.4.2 · 1.5.0 · **2.0.0** (`5da0fbd`) · 2.1.0 · 2.2.0 · then back to 1.4.0 (`b83d3a3`) · 1.6.0 (`3f2fc2f`) · 1.7.0 (`61dc84f`), all on 10-03; 1.7.0 re-uploaded 10-05 (`d68cb31`) |
| openchapter | 1.0.0 → 12-09 (`22363b4`) · 2.0.0 → 12-09 (`49e2fb1`) · 2.1.0 → 12-09 (`94e8c1e`) · 2.2.0 → 12-10 (`2a5fab5`) · 2.2.1 → 12-11 (`e19bba7`) |
| ranobeapp | 1.0.0 → 10-13 (`0e14bb2`) · 1.1.0 → 10-14 (`39fb766`) · 1.2.0 → 10-18 (`13c7a8d`) |
| standardebooks | 1.0.0 → 12-09 (`22363b4`) · 2.0.0 → 12-09 (`49e2fb1`) · 2.1.0 → 12-10 (`ec84e84`) · 2.1.1 → 12-11 (`e19bba7`) |
| toastytranslations | 1.1.0 → 10-07 (`1e0af80`) · 1.2.0 → 10-07 (`47eb57f`) |

**Notable changes (from commit messages / file headers):**

| Date | Commit | Change |
|---|---|---|
| 2026-10-03 | `c1034f5` | Initial commit (README only) |
| 2026-10-03 | many | Novelpia Global plugin and CI built through repeated web uploads; workflow/script files deleted and re-added several times |
| 2026-10-25 | `777c567`…`829d5b2` | Repo reorganised (directories deleted and re-uploaded); Fenrir Realm plugin + smoke test added and iterated 1.0.0 → 1.1.3 (adds read-token flow, AES-GCM decryption, slug-based chapter links) |
| 2026-12-09 | `22363b4` | Added Project Gutenberg, Standard Ebooks, OpenChapter plugins |
| 2026-12-09 | `49e2fb1` | Read online HTML instead of EPUB; fixed descriptions |
| 2026-12-09 | `94e8c1e` | Gutenberg: reliable descriptions (RDF + DOM fallbacks), chapter titles; OpenChapter builds chapters from Gutenberg edition |
| 2026-12-10 | `2086d2f` | Fixes against real pages: full Gutenberg summary, `div.chapter`/`h5` splitting, list cards; real-page smoke test extended |
| 2026-12-10 | `ec84e84` | Standard Ebooks 2.1.0: chapters from single-page TOC when contents page fails, tidy endnotes |
| 2026-12-11 | `dde83c4` | Updated icons for openchapter, standardebooks, gutenberg |
| 2026-12-11 | `e19bba7` | Version bumps + `?v=<version>` added to `iconUrl` so icons refresh |

## 5. Removed features

| ID | What | Removed in | Why | Last working version / how to restore |
|---|---|---|---|---|
| R-001 | `README.md` (Novelpia-only install instructions, 44 lines) | 2026-10-03 (`bf4cfb8`) | Deleted during upload churn; outdated once repo became multi-plugin | `git show bf4cfb8^:README.md` |
| R-007 | `.github/workflows/diag-temp.yml` (temporary Novelpia/OpenChapter probe workflow) | 2.1.1 (2026-12-13) | Served its purpose (root-caused KI-010, showed openchapter.io is reachable) | `git show 45470d4:.github/workflows/diag-temp.yml` |
| R-005 | 7 whitespace-only placeholder files: `.github/f.txt`, `.github/workflows/Gggfbuild.txt`, `plugins/english/no.txt`, `scripts/G.txt`, `public/static/src/en/{cmellesecondson/j.txt, novelpiaglobal/icn.txt, toastytranslations/f.txt}` | 2.1.0 (2026-12-13) | Web-upload leftovers (one newline byte each) | Nothing to restore (no content); `git show c0fb196:<path>` if ever needed |
| R-006 | Branch `dvhgg05-del-patch-1` (1 commit `a243b92`: added a Novelpia icon under `.dist`) | 2.1.0 (2026-12-13) | Obsolete; `.dist` is regenerated by CI | Tip was `a243b920a1e44fde2730c1b54d599504ce511784`; GitHub may still serve it by SHA for a while |
| R-003 | Plugin `fenrealmblabla` (Fenrir Realm, F-002/F-003) incl. Fenrir smoke test + CI step | 2.0.0 (2026-12-13) | Removed at owner's request | Last working: plugin 1.1.3 @ commit `c0fb196`. Restore: `git checkout c0fb196 -- plugins/english/fenrealmblabla.ts public/static/src/en/fenrealmblabla scripts/smoke-test-fenrealmblabla.mjs`, then re-add the "Smoke-test the fenrealmblabla bundle" step to `build.yml` (`BASE_DIR: ${{ github.workspace }}/base`, `run: node scripts/smoke-test-fenrealmblabla.mjs`) |
| R-004 | Plugin `ranobeapp` (Ranobe, F-007) | 2.0.0 (2026-12-13) | Removed at owner's request | Last working: plugin 1.2.0 @ commit `c0fb196`. Restore: `git checkout c0fb196 -- plugins/english/ranobeapp.ts public/static/src/en/ranobeapp` |
| R-002 | Novelpia Global 2.0.0–2.2.0 line (superseded, not deleted as a feature) | 2026-10-03 (`b83d3a3` re-uploaded 1.4.0, then 1.6.0/1.7.0) | Reason not recorded in commits | Source: `git show 5da0fbd:plugins/english/novelpiaglobal.ts` (2.0.0), `226fa85` (2.2.0). Current line is 1.7.0 |
| R-008 | Not imported from `libgen_epub_.zip`: `configure.py`, `plugins.min.json` (placeholder URLs `YOUR_GITHUB_USER/YOUR_REPO`), root `icon.png` / `libgenEpub.js` layout, `__test` export hook | 2.2.0 (2026-12-16) | The zip was a standalone one-plugin repo; this repo's `rewrite-manifest.mjs` already generates the manifest from `plugins/english/*.ts` | Original zip is the owner's upload (not in git). Plugin logic is fully in `plugins/english/libgenEpub.ts` |

## 6. Known issues and regressions

| ID | Issue | Impact | Notes / evidence |
|---|---|---|---|
| KI-001 | ✅ **Fixed in 2.1.0** — `scripts/smoke-test-books.mjs` was not called by `build.yml` (only `smoke-test.mjs` [Novelpia] and `smoke-test-fenrealmblabla.mjs` run) | Gutenberg / OpenChapter / Standard Ebooks regressions are not caught in CI | Fixed: step added (P-001) |
| KI-002 | ✅ **Fixed in 2.1.0** — three plugins imported `@libs/defaultCover` (cmellesecondson, novelpiaglobal, toastytranslations; fenrealmblabla and ranobeapp also did before removal in 2.0.0) | Upstream **removed** this helper; docs say old app builds still accept it but new/updated plugins must not use it. Future app versions may fail to load these plugins | Compile passes because `tsconfig.production.json` uses `noResolve`. Fixed: cover left unset (P-002); verified by compile + smoke tests |
| KI-003 | ✅ **Fixed in 2.1.0** — CI built against upstream `master` (unpinned) and ran on docs-only pushes | Upstream changes can break the build without any change here; wasted runs on doc commits | Fixed: pinned SHA + `paths-ignore` (P-004). To update upstream, change the SHA in `build.yml` and `live-check.yml` |
| KI-004 | ✅ **Mitigated in 2.1.0** — Novelpia version regression: 2.0.0–2.2.0 were published (e.g. `7ac8422` "build: Novelpia Global 2.0.0"), then the line returned to 1.4.0 → 1.7.0 | Anyone who installed 2.x may not be offered the lower-numbered 1.7.0 as an update | Possible only; not confirmed in app. Novelpia is now 2.2.1, above every version ever published (P-006) |
| KI-005 | ✅ **Fixed in 2.1.0 (first run pending)** — no tags or GitHub Releases existed; no release workflow | Project rule "release each major version via GitHub Action" could not be followed | P-003 |
| KI-006 | ✅ **Fixed in 2.1.0** — empty placeholder files from web uploads: `.github/f.txt`, `.github/workflows/Gggfbuild.txt`, `plugins/english/no.txt`, `scripts/G.txt`, `public/static/src/en/{cmellesecondson/j.txt, novelpiaglobal/icn.txt, toastytranslations/f.txt}` (`ranobeapp/G.txt` deleted in 2.0.0 with the plugin) | Cosmetic only (CI copies only `*.ts` and `icon.png` into the published set) | P-005 (needs owner OK) |
| KI-007 | ✅ **Fixed in 2.1.0** — stale unmerged branch `dvhgg05-del-patch-1` (1 commit adding a `.dist` Novelpia icon, 2026-10-03) | None | P-007 |
| KI-008 | ~~`fenrealmblabla.ts` header comment said "v1.1.0" while `PLUGIN_VERSION` was `1.1.3`~~ | Obsolete — plugin removed in 2.0.0 | — |
| KI-009 | ✅ **Addressed in 2.1.1** — live-site behaviour of the 6 plugins was unverified at baseline | `live-check.yml` ran 2026-12-13: cmellesecondson, gutenberg, standardebooks, toastytranslations 4/4 PASS; novelpiaglobal 3/4 on 2.2.1 (KI-010) → 4/4 after the 2.2.2 fix; openchapter INCONCLUSIVE (KI-011) | P-008 |
| KI-010 | ✅ **Fixed in 2.1.1** — Novelpia chapter reading failed (HTTP 400) when no own session is configured | Readers could not open chapters unless the app happened to attach the cookie | Root cause and fix in §4 v2.1.1. Verified live 2026-12-13: parseChapter PASS (2415 chars) |
| KI-011 | openchapter live check is INCONCLUSIVE | Not a plugin fault: upstream's checker (Node HEAD request, custom UA) cannot connect, while `curl` with a normal UA gets HTTP 200 (57 KB page) from the same runner | Plugin logic is covered by the real-page smoke test (in CI). A true live check would need a different client; low priority |
| KI-012 | ✅ **Fixed in 2.1.2** — workflows had no `timeout-minutes` (hung step = 360 min default) and `build.yml` had no `concurrency` group (two overlapping builds could race on the bot `git push` to `main`) | Wasted runner minutes; possible failed or lost `.dist` commit | Found by CI Optimizer `ci_check.py` + manual review. Actions stay pinned by tag (`@v4`), allowed by the checker; SHA-pinning is optional (P-012) |
| KI-013 | ✅ **Fixed in 2.2.0** — uploaded `libgenEpub.js` 0.2.0 was broken: leftover duplicated tail after `module.exports` (SyntaxError), `parseNovel` returned undefined `chapter` instead of `chapters`, `TextDsecoder` typo (TextDecoder never used), stray text `status check, all good I guess.` in the summary, `@libs/defaultCover` import (KI-002), `for…of` over `Map.entries()` (empty after ES5 compile, so chapter titles fell back to file names), 128×128 icon | Plugin could not load / read | Fixed during import; covered by `smoke-test-libgen.mjs` |
| KI-014 | libgenEpub depends on host behaviour that is only verified against stubs (in-app 2026-12-16: search works, `fetchApi` reaches libgen.li, and the KI-016 path fix is confirmed by the app's own error; the actual download is untested until 0.3.3 is installed): `fetchApi` response must expose `arrayBuffer()`, `Range` must give 206 + readable `Content-Range`, `file.php?id=` must serve the EPUB without an interstitial/anti-bot page | Plugin may fail in the app or for some files with a clear error message | Open; see P-013 |
| KI-015 | libgenEpub `popularNovels` always returns `[]` (search only) | Empty browse screen; upstream `live-check` will report FAIL for popularNovels | By design of the import; not changed in 2.2.0 |
| KI-016 | ✅ **Fixed in 2.2.1 (re-test in app pending)** — opening a search result threw `QuickJsException: Error: Invalid source item path.`; the app returned a stored path that no longer started with `libgenepub:` | Book page showed 0 chapters, unknown author | Tolerant decoder + non-scheme prefixes; root cause of the app's path change not identified (see P-013) |
| KI-017 | ✅ **Fixed in 2.2.2 (in-app re-test pending)** — `file.php?id=` is a details page, not the file, so the Range probe got HTML: `LibGen did not provide a ranged EPUB response for this file` | Every book failed to open | Download now via `ads.php?md5=` → `get.php`; found from the owner's saved MHTML pages (edition page lists `ads.php?md5=` as the Libgen download link). The `ads.php` GET-link format could not be fetched from this sandbox (network allowlist), so the parser is generic (`a[href*=get.php]`) with diagnostics |
| KI-018 | Search against libgen.li sometimes times out (`SocketTimeoutException` in the app log, 16:18:03) and a page-2 search was cancelled | Occasional failed/slow search | Open; site-side slowness, no change made |
| KI-019 | ✅ **Fixed in 2.2.4** — cover extraction and `showch` markup were untested; the real covers-on page showed an extra cover cell at column 0 that shifted author/publisher/year | Wrong author/publisher/year in the book summary and path | Title-cell detection (see 2.2.4). Cover display in the app list still to be seen (P-013) |

## 7. Pending tasks

| ID | Task | Priority | Related |
|---|---|---|---|
| P-001 | ✅ Done 2.1.0 — add `node scripts/smoke-test-books.mjs` step to `build.yml` | High | KI-001, F-012 |
| P-002 | ✅ Done 2.1.0 — remove `@libs/defaultCover` from 3 plugins (cmellesecondson, novelpiaglobal, toastytranslations; omit `cover` when missing); bump each plugin's patch version | Medium | KI-002 |
| P-003 | ✅ Done 2.1.0 — add a release workflow (GitHub Action) that tags/releases the project version after major changes | Medium | KI-005 |
| P-004 | ✅ Done 2.1.0 — `paths-ignore` for `docs/**` and `whole structure and format/**`, and/or pin upstream ref | Low | KI-003 |
| P-005 | ✅ Done 2.1.0 — delete empty placeholder `.txt` files | Low | KI-006 |
| P-006 | ✅ Done 2.1.0 — Novelpia version > 2.2.0 | Low | KI-004 |
| P-007 | ✅ Done 2.1.0 — delete branch `dvhgg05-del-patch-1` | Low | KI-007 |
| P-008 | ✅ Done 2.1.1 — run `live-check.yml` for each plugin and record results in §3 "Last verified in" | Medium | KI-009, F-015 |
| P-010 | ✅ Done 2.1.1 — re-run `live-check.yml` for `novelpiaglobal` after 2.2.2 and record the result in §3 (F-005): 4/4 PASS | High | KI-010 |
| P-009 | Add a smoke test for toastytranslations (needs a saved real page; sandbox cannot fetch sites) | Low | F-012 |
| P-011 | ✅ Done 2.1.2 — add timeouts to all workflows and a `concurrency` group to `build.yml` | Medium | KI-012, F-010, F-014, F-015 |
| P-012 | Optional: pin `actions/checkout` and `actions/setup-node` to commit SHAs instead of `@v4` | Low | KI-012 |
| P-013 | Verify libgenEpub for real: install in the app, search, open a book, read a chapter; note KI-014 outcome and update F-016 (run `live-check.yml` for `libgenEpub` too; expect popularNovels FAIL, KI-015) | Medium | F-016, KI-014, KI-015 |
| P-014 | ✅ Done 2026-12-16 (v2.2.4) — real covers-on results page received and checked (KI-019). Still missing: a saved `ads.php?md5=…` page (the "Libgen" button's target) to confirm the GET link format (KI-017) | Medium | F-016, KI-017, KI-019 |

## 8. Modules

| Module | File(s) | Short description |
|---|---|---|
| cmellesecondson | `plugins/english/cmellesecondson.ts` (589 lines) | Single-novel source for a WordPress blog translation |
| ~~fenrealmblabla~~ **(REMOVED in 2.0.0)** | `plugins/english/fenrealmblabla.ts` (1447) — deleted | Fenrir Realm JSON API source with encrypted-chapter support |
| gutenberg | `plugins/english/gutenberg.ts` (618) | Project Gutenberg catalogue and online-HTML reader |
| libgenEpub | `plugins/english/libgenEpub.ts` (580) | LibGen search + remote EPUB reader (HTTP Range, vendored inflate) |
| novelpiaglobal | `plugins/english/novelpiaglobal.ts` (1086) | Novelpia Global rankings/listings/tags/episodes |
| openchapter | `plugins/english/openchapter.ts` (711) | OpenChapter public-domain books via Gutenberg editions |
| ~~ranobeapp~~ **(REMOVED in 2.0.0)** | `plugins/english/ranobeapp.ts` (1232) — deleted | Ranobe library with EPUB-backed volumes (cookie required) |
| standardebooks | `plugins/english/standardebooks.ts` (518) | Standard Ebooks catalogue and online reader |
| toastytranslations | `plugins/english/toastytranslations.ts` (582) | Toasty Translations WordPress.com source |
| Icons | `public/static/src/en/<id>/icon.png` | One 96x96 PNG per plugin |
| CI workflows | `.github/workflows/build.yml`, `live-check.yml`, `release.yml` | Build/publish/smoke-test/bot-commit `.dist`; manual live-site check; auto release by project version |
| Manifest rewriter | `scripts/rewrite-manifest.mjs` | Builds this repo's own `plugins.json` / `plugins.min.json` |
| Smoke tests | `scripts/smoke-test.mjs`, `smoke-test-books.mjs`, `smoke-test-libgen.mjs`, `scripts/fixtures/` (`smoke-test-fenrealmblabla.mjs` removed in 2.0.0) | Compiled-bundle tests with stubbed network / saved pages |
| Published output | `.dist/` | Generated artifacts the LNReader app downloads |
| Docs | `docs/`, `whole structure and format/structure.md` | Project memory and LNReader plugin-format reference |
