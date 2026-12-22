// v0.9.6 Component List / Bill of Materials. Pure and DOM-free: reads the components' own data
// (reference, name, value, symbol product name, package where the definition states it) and the
// jumper wires; nothing is guessed, recognised or invented, and the document is never changed.
// Schematic and physical (breadboard) objects are independent: they are never merged because
// their references match.

import type {
  BomColumnKey,
  BomOptions,
  BomSource,
  ComponentInstance,
  Point,
  SchematicDoc,
  Shape,
  SymbolDef,
  TableColumn,
  TableRow,
  WireEnd,
} from '../../types';
import { jumperRuns } from '../renderer/jumperRender';
import { WIRE_COLORS } from '../../components/ColorPicker';
import { measureText, FONT_FAMILIES } from '../text/textLayout';
import { TABLE_DEFAULT_STYLE, cellPad, makeTable, naturalCompare } from '../table/table';

// The table helpers BOM callers use, from the shared Table Object.
export { naturalCompare, toCsv, toTsv } from '../table/table';

export type GetSym = (id: string) => SymbolDef;
export type BomView = 'schematic' | 'physical';
export type BomKind = 'part' | 'board' | 'instrument' | 'breadboard' | 'jumper';

/** One listed object (a component, or one drawn jumper wire). */
export interface BomItem {
  /** Source object ids (a component id, or the wire ids of one jumper run). */
  src: string[];
  ref: string;
  name: string;
  value: string;
  model: string;
  package: string;
  view: BomView;
  kind: BomKind;
}

/** One line of the list: a single item (detailed) or a group of equal items (grouped). */
export interface BomLine {
  refs: string[];
  name: string;
  value: string;
  model: string;
  package: string;
  qty: number;
  view: BomView;
  src: string[];
}

export interface BomSection {
  view: BomView | null;
  lines: BomLine[];
}

export const DEFAULT_BOM_OPTIONS: BomOptions = { filter: 'all', mode: 'grouped', boards: true, instruments: true, breadboards: true, jumpers: false };

export const BOM_COLUMN_TITLES: Record<BomColumnKey, string> = {
  ref: 'Reference',
  name: 'Component',
  value: 'Value',
  model: 'Model / Part No.',
  qty: 'Qty',
  package: 'Package',
};

export const VIEW_TITLES: Record<BomView, string> = { schematic: 'Schematic view', physical: 'Physical / breadboard view' };

/** Packages stated by the built-in physical parts' own definitions (name / footprint). */
const STATED_PACKAGES: Record<string, string> = {
  'bb-resistor': 'Axial',
  'bb-diode': 'Axial',
  'bb-zener': 'DO-35',
  'bb-inductor-axial': 'Axial',
  'bb-inductor-radial': 'Radial',
  'bb-led': '5 mm',
  'bb-to92': 'TO-92',
  'bb-mosfet-to220': 'TO-220',
};

const INSTRUMENT_TYPES = new Set(['mego', 'vego', 'zoolark', 'mego-dual']);
const MODULE_CATEGORIES = new Set(['Development Boards', 'Display Modules', 'Sensors & Modules', 'Circuit Modules']);

export function bomKind(sym: SymbolDef): Exclude<BomKind, 'jumper'> {
  if (sym.physical?.kind === 'breadboard') return 'breadboard';
  const t = sym.instrument?.type;
  if (t && INSTRUMENT_TYPES.has(t)) return 'instrument';
  if (t === 'board' || t === 'module' || MODULE_CATEGORIES.has(sym.category)) return 'board';
  return 'part';
}

/** Physical parts and product illustrations are the physical view; symbols and block diagrams the schematic view. */
export const bomView = (sym: SymbolDef): BomView => (sym.physical || sym.representation === 'illustration' ? 'physical' : 'schematic');

export function bomPackage(sym: SymbolDef): string {
  if (sym.physical?.dipPins) return `DIP-${sym.physical.dipPins}`;
  return STATED_PACKAGES[sym.id] ?? '';
}

const END_NAMES: Record<WireEnd, string> = { none: '', bare: 'bare', male: 'male', female: 'female', clip: 'clip' };

function colorName(hex: string | undefined): string {
  if (!hex) return '';
  const h = hex.toLowerCase();
  return WIRE_COLORS.find(([, c]) => c === h)?.[0] ?? h;
}

function componentItem(c: ComponentInstance, sym: SymbolDef): BomItem {
  return {
    src: [c.id],
    ref: c.ref.trim(),
    name: (c.name || sym.name).trim(),
    value: (c.value ?? '').trim(),
    model: (sym.product ?? '').trim(),
    package: bomPackage(sym),
    view: bomView(sym),
    kind: bomKind(sym),
  };
}

/** Is an item of this kind / view listed with these options? */
function listed(it: BomItem, o: BomOptions): boolean {
  if (o.filter === 'schematic' && it.view !== 'schematic') return false;
  if (o.filter === 'physical' && it.view !== 'physical') return false;
  if (it.kind === 'board') return o.boards;
  if (it.kind === 'instrument') return o.instruments;
  if (it.kind === 'breadboard') return o.breadboards;
  if (it.kind === 'jumper') return o.jumpers;
  return true;
}

/**
 * Listed objects of a document: every component (`ids` = null) or those whose id is in `ids`,
 * plus jumper wires (one per drawn run; a run counts when any of its segments is in `ids`).
 * Power symbols, wires, junctions, texts and annotation shapes are never listed.
 */
export function bomItems(doc: SchematicDoc, ids: ReadonlySet<string> | null, getSym: GetSym, o: BomOptions): BomItem[] {
  const out: BomItem[] = [];
  for (const c of doc.components) {
    if (ids && !ids.has(c.id)) continue;
    const sym = getSym(c.symbolId);
    if (sym.isPower) continue;
    const it = componentItem(c, sym);
    if (listed(it, o)) out.push(it);
  }
  if (o.jumpers && o.filter !== 'schematic') {
    for (const run of jumperRuns(doc.wires)) {
      if (ids && !run.wires.some((w) => ids.has(w.id))) continue;
      const ends = [run.start, run.end].map((e) => (e ? END_NAMES[e] : '')).filter(Boolean);
      out.push({
        src: run.wires.map((w) => w.id),
        ref: '',
        name: 'Jumper wire',
        value: colorName(run.wires[0].color),
        model: '',
        package: ends.length === 2 ? `${ends[0]}–${ends[1]}` : ends.join(''),
        view: 'physical',
        kind: 'jumper',
      });
    }
  }
  return out;
}

// ───────────────────────── Sorting and grouping ─────────────────────────

const lineOrder = (a: BomLine, b: BomLine) =>
  naturalCompare(a.refs[0] ?? '', b.refs[0] ?? '') || a.name.localeCompare(b.name) || naturalCompare(a.value, b.value) || a.package.localeCompare(b.package);

function lines(items: BomItem[], mode: BomOptions['mode']): BomLine[] {
  const out: BomLine[] = [];
  if (mode === 'detailed') {
    for (const it of items) out.push({ refs: it.ref ? [it.ref] : [], name: it.name, value: it.value, model: it.model, package: it.package, qty: 1, view: it.view, src: [...it.src] });
  } else {
    // Equal type (name), value, model and package; schematic and physical never share a line.
    const groups = new Map<string, BomLine>();
    for (const it of items) {
      const k = JSON.stringify([it.view, it.name, it.value, it.model, it.package]);
      const g = groups.get(k);
      if (g) {
        if (it.ref) g.refs.push(it.ref);
        g.qty++;
        g.src.push(...it.src);
      } else {
        const l: BomLine = { refs: it.ref ? [it.ref] : [], name: it.name, value: it.value, model: it.model, package: it.package, qty: 1, view: it.view, src: [...it.src] };
        groups.set(k, l);
        out.push(l);
      }
    }
    for (const l of out) l.refs.sort(naturalCompare);
  }
  return out.sort(lineOrder);
}

/** The list: one section, or one per view (schematic first) when separated. */
export function bomSections(items: BomItem[], o: BomOptions): BomSection[] {
  if (o.filter !== 'separate') return [{ view: null, lines: lines(items, o.mode) }];
  return (['schematic', 'physical'] as const)
    .map((v) => ({ view: v, lines: lines(items.filter((i) => i.view === v), o.mode) }))
    .filter((s) => s.lines.length);
}

/** Columns to show: Model / Package only when some line has one. */
export function bomColumns(sections: BomSection[]): BomColumnKey[] {
  const all = sections.flatMap((s) => s.lines);
  const cols: BomColumnKey[] = ['ref', 'name', 'value'];
  if (all.some((l) => l.model)) cols.push('model');
  cols.push('qty');
  if (all.some((l) => l.package)) cols.push('package');
  return cols;
}

export function cellOf(l: BomLine, k: BomColumnKey): string {
  switch (k) {
    case 'ref':
      return l.refs.join(', ');
    case 'name':
      return l.name;
    case 'value':
      return l.value;
    case 'model':
      return l.model;
    case 'qty':
      return String(l.qty);
    case 'package':
      return l.package;
  }
}

// ───────────────────────── Canvas table (the shared Table Object) ─────────────────────────

const ALIGN: Partial<Record<BomColumnKey, 'center'>> = { qty: 'center' };

/** A generated row: keyed cells from the line, custom (unkeyed) cells empty, `gen` remembered. */
function genRow(l: BomLine, keys: readonly (BomColumnKey | undefined)[]): TableRow {
  const gen: Partial<Record<BomColumnKey, string>> = {};
  const cells = keys.map((k) => {
    if (!k) return '';
    const v = cellOf(l, k);
    gen[k] = v;
    return v;
  });
  return { cells, src: [...l.src], gen };
}

const sectionRow = (view: BomView, n: number): TableRow => ({ cells: [VIEW_TITLES[view], ...Array.from({ length: n - 1 }, () => '')], section: true, view });

/** Table rows (sections become full-width heading rows); every generated row records `gen`. */
export function bomRows(sections: BomSection[], cols: readonly (BomColumnKey | undefined)[]): TableRow[] {
  const rows: TableRow[] = [];
  for (const s of sections) {
    if (s.view) rows.push(sectionRow(s.view, cols.length));
    for (const l of s.lines) rows.push(genRow(l, cols));
  }
  return rows;
}

/** Everything a BOM needs, from a document and a source description. */
export function buildBom(doc: SchematicDoc, source: BomSource, getSym: GetSym) {
  const ids = source.scope === 'selection' ? new Set(source.ids) : null;
  const items = bomItems(doc, ids, getSym, source.options);
  const sections = bomSections(items, source.options);
  const cols = bomColumns(sections);
  return { items, sections, cols, rows: bomRows(sections, cols), count: items.length };
}

/**
 * A new BOM table (the ordinary Table Object) with its top-left at `at`: each column as wide as
 * its longest text (within limits), every row the same height, default look.
 */
export function createBomTable(source: BomSource, cols: BomColumnKey[], rows: TableRow[], at: Point, id: string): Shape {
  const style = { ...TABLE_DEFAULT_STYLE };
  const font = FONT_FAMILIES.sans;
  const pad = cellPad(style.fontSize);
  const columns: TableColumn[] = cols.map((k, i) => {
    const title = BOM_COLUMN_TITLES[k];
    let w = measureText(title, style.fontSize, font, true, false);
    for (const r of rows) if (!r.section) w = Math.max(w, measureText(r.cells[i] ?? '', style.fontSize, font, false, false));
    const width = Math.round(Math.min(k === 'ref' ? 160 : 200, Math.max(28, w + 2 * pad + 2)));
    return { title, width, key: k, ...(ALIGN[k] ? { align: ALIGN[k] } : {}) };
  });
  return makeTable(columns, rows, at, id, { bom: source });
}

export interface RefreshResult {
  shape: Shape;
  /** Rows added, removed or with changed cells. */
  changed: number;
  added: number;
  removed: number;
  /** Source objects that no longer exist. */
  missing: number;
  /** Cells edited by hand whose generated value changed (kept when `keepEdits`, else replaced). */
  conflicts: number;
}

/** Which view a (possibly older) section row stands for. */
function sectionView(r: TableRow): BomView | null {
  if (!r.section) return null;
  if (r.view) return r.view;
  return r.cells[0] === VIEW_TITLES.schematic ? 'schematic' : r.cells[0] === VIEW_TITLES.physical ? 'physical' : null;
}

/**
 * Refresh BOM: re-read the table's sources (by object id, never by label) with its own options.
 * Generated rows are matched to the new lines by shared source ids and updated in place, so the
 * table keeps its row order, its manual rows, its custom (unkeyed) columns and their cells, column
 * titles, widths, alignment, styling and row height. New lines are inserted next to their
 * neighbours in the generated order; lines whose sources are gone are removed. A generated cell
 * edited by hand (it differs from `gen`) is kept while its generated value is unchanged; when the
 * generated value changed it is a conflict: replaced, or kept with `keepEdits`.
 */
export function refreshBomTable(doc: SchematicDoc, s: Shape, getSym: GetSym, keepEdits = false): RefreshResult | null {
  const t = s.table;
  if (!t?.bom) return null;
  const present = new Set([...doc.components.map((c) => c.id), ...doc.wires.map((w) => w.id)]);
  const missing = t.bom.scope === 'selection' ? t.bom.ids.filter((i) => !present.has(i)).length : 0;
  const source: BomSource = t.bom.scope === 'selection' ? { ...t.bom, ids: t.bom.ids.filter((i) => present.has(i)) } : t.bom;
  const { sections } = buildBom(doc, source, getSym);
  const keys = t.columns.map((c) => c.key);
  const old = t.rows;

  // Match every new line to the unused old generated row sharing most source ids.
  const bySrc = new Map<string, number[]>();
  old.forEach((r, i) => {
    if (!r.section && r.src?.length) for (const id of r.src) bySrc.set(id, [...(bySrc.get(id) ?? []), i]);
  });
  const used = new Set<number>();
  const news: { line: BomLine; view: BomView | null; old: number }[] = [];
  for (const sec of sections)
    for (const line of sec.lines) {
      const score = new Map<number, number>();
      for (const id of line.src) for (const i of bySrc.get(id) ?? []) if (!used.has(i)) score.set(i, (score.get(i) ?? 0) + 1);
      let best = -1;
      for (const [i, n] of score) if (best < 0 || n > score.get(best)! || (n === score.get(best)! && i < best)) best = i;
      if (best >= 0) used.add(best);
      news.push({ line, view: sec.view, old: best });
    }

  let conflicts = 0;
  let updatedRows = 0;
  const updated = new Map<number, { row: TableRow; k: number }>();
  news.forEach((n, k) => {
    if (n.old < 0) return;
    const o = old[n.old];
    const gen: Partial<Record<BomColumnKey, string>> = {};
    const cells = t.columns.map((c, j) => {
      const cur = o.cells[j] ?? '';
      if (!c.key) return cur;
      const nv = cellOf(n.line, c.key);
      gen[c.key] = nv;
      const g = o.gen?.[c.key];
      if (g !== undefined && cur !== g) {
        // Edited by hand: the edit stands while the generated value is unchanged.
        if (nv === g || nv === cur) return cur;
        conflicts++;
        return keepEdits ? cur : nv;
      }
      return nv;
    });
    if (cells.some((c, j) => c !== (o.cells[j] ?? ''))) updatedRows++;
    updated.set(n.old, { row: { ...o, cells, src: [...n.line.src], gen }, k });
  });

  // The old order, updated in place; rows and sections whose sources are gone dropped.
  const views = new Set(sections.map((x) => x.view).filter((v): v is BomView => !!v));
  type Entry = { row: TableRow; k?: number; sec?: BomView };
  const out: Entry[] = [];
  const seenSec = new Set<BomView>();
  let removed = 0;
  old.forEach((r, i) => {
    const sv = sectionView(r);
    if (r.section) {
      if (sv && views.has(sv) && !seenSec.has(sv)) {
        seenSec.add(sv);
        out.push({ row: r, sec: sv });
      } else if (!sv) out.push({ row: r });
    } else if (r.src?.length) {
      const u = updated.get(i);
      if (u) out.push({ row: u.row, k: u.k });
      else removed++;
    } else out.push({ row: r });
  });

  // New lines go after the previous line of their section, else after its heading, else before
  // the next line of their section, else at the end (a missing heading is added first).
  let added = 0;
  news.forEach((n, k) => {
    if (n.old >= 0) return;
    const row = genRow(n.line, keys);
    added++;
    const sameSec = (m: number) => news[m].view === n.view;
    const at = (m: number) => out.findIndex((e) => e.k === m);
    for (let m = k - 1; m >= 0 && sameSec(m); m--) {
      const i = at(m);
      if (i >= 0) return void out.splice(i + 1, 0, { row, k });
    }
    if (n.view) {
      const i = out.findIndex((e) => e.sec === n.view);
      if (i >= 0) return void out.splice(i + 1, 0, { row, k });
    }
    for (let m = k + 1; m < news.length && sameSec(m); m++) {
      const i = at(m);
      if (i >= 0) return void out.splice(i, 0, { row, k });
    }
    if (n.view && !out.some((e) => e.sec === n.view)) out.push({ row: sectionRow(n.view, t.columns.length), sec: n.view });
    out.push({ row, k });
  });

  const rows = out.map((e) => e.row);
  const rh = s.h / (old.length + 1);
  return {
    shape: { ...s, h: rh * (rows.length + 1), table: { ...t, rows, bom: source } },
    changed: updatedRows + added + removed,
    added,
    removed,
    missing,
    conflicts,
  };
}
