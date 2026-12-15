// v0.9.6 Component List / BOM generator and table shapes.
import { describe, expect, it } from 'vitest';
import type { BomOptions, BomSource, ComponentInstance, SchematicDoc, Shape, SymbolDef, Wire } from '../../types';
import { BUILTIN_BY_ID } from '../../library/builtin/symbols';
import { emptyDoc, extractClipboard, pasteClipboard } from '../tools/docOps';
import { renderShape } from '../renderer/shapeRender';
import { parseShape } from '../../persistence/serialize';
import { shapeBounds, hitShape } from '../geometry/shapes';
import {
  DEFAULT_BOM_OPTIONS,
  bomItems,
  buildBom,
  createBomTable,
  naturalCompare,
  refreshBomTable,
  toCsv,
  toTsv,
} from './bom';
import { deleteRow, fitCell, insertColumn, insertRow, setCell, setColumnEdge, sortRows, tableLayout } from '../table/table';

const fake = (id: string, o: Partial<SymbolDef>): SymbolDef => ({
  ...BUILTIN_BY_ID['ic_generic'],
  id,
  ...o,
});
const EXTRA: Record<string, SymbolDef> = {
  'arduino-uno-board': fake('arduino-uno-board', { name: 'Arduino Uno R3 — Board View', category: 'Development Boards', representation: 'illustration', product: 'Arduino Uno R3', instrument: { type: 'board' } as SymbolDef['instrument'] }),
  'arduino-uno-block': fake('arduino-uno-block', { name: 'Arduino Uno R3 — Block Diagram', category: 'Development Boards', representation: 'block', product: 'Arduino Uno R3', instrument: { type: 'board' } as SymbolDef['instrument'] }),
  'eim-mego': fake('eim-mego', { name: 'MEGO', category: 'Instruments', representation: 'illustration', product: 'MEGO', instrument: { type: 'mego' } as SymbolDef['instrument'] }),
};
const getSym = (id: string): SymbolDef => EXTRA[id] ?? BUILTIN_BY_ID[id];

let n = 0;
function comp(symbolId: string, ref: string, value?: string, id = `c${++n}`): ComponentInstance {
  const s = getSym(symbolId);
  return { id, symbolId, name: s.name, ref, value: value ?? s.defaultValue, x: n * 40, y: 0, rotation: 0, mirror: false, showRef: true, showValue: true };
}
const jumper = (id: string, a: [number, number], b: [number, number], color?: string): Wire => ({
  id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, style: 'jumper', capA: 'male', capB: 'male', ...(color ? { color } : {}),
});
const opts = (o: Partial<BomOptions> = {}): BomOptions => ({ ...DEFAULT_BOM_OPTIONS, ...o });
const all = (o: Partial<BomOptions> = {}): BomSource => ({ scope: 'drawing', ids: [], options: opts(o) });

function mixedDoc(): SchematicDoc {
  return {
    ...emptyDoc(),
    components: [
      comp('resistor_us', 'R10', '10k', 'r10'),
      comp('resistor_us', 'R2', '10k', 'r2'),
      comp('resistor_us', 'R1', '10k', 'r1'),
      comp('resistor_us', 'R3', '220', 'r3'),
      comp('capacitor', 'C2', '100n', 'c2'),
      comp('capacitor', 'C1', '100n', 'c1'),
      comp('ne555', 'U1', undefined, 'u1'),
      comp('gnd', '#PWR01', undefined, 'g1'),
      comp('vcc', '#PWR02', undefined, 'v1'),
      // Physical breadboard view of the same circuit: independent objects, same references.
      comp('bb-resistor', 'R1', '220Ω', 'pr1'),
      comp('bb-dip-8', 'U1', 'NE555', 'pu1'),
      comp('bb-to92', 'Q1', '2N3904', 'pq1'),
      comp('bb-half-400', 'BB1', undefined, 'bb1'),
      comp('arduino-uno-board', 'U2', 'Arduino Uno R3', 'ard'),
      comp('arduino-uno-block', 'U3', 'Arduino Uno R3', 'ardb'),
      comp('eim-mego', 'U4', 'MEGO', 'mego'),
    ],
    wires: [
      { id: 'w1', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
      jumper('j1', [0, 100], [50, 100], '#e53935'),
      jumper('j2', [0, 120], [50, 120], '#e53935'),
      jumper('j3', [0, 140], [30, 140]),
    ],
    texts: [{ id: 't1', kind: 'text', x: 0, y: 0, text: 'R9 1k', size: 10, rotation: 0 }],
    shapes: [{ id: 's1', type: 'graphic', x: 0, y: 0, w: 30, h: 30, rotation: 0, stroke: null, strokeWidth: 1, dash: 'solid', fill: '#ff0000', fillOpacity: 1, layer: 'front', graphic: { template: 'step-circle' } }],
  };
}

describe('natural reference order', () => {
  it('R1, R2, R10 (numbers by value), letters case-insensitive, empty last', () => {
    expect(['R10', 'R2', 'C1', 'R1', '', 'U1', 'r3'].sort(naturalCompare)).toEqual(['C1', 'R1', 'R2', 'r3', 'R10', 'U1', '']);
  });
});

describe('BOM items (read from the components themselves)', () => {
  it('lists components with their own values; skips power symbols, wires, text and graphics', () => {
    const doc = mixedDoc();
    const items = bomItems(doc, null, getSym, opts({ breadboards: false, boards: false, instruments: false }));
    const refs = items.map((i) => i.ref);
    expect(refs).not.toContain('#PWR01');
    expect(refs).not.toContain('R9');
    expect(items.every((i) => i.kind === 'part')).toBe(true);
    expect(items.find((i) => i.src[0] === 'r3')!.value).toBe('220');
    // Packages only where the definition states them; nothing invented elsewhere.
    expect(items.find((i) => i.src[0] === 'pu1')!.package).toBe('DIP-8');
    expect(items.find((i) => i.src[0] === 'pq1')!.package).toBe('TO-92');
    expect(items.find((i) => i.src[0] === 'r1')!.package).toBe('');
    expect(items.find((i) => i.src[0] === 'u1')!.model).toBe('');
  });
  it('optional categories: boards & modules, instruments, breadboards, jumper wires', () => {
    const doc = mixedDoc();
    const kinds = (o: Partial<BomOptions>) => bomItems(doc, null, getSym, opts(o)).map((i) => i.kind);
    expect(kinds({ boards: false, instruments: false, breadboards: false, jumpers: false })).not.toEqual(expect.arrayContaining(['board']));
    const k = kinds({ boards: true, instruments: true, breadboards: true, jumpers: true });
    expect(k.filter((x) => x === 'board')).toHaveLength(2);
    expect(k.filter((x) => x === 'instrument')).toHaveLength(1);
    expect(k.filter((x) => x === 'breadboard')).toHaveLength(1);
    expect(k.filter((x) => x === 'jumper')).toHaveLength(3);
    const board = bomItems(doc, null, getSym, opts()).find((i) => i.src[0] === 'ard')!;
    expect(board.model).toBe('Arduino Uno R3');
    expect(board.view).toBe('physical');
    expect(bomItems(doc, null, getSym, opts()).find((i) => i.src[0] === 'ardb')!.view).toBe('schematic');
  });
  it('a selection lists only the selected objects', () => {
    const items = bomItems(mixedDoc(), new Set(['r1', 'r3', 'j1', 'w1']), getSym, opts({ jumpers: true }));
    expect(items.map((i) => i.ref || i.name)).toEqual(['R1', 'R3', 'Jumper wire']);
  });
});

describe('grouping, filters and views', () => {
  it('grouped BOM: equal type / value / model / package share a line, references sorted naturally', () => {
    const { rows, cols } = buildBom(mixedDoc(), all({ filter: 'schematic' }), getSym);
    expect(cols).toEqual(['ref', 'name', 'value', 'model', 'qty']);
    const cells = rows.map((r) => r.cells);
    expect(cells).toContainEqual(['R1, R2, R10', 'Resistor (US)', '10k', '', '3']);
    expect(cells).toContainEqual(['R3', 'Resistor (US)', '220', '', '1']);
    expect(cells).toContainEqual(['C1, C2', 'Capacitor', '100n', '', '2']);
    expect(cells).toContainEqual(['U1', 'NE555 Timer', 'NE555', '', '1']);
    expect(cells[0][0]).toBe('C1, C2');
  });
  it('detailed list: one row per component, in reference order', () => {
    const { rows } = buildBom(mixedDoc(), all({ filter: 'schematic', mode: 'detailed', boards: false }), getSym);
    expect(rows.map((r) => r.cells[0])).toEqual(['C1', 'C2', 'R1', 'R2', 'R3', 'R10', 'U1']);
    expect(rows.every((r) => r.cells[3] === '1')).toBe(true);
  });
  it('schematic and physical objects are never merged because their references match', () => {
    const b = buildBom(mixedDoc(), all({ filter: 'all', mode: 'detailed', boards: false, instruments: false, breadboards: false }), getSym);
    expect(b.rows.filter((r) => r.cells[0] === 'R1')).toHaveLength(2);
    expect(b.rows.filter((r) => r.cells[0] === 'U1')).toHaveLength(2);
    const phys = buildBom(mixedDoc(), all({ filter: 'physical', boards: false, instruments: false, breadboards: false }), getSym);
    expect(phys.rows.map((r) => r.cells[0])).toEqual(['Q1', 'R1', 'U1']);
    expect(phys.cols).toContain('package');
  });
  it('separate by view: a section per view, schematic first', () => {
    const { rows } = buildBom(mixedDoc(), all({ filter: 'separate' }), getSym);
    const sections = rows.filter((r) => r.section).map((r) => r.cells[0]);
    expect(sections).toEqual(['Schematic view', 'Physical / breadboard view']);
    const iPhys = rows.findIndex((r) => r.cells[0] === 'Physical / breadboard view');
    expect(rows.slice(iPhys).some((r) => r.cells[0] === 'BB1')).toBe(true);
    expect(rows.slice(0, iPhys).some((r) => r.cells[0] === 'BB1')).toBe(false);
  });
  it('jumper wires: one per drawn run, value = colour, ends = connectors', () => {
    const { rows } = buildBom(mixedDoc(), all({ filter: 'physical', jumpers: true, boards: false, instruments: false, breadboards: false }), getSym);
    expect(rows.map((r) => r.cells)).toContainEqual(['', 'Jumper wire', 'Red', '2', 'male–male']);
    expect(rows.map((r) => r.cells)).toContainEqual(['', 'Jumper wire', '', '1', 'male–male']);
  });
});

describe('CSV and clipboard text', () => {
  it('CSV quotes commas, quotes and line breaks (RFC 4180, CRLF)', () => {
    const csv = toCsv(['Reference', 'Value'], [{ cells: ['R1, R2', '10 "k"'] }, { cells: ['C1', 'a\nb'] }]);
    expect(csv).toBe('Reference,Value\r\n"R1, R2","10 ""k"""\r\nC1,"a\nb"\r\n');
  });
  it('TSV keeps one line per row', () => {
    expect(toTsv(['A', 'B'], [{ cells: ['x\ty', 'z'] }])).toBe('A\tB\nx y\tz\n');
  });
});

describe('BOM table shape', () => {
  const make = () => {
    const doc = mixedDoc();
    const src: BomSource = { scope: 'selection', ids: ['r1', 'r2', 'r3', 'c1'], options: opts() };
    const b = buildBom(doc, src, getSym);
    return { doc, src, t: createBomTable(src, b.cols, b.rows, { x: 100, y: 50 }, 'tb') };
  };
  it('a vector table: header + rows, equal row heights, bounds / hit area = its box', () => {
    const { t } = make();
    expect(t.type).toBe('table');
    expect(t.table!.rows).toHaveLength(3);
    const { xs, rh } = tableLayout(t);
    expect(xs[0]).toBe(0);
    expect(xs[xs.length - 1]).toBeCloseTo(t.w);
    expect(rh * 4).toBeCloseTo(t.h);
    const svg = renderShape(t, 'Arial', false);
    expect(svg).not.toMatch(/NaN|undefined|Infinity|<image|<foreignObject/);
    expect(svg).toContain('>Reference<');
    expect(svg).toContain('>R1, R2<');
    expect(svg).toContain('font-weight="bold"');
    expect(hitShape(t, { x: 110, y: 60 }, 0)).toBe(true);
    const b = shapeBounds(t);
    expect(b.x).toBeCloseTo(99.5);
  });
  it('long cells are cut with an ellipsis (data unchanged)', () => {
    expect(fitCell('A very long component description', 60, 10, 'Arial')).toMatch(/…$/);
    expect(fitCell('Short', 60, 10, 'Arial')).toBe('Short');
  });
  it('column edge drag: neighbours trade width, total unchanged, minimum kept', () => {
    const { t } = make();
    const { xs } = tableLayout(t);
    const r = setColumnEdge(t, 0, xs[1] + 20);
    const ys = tableLayout(r).xs;
    expect(ys[1]).toBeCloseTo(xs[1] + 20);
    expect(ys[2]).toBeCloseTo(xs[2]);
    expect(tableLayout(setColumnEdge(t, 0, -500)).xs[1]).toBeCloseTo(12);
  });
  it('Refresh BOM: re-reads sources by id, keeps style / widths / row height, drops deleted sources', () => {
    const { doc, t } = make();
    const styled: Shape = { ...t, stroke: '#ff0000', strokeWidth: 2, table: { ...t.table!, style: { ...t.table!.style, stripe: '#eeeeee' }, columns: t.table!.columns.map((c, i) => (i === 0 ? { ...c, width: 123, title: 'Ref.' } : c)) } };
    // R3 changes 220 → 330; C1 is deleted; R1 is renamed R7 (ids, not labels, are followed).
    const changed: SchematicDoc = {
      ...doc,
      components: doc.components.filter((c) => c.id !== 'c1').map((c) => (c.id === 'r3' ? { ...c, value: '330' } : c.id === 'r1' ? { ...c, ref: 'R7' } : c)),
    };
    const rh = styled.h / (styled.table!.rows.length + 1);
    const r = refreshBomTable(changed, styled, getSym)!;
    const cells = r.shape.table!.rows.map((x) => x.cells);
    expect(cells).toContainEqual(['R3', 'Resistor (US)', '330', '1']);
    expect(cells).toContainEqual(['R2, R7', 'Resistor (US)', '10k', '2']);
    expect(cells.some((c) => c[0] === 'C1')).toBe(false);
    expect(r.missing).toBe(1);
    expect(r.changed).toBeGreaterThan(0);
    expect(r.shape.stroke).toBe('#ff0000');
    expect(r.shape.table!.style.stripe).toBe('#eeeeee');
    expect(r.shape.table!.columns[0]).toMatchObject({ width: 123, title: 'Ref.' });
    expect(r.shape.h / (r.shape.table!.rows.length + 1)).toBeCloseTo(rh);
    expect(r.shape.table!.bom!.ids).not.toContain('c1');
    // The circuit itself is never changed by generating or refreshing.
    expect(changed.components.find((c) => c.id === 'r3')!.value).toBe('330');
  });
  it('Refresh BOM keeps manual rows, custom columns and row order; updates generated cells by source id', () => {
    const { doc, t } = make();
    // Rows: [R1, R2 10k] [R3 220] [C1 100n]. The user sorts Z→A, adds a manual row and a column.
    let u = sortRows(t, 0, 'desc');
    u = insertRow(u, 1);
    u = setCell(u, 1, 0, 'Spare: 2 × M3 screws');
    u = insertColumn(u, u.table!.columns.length, 'Supplier');
    const sup = u.table!.columns.length - 1;
    const r3 = u.table!.rows.findIndex((r) => r.cells[0] === 'R3');
    u = setCell(u, r3, sup, 'Mouser');
    const order = u.table!.rows.map((r) => r.cells[0]);
    expect(order).toEqual(['R3', 'Spare: 2 × M3 screws', 'R1, R2', 'C1']);
    // Sources change: R4 (10k) joins the R1 / R2 group, R3 → 330, a new C5 appears, C1 is deleted.
    const d2: SchematicDoc = {
      ...doc,
      components: [...doc.components.filter((c) => c.id !== 'c1').map((c) => (c.id === 'r3' ? { ...c, value: '330' } : c)), comp('resistor_us', 'R4', '10k', 'r4'), comp('capacitor', 'C5', '1u', 'c5')],
    };
    const src = { ...u.table!.bom!, ids: [...u.table!.bom!.ids, 'r4', 'c5'] };
    const r = refreshBomTable(d2, { ...u, table: { ...u.table!, bom: src } }, getSym)!;
    const rows = r.shape.table!.rows;
    // C5 is new: it goes next to its neighbour in generated order (before the R1 group).
    expect(rows.map((x) => x.cells[0])).toEqual(['R3', 'Spare: 2 × M3 screws', 'C5', 'R1, R2, R4']);
    expect(rows[0].cells).toEqual(['R3', 'Resistor (US)', '330', '1', 'Mouser']);
    expect(rows[3].cells[3]).toBe('3');
    expect(rows[2].cells[4]).toBe('');
    expect(r.shape.table!.columns[sup].title).toBe('Supplier');
    expect(r).toMatchObject({ added: 1, removed: 1, missing: 1, conflicts: 0 });
    // Deleting a generated row and refreshing brings it back (its source still exists).
    const again = refreshBomTable(d2, deleteRow(r.shape, 0), getSym)!;
    expect(again.shape.table!.rows.some((x) => x.cells[0] === 'R3')).toBe(true);
  });
  it('Refresh BOM: a hand edit stands while its source is unchanged; a changed source is a conflict', () => {
    const { doc, t } = make();
    const i = t.table!.rows.findIndex((r) => r.cells[0] === 'R3');
    const edited = setCell(t, i, 2, '220 Ω');
    // Source unchanged: the edit is kept, no conflict.
    const same = refreshBomTable(doc, edited, getSym)!;
    expect(same.conflicts).toBe(0);
    expect(same.shape.table!.rows[i].cells[2]).toBe('220 Ω');
    // Source changed (220 → 330): replace by default, or keep the edit.
    const d2 = { ...doc, components: doc.components.map((c) => (c.id === 'r3' ? { ...c, value: '330' } : c)) };
    const rep = refreshBomTable(d2, edited, getSym)!;
    expect(rep.conflicts).toBe(1);
    expect(rep.shape.table!.rows[i].cells[2]).toBe('330');
    const keep = refreshBomTable(d2, edited, getSym, true)!;
    expect(keep.shape.table!.rows[i].cells[2]).toBe('220 Ω');
    expect(keep.shape.table!.rows[i].gen!.value).toBe('330');
    // Kept once, it stays an edit: no new conflict until the source changes again.
    expect(refreshBomTable(d2, keep.shape, getSym)!.conflicts).toBe(0);
  });
  it('a refresh with no differences reports no change', () => {
    const { doc, t } = make();
    const r = refreshBomTable(doc, t, getSym)!;
    expect(r.changed).toBe(0);
    expect(r.shape.table!.rows).toEqual(t.table!.rows);
  });
  it('files: a table survives save / load; bad table data is rejected; old shapes unaffected', () => {
    const { t } = make();
    const back = parseShape(JSON.parse(JSON.stringify(t)));
    expect(back).toEqual(t);
    expect(parseShape({ ...t, table: { columns: [], rows: [] } })).toBeNull();
    expect(parseShape({ ...t, table: undefined })).toBeNull();
    const evil = parseShape({ ...t, table: { ...t.table, columns: [{ title: '<script>', width: 'x' }], rows: [{ cells: [1, 2, 3] }] } })!;
    expect(evil.table!.columns[0]).toEqual({ title: '<script>', width: 60 });
    expect(evil.table!.rows[0].cells).toEqual(['']);
    expect(renderShape(evil, 'Arial', false)).not.toContain('<script>');
  });
  it('copy / paste with its sources: the pasted table refers to the pasted parts', () => {
    const { doc, t } = make();
    const d = { ...doc, shapes: [t] };
    const clip = extractClipboard(d, new Set(['r1', 'r3', 'tb']));
    const pasted = pasteClipboard(d, clip, { x: 0, y: 200 }, getSym).doc;
    const nt = pasted.shapes[pasted.shapes.length - 1];
    const newR1 = pasted.components[pasted.components.length - 2].id;
    expect(nt.table!.bom!.ids).toContain(newR1);
    expect(nt.table!.bom!.ids).toContain('r2');
    expect(nt.table!.bom!.ids).not.toContain('r1');
  });
});
