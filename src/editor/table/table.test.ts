// v0.9.6 Table Object: blank tables and the content operations shared with BOM tables.
import { describe, expect, it } from 'vitest';
import type { Shape } from '../../types';
import { parseShape } from '../../persistence/serialize';
import { renderShape } from '../renderer/shapeRender';
import {
  blankTable,
  cellBox,
  colWidths,
  deleteColumn,
  deleteRow,
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
  nextCell,
  rowHeight,
  rowMatches,
  setCell,
  setColumnWidth,
  sortRows,
  tableCellAt,
  tableCsv,
} from './table';

const fill = (s: Shape, data: string[][]) => data.reduce((t, row, i) => row.reduce((u, v, j) => setCell(u, i, j, v), t), s);

describe('blank table', () => {
  it('rows × columns under a header row, default look, every row the same height', () => {
    const t = blankTable(3, 4, { x: 10, y: 20 }, 't1');
    expect(t.type).toBe('table');
    expect(t.table!.columns.map((c) => c.title)).toEqual(['Column 1', 'Column 2', 'Column 3', 'Column 4']);
    expect(t.table!.rows).toHaveLength(3);
    expect(t.table!.rows.every((r) => r.cells.length === 4 && r.cells.every((c) => c === ''))).toBe(true);
    expect(t.table!.bom).toBeUndefined();
    expect(rowHeight(t) * 4).toBeCloseTo(t.h);
    expect(blankTable(0, 0, { x: 0, y: 0 }, 't').table!.columns).toHaveLength(1);
    const svg = renderShape(t, 'Arial', false);
    expect(svg).toContain('>Column 1<');
    expect(svg).not.toMatch(/NaN|undefined|<foreignObject/);
  });
});

describe('content edits', () => {
  const base = () => fill(blankTable(3, 3, { x: 0, y: 0 }, 't'), [['R10', '1k', 'a'], ['R2', '', 'b'], ['r1', '10k', 'c']]);

  it('cells and headers; line breaks become spaces; unchanged edits return the same shape', () => {
    let t = setCell(base(), -1, 0, 'Ref');
    expect(t.table!.columns[0].title).toBe('Ref');
    t = setCell(t, 0, 1, 'x\ny');
    expect(t.table!.rows[0].cells[1]).toBe('x y');
    expect(setCell(t, 0, 1, 'x y')).toBe(t);
    expect(setCell(t, 9, 0, 'q')).toBe(t);
  });

  it('rows: insert / delete / move keep the row height; the table grows and shrinks', () => {
    const t = base();
    const rh = rowHeight(t);
    const a = insertRow(t, 1);
    expect(a.table!.rows).toHaveLength(4);
    expect(a.table!.rows[1].cells).toEqual(['', '', '']);
    expect(rowHeight(a)).toBeCloseTo(rh);
    const d = deleteRow(a, 0);
    expect(d.table!.rows.map((r) => r.cells[0])).toEqual(['', 'R2', 'r1']);
    expect(rowHeight(d)).toBeCloseTo(rh);
    expect(moveRow(t, 0, 2).table!.rows.map((r) => r.cells[0])).toEqual(['R2', 'r1', 'R10']);
  });

  it('columns: insert / delete / move carry cells and widths; the table widens and narrows', () => {
    let t = setColumnWidth(base(), 0, 50);
    const w = t.w;
    t = insertColumn(t, 1, 'Note');
    expect(t.table!.columns.map((c) => c.title)).toEqual(['Column 1', 'Note', 'Column 2', 'Column 3']);
    expect(t.table!.rows[0].cells).toEqual(['R10', '', '1k', 'a']);
    expect(t.w).toBeGreaterThan(w);
    expect(colWidths(t)[0]).toBeCloseTo(50);
    const m = moveColumn(t, 0, 3);
    expect(m.table!.rows[0].cells).toEqual(['', '1k', 'a', 'R10']);
    expect(colWidths(m)[3]).toBeCloseTo(50);
    const d = deleteColumn(m, 3);
    expect(d.table!.columns).toHaveLength(3);
    expect(d.w).toBeCloseTo(m.w - 50);
    expect(deleteColumn(blankTable(1, 1, { x: 0, y: 0 }, 'x'), 0).table!.columns).toHaveLength(1);
  });

  it('sorting: natural order, case-insensitive, empty cells last, sections sort separately', () => {
    const t = base();
    expect(sortRows(t, 0, 'asc').table!.rows.map((r) => r.cells[0])).toEqual(['r1', 'R2', 'R10']);
    expect(sortRows(t, 0, 'desc').table!.rows.map((r) => r.cells[0])).toEqual(['R10', 'R2', 'r1']);
    expect(sortRows(t, 1, 'asc').table!.rows.map((r) => r.cells[1])).toEqual(['1k', '10k', '']);
    expect(sortRows(t, 1, 'desc').table!.rows.map((r) => r.cells[1])).toEqual(['10k', '1k', '']);
    const sec: Shape = { ...t, table: { ...t.table!, rows: [t.table!.rows[0], { cells: ['Physical', '', ''], section: true }, ...t.table!.rows.slice(1)] } };
    expect(sortRows(sec, 0, 'desc').table!.rows.map((r) => r.cells[0])).toEqual(['R10', 'Physical', 'R2', 'r1']);
  });

  it('search matches any cell, case-insensitive', () => {
    const rows = base().table!.rows;
    expect(rows.filter((r) => rowMatches(r, '10K')).map((r) => r.cells[0])).toEqual(['r1']);
    expect(rows.filter((r) => rowMatches(r, ' ')).length).toBe(3);
  });

  it('cell hit testing (header = -1), also when rotated; Tab order', () => {
    const t = base();
    const rh = rowHeight(t);
    const ws = colWidths(t);
    expect(tableCellAt(t, { x: 5, y: rh / 2 })).toEqual({ row: -1, col: 0 });
    expect(tableCellAt(t, { x: ws[0] + 5, y: rh * 2.5 })).toEqual({ row: 1, col: 1 });
    expect(tableCellAt(t, { x: -5, y: 5 })).toBeNull();
    const r: Shape = { ...t, rotation: 90 };
    const b = cellBox(r, 1, 1)!;
    expect(tableCellAt(r, b.c)).toEqual({ row: 1, col: 1 });
    expect(nextCell(t.table!, -1, 2)).toEqual({ row: 0, col: 0 });
    expect(nextCell(t.table!, 0, 0, true)).toEqual({ row: -1, col: 2 });
    expect(nextCell(t.table!, 2, 2)).toBeNull();
  });

  it('CSV of any table; files keep manual tables, padding and alignment', () => {
    let t = setCell(base(), 0, 2, 'a, "b"');
    t = { ...t, table: { ...t.table!, style: { ...t.table!.style, padding: 6 }, columns: t.table!.columns.map((c, j) => (j === 1 ? { ...c, align: 'right' as const } : c)) } };
    expect(tableCsv(t.table!).split('\r\n')[1]).toBe('R10,1k,"a, ""b"""');
    expect(parseShape(JSON.parse(JSON.stringify(t)))).toEqual(t);
    expect(parseShape({ ...t, table: { ...t.table, style: { ...t.table!.style, padding: 'x' } } })!.table!.style.padding).toBeUndefined();
  });
});
