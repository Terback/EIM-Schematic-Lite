# Moving My Library to another site or computer

**My Library** (your imported SVGs, IC Builder parts and duplicated symbols) and your autosaved work
are stored **in your browser, separately for each website address**. So symbols you made while
running EIM Schematic Lite on your own computer (`http://localhost:…`) do not appear on the online
version at <https://terback.github.io/EIM-Schematic-Lite/>, and the online version's library does
not appear in another browser or on another computer.

Move them with a library file. Nothing is uploaded anywhere: the file goes from one browser to
another through your own computer.

## Export from the old site

1. Open EIM Schematic Lite where your symbols are (for example `http://localhost:5173`).
2. In the left panel, find **My Library** and click **Export…**.
3. Keep all symbols ticked (or choose some), optionally change the library name, and click
   **Export**. Your browser downloads a file such as `My-Library.library.json`.

To move a single symbol instead, use its `⋯` button → **Export symbol…** (`.symbol.json`).

## Import on the new site

1. Open the new site, e.g. <https://terback.github.io/EIM-Schematic-Lite/>.
2. In **My Library**, click **Import…** → **Choose file…** and pick the `.library.json` (or
   `.symbol.json`) file.
3. The list shows each symbol. If a symbol with the same id already exists you can choose:
   - **Replace mine** — overwrite the existing My Library symbol with the imported one;
   - **Keep both** — import a copy under a new id (named “… (copy)”);
   - **Skip** — keep the existing one.

   Standard Library symbols are never replaced (only *Keep both* or *Skip* is offered).
4. Click **Import**. A summary lists what was imported, replaced, kept as a copy, skipped or
   rejected. Nothing already in My Library is deleted.

Files containing scripts, event handlers, links to external resources or invalid numbers are
rejected with a reason.

## Projects

Move drawings with **Save** (`Ctrl+S`) on the old site and **Open** (`Ctrl+O`) on the new one.
Projects contain the definitions of the symbols they use, so a project opens correctly even before
you import your library. When a project is opened, its custom symbols that are not yet in My Library
are added to it automatically.

## Good to know

- Clearing your browser's site data for an address deletes My Library and the autosave for that
  address. Keep an exported `.library.json` as a backup.
- Private / incognito windows start with an empty library and forget it when closed.
