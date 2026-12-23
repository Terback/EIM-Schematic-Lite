# EIM website deployment

EEDraw (formerly EIM Schematic Lite) is published in two places from the same releases:

| Site | URL | How it is deployed |
|---|---|---|
| GitHub Pages | https://terback.github.io/EIM-Schematic-Lite/ | `.github/workflows/deploy.yml`, on every push to `main` (unchanged) |
| EIM website | https://eimtechnology.com/eedraw/ | `.github/workflows/deploy-eim.yml`, on every release tag `vX.Y.Z` |

`https://www.eimtechnology.com/eedraw/` already redirects (301, path kept) to the bare domain
through the website's existing www → bare-domain redirect. That redirect is not changed and no
`www` route is needed.

**Former address (V2.1.5 and earlier): `/schematiclite/`.** Since V2.1.6 the Worker answers every
`/schematiclite` and `/schematiclite/…` request with a **301** to the same subpath under
`/eedraw/`, query string kept (`deploy/eim/_redirects`). Browsers keep the `#fragment`, so old
share links (`/schematiclite/#share=…`) and old embeds (`/schematiclite/?embed=1&mode=…`) keep
working. The two `/schematiclite` routes must therefore stay in place (see "URL migration to
/eedraw/" below). Browser storage belongs to the origin, not the path: autosave, preferences and
My Library saved at `/schematiclite/` are found at `/eedraw/`.

## How it works

- The website (WordPress) stays exactly as it is. A Cloudflare **Worker with static assets**
  (`eim-schematic-lite`, no script) answers only the paths `/eedraw`, `/eedraw/*`, `/schematiclite` and
  `/schematiclite/*` on `eimtechnology.com`, through four Worker **routes created by hand** in the
  Cloudflare dashboard.
  Everything else still goes to WordPress.
- `deploy/eim/wrangler.jsonc` defines the Worker and **no routes**: Wrangler only changes routes
  that are listed in its config, so deployments never touch website routing and the API token
  needs **no zone permission**.
- `npm run build:eim` builds with base `/eedraw/` and assembles the upload folder `dist-eim/`
  (`deploy/eim/assemble.mjs`: app under `eedraw/`, `_headers` and `_redirects` at the root).
  The assembler refuses a build that was not made for `/eedraw/`.
- Worker behaviour: `/eedraw` → `/eedraw/` redirect; `/schematiclite[/…]` → 301 `/eedraw/[…]`; missing files are a plain 404
  from the Worker (never a WordPress page); `assets/*` are cached for a year (hashed names),
  `index.html` is revalidated; `nosniff` and `strict-origin-when-cross-origin` headers.
- The workflow deploys only **official releases**: an annotated `vX.Y.Z` tag whose commit is on
  `main`. It runs the same checks as GitHub Pages (library validation, type check, unit tests)
  before building, uses a pinned Wrangler version, and finally checks that every URL in
  `EIM_CHECK_URLS` serves the new build.

## One-time setup

This records the original launch (V0.9.6, at `/schematiclite/`). Since V2.1.6 the app path is
`/eedraw/`: see "URL migration to /eedraw/" for the routes and rule that apply now.

### 1. Cloudflare: workers.dev subdomain

Cloudflare dashboard → **Workers & Pages**. If the account has never used Workers, choose a
`workers.dev` subdomain when asked (e.g. `eimtechnology`). The staging address will be
`https://eim-schematic-lite.<subdomain>.workers.dev/schematiclite/`.

### 2. Cloudflare: API token (minimum permissions)

My Profile → **API Tokens** → Create Token → **Create Custom Token**:

| Field | Value |
|---|---|
| Token name | `GitHub Actions – EIM Schematic Lite` |
| Permissions | **Account** · **Workers Scripts** · **Edit** (this one line only) |
| Account Resources | Include · *the EIM Technology account* |
| Zone Resources | none (the token needs no zone access) |
| Client IP Address Filtering | leave empty (GitHub runners have changing addresses) |
| TTL | optional; if you set an end date, note it for rotation |

Copy the token once (it is shown only once). Also copy the **Account ID** (Workers & Pages
overview, right-hand side, or any zone's Overview page).

This token can upload and configure Workers in that account, but cannot change DNS, zone
settings, routes, WordPress or anything else on the website.

### 3. GitHub: environment, secrets and variable

Repository **Settings → Environments → New environment** `eim-website`:

- **Required reviewers**: add yourself (for the first launch only; removed in step 7).
- **Deployment branches and tags** → *Selected branches and tags* → add a **branch** rule `main`
  and a **tag** rule `v*`.
- **Environment secrets**:
  - `CLOUDFLARE_API_TOKEN` = the token from step 2
  - `CLOUDFLARE_ACCOUNT_ID` = the account ID

Repository **Settings → Secrets and variables → Actions → Variables** → New repository variable:

- `EIM_CHECK_URLS` = `https://eim-schematic-lite.<subdomain>.workers.dev/schematiclite/`

### 4. Merge the deployment configuration

Merge `deploy/eim-website` into `main`. GitHub Pages redeploys (the app is byte-identical).
Nothing is deployed to the EIM website yet.

### 5. Initial deployment (staging on workers.dev)

Actions → **Deploy to EIM website** → **Run workflow** (branch `main`), tag `v0.9.6` → approve the
`eim-website` deployment when GitHub asks. Then check
`https://eim-schematic-lite.<subdomain>.workers.dev/schematiclite/` (the bare workers.dev address
redirects there). The website itself is unchanged at this point.

### 6. Go live (Cloudflare dashboard, zone `eimtechnology.com`)

1. **Rules → Configuration Rules → Create rule** `Schematic Lite: no HTML rewriting`
   - When incoming requests match (custom expression):
     `(http.host eq "eimtechnology.com" and starts_with(http.request.uri.path, "/schematiclite"))`
   - Then: **Rocket Loader: Off**, **Email Obfuscation: Off**. Deploy.
2. **Workers Routes → Add route** (twice), Worker `eim-schematic-lite`:
   - `eimtechnology.com/schematiclite`
   - `eimtechnology.com/schematiclite/*`

   Use exactly these two (not `schematiclite*`, which would also capture `/schematiclite-other`).
   Do not add `www` routes. Leave *Request limit failure mode* at its default.
3. Add the website to the check list: `EIM_CHECK_URLS` =
   `https://eim-schematic-lite.<subdomain>.workers.dev/schematiclite/ https://eimtechnology.com/schematiclite/`
4. Open https://eimtechnology.com/schematiclite/ and https://www.eimtechnology.com/schematiclite/.

No DNS record changes are needed: the existing proxied records for `eimtechnology.com` already
send the traffic through Cloudflare, where the routes apply.

### 7. After a successful launch: automatic releases

Settings → Environments → `eim-website` → **remove the required reviewer** (keep the `main` /
`v*` rule and the secrets). From then on every release updates both sites with no manual step:

1. merge the release into `main` and push `main` → GitHub Pages deploys;
2. push the annotated tag `vX.Y.Z` → the EIM website deploys.

Push `main` before the tag: the EIM workflow refuses a tag that is not yet on `main` (if that
happens, run the workflow by hand with the tag).

## URL migration to /eedraw/ (V2.1.6)

The Worker API token has no zone permission, so routes are added by hand (Cloudflare dashboard,
zone `eimtechnology.com`). Nothing else changes: no DNS, SSL, nameserver, www redirect or other
website rule.

1. **Workers Routes → Add route** (twice), Worker `eim-schematic-lite`:
   - `eimtechnology.com/eedraw`
   - `eimtechnology.com/eedraw/*`

   **Keep** the two `/schematiclite` routes: they carry the permanent redirects.
2. **Rules → Configuration Rules →** `Schematic Lite: no HTML rewriting` → edit the expression to
   cover both paths:
   `(http.host eq "eimtechnology.com" and (starts_with(http.request.uri.path, "/schematiclite") or starts_with(http.request.uri.path, "/eedraw")))`
   (Rocket Loader Off, Email Obfuscation Off, unchanged).
3. Check before the release: `https://eimtechnology.com/eedraw/` answers the Worker's plain 404
   (no WordPress page), while `/schematiclite/` still serves the app.
4. Release v2.1.6 (tag push): `/eedraw/` serves the app, `/schematiclite/…` redirects (301).
5. Repository variable `EIM_CHECK_URLS`: replace `…/schematiclite/` by `…/eedraw/` (the check
   follows redirects, so the old value still passes).

Browser check of the redirects, legacy share links, legacy embeds and (locally, with the old app at
`/schematiclite/`) browser storage: `node e2e/url-migration.mjs https://eimtechnology.com <out>`.

## Search engines (V2.1.7)

- **Sitemap:** https://eimtechnology.com/eedraw/sitemap.xml, written by `assemble.mjs` at each
  deployment (the canonical address only, `lastmod` = deploy date). The WordPress / Yoast sitemaps
  cannot list a page WordPress does not host, so this one is served by the Worker. Submit it once in
  Google Search Console (domain property `eimtechnology.com`): **Sitemaps → Add a new sitemap →**
  `eedraw/sitemap.xml` → Submit.
- **Optional, WordPress (admin access):** list it in Yoast's sitemap index as well, so other search
  engines find it through robots.txt → `sitemap_index.xml`. Add this snippet with a code-snippets
  plugin (or the child theme's `functions.php`), then re-save Yoast → Settings → Site features →
  XML sitemaps (off, save, on, save) to clear its cache:

  ```php
  // EEDraw (Cloudflare Worker at /eedraw/) in the Yoast sitemap index.
  add_filter( 'wpseo_sitemap_index', function ( $items ) {
      return $items . '<sitemap><loc>https://eimtechnology.com/eedraw/sitemap.xml</loc></sitemap>';
  } );
  ```
- Metadata (title, description, canonical, Open Graph, JSON-LD) comes from `vite.config.ts`; the
  check `node e2e/seo.mjs https://eimtechnology.com <out> https://terback.github.io/EIM-Schematic-Lite/`
  verifies it, the sitemap, robots.txt and the old-address redirect on the live site.

## Rollback

- **Older version**: Actions → Deploy to EIM website → Run workflow (branch `main`) → enter an
  older release tag (e.g. `v0.9.5`). Rollback to v0.9.5 was tested; tags from v0.9.3 on have the
  scripts the workflow runs.
- **Take the app off the website** (immediate): delete the four Workers Routes. `/eedraw/` and
  `/schematiclite/` go back to WordPress; nothing else changes. Re-add the routes to restore it.
- **Older tags are built at `/eedraw/`:** a manual run uses the deployment files of `main`, so any
  release (also one older than V2.1.6) is served at `/eedraw/` with the same redirects. To return
  the app itself to `/schematiclite/`, revert the V2.1.6 deployment change on `main` and release.
- GitHub Pages is independent and keeps running throughout.

## Maintenance

- **Token rotation**: create a new token as in step 2, replace the `CLOUDFLARE_API_TOKEN` secret,
  then delete the old token.
- **Wrangler version**: `WRANGLER_VERSION` in `deploy-eim.yml`. Update deliberately; a deploy to
  staging shows whether it still works.
- **Hide the workers.dev address** (optional, after launch): remove it from `EIM_CHECK_URLS`, then
  set `"workers_dev": false` in `deploy/eim/wrangler.jsonc`; it takes effect with the next release.
- **Bot protection**: if Bot Fight Mode or a WAF rule challenges the workflow's final `curl`
  check, the deployment has still happened; the check fails visibly. Do not weaken protection for
  it: remove the challenged URL from `EIM_CHECK_URLS` instead.

## Browser storage and moving projects

Browser storage belongs to the site's origin:

- `terback.github.io` and `eimtechnology.com` keep **separate** autosave, preferences and
  My Library. Nothing is shared or transferred automatically.
- To move work: on the GitHub Pages site use **Save** (`.schematic.json`) and **My Library →
  Export** (`.library.json`); on the EIM site use **Open** and **My Library → Import**.
- On `eimtechnology.com` the app shares its origin's storage (about 5 MB of `localStorage`) with
  the WordPress site. The app's keys are all `schematic-lite:*` (IndexedDB `schematic-lite`), so
  nothing collides. A drawing too large for browser storage shows a one-time autosave warning;
  **Save** always works.

## Local commands

```
npm run build:eim     # build-eim/ (vite) → dist-eim/ (upload folder)
npm run preview:eim   # serve build-eim at http://localhost:4318/eedraw/
npx wrangler@4.173.1 dev --config deploy/eim/wrangler.jsonc   # the Worker itself, locally
```
