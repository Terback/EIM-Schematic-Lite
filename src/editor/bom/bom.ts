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
  ShapeTable,
  SymbolDef,
  TableColumn,
  TableRow,
  WireEnd,
} from '../../types';
import { jumperRuns } from '../renderer/jumperRender';
import { WIRE_COLORS } from '../../components/ColorPicker';
import { measureText, FONT_FAMILIES } from '../text/textLayout';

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

const chunks = (s: string) => s.match(/\d+|\D+/g) ?? [];

/** Natural order: R1, R2, R10 (numbers compared by value); empty strings last. */
export function naturalCompare(a: string, b: string): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  const x = chunks(a);
  const y = chunks(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const p = x[i];
    const q = y[i];
    const np = /^\d/.test(p);
    const nq = /^\d/.test(q);
    if (np && nq) {
      const d = Number(p) - Number(q);
      if (d) return d;
      if (p.length !== q.length) return p.length - q.length;
    } else if (np !== nq) {
      return np ? -1 : 1;
    } else {
      const d = p.localeCompare(q, undefined, { sensitivity: 'base' });
      if (d) return d;
    }
  }
  return x.length - y.length;
}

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

/** Table rows (sections become full-width heading rows). */
export function bomRows(sections: BomSection[], cols: BomColumnKey[]): TableRow[] {
  const rows: TableRow[] = [];
  for (const s of sections) {
    if (s.view) rows.push({ cells: [VIEW_TITLES[s.view], ...cols.slice(1).map(() => '')], section: true });
    for (const l of s.lines) rows.push({ cells: cols.map((k) => cellOf(l, k)), src: l.src });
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

// ───────────────────────── Text output ─────────────────────────

function csvField(s: string): string {
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Comma-separated values (RFC 4180, CRLF); a section heading becomes a row of its own. */
export function toCsv(titles: string[], rows: TableRow[]): string {
  return [titles, ...rows.map((r) => r.cells)].map((r) => r.map(csvField).join(',')).join('\r\n') + '\r\n';
}

/** Tab-separated text for the clipboard (pastes as a table into spreadsheets and documents). */
export function toTsv(titles: string[], rows: TableRow[]): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  return [titles, ...rows.map((r) => r.cells)].map((r) => r.map(clean).join('\t')).join('\n') + '\n';
}

// ───────────────────────── Canvas table ─────────────────────────

export const TABLE_DEFAULT_STYLE = { fontSize: 10, color: '#1f2937', headerBg: '#eef2f7', headerColor: '#111827', stripe: null as string | null };
export const TABLE_BORDER = '#64748b';
export const TABLE_STRIPE = '#f5f7fa';
/** Row height for a font size (header and data rows share it). */
export const rowHeightFor = (fontSize: number) => Math.round(fontSize * 2 * 10) / 10;
/** Cell padding (left / right) for a font size. */
export const cellPad = (fontSize: number) => Math.max(2, fontSize * 0.55);

const ALIGN: Partial<Record<BomColumnKey, 'center'>> = { qty: 'center' };

/**
 * A new BOM table shape with its top-left at `at`: each column as wide as its longest text (within
 * limits), every row the same height. Default style: white, thin slate grid, light header.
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
  const rh = rowHeightFor(style.fontSize);
  const table: ShapeTable = { columns, rows, style, bom: source };
  return {
    id,
    type: 'table',
    x: at.x,
    y: at.y,
    w: columns.reduce((a, c) => a + c.width, 0),
    h: rh * (rows.length + 1),
    rotation: 0,
    stroke: TABLE_BORDER,
    strokeWidth: 1,
    dash: 'solid',
    fill: '#ffffff',
    fillOpacity: 1,
    layer: 'front',
    table,
  };
}

export interface RefreshResult {
  shape: Shape;
  /** Rows whose cells differ from before (added, removed or changed). */
  changed: number;
  /** Source objects that no longer exist. */
  missing: number;
}

/**
 * Refresh BOM: re-read the table's sources (by id) with its own options and rewrite the
 * generated rows. Column titles, widths, alignment, styling, position and row height are kept;
 * the cells are regenerated (manual edits to them are replaced). Missing sources are dropped.
 */
export function refreshBomTable(doc: SchematicDoc, s: Shape, getSym: GetSym): RefreshResult | null {
  const t = s.table;
  if (!t?.bom) return null;
  const present = new Set([...doc.components.map((c) => c.id), ...doc.wires.map((w) => w.id)]);
  const missing = t.bom.scope === 'selection' ? t.bom.ids.filter((i) => !present.has(i)).length : 0;
  const source: BomSource = t.bom.scope === 'selection' ? { ...t.bom, ids: t.bom.ids.filter((i) => present.has(i)) } : t.bom;
  const { sections } = buildBom(doc, source, getSym);
  // Fill the table's own columns by key (a column without a key keeps its cells empty).
  const keys = t.columns.map((c) => c.key);
  const rows: TableRow[] = [];
  for (const sec of sections) {
    if (sec.view) rows.push({ cells: t.columns.map((_, i) => (i === 0 ? VIEW_TITLES[sec.view!] : '')), section: true });
    for (const l of sec.lines) rows.push({ cells: keys.map((k) => (k ? cellOf(l, k) : '')), src: l.src });
  }
  const sig = (r: TableRow) => JSON.stringify([r.section ?? false, r.cells]);
  const before = new Map<string, number>();
  for (const r of t.rows) before.set(sig(r), (before.get(sig(r)) ?? 0) + 1);
  let same = 0;
  for (const r of rows) {
    const n = before.get(sig(r)) ?? 0;
    if (n) {
      same++;
      before.set(sig(r), n - 1);
    }
  }
  const changed = Math.max(rows.length, t.rows.length) - same;
  const rh = s.h / (t.rows.length + 1);
  return {
    shape: { ...s, h: rh * (rows.length + 1), table: { ...t, rows, bom: source } },
    changed,
    missing,
  };
}
