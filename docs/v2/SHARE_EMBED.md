# Share Project and Embed (V2)

Status: implemented and tested **locally** on `develop/v2`. Not deployed. A link that works on
`localhost` proves nothing about a public website until that website serves this build (see
"Hosting" below).

## Share Project

Toolbar → **Share** opens the Share dialog: a title, the link, **Copy Link**, who can see it, and
the **Embed** tab.

### How a link works

- The project travels **inside the link**, in the URL fragment: `<app>/#share=s1.<payload>`.
  Browsers never send the fragment to a server, so nothing is uploaded, logged or stored by us.
  No accounts, no database, no new service.
- Payload: `s1.` + base64url(deflate-raw(JSON)). The JSON envelope is
  `{ eimShare: 1, title, project, lib? }`, where `project` is the ordinary project file object
  (`serializeProject` with default settings, without the reference image).
- What travels: the drawing (parts, wires, texts, shapes, images, probes, simulation setup,
  explanation, the symbol definitions it uses). What never travels: the file name, preferences,
  autosave, My Library as a whole, any other browser storage.
- **Library definitions.** Projects embed the official definitions they use (EIM instrument
  artwork is large: Zoolark alone would exceed the link limit). A definition identical to the
  sender's Standard / EIM Library is left out and listed in `lib` with a content hash (FNV-1a of
  its project-file JSON). The recipient's app puts its own copy back **only when the hash
  matches**. A different library version is refused with a message; it is never replaced by a
  look-alike (artwork and pin positions would silently change). Definitions that differ from the
  library (older projects) always travel in full.
- A link is a **snapshot**: later changes to the project need a new link.

### Limits and messages (nothing is silently truncated)

| Limit | Value | Behaviour |
|---|---|---|
| Link payload | 120 000 characters (`MAX_SHARE_CHARS`) | Larger projects: the dialog says so and offers no link (images take the most room; Save and send the file instead). |
| Long-link warning | 8 000 characters (`LONG_LINK_CHARS`) | Link still made; the dialog warns that some mail / chat apps may shorten it. |
| Unpacked size | 4 MB (`MAX_SHARE_JSON`) | Decompression is streamed and **cancelled** as soon as it passes the limit (decompression bombs). |

Typical sizes: Example Library projects make links of about 2–6 k characters.

### Recipient

- The link opens an **untitled, editable copy** with the title as its name. The recipient can view,
  run DC / transient (results are recalculated, never carried in the link), operate instruments,
  edit, **Save a copy** (a project file) and **Reset** to the snapshot. The sender's project is
  never touched.
- **Autosave is off while a shared copy is open** (the bar says "not autosaved"), so the
  recipient's own autosaved work is never replaced. It resumes when another document is opened
  (New, Open, an example): exactly as opening any file.
- A damaged, truncated, foreign or too-large link shows a readable message and restores the
  recipient's own session.
- Pasting another `#share=` link into the same tab asks before replacing unsaved work.

### Safety of untrusted links

1. Prefix / version and length checked before decoding; only base64url characters accepted.
2. Decompression limited (above); UTF-8 decoded in fatal mode; JSON parsed; envelope checked.
3. The project goes through `parseProject`, the same defensive parser as opened files: ids,
   numbers and enumerations validated; symbol bodies through `sanitizeFragment`; images, equations
   and tables through their own sanitisers (`parseImages`, `parseShape`, `parseTable`);
   explanations through `parseExplanation` (text only, lengths and counts limited).
4. Explanations are rendered as React text (a small Markdown subset) and TeX through MathJax into
   sanitised SVG: no HTML from a link is ever inserted.
5. Library definitions are restored only from the recipient's own library (hash match).

Tests: `src/share/shareLink.test.ts` (round trip, privacy of the envelope, limits, decompression
bomb, damaged / foreign links, script and event-handler removal, library hashes).

## Embed

The Embed tab of the Share dialog makes an `<iframe>` snippet:

```
<app>/?embed=1&mode=<viewer|interactive|editor>&show=<options>#share=s1.<payload>
```

- **Modes**
  - *Viewer*: look, pan, zoom, run the simulation and read results. Nothing can change.
  - *Interactive*: also operate switches, buttons, potentiometers and instrument controls while
    simulating. Nothing else can change.
  - *Editor*: the full editing tools. Nothing is saved; **Open in Circuit Studio** keeps a copy.
- **Show options**: Schematic, Breadboard, Explanation, Simulation controls, Instrument controls,
  Waveforms, Measurement results, Open in Circuit Studio. Schematic / Breadboard select the views
  of an Example Library project (others are shown whole).
- **Bar**: title, Run, Explanation, Reset, Full screen, Open in Circuit Studio (opens the current
  state as a shared copy in a new tab).
- Size: width / height and responsive width (100 % up to the given width). Live preview, Copy HTML,
  Copy Direct Link.
- An embed **never** restores the session, autosaves, or loads My Library.
- Read-only modes are enforced in depth: canvas input (left drag pans; in interactive mode a click
  operates a control only while simulating), keyboard (only fit / zoom keys), drop, and a store
  commit guard (`embedAllows`: viewer refuses every edit; interactive accepts only changes of
  component settings, i.e. switch positions, wiper, instrument settings).
- When the full application (not an embed) is itself framed by another page, a notice suggests
  opening it in its own tab.

Tests: `src/share/embed.test.ts`; `e2e/share-embed.mjs` builds a separate local test page
(`file://`) with two demos, **RC Low-Pass (viewer)** and **NE555 Astable (interactive, schematic
only)**, and checks the bar, show options, simulation, read-only enforcement, Reset, Open in
Circuit Studio and that no autosave is written.

## Configuration

| Setting | Purpose | Default |
|---|---|---|
| `VITE_PUBLIC_URL` | Absolute address of the ONE public website that links and embed snippets point to | the address the app is served from |
| `VITE_PRODUCT_NAME`, `VITE_PRODUCT_STAGE` | Interface name and stage | EIM Circuit Studio, Beta |
| `VITE_STORAGE_NS` | Browser storage namespace | `schematic-lite` |
| base path (`vite build --base`) | Where the app is served | per build script |

## Hosting (for the deployment, not done)

Nothing here has been deployed. When the owner approves deploying V2 to the single public website:

1. Build with `VITE_PUBLIC_URL` set to that website's app address, and the matching base path.
2. **Frame permissions only for the embed route.** The embed is the same `index.html` with
   `?embed=1`. Keep the site's existing frame protection (e.g. `X-Frame-Options: SAMEORIGIN` /
   `Content-Security-Policy: frame-ancestors 'self'`) for every response, and relax it only for
   requests whose query has `embed=1`. Static `_headers` files cannot match query strings, so
   this needs a small rule at the edge (a Cloudflare Transform Rule or Worker condition on
   `http.request.uri.query contains "embed=1"` that sets `Content-Security-Policy:
   frame-ancestors *` or a list of allowed domains). This is a production infrastructure change
   and needs the owner's authorization; it has not been made. The current static sites send no
   frame headers (`public/_headers`, `deploy/eim/_headers`), so do not add a global
   `frame-ancestors *`.
3. Verify on the deployed site: a link opens in a private window on another device; an embed
   works from a page on another domain; the full app is refused (or shows the notice) where it
   should be.

Until then: **public share and embed availability is not claimed.**
