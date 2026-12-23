# V2 local release candidate, single-website deployment and rollback

Status (2026-12-20): **V2.1.0 public beta (EEDraw, Lesson Recorder)** released by the procedure in
section 2 with the owner's authorization (`develop/v2.1` merged into `main`, tag `v2.1.0`).
Earlier releases: `v2.0.1`, `v2.0.0`, `v1.0.0`. Recovery tags: `checkpoint-v2.0.1-production`
(V2.0.1 as deployed, before V2.1), `checkpoint-v2.0.0-production`, `checkpoint-v2-pre-release`, and
`v1.0.0` / branch `stable/v1.0.0` (8d56ab9, V1). Tags must be plain `vX.Y.Z`: `deploy-eim.yml`
rejects `v2.0.0-beta.1` and similar; the Beta stage is shown in the app (badge) and in the release
notes.

## 1. Run the release candidate locally (no session needed)

From a clone of the repository:

```
git fetch origin
git checkout develop/v2            # or the recovery tag, e.g. checkpoint-v2-rc-local
npm ci
npm run build                      # type check + production build into dist/
npx vite preview --port 4173 --strictPort
```

Open http://localhost:4173/EIM-Schematic-Lite/ (the preview serves `dist/` exactly as GitHub Pages
would). To try the EIM website path instead: `npm run build:eim && npm run preview:eim`, then
http://localhost:4318/eedraw/.

Release checks (all were run for this candidate; see CHANGELOG):

```
npm run library:validate && npm run typecheck && npm test
# browser checks (Microsoft Edge + playwright-core, see e2e/acceptance.mjs header):
node e2e/example-library.mjs http://localhost:4173/EIM-Schematic-Lite/ output/example-library
node e2e/share-embed.mjs     http://localhost:4173/EIM-Schematic-Lite/ output/share-embed
node e2e/rc.mjs              http://localhost:4173/EIM-Schematic-Lite/ output/rc
```

## 2. One public website

There is ONE public product website. No separate Beta site, subdomain or second application is
created. V2 replaces V1 at that address only after the owner approves it.

Configuration of a V2 build for the website (all build settings, nothing hard-coded):

| Setting | Value for the website build |
|---|---|
| base path | the website's app path (`--base=/eedraw/` for the EIM website since V2.1.6, as `build:eim`) |
| `VITE_PUBLIC_URL` | the website's absolute app address (share links and embed snippets point there) |
| `VITE_PRODUCT_NAME` / `VITE_PRODUCT_STAGE` | `EIM Circuit Studio` / `Beta` (or empty stage at final release) |
| `VITE_STORAGE_NS` | keep `schematic-lite` so V2 finds the users' V1 autosave, preferences and My Library |

### Procedure (when approved by the owner)

1. Merge `develop/v2` into `main` (owner's approval; this is what makes it production).
2. Bump `package.json` / `package-lock.json`, add the CHANGELOG entry, create an annotated
   `vX.Y.Z` tag on `main` and push it. The existing `deploy-eim.yml` deploys tagged releases to the
   EIM website; `deploy.yml` deploys `main` to GitHub Pages. No workflow change is needed for the
   application itself.
3. Embeds need frame permission for the embed route only (`docs/v2/SHARE_EMBED.md`, "Hosting"):
   an edge rule on `embed=1` set by someone authorised for the Cloudflare zone. Without it,
   links work and embeds work only where the site sends no frame headers.
4. Verify on the live site: start page, Examples, a DC and a transient run, Share link opened in a
   private window on another device, an embed from a page on another domain, V1 projects open.

**Blocker (documented, not worked around):** the Cloudflare credentials exist only in the GitHub
environment `eim-website`, which allows `main` and `v*` tags only. Deploying V2 therefore
requires the merge and release decision above; there is no authorised way to deploy V2 from
`develop/v2`, and none was attempted.

## 3. Rollback

### To the previous V2 release (e.g. V2.1.0 → V2.0.1)

- **EIM website:** Actions → *Deploy to EIM website* → Run workflow (branch `main`) → tag
  `v2.0.1`. It redeploys that release's build.
- **GitHub Pages:** create a new commit on `main` that restores the previous release
  (`git revert -m 1 <merge commit>` of the release merge) and push; never force-push `main`.
  `checkpoint-v2.0.1-production` marks the V2.0.1 content.
- The Lesson Recorder keeps a finished recording in the site's private browser storage
  (`schematic-lite-recordings`); an older version ignores it. Projects, links and embeds do not
  change between V2.0.1 and V2.1.0.

### To v1.0.0

- **EIM website:** Actions → *Deploy to EIM website* → Run workflow (branch `main`) → tag `v1.0.0`.
  The workflow redeploys that release (the same mechanism as the tested v0.9.5 rollback).
  Immediate removal: delete the Workers Routes (`/eedraw/` and `/schematiclite/` return to
  WordPress). Since V2.1.6 any tag deployed this way is built at `/eedraw/`.
- **GitHub Pages:** it deploys `main`. To roll back, restore `main` to the V1 content with a new
  commit (e.g. `git revert` of the merge) and push; never force-push `main`. `stable/v1.0.0` and
  tag `v1.0.0` (8d56ab9) are the reference.
- Users' data: V2 uses the same storage keys (`schematic-lite:*`, IndexedDB `schematic-lite`), so
  rolling back keeps autosave, preferences and My Library.

## 4. V1 / V2 project compatibility

- V1 opens V2 project files: the file format id and schema are unchanged, and V1's parser ignores
  fields it does not know.
- **V1 drops V2-only data when it saves a V2 project**: probes, simulation setup (`simSetup`),
  waveform settings (`config.wave`), explanations, and the V2 component settings V1 does not
  know: SPST / SPDT switch states (`switchClosed`, `switchThrow`) and potentiometer wipers
  (`wiper`). The slide-switch knob (`switchPosition`) already existed in V1 and is kept.
  (Checked against `parseInstrumentConfig` and `serializeProject` of v1.0.0.) The drawing itself (parts, wires, texts, shapes) is kept.
  Battery packs (`bb-battery-*`) and other V2-only built-in parts are unknown to V1 and show as
  unresolved symbols there.
- V2 opens every V1 project unchanged; Design Mode output is byte-identical to v1.0.0
  (`src/regression/v1Golden.test.ts`).
- Share links and embeds exist only in V2; a V1 site ignores `#share=` and `?embed=`.
