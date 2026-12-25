# Blood Watch

Blood Watch tracks public [Blood](https://blood-lang.org/) repositories on GitHub, deduplicating identical `.blood` files across repos and publishing hourly-refreshed counts, daily history snapshots, charts, CSV/JSON downloads, and an Open Graph card.

The entire collector, static site generator, Open Graph PNG/TrueType renderer, verifier, local HTTP server, and interactive client are written in Blood (`0.0.22`) using only Blood's standard library and first-party `source: .Blood` packages (`image`, `csv`, `regex`, and `http`, pinned in `package.lock`)—no npm, Python, TypeScript, or Worker JavaScript. The `core/` and `web/` packages stay dependency-free for the browser module. The only non-Blood source files are `web/boot.js` (the minimal zero-logic DOM/SVG bridge browsers require to instantiate and drive a zero-import WebAssembly module) and `assets/styles.css` (CSS).

## Workspace layout

- `core/` — snapshot/history types, formatting, HTML/SVG/metadata rendering, shared response headers (`_headers` SSOT), and interactive client state machine (zero package dependencies).
- `og/` — pure-Blood TrueType rasterizer that renders the `1200×630` social card (`dist/og.png`), using `image` for Lanczos resampling and PNG encoding.
- `web/` — `wasm32-unknown-unknown` client entry (`web/port.blood`, zero WASM imports) and minimal DOM/SVG bridge (`web/boot.js`).
- `cli/` — the `blood-watch` binary (package/namespace `cmd`, avoiding collision with `std`'s `cli` namespace): `collect`, `packages`, `build` (including `data/repos.csv` via `csv`), `og`, `verify` (`regex`, `csv`), `serve` (`http`), and `update`.
- `assets/` — stylesheet (`styles.css`) and TrueType fonts used for `og.png`.
- `static/` — icons, `footer-signature.svg`, and self-hosted `.woff2` fonts with OFL licenses.
- `data/` — `latest.json`, `history.json`, and daily `snapshots/YYYY-MM-DD.json`.

## Build and run

Requires `blood` `0.0.22` (plus Clang with `wasm32` target support and `wasm-ld` to build the browser module).

```sh
# Check, lint, and test the workspace
blood check
blood lint core og web cli
blood test

# Build the zero-import browser WASM module and the CLI binary
mkdir -p .local
blood build web.open --target wasm32-unknown-unknown --emit cdylib --release --opt z -o .local/app.wasm
blood build cmd.main --release -o .local/blood-watch

# Build dist/ (including dist/og.png), verify it, and serve locally
./.local/blood-watch build
./.local/blood-watch verify
./.local/blood-watch serve --port 4173
```

`blood-watch build` also accepts `--build-wasm` (and automatically invokes `blood build` if the `--wasm` / `WASM_PATH` file is missing).

### Commands

- `blood-watch collect [options]` — discover and count public Blood repos via `gh` and `git` (supports `--skip-code-search` for fast refreshes, `--skip-discovery`, `--gql-workers`, `--tree-workers`, `--blob-workers`, and `--offline-from` for cached rebuilds).
- `blood-watch packages [--data-dir DIR] [--cache-dir DIR] [--gql-workers N] [--blob-workers N] [--max-per-repo N] [--max-repo-scan-files N] [--max-repo-scan-kb KIB] [--skip-source-scan] [--offline] [--denylist PATH]` — build the agent-first, GitHub-backed package index (`packages.json` and `packages-api.json.gz`, format `blood-pkg-index/v1`, `schema_version: 1`) covering `std`, `std.*`, official `pkg/*` and `apps/*`, other public `anomalyco/*` repos, and public non-fork community `package.blood` repos (re-verifying `isPrivate == false` via GraphQL, skipping mirrors sharing >70% of lines with Anomaly, and scanning manifests/sources with anonymous `git fetch`).
- `blood-watch build [--data-dir DIR] [--dist-dir DIR] [--site-url URL] [--wasm PATH] [--skip-og] [--build-wasm]` — render `dist/` with content-hashed `assets/boot.<hash>.js` and `assets/app.<hash>.wasm`.
- `blood-watch og [latest.json] [out.png] [--fonts-dir DIR]` — render `og.png` directly from a snapshot.
- `blood-watch verify [--dist-dir DIR] [--site-url URL] [--denylist PATH] [--require-packages]` — check required files, symlinks/dotfiles/extensions, PNG dimensions, WASM binary framing and zero imports, snapshot/history and package-index invariants, CSV formula safety, shell-safe install commands, HTML/CSP/JS sinks, and forbidden patterns.
- `blood-watch serve [--dir DIR] [--host HOST] [--port PORT] [--base PATH]` — serve `dist/` over HTTP/1.1 using the same headers as `_headers`, plus `ETag`/`304`, `/api/search`, `/api/info`, `/<pkg>.md` aliases, and `Accept: text/markdown` when `index.json` is present.
- `blood-watch update [--with-packages] [--skip-deploy] [--deploy-cmd CMD] [collect args...]` — run `collect` (and `packages` when `--with-packages` is set), `build`, `verify`, and optionally execute `--deploy-cmd` / `DEPLOY_CMD`.

## Package directory (`blood-pkg-index/v1`)

When `<data-dir>/packages.json` exists, `blood-watch build` also emits a no-JS, GitHub-backed package directory (no central registry; `github:owner/repo@tag` stays the logical ID, locked by content hash in `package.lock`):

- **Static outputs** (served by both `blood-watch serve` and static-only `wrangler.jsonc`): `/index.json` (and `/data/packages.json`), `/packages/llms.txt`, `/packages/llms-full.txt`, per-package Markdown at each entry's `docs_md_url` (e.g. `/packages/http.md`, `/packages/std.json.md`, `/packages/apps/bgrep.md`, `/packages/github/<owner>/<repo>.md`, with compact top-level `pub` API signatures), and the dark-mode `/packages/` page (SSR + zero-import WASM). Root `/llms.txt` and `/sitemap.xml` link to them automatically.
- **Live endpoints** (in `blood-watch serve`, auto-reloading `index.json` when swapped on disk): `GET /api/search?q=&kind=lib|cli|std&tier=std|official|anomaly|community&official=1&no_ffi=1&pure=1&max_caps=Fs,Net&zero_unsafe=1&toolchain=0.0.22|latest&category=&tagged=1&members=0|1&sort=relevance|stars|updated|name|lines&limit=20&offset=0&format=json|md`, `GET /api/info?id=<id>`, root `/<pkg>.md` and `/github/<owner>/<repo>.md` aliases, `ETag` / `If-None-Match` (`304`), and `Accept: text/markdown` content negotiation. Static-only `wrangler.jsonc` does not run `/api/*` or `Accept` negotiation; to expose those on Cloudflare, host `blood-watch serve` behind an origin or add a thin Worker wrapper around the same `core` WASM module. On static-only Cloudflare deploys using `404-page`, Cloudflare also applies matching `_headers` rules (such as `Content-Type: text/markdown; charset=utf-8`) to missing `/packages/*.md` URLs.
- **Authority & status notes:** `caps: []` is a compile-time capability ceiling, **not** a security or OS sandbox (`caps_declared` separates `caps: []` from omitted `caps` under Model B; `pure=1` requires `caps_declared && caps == [] && !allow_ffi` and cannot combine with `max_caps`). Blood has no `unsafe` blocks; `unsafe_status` tracks references to `std.Unsafe` (Decision D4). `blood install` is labeled `planned` until it ships in a Blood release, and `dev`-only first-party packages are marked `availability: "dev"`.

## Subpath hosting (`SITE_URL`)

Set `SITE_URL` (or `--site-url`) to rewrite generated links and CSS URLs for a path prefix such as `https://blood-lang.org/watch` (segments are restricted to `[A-Za-z0-9._~-]`):

```sh
./.local/blood-watch build --site-url https://blood-lang.org/watch --dist-dir dist
./.local/blood-watch verify --site-url https://blood-lang.org/watch --dist-dir dist
./.local/blood-watch serve --dir dist --base /watch --port 4173
```

The output in `dist/` stays flat and the generated `_headers` rules stay anchored at `/`. To serve a subpath build in production, put it behind a reverse proxy or router that strips the prefix (and applies equivalent headers if your host does not evaluate `_headers` after stripping), just as `blood-watch serve --base /watch` does locally. Cloudflare Workers Static Assets does not strip route prefixes on its own, so `wrangler.jsonc` below is for root-path deployments.

## Denylist (`BLOOD_WATCH_DENYLIST`)

`blood-watch verify` runs generic checks for local home paths, local/file URLs, credential prefixes, and internal IDs. To also block site-specific strings before publishing, pass `--denylist PATH` or set `BLOOD_WATCH_DENYLIST` (one case-insensitive substring per line; blank lines and `#` comments are ignored). If neither is set and `.local/denylist.txt` exists (gitignored), `verify` loads it automatically and reports only the matching line number.

## Deploy

The built `dist/` directory is static and includes a generated `_headers` file (CSP, security headers, cache rules, CORS on `/data/*`, and `application/wasm` on `/assets/*.wasm`). Deploy a root-path build to Cloudflare Workers Static Assets with `wrangler.jsonc`:

```sh
npx wrangler deploy
```

Because `wrangler.jsonc` uses static assets only (no Worker script), it does not perform the canonical-host or HTTP-to-HTTPS 301 redirect itself. When attaching a custom domain or extra hostnames, enable HTTPS redirection in Cloudflare (Always Use HTTPS) and add a Redirect Rule (or a `_redirects` file in `dist/`) for any non-canonical host.
