// v0.9.6 Table Object: ONE implementation for blank tables (toolbar Insert Table) and generated
// Component Lists / BOMs. Layout (shared by the renderer, the overlay handles, the inline cell
// editor and the Properties dialog), drawing, and every content edit (cells, rows, columns,
// sorting, search, CSV). Pure and DOM-free; text is measured with the shared measurer, so the
// canvas and every export truncate cells the same way. Every row has the same height
// (s.h / (rows + 1)); column widths are relative and share s.w.

import type { Point, Shape, ShapeTable, TableColumn, TableRow, TableStyle } from '../../types';
import { FONT_FAMILIES, measureText } from '../text/textLayout';
import { toLocal, toWorld } from '../geometry/shapes';

/** Smallest column width (world units) left by a column-width drag. */
export const MIN_COL = 12;
export const MAX_TABLE_COLS = 40;
export const MAX_TABLE_ROWS = 2000;
export const MAX_CELL_CHARS = 500;
/** Width of a new blank / inserted column (world units). */
export const DEFAULT_COL_W = 80;

export const TABLE_DEFAULT_STYLE: TableStyle = { fontSize: 10, color: '#1f2937', headerBg: '#eef2f7', headerColor: '#111827', stripe: null };
export const TABLE_BORDER = '#64748b';
export const TABLE_STRIPE = '#f5f7fa';
/** Row height for a font size (header and data rows share it). */
export const rowHeightFor = (fontSize: number) => Math.round(fontSize * 2 * 10) / 10;
/** Automatic cell padding (left / right) for a font size. */
export const cellPad = (fontSize: number) => Math.max(2, fontSize * 0.55);
/** Cell padding actually used: the style's, else automatic. */
export const padOf = (st: TableStyle, size: number) => (typeof st.padding === 'number' ? Math.max(0, st.padding) : cellPad(size));

const fmt = (v: number) => String(Math.round(v * 100) / 100);
const HEX = /^#[0-9a-f]{6}$/i;
const color = (c: string | null | undefined) => (c && HEX.test(c) ? c.toLowerCase() : null);

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

// ───────────────────────── Natural order ─────────────────────────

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

// ───────────────────────── Layout and drawing ─────────────────────────

/** Column edges (box-local x, 0 … w; n + 1 values) and the common row height. */
export function tableLayout(s: Shape): { xs: number[]; rh: number } {
  const t = s.table!;
  const total = t.columns.reduce((a, c) => a + Math.max(0, c.width), 0) || 1;
  const xs = [0];
  for (const c of t.columns) xs.push(xs[xs.length - 1] + (Math.max(0, c.width) / total) * s.w);
  xs[xs.length - 1] = s.w;
  return { xs, rh: s.h / (t.rows.length + 1) };
}

/** Column widths in world units. */
export function colWidths(s: Shape): number[] {
  const { xs } = tableLayout(s);
  return xs.slice(1).map((v, i) => v - xs[i]);
}

export const rowHeight = (s: Shape) => s.h / ((s.table?.rows.length ?? 0) + 1);

export const tableFont = (st: TableStyle, themeFont: string) => (st.font ? FONT_FAMILIES[st.font] : themeFont);

/** `text` cut with an ellipsis to fit `max` (the full text stays in the data). */
export function fitCell(text: string, max: number, size: number, font: string, bold = false): string {
  if (!text || measureText(text, size, font, bold, false) <= max) return text;
  const chars = [...text];
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measureText(chars.slice(0, mid).join('') + '…', size, font, bold, false) <= max) lo = mid;
    else hi = mid - 1;
  }
  return lo ? chars.slice(0, lo).join('') + '…' : '';
}

function cellText(x: number, y: number, text: string, size: number, anchor: string, fill: string, font: string, bold: boolean): string {
  if (!text) return '';
  return (
    `<text x="${fmt(x)}" y="${fmt(y)}" dy="0.35em" font-size="${fmt(size)}" font-family="${esc(font)}" text-anchor="${anchor}" fill="${fill}" stroke="none"` +
    ` xml:space="preserve"${bold ? ' font-weight="bold"' : ''}>${esc(text)}</text>`
  );
}

/**
 * The table as SVG (box-local, translated to the shape position): background (shape fill),
 * header and alternating row fills, cell text, then the grid in the shape's outline colour /
 * width. Section rows span the whole width in bold.
 */
export function tableBody(s: Shape, themeFont: string): string {
  const t = s.table;
  if (!t || !t.columns.length) return '';
  const st = t.style;
  const font = tableFont(st, themeFont);
  const { xs, rh } = tableLayout(s);
  const size = Math.max(1, Math.min(st.fontSize, rh * 0.8));
  const text = color(st.color) ?? '#1f2937';
  const head = color(st.headerColor) ?? text;
  const parts: string[] = [];
  const bg = color(s.fill);
  if (bg && s.fillOpacity > 0) {
    const op = s.fillOpacity < 1 ? ` fill-opacity="${fmt(s.fillOpacity)}"` : '';
    parts.push(`<rect width="${fmt(s.w)}" height="${fmt(s.h)}" fill="${bg}"${op} stroke="none"/>`);
  }
  const hb = color(st.headerBg);
  if (hb) parts.push(`<rect width="${fmt(s.w)}" height="${fmt(rh)}" fill="${hb}" stroke="none"/>`);
  const stripe = color(st.stripe);
  t.rows.forEach((r, i) => {
    const y = rh * (i + 1);
    if (r.section && hb) parts.push(`<rect y="${fmt(y)}" width="${fmt(s.w)}" height="${fmt(rh)}" fill="${hb}" fill-opacity="0.6" stroke="none"/>`);
    else if (!r.section && stripe && i % 2 === 1) parts.push(`<rect y="${fmt(y)}" width="${fmt(s.w)}" height="${fmt(rh)}" fill="${stripe}" stroke="none"/>`);
  });
  const cell = (row: string[], y: number, fill: string, bold: boolean) =>
    t.columns.forEach((c, j) => {
      const w = xs[j + 1] - xs[j];
      const pad = Math.min(padOf(st, size), w / 2);
      const a = c.align ?? 'left';
      const x = a === 'center' ? (xs[j] + xs[j + 1]) / 2 : a === 'right' ? xs[j + 1] - pad : xs[j] + pad;
      const anchor = a === 'center' ? 'middle' : a === 'right' ? 'end' : 'start';
      parts.push(cellText(x, y, fitCell(row[j] ?? '', w - 2 * pad, size, font, bold), size, anchor, fill, font, bold));
    });
  cell(
    t.columns.map((c) => c.title),
    rh / 2,
    head,
    true,
  );
  const pad = Math.min(padOf(st, size), s.w / 2);
  t.rows.forEach((r, i) => {
    const y = rh * (i + 1.5);
    if (r.section) parts.push(cellText(pad, y, fitCell(r.cells[0] ?? '', s.w - 2 * pad, size, font, true), size, 'start', head, font, true));
    else cell(r.cells, y, text, false);
  });
  const line = color(s.stroke);
  if (line && s.strokeWidth > 0) {
    let d = '';
    for (let i = 1; i <= t.rows.length; i++) d += `M0,${fmt(rh * i)}H${fmt(s.w)}`;
    // Column lines stop at section rows.
    for (let j = 1; j < xs.length - 1; j++) {
      let y0 = 0;
      for (let i = 0; i <= t.rows.length; i++) {
        const sec = i > 0 && t.rows[i - 1].section;
        if (sec) {
          if (rh * i > y0) d += `M${fmt(xs[j])},${fmt(y0)}V${fmt(rh * i)}`;
          y0 = rh * (i + 1);
        }
      }
      if (s.h > y0) d += `M${fmt(xs[j])},${fmt(y0)}V${fmt(s.h)}`;
    }
    const sw = fmt(s.strokeWidth);
    if (d) parts.push(`<path d="${d}" fill="none" stroke="${line}" stroke-width="${sw}"/>`);
    parts.push(`<rect width="${fmt(s.w)}" height="${fmt(s.h)}" fill="none" stroke="${line}" stroke-width="${sw}"/>`);
  }
  return `<g transform="translate(${fmt(s.x)} ${fmt(s.y)})">${parts.join('')}</g>`;
}

/** Is this shape a table? */
export const isTable = (s: Shape): s is Shape & { table: ShapeTable } => s.type === 'table' && !!s.table;

// ───────────────────────── Creating ─────────────────────────

/** A table shape with its top-left at `at`: columns in world-unit widths, default look. */
export function makeTable(columns: TableColumn[], rows: TableRow[], at: Point, id: string, extra: Partial<ShapeTable> = {}): Shape {
  const style = { ...TABLE_DEFAULT_STYLE, ...(extra.style ?? {}) };
  return {
    id,
    type: 'table',
    x: at.x,
    y: at.y,
    w: columns.reduce((a, c) => a + c.width, 0),
    h: rowHeightFor(style.fontSize) * (rows.length + 1),
    rotation: 0,
    stroke: TABLE_BORDER,
    strokeWidth: 1,
    dash: 'solid',
    fill: '#ffffff',
    fillOpacity: 1,
    layer: 'front',
    table: { ...extra, columns, rows, style },
  };
}

/** A blank table: `rows` data rows (under the header row) × `cols` columns. */
export function blankTable(rows: number, cols: number, at: Point, id: string): Shape {
  const nc = Math.min(MAX_TABLE_COLS, Math.max(1, Math.round(cols)));
  const nr = Math.min(MAX_TABLE_ROWS, Math.max(0, Math.round(rows)));
  const columns = Array.from({ length: nc }, (_, j) => ({ title: `Column ${j + 1}`, width: DEFAULT_COL_W }));
  return makeTable(columns, Array.from({ length: nr }, () => ({ cells: columns.map(() => '') })), at, id);
}

// ───────────────────────── Content edits (row height and other widths kept) ─────────────────────────

const withTable = (s: Shape, p: Partial<ShapeTable>): Shape => ({ ...s, table: { ...s.table!, ...p } });
const splice = <T>(a: readonly T[], i: number, del: number, ...add: T[]) => {
  const c = a.slice();
  c.splice(i, del, ...add);
  return c;
};
const move = <T>(a: readonly T[], from: number, to: number) => {
  const c = a.slice();
  const [x] = c.splice(from, 1);
  c.splice(to, 0, x);
  return c;
};

/** Cell (row, col) set to `v`; row -1 = the header (column title). */
export function setCell(s: Shape, row: number, col: number, v: string): Shape {
  const t = s.table;
  if (!t || col < 0 || col >= t.columns.length) return s;
  const val = v.replace(/[\r\n\t]+/g, ' ').slice(0, MAX_CELL_CHARS);
  if (row === -1) return t.columns[col].title === val ? s : withTable(s, { columns: t.columns.map((c, j) => (j === col ? { ...c, title: val } : c)) });
  const r = t.rows[row];
  if (!r || (r.cells[col] ?? '') === val) return s;
  return withTable(s, { rows: t.rows.map((x, i) => (i === row ? { ...x, cells: x.cells.map((c, j) => (j === col ? val : c)) } : x)) });
}

/** A new empty row inserted at index `at` (0 … rows): the table grows by one row height. */
export function insertRow(s: Shape, at: number): Shape {
  const t = s.table;
  if (!t || t.rows.length >= MAX_TABLE_ROWS) return s;
  const i = Math.max(0, Math.min(t.rows.length, at));
  const rh = rowHeight(s);
  return { ...withTable(s, { rows: splice(t.rows, i, 0, { cells: t.columns.map(() => '') }) }), h: s.h + rh };
}

/** Row `i` removed: the table shrinks by one row height. */
export function deleteRow(s: Shape, i: number): Shape {
  const t = s.table;
  if (!t || i < 0 || i >= t.rows.length) return s;
  const rh = rowHeight(s);
  return { ...withTable(s, { rows: splice(t.rows, i, 1) }), h: s.h - rh };
}

/** Row `i` moved to index `to`. */
export function moveRow(s: Shape, i: number, to: number): Shape {
  const t = s.table;
  if (!t || i < 0 || i >= t.rows.length) return s;
  const j = Math.max(0, Math.min(t.rows.length - 1, to));
  return j === i ? s : withTable(s, { rows: move(t.rows, i, j) });
}

/** Set the columns' world-unit widths (the table width follows). */
function withWidths(s: Shape, columns: TableColumn[], ws: number[], rows: TableRow[]): Shape {
  const r = (v: number) => Math.round(v * 100) / 100;
  return { ...withTable(s, { columns: columns.map((c, j) => ({ ...c, width: r(ws[j]) })), rows }), w: r(ws.reduce((a, b) => a + b, 0)) };
}

/** A new empty column at index `at` (0 … cols), as wide as the average column: the table widens. */
export function insertColumn(s: Shape, at: number, title = ''): Shape {
  const t = s.table;
  if (!t || t.columns.length >= MAX_TABLE_COLS) return s;
  const i = Math.max(0, Math.min(t.columns.length, at));
  const ws = colWidths(s);
  const nw = Math.max(MIN_COL * 2, Math.round(ws.reduce((a, b) => a + b, 0) / Math.max(1, ws.length)) || DEFAULT_COL_W);
  const name = title || `Column ${t.columns.length + 1}`;
  const rows = t.rows.map((r) => ({ ...r, cells: splice(r.cells, i, 0, '') }));
  return withWidths(s, splice(t.columns, i, 0, { title: name, width: nw }), splice(ws, i, 0, nw), rows);
}

/** Column `j` removed (never the last one): the table narrows. */
export function deleteColumn(s: Shape, j: number): Shape {
  const t = s.table;
  if (!t || t.columns.length <= 1 || j < 0 || j >= t.columns.length) return s;
  const ws = colWidths(s);
  // A section heading lives in the first cell: keep it when the first column goes.
  const rows = t.rows.map((r) => {
    const cells = splice(r.cells, j, 1);
    return r.section && j === 0 ? { ...r, cells: [r.cells[0] ?? '', ...cells.slice(1)] } : { ...r, cells };
  });
  return withWidths(s, splice(t.columns, j, 1), splice(ws, j, 1), rows);
}

/** Column `j` moved to index `to` (its cells and width move with it). */
export function moveColumn(s: Shape, j: number, to: number): Shape {
  const t = s.table;
  if (!t || j < 0 || j >= t.columns.length) return s;
  const k = Math.max(0, Math.min(t.columns.length - 1, to));
  if (k === j) return s;
  const rows = t.rows.map((r) => {
    if (!r.section) return { ...r, cells: move(r.cells, j, k) };
    // A section heading stays in the first cell.
    return r;
  });
  return withWidths(s, move(t.columns, j, k), move(colWidths(s), j, k), rows);
}

/** Column `col`'s right edge moved to box-local x (the next column gives or takes the width). */
export function setColumnEdge(s: Shape, col: number, x: number): Shape {
  const t = s.table;
  if (!t || col < 0 || col >= t.columns.length - 1) return s;
  const { xs } = tableLayout(s);
  const nx = Math.min(xs[col + 2] - MIN_COL, Math.max(xs[col] + MIN_COL, x));
  const widths = xs.slice(1).map((v, i) => v - xs[i]);
  widths[col] = nx - xs[col];
  widths[col + 1] = xs[col + 2] - nx;
  return withTable(s, { columns: t.columns.map((c, i) => ({ ...c, width: Math.round(widths[i] * 100) / 100 })) });
}

/** Column `j`'s width in world units (the others keep theirs; the table width follows). */
export function setColumnWidth(s: Shape, j: number, w: number): Shape {
  const t = s.table;
  if (!t || j < 0 || j >= t.columns.length || !Number.isFinite(w)) return s;
  const ws = colWidths(s).map((x, i) => (i === j ? Math.min(2000, Math.max(8, w)) : x));
  return withWidths(s, t.columns, ws, t.rows);
}

/**
 * Rows sorted by column `col` (natural order, case-insensitive, empty cells last), ascending or
 * descending. Section rows stay in place and sort the rows between them separately.
 */
export function sortRows(s: Shape, col: number, dir: 'asc' | 'desc'): Shape {
  const t = s.table;
  if (!t || col < 0 || col >= t.columns.length) return s;
  const cmp = (a: TableRow, b: TableRow) => {
    const x = a.cells[col] ?? '';
    const y = b.cells[col] ?? '';
    if (!x || !y) return naturalCompare(x, y);
    const d = naturalCompare(x.toLowerCase(), y.toLowerCase()) || naturalCompare(x, y);
    return dir === 'asc' ? d : -d;
  };
  const out: TableRow[] = [];
  let block: TableRow[] = [];
  const flush = () => {
    out.push(...block.map((r, i) => ({ r, i })).sort((a, b) => cmp(a.r, b.r) || a.i - b.i).map((x) => x.r));
    block = [];
  };
  for (const r of t.rows) {
    if (r.section) {
      flush();
      out.push(r);
    } else block.push(r);
  }
  flush();
  return out.every((r, i) => r === t.rows[i]) ? s : withTable(s, { rows: out });
}

/** Does a row contain `query` (case-insensitive) in any cell? An empty query matches all. */
export function rowMatches(r: TableRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || r.cells.some((c) => c.toLowerCase().includes(q));
}

// ───────────────────────── Hit testing (inline editing, right-click) ─────────────────────────

/** The cell under world point `p` (row -1 = header; a section row reports column 0), or null. */
export function tableCellAt(s: Shape, p: Point): { row: number; col: number } | null {
  const t = s.table;
  if (!t || !t.columns.length) return null;
  const l = toLocal(s, p);
  const x = l.x + s.w / 2;
  const y = l.y + s.h / 2;
  if (x < 0 || y < 0 || x > s.w || y > s.h) return null;
  const { xs, rh } = tableLayout(s);
  const row = Math.min(t.rows.length, Math.floor(y / rh)) - 1;
  if (row >= 0 && t.rows[row].section) return { row, col: 0 };
  let col = 0;
  while (col < t.columns.length - 1 && x > xs[col + 1]) col++;
  return { row, col };
}

/** A cell's centre (world), size (world units) and the table rotation, for the inline editor. */
export function cellBox(s: Shape, row: number, col: number): { c: Point; w: number; h: number } | null {
  const t = s.table;
  if (!t || col < 0 || col >= t.columns.length || row < -1 || row >= t.rows.length) return null;
  const { xs, rh } = tableLayout(s);
  const full = row >= 0 && t.rows[row].section;
  const x0 = full ? 0 : xs[col];
  const x1 = full ? s.w : xs[col + 1];
  const cy = rh * (row + 1.5);
  return { c: toWorld(s, { x: (x0 + x1) / 2 - s.w / 2, y: cy - s.h / 2 }), w: x1 - x0, h: rh };
}

/** The next editable cell after (row, col) in reading order (Tab), or null at the end. */
export function nextCell(t: ShapeTable, row: number, col: number, back = false): { row: number; col: number } | null {
  const cells: { row: number; col: number }[] = [];
  t.columns.forEach((_, j) => cells.push({ row: -1, col: j }));
  t.rows.forEach((r, i) => (r.section ? cells.push({ row: i, col: 0 }) : t.columns.forEach((_, j) => cells.push({ row: i, col: j }))));
  const k = cells.findIndex((c) => c.row === row && c.col === col);
  return k < 0 ? null : (cells[k + (back ? -1 : 1)] ?? null);
}

/** Text of a cell (row -1 = header). */
export const cellValue = (t: ShapeTable, row: number, col: number) => (row === -1 ? (t.columns[col]?.title ?? '') : (t.rows[row]?.cells[col] ?? ''));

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

export const tableCsv = (t: ShapeTable) => toCsv(t.columns.map((c) => c.title), t.rows);
export const tableTsv = (t: ShapeTable) => toTsv(t.columns.map((c) => c.title), t.rows);
