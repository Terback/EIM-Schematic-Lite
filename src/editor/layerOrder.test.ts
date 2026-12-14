// v0.9.2: layer order of parts, wire paths and texts (editor/geometry/layerOrder.ts).
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef, TextItem, Wire } from '../types';
import { resolveSymbol } from '../library/registry';
import { parseSymbolFile } from '../library/symbolFiles';
import { addComponent, createComponent, emptyDoc, extractClipboard, pasteClipboard } from './tools/docOps';
import { layerTargetIds, layerUnits, reorderLayers, wirePaths } from './geometry/layerOrder';
import { renderScene } from './renderer/scene';
import { THEMES } from './renderer/themes';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\/library\//, ''), v],
  ),
);
const ZOOLARK = parseSymbolFile(RAW['eim/instruments/zoolark.symbol.json']);
const VEGO = parseSymbolFile(RAW['eim/instruments/vego.symbol.json']);
const EXTRA: Record<string, SymbolDef> = { [ZOOLARK.id]: ZOOLARK, [VEGO.id]: VEGO };
const getSym = (id: string) => resolveSymbol(id, EXTRA);

function place(doc: SchematicDoc, symbolId: string, at: { x: number; y: number }, o: Partial<ComponentInstance> = {}) {
  const sym = getSym(symbolId);
  const c = { ...createComponent(doc, sym, at), ...o };
  return { doc: addComponent(doc, c, sym), c };
}

const jumper = (id: string, a: [number, number], b: [number, number], o: Partial<Wire> = {}): Wire => ({
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  style: 'jumper',
  capA: 'male',
  capB: 'male',
  ...o,
});
const text = (id: string, x: number, y: number): TextItem => ({ id, kind: 'text', x, y, text: 'Note', size: 10, rotation: 0 });

/** Drawing position of an object in the editor scene (first data-id occurrence). */
function drawOrder(doc: SchematicDoc): (id: string) => number {
  const svg = renderScene(doc, { getSym, theme: THEMES.modern, editor: true });
  return (id: string) => {
    const i = svg.indexOf(`data-id="${id}"`);
    expect(i).toBeGreaterThan(-1);
    return i;
  };
}

/** A Zoolark and a VEGO overlapping, an L-shaped jumper across both, a text on top. */
function scene() {
  let doc = emptyDoc();
  const z = place(doc, 'eim-zoolark', { x: 0, y: 0 });
  doc = z.doc;
  const v = place(doc, 'eim-vego', { x: 40, y: 0 });
  doc = v.doc;
  doc = {
    ...doc,
    wires: [jumper('w1', [-60, -20], [60, -20], { capB: undefined }), jumper('w2', [60, -20], [60, 40], { capA: undefined })],
    texts: [text('t', 0, 0)],
  };
  return { doc, zoolark: z.c.id, vego: v.c.id };
}

describe('layer order (v0.9.2)', () => {
  it('default order: parts, then wires, then texts; older documents need no z', () => {
    const { doc, zoolark, vego } = scene();
    expect([...doc.components, ...doc.wires, ...doc.texts].every((o) => o.z === undefined)).toBe(true);
    const at = drawOrder(doc);
    expect(at(zoolark)).toBeLessThan(at(vego));
    expect(at(vego)).toBeLessThan(at('w1'));
    expect(at('w1')).toBeLessThan(at('t'));
  });

  it('a drawn wire path is one unit: both segments and its connectors move together', () => {
    const { doc, zoolark } = scene();
    expect(wirePaths(doc.wires)).toEqual([[0, 1]]);
    const units = layerUnits(doc, getSym);
    expect(units.filter((u) => u.kind === 'wire').map((u) => u.ids)).toEqual([['w1', 'w2']]);
    // Selecting one segment sends the whole path behind the instruments.
    const back = reorderLayers(doc, ['w2'], 'back', getSym);
    expect(back.wires[0].z).toBe(back.wires[1].z);
    const at = drawOrder(back);
    expect(at('w1')).toBeLessThan(at(zoolark));
    // The jumper run (path and both male connectors) is a single group drawn at that position.
    const svg = renderScene(back, { getSym, theme: THEMES.modern, editor: true });
    const g = svg.slice(svg.indexOf('data-id="w1"'), svg.indexOf(`data-id="${zoolark}"`));
    expect(g.match(/rotate\(/g)?.length).toBe(2); // two connectors inside the run's group
  });

  it('forward / backward step past the next overlapping object; front / back go to the ends', () => {
    const { doc, zoolark, vego } = scene();
    // Wire (top of the parts) one step back: between Zoolark and VEGO.
    const b1 = reorderLayers(doc, ['w1'], 'backward', getSym);
    let at = drawOrder(b1);
    expect(at(zoolark)).toBeLessThan(at('w1'));
    expect(at('w1')).toBeLessThan(at(vego));
    // Another step: below both.
    const b2 = reorderLayers(b1, ['w1'], 'backward', getSym);
    at = drawOrder(b2);
    expect(at('w1')).toBeLessThan(at(zoolark));
    // Bring forward once: back between them.
    const f1 = reorderLayers(b2, ['w1'], 'forward', getSym);
    at = drawOrder(f1);
    expect(at(zoolark)).toBeLessThan(at('w1'));
    expect(at('w1')).toBeLessThan(at(vego));
    // Bring the Zoolark to the front: above the wire, VEGO and the text.
    const zf = reorderLayers(doc, [zoolark], 'front', getSym);
    at = drawOrder(zf);
    expect(at('t')).toBeLessThan(at(zoolark));
    // Already at the back: no change, no new document.
    expect(reorderLayers(b2, ['w1'], 'back', getSym)).toBe(b2);
  });

  it('objects that do not overlap are skipped by forward / backward', () => {
    let { doc } = scene();
    doc = { ...doc, wires: [...doc.wires, jumper('far', [2000, 2000], [2100, 2000])] };
    expect(reorderLayers(doc, ['far'], 'backward', getSym)).toBe(doc);
  });

  it('breadboards are never reordered and stay below everything', () => {
    let { doc } = scene();
    const b = place(doc, 'bb-half-400', { x: 0, y: 300 });
    doc = b.doc;
    expect(layerTargetIds(doc, [b.c.id], getSym)).toEqual([]);
    expect(reorderLayers(doc, [b.c.id], 'front', getSym)).toBe(doc);
    // Everything else sent to the back still draws above the board.
    const all = reorderLayers(doc, ['w1', 't', ...doc.components.map((c) => c.id)], 'back', getSym);
    const at = drawOrder(all);
    for (const id of ['w1', 't', ...doc.components.filter((c) => c.id !== b.c.id).map((c) => c.id)]) expect(at(b.c.id)).toBeLessThan(at(id));
  });

  it('objects created after a reorder appear on top in the default order', () => {
    const { doc, zoolark } = scene();
    const zf = reorderLayers(doc, [zoolark], 'front', getSym);
    const n = place(zf, 'eim-vego', { x: 10, y: 10 });
    const withWire = { ...n.doc, wires: [...n.doc.wires, jumper('new', [-50, 50], [50, 50])] };
    const at = drawOrder(withWire);
    expect(at(zoolark)).toBeLessThan(at(n.c.id));
    expect(at(n.c.id)).toBeLessThan(at('new'));
  });

  it('survives save / reopen, copy / paste; invalid z values are dropped', () => {
    const { doc, zoolark, vego } = scene();
    const sent = reorderLayers(doc, ['w1'], 'backward', getSym);
    const back = parseProject(serializeProject(sent, DEFAULT_SETTINGS, null)).doc;
    expect(back.wires.map((w) => w.z)).toEqual(sent.wires.map((w) => w.z));
    expect(back.components.map((c) => c.z)).toEqual(sent.components.map((c) => c.z));
    expect(back.texts.map((t) => t.z)).toEqual(sent.texts.map((t) => t.z));
    const at = drawOrder(back);
    expect(at(zoolark)).toBeLessThan(at('w1'));
    expect(at('w1')).toBeLessThan(at(vego));
    // Pasted copies keep their layer values.
    const clip = extractClipboard(sent, new Set(['w1', 'w2', vego]));
    const pasted = pasteClipboard(sent, clip, { x: 300, y: 0 }, getSym).doc;
    expect(pasted.wires.slice(2).map((w) => w.z)).toEqual(sent.wires.map((w) => w.z));
    // Garbage in a file is ignored.
    const raw = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null));
    raw.wires[0].z = 'top';
    raw.components[0].z = 1e9;
    raw.texts[0].z = null;
    const bad = parseProject(JSON.stringify(raw)).doc;
    expect(bad.wires[0].z).toBeUndefined();
    expect(bad.components[0].z).toBeUndefined();
    expect(bad.texts[0].z).toBeUndefined();
  });
});
