# LNReader Plugin Structure & Format (reference)

**Version:** 1.0.3
**Last updated:** 2026-12-16
**Source of truth:** https://github.com/lnreader/lnreader-plugins (branch `master`) — `docs/docs.md`, `docs/quickstart.md`, `docs/testing.md`, `docs/plugin-template.ts`, `CODING_STANDARDS.md`, `AGENTS.md`, `src/types/plugin.ts`, `package.json`, `tsconfig.production.json`
**Applies to:** this repo (`dvhgg05-del/Blabla123`), which borrows the upstream build environment in CI (see §2).

> Purpose: tells any future session exactly how an LNReader plugin is written, built, published and consumed, so new plugins can be added without re-reading upstream.

---

## 1. Upstream repository map

| Path | Purpose |
|---|---|
| `plugins/<language>/*.ts` | Standalone plugins, grouped by **full language name** (`english`, `portuguese`, ...) |
| `plugins/multi/` | Multi-language / server-based plugins |
| `plugins/multisrc/<generator>/` | Shared CMS templates (`generator.js`, `template.ts`, `sources.json`). Generated `plugins/<lang>/name[generator].ts` files are disposable |
| `public/static/src/<short-lang>/<plugin-id>/icon.png` | 96x96 PNG icons (**short** code: `en`, `pt-br`, ...) |
| `src/types/plugin.ts` | Canonical `Plugin` namespace types |
| `src/libs/` | Runtime helpers: `fetch`, `filterInputs`, `novelStatus`, `pluginError`, `storage`, `isAbsoluteUrl`, `aes` |
| `scripts/` | `build-plugin-manifest.js`, `live-check-plugin.js`, icon download, publish scripts |
| `docs/` | `docs.md` (API), `quickstart.md`, `testing.md`, `plugin-template.ts`, `website-tutorial.md` |
| `BLACKLIST.json` | Disallowed sources — verify a new source is not listed |
| `src/`, `index.html`, `vite.config.ts` | React/Vite playground (`npm run dev:start`) |

Key npm scripts: `build:compile` (tsc → `.js/plugins`), `build:manifest` (→ `.dist/plugins.json`), `build:multisrc`, `build:full`, `lint`, `format:check`, `check:plugin -- <path>`, `dev:start`.

## 2. How THIS repo relates to upstream

This repo does **not** contain the upstream build tooling. It stores only:

```
plugins/english/<id>.ts
public/static/src/en/<id>/icon.png
scripts/ (manifest rewrite + smoke tests)
.github/workflows/build.yml
.dist/  (generated + committed by CI)
```

CI (`build.yml`) checks out upstream `LNReader/lnreader-plugins@master` into `base/`, runs `npm ci`, **copies** our `plugins/english/*.ts` and `public/static/src/en/**` into `base/`, runs upstream `build:compile` + `build:manifest`, then `scripts/rewrite-manifest.mjs` publishes only our plugin ids into `.dist/` with URLs pointing at `raw.githubusercontent.com/<repo>/main/.dist/...`.

Consequences:
- A plugin file name **must equal its `id`** (`rewrite-manifest.mjs` derives ids from file names).
- Every plugin needs `public/static/src/en/<id>/icon.png` (the rewrite script copies it).
- Only `plugins/english/*.ts` is published; other languages would need script changes.
- The upstream checkout is **pinned to a commit SHA** in `build.yml` and `live-check.yml` (currently `a01cc1294cd51377d105aa1ec859a481ed392e2b`); update both together and re-run.
- `release.yml` tags/releases the project version in `docs/projectfullreport.md` after a successful build.

## 3. Plugin file anatomy

One `.ts` file → one class → default-exported **instance**.

```ts
import { fetchApi } from '@libs/fetch';
import { Plugin } from '@/types/plugin';
import { Filters, FilterTypes } from '@libs/filterInputs';
import { load as parseHTML } from 'cheerio';
import { NovelStatus } from '@libs/novelStatus';
import { storage } from '@libs/storage';
import { PluginError, checkResponse, createPluginError } from '@libs/pluginError';

const SITE = 'https://example.com';

class ExamplePlugin implements Plugin.PluginBase {
  id = 'example';                               // = file name, camelCase/lowercase, stable, unique
  name = 'Example';
  icon = 'src/en/example/icon.png';             // relative to public/static
  site = SITE;
  version = '1.0.0';                            // semver
  filters = { /* ... */ } satisfies Filters;    // optional
  pluginSettings = { /* ... */ };               // optional
  imageRequestInit?: Plugin.ImageRequestInit;   // optional (Referer etc.)

  async popularNovels(pageNo: number, { showLatestNovels, filters }: Plugin.PopularNovelsOptions<typeof this.filters>): Promise<Plugin.NovelItem[]> { return []; }
  async parseNovel(novelPath: string): Promise<Plugin.SourceNovel> { return { path: novelPath, name: '', chapters: [] }; }
  async parseChapter(chapterPath: string): Promise<string> { return ''; }   // returns HTML
  async searchNovels(searchTerm: string, pageNo: number): Promise<Plugin.NovelItem[]> { return []; }
  resolveUrl = (path: string, isNovel?: boolean) => this.site + path;       // optional helper
}

export default new ExamplePlugin();
```

## 4. `PluginBase` fields

| Field | Req | Notes |
|---|---|---|
| `id` | yes | camelCase / lowercase alnum; equals file name; never change once published |
| `name` | yes | Shown in app |
| `icon` | yes | `src/<short-lang>/<id>/icon.png` (no `public/static` prefix) |
| `site` | yes | Site base URL |
| `version` | yes | `major.minor.patch` |
| `imageRequestInit` | no | `{ headers: { Referer } }` for hot-link-protected images |
| `filters` | no | Filter definition object, must end with `satisfies Filters` |
| `pluginSettings` | no | User-editable settings (stored via `storage`) |
| `webStorageUtilized` | no | Only if plugin needs `localStorage`/`sessionStorage` |
| `customJS` / `customCSS` | no | Paths relative to `public/static`; turned into manifest URLs |
| `getFilterSuggestions(key, query)` | no | Autocomplete source for `autocomplete: true` filters |
| `resolveUrl(path, isNovel?)` | no | path → full URL |
| `parsePage(novelPath, page)` | no | Paginated chapter lists (see §11) |

## 5. Required methods

| Method | Returns | Rules |
|---|---|---|
| `popularNovels(pageNo, {showLatestNovels, filters})` | `NovelItem[]` | `pageNo` is 1-based; read `filters.<key>.value` |
| `parseNovel(novelPath)` | `SourceNovel` | `path` in result **must equal** the `novelPath` argument |
| `parseChapter(chapterPath)` | `string` (HTML) | Return clean HTML body; throw typed error if empty |
| `searchNovels(searchTerm, pageNo)` | `NovelItem[]` | Empty array when no results |

## 6. Data types (`src/types/plugin.ts`)

| Type | Fields |
|---|---|
| `NovelItem` | `name`, `path`, `cover?` |
| `SourceNovel` (= NovelItem +) | `genres?` (**comma-separated string**, not array), `summary?`, `author?`, `artist?`, `status?`, `rating?` (0–5 float), `ratingCount?`, `info?` (`{label,value}[]`), `chapters?`, `totalPages?` |
| `ChapterItem` | `name`, `path`, `releaseTime?` (`YYYY-MM-DD` or ISO), `chapterNumber?`, `page?`, `scanlator?` |
| `SourcePage` | `{ chapters: ChapterItem[] }` |
| `NovelStatus` (`@libs/novelStatus`) | `Unknown`, `Ongoing`, `Completed`, `Licensed`, `PublishingFinished`, `Cancelled`, `OnHiatus`, `STUB`, `Inactive` — always use the enum, never raw strings |

Covers: leave `cover` **unset** if the site has none. `@libs/defaultCover` is **removed upstream**; new/updated plugins must not use it (older app builds still tolerate it in old plugins).

## 7. Filters (`@libs/filterInputs`)

| `FilterTypes` | Serialized | `value` | `options` |
|---|---|---|---|
| `Picker` | `Picker` | `string` | `{label,value}[]` |
| `TextInput` | `Text` | `string` | — |
| `MultiText` | `MultiText` | `string[]` | — |
| `Switch` | `Switch` | `boolean` | — |
| `CheckboxGroup` | `Checkbox` | `string[]` | `{label,value}[]` |
| `ExcludableCheckboxGroup` | `XCheckbox` | `{include?:string[], exclude?:string[]}` | `{label,value}[]` |

`TextInput`/`MultiText` accept `autocomplete: true` (+ `getFilterSuggestions`). Each filter: `{ type, label, value, options? }`. Always append `satisfies Filters`.

## 8. Settings and storage (`@libs/storage`)

- `pluginSettings = { key: { value, label, type? } }`; `type` ∈ `Text` (default) | `Switch` | `Select` | `CheckboxGroup` (`Select`/`CheckboxGroup` need `options`).
- Read with `storage.get('key')`. API: `set(key,value,expires?)`, `get(key,raw?)`, `delete`, `clearAll`, `getAllKeys`.
- Settings screen writes to storage directly and does **not** re-instantiate the plugin: read settings **inside methods**, not only in class-field initializers, if changes must apply immediately.
- `localStorage`/`sessionStorage` from `@libs/storage` are read-only; set `webStorageUtilized = true` if used.

## 9. Runtime libraries available to plugins

Only these resolve at runtime inside the app (anything else fails even if it type-checks):

| Module | Exposes |
|---|---|
| `cheerio` | `load` |
| `@libs/fetch` | `fetchApi`, `fetchText`, `fetchProto`, `fetchViaWebview` (guard with `typeof fetchViaWebview === 'function'`) |
| `dayjs` | default export |
| `urlencode` | `encode`, `decode` |
| `htmlparser2` | `Parser` |
| `@libs/storage` | `storage`, `localStorage`, `sessionStorage` |
| `@libs/isAbsoluteUrl` | `isUrlAbsolute` |
| `@libs/filterInputs` | `FilterTypes`, `Filters` |
| `@libs/novelStatus` | `NovelStatus` |
| `@libs/pluginError` | `PluginError`, `checkResponse`, `createPluginError`, `httpError`, `isChallengeHtml`, `assertNoChallenge`, `isPluginError` |
| `@libs/aes` / `@libs/utils` | `gcm` / `utf8ToBytes`, `bytesToUtf8` |

Fetching: never use native `fetch`. `fetchApi(url, init?)` → `Response` (adds default headers; your headers win). `fetchText` **never throws** — returns `''` on failure. `FetchInit` = `{ headers, method, body }`.

## 10. Errors (`@libs/pluginError`)

| Code | Use |
|---|---|
| `Captcha` / `Cloudflare` | Anti-bot challenge / 403-503 |
| `RateLimited` | 429 (include `status: 429`) |
| `NotFound` / `NovelNotFound` / `ChapterNotFound` | 404s |
| `AuthRequired` | 401 |
| `EmptyContent` | Parsed body empty (strip script/style/wrappers first; keep `<img>`-only chapters) |
| `InvalidResponse` | Malformed JSON/HTML payload |
| `NetworkError` | Unreachable |

Helpers: `checkResponse(res, { notFoundCode?, search? })` (use `search: true` when a search endpoint 404s for empty results), `assertNoChallenge(html, requestUrl?, responseUrl?)`, `createPluginError(code, { status?, message?, url? })`. Prefer these over plain `throw new Error('...')`.

## 11. Pagination

If a novel's chapter list spans pages: `parseNovel` returns page-1 chapters + `totalPages`; implement `parsePage(novelPath, page): Promise<{chapters}>`. Otherwise omit both.

## 12. Paths and URLs

- `path` values are **relative** (strip `site`); keep `novelPath`, `chapterPath` and `resolveUrl` consistent across all four methods.
- `parseNovel` must return `path === novelPath` argument.
- Normalize leading/trailing slashes when migrating older entries so existing library items still resolve.
- Mixed absolute/relative cover URLs: normalize with `isUrlAbsolute`.

## 13. Build and manifest pipeline

Upstream: `tsc --project tsconfig.production.json` (target **ES5**, CommonJS, `noResolve`, `noCheck`, output `.js/plugins`) → `build-plugin-manifest.js` evaluates each compiled plugin and writes `.dist/plugins.json` entries:

```ts
{ id, name, site, lang /* full language name */, version, url /* compiled .js */, iconUrl, customJS?, customCSS? }
```

`@libs/*` imports stay as unbundled `require()` calls resolved by the app's host whitelist. The app installs by downloading `url`, evaluating it, and showing `iconUrl`.

This repo: `rewrite-manifest.mjs` re-emits only our ids with `url = https://raw.githubusercontent.com/<repo>/main/.dist/plugins/english/<id>.js` and `iconUrl = .../.dist/static/src/en/<id>/icon.png?v=<version>`; writes `plugins.json` (pretty) and `plugins.min.json`.

## 14. Versioning, naming, icons

| Rule | Detail |
|---|---|
| Version bump | **Every** change to an existing plugin bumps `version`. patch = selector/compat fix; minor = new feature/filter/setting; major = breaking (domain/site rewrite, path format change) |
| Names | Variables/props/methods/params `camelCase`; class `PascalCase`; `id` camelCase or lowercase alnum. API-mirroring JSON fields (`chapter_number`) exempt |
| Icon | 96x96 PNG at `public/static/src/<short-lang>/<id>/icon.png` |
| Broken plugin | Upstream parks as `*.broken.ts`; only toggle after verifying live site and bump version on recovery |
| Commits | Conventional Commits: `<type>(<scope>): <imperative>` e.g. `fix(english/foo): restore scraper` |

## 15. Runtime gotchas (Hermes / ES5)

- Compiled to **ES5 without `downlevelIteration`**: spreading a `Set`/`Map`/iterator (`[...set]`) silently becomes `[]`. Use plain arrays/objects instead (as every plugin in this repo does). The same applies to `for (const x of map.entries())` / `for…of` over any Map, Set or iterator: it runs zero times. Use `map.forEach(...)` or arrays (fixed this way in `libgenEpub.ts`, v2.2.0).
- No Node-only or browser-only globals (`TextEncoder`, `atob`, `Buffer`, DOM) — supply self-contained replacements (as the removed `fenrealmblabla.ts` did; see git commit `c0fb196`).
- The app cancels a plugin call after ~30 s; budget long scrapes (the removed `ranobeapp.ts` used a `DISCOVERY_BUDGET_MS` constant; see git commit `c0fb196`).
- Use basic Cheerio selectors only; the app's HTML engine may differ from desktop.
- Guard optional host functions (`fetchViaWebview`) with `typeof` checks.
- `fetchText` returns `''` on error — check before parsing.

## 16. Testing and validation

| Command (in upstream checkout) | Checks |
|---|---|
| `npm run lint` / `npm run format:check` | ESLint / Prettier |
| `npm run build:compile` | tsc production compile |
| `npm run check:plugin -- plugins/<lang>/<id>.ts` | Live site check: `popularNovels`, `searchNovels`, `parseNovel`, `parseChapter` → PASS / FAIL / INCONCLUSIVE (INCONCLUSIVE = site down/blocked, not a plugin bug) |
| `npm run dev:start` | Playground at `http://localhost:3000` |

`live-check.yml` (manual, Actions tab → "Plugin live check") runs the same upstream live check for this repo's plugins on a GitHub runner (the local sandbox cannot reach third-party sites).

This repo adds **compiled-bundle smoke tests** (`scripts/smoke-test*.mjs`) that run against `.dist/*.js` with stubbed `fetch` / saved HTML fixtures.

## 17. New-plugin checklist

1. Check `BLACKLIST.json`; check `plugins/multisrc/` for an existing CMS generator.
2. Create `plugins/english/<id>.ts` from the template; `id` = file name.
3. Add `public/static/src/en/<id>/icon.png` (96x96) and set `icon`.
4. Implement 4 required methods; keep paths consistent; use `@libs/pluginError`.
5. Add filters (`satisfies Filters`) / settings if needed.
6. Avoid Set/Map spread, Node/browser globals, `defaultCover`.
7. Set `version = '1.0.0'`.
8. Add/extend a smoke test; run build + `check:plugin` where possible.
9. Update `docs/projectfullreport.md` and `docs/projectsystemdescription.md` (feature F-xxx, component C-xxx).
