// v0.9.4: stretchable leads of physical breadboard parts.
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, Point, SchematicDoc, SymbolDef } from '../types';
import { resolveSymbol } from '../library/registry';
import { BREADBOARD_ALL } from '../library/breadboard';
import { addComponent, createComponent, emptyDoc, extractClipboard, pasteClipboard, rotateItems, translateItems } from './tools/docOps';
import { settleMounts } from './tools/breadboard';
import { resetLeads, setLeadTip, setLeadTips } from './tools/leads';
import { componentBodyRect, componentOrientation, pinWorldPositions } from './geometry/bounds';
import { hasLeads, instancePins, leadPath, parseLeads } from './geometry/leads';
import { worldToLocal } from './geometry/orientation';
import { renderScene } from './renderer/scene';
import { THEMES } from './renderer/themes';
import { buildExportSvg } from '../export/exporters';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { placedNoConnects } from './tools/noConnect';

const getSym = (id: string) => resolveSymbol(id);
function place(doc: SchematicDoc, symbolId: string, at: Point, o: Partial<ComponentInstance> = {}) {
  const sym = getSym(symbolId);
  const c = { ...createComponent(doc, sym, at), ...o };
  return { doc: addComponent(doc, c, sym), c };
}
const comp = (doc: SchematicDoc, id: string) => doc.components.find((c) => c.id === id)!;
const pinAt = (c: ComponentInstance, sym: SymbolDef, id: string) => pinWorldPositions(c, sym)[sym.pins.findIndex((p) => p.id === id)];
const local = (c: ComponentInstance, p: Point) => worldToLocal(p, componentOrientation(c));
/** Half board at the origin. */
const board = () => place(emptyDoc(), 'bb-half-400', { x: 0, y: 0 });

describe('which parts have stretchable leads', () => {
  it('resistor, diode, ceramic and electrolytic capacitors, inductors, LED, TO-92 and the battery packs only', () => {
    const ids = BREADBOARD_ALL.filter((s) => hasLeads(s)).map((s) => s.id).sort();
    // V2: battery packs have insulated red / black flexible leads (library/breadboard/battery.ts).
    // V2: through-hole inductors (axial, radial) have two plain leads like the resistor / ceramic capacitor.
    expect(ids).toEqual(['bb-battery-1aa', 'bb-battery-2aa', 'bb-battery-3aa', 'bb-battery-4aa', 'bb-battery-9v', 'bb-cap-ceramic', 'bb-cap-electrolytic', 'bb-diode', 'bb-inductor-axial', 'bb-inductor-radial', 'bb-led', 'bb-resistor', 'bb-to92', 'bb-zener']);
    for (const id of ['eim-mego', 'bb-dip-8', 'bb-button', 'bb-buzzer', 'bb-half-400', 'resistor']) expect(hasLeads(resolveSymbol(id)), id).toBe(false);
  });
  it('every lead ends on its pin by default; drawn leads are not part of the body', () => {
    for (const s of BREADBOARD_ALL.filter((x) => hasLeads(x))) {
      for (const l of s.physical!.leads!) {
        const pin = s.pins.find((p) => p.id === l.pin)!;
        expect(l.path[l.path.length - 1], `${s.id} ${l.pin}`).toEqual({ x: pin.x, y: pin.y });
      }
      expect(s.body, s.id).not.toMatch(/stroke="#a3a6ab"/);
    }
  });
  it('older documents (no leads) keep their pins and look', () => {
    const { doc, c } = place(emptyDoc(), 'bb-led', { x: 0, y: 0 });
    const sym = getSym('bb-led');
    expect(instancePins(c, sym)).toBe(sym.pins);
    const svg = renderScene(doc, { theme: THEMES.modern, getSym });
    // Both default leads drawn below the body, ending on the pins.
    expect(svg).toContain('points="1.4,-7 1.4,-4.4 0,-3 0,0"');
    expect(svg).toContain('points="10,-7 10,0"');
    expect(svg.indexOf('points="10,-7 10,0"')).toBeLessThan(svg.indexOf('<use href="#'));
  });
});

describe('stretching one lead', () => {
  it('moves only that pin; the body, the other pin and pin ids stay; wires follow the tip', () => {
    let { doc, c } = place(emptyDoc(), 'bb-cap-ceramic', { x: 100, y: 100 });
    const sym = getSym('bb-cap-ceramic');
    const p2 = pinAt(c, sym, '2');
    doc = { ...doc, wires: [{ id: 'w1', a: { ...p2 }, b: { x: p2.x + 50, y: p2.y } }] };
    const body = componentBodyRect(c, sym);
    doc = setLeadTip(doc, c.id, '2', { x: 30, y: 20 }, getSym);
    const k = comp(doc, c.id);
    expect(k.leads).toEqual({ '2': { x: 30, y: 20 } });
    expect([k.x, k.y, k.rotation]).toEqual([c.x, c.y, c.rotation]);
    expect(pinAt(k, sym, '1')).toEqual(pinAt(c, sym, '1'));
    expect(pinAt(k, sym, '2')).toEqual({ x: 130, y: 120 });
    expect(instancePins(k, sym).map((p) => p.id)).toEqual(['1', '2']);
    // The wire's end follows the pin (rubber band, orthogonal).
    const ends = doc.wires.flatMap((w) => [w.a, w.b]);
    expect(ends).toContainEqual({ x: 130, y: 120 });
    // Bounds include the tip; the drawn lead runs from the body to it.
    const r = componentBodyRect(k, sym);
    expect(r.x + r.w).toBeGreaterThanOrEqual(131);
    expect(r.y + r.h).toBeGreaterThanOrEqual(121);
    expect(body.w).toBeLessThan(r.w);
    expect(leadPath(k, sym.physical!.leads![1]).at(-1)).toEqual({ x: 30, y: 20 });
    expect(renderScene(doc, { theme: THEMES.modern, getSym })).toContain(',20"');
  });
  it('the default position is not stored; Reset Leads restores everything (wires follow back)', () => {
    let { doc, c } = place(emptyDoc(), 'bb-resistor', { x: 0, y: 0 });
    const sym = getSym('bb-resistor');
    const p1 = pinAt(c, sym, '1');
    doc = { ...doc, wires: [{ id: 'w1', a: { ...p1 }, b: { x: p1.x, y: p1.y - 40 } }] };
    const stretched = setLeadTips(doc, c.id, { '1': { x: -30, y: 10 }, '2': { x: 20, y: 0 } }, getSym);
    expect(comp(stretched, c.id).leads).toEqual({ '1': { x: -30, y: 10 } });
    const back = resetLeads(stretched, [c.id], getSym);
    expect(comp(back, c.id).leads).toBeUndefined();
    expect(back.wires.flatMap((w) => [w.a, w.b])).toContainEqual(p1);
    expect(setLeadTip(doc, c.id, '1', { x: -20, y: 0 }, getSym)).toBe(doc);
  });
  it('rotation, mirror and moves carry the stretched tips (pins stay on the tips)', () => {
    let { doc, c } = place(emptyDoc(), 'bb-led', { x: 50, y: 50 });
    const sym = getSym('bb-led');
    doc = setLeadTip(doc, c.id, '2', { x: 20, y: 10 }, getSym);
    doc = rotateItems(doc, new Set([c.id]), { x: 50, y: 50 });
    let k = comp(doc, c.id);
    expect(k.leads).toEqual({ '2': { x: 20, y: 10 } });
    // Rotation 90 CCW (screen y down): local (20, 10) → world (50 + 10, 50 − 20).
    expect(pinAt(k, sym, '2')).toEqual({ x: 60, y: 30 });
    doc = translateItems(doc, new Set([c.id]), { x: 10, y: 0 });
    k = comp(doc, c.id);
    expect(pinAt(k, sym, '2')).toEqual({ x: 70, y: 30 });
  });
});

describe('breadboard holes', () => {
  it('vertical placement across rows: a stretched LED seats with its tips in two rows of one column', () => {
    const b = board();
    const sym = getSym('bb-led');
    const bb = getSym('bb-half-400');
    const e10 = pinAt(b.c, bb, 'E10');
    const c10 = pinAt(b.c, bb, 'C10');
    let { doc, c } = place(b.doc, 'bb-led', e10);
    doc = settleMounts(doc, [c.id], getSym);
    expect(comp(doc, c.id).mount).toEqual({ board: b.c.id, hole: 'E10' });
    // Pin 2 from E11 to C10 (same column, two rows down): still seated on real holes.
    doc = setLeadTip(doc, c.id, '2', local(comp(doc, c.id), c10), getSym);
    expect(pinAt(comp(doc, c.id), sym, '2')).toEqual(c10);
    expect(comp(doc, c.id).mount).toEqual({ board: b.c.id, hole: 'E10' });
    // Moving the board carries the part and its stretched tip.
    doc = translateItems(doc, new Set([b.c.id, c.id]), { x: 20, y: 30 });
    expect(pinAt(comp(doc, c.id), sym, '2')).toEqual({ x: c10.x + 20, y: c10.y + 30 });
  });
  it('across the centre channel (irregular spacing, not a multiple of the strip pitch)', () => {
    const b = board();
    const bb = getSym('bb-half-400');
    const sym = getSym('bb-cap-electrolytic');
    const e5 = pinAt(b.c, bb, 'E5');
    const f7 = pinAt(b.c, bb, 'F7');
    let { doc, c } = place(b.doc, 'bb-cap-electrolytic', e5);
    doc = settleMounts(doc, [c.id], getSym);
    doc = setLeadTip(doc, c.id, '2', local(comp(doc, c.id), f7), getSym);
    const k = comp(doc, c.id);
    expect(pinAt(k, sym, '2')).toEqual(f7);
    expect(k.mount).toEqual({ board: b.c.id, hole: 'E5' });
    // A tip pulled off the holes (free position) unseats the part; wires in the old hole stay.
    const off = setLeadTip(doc, c.id, '2', { x: 13.3, y: 7.1 }, getSym);
    expect(comp(off, c.id).mount).toBeUndefined();
  });
  it('a wire plugged into the hole a tip leaves stays in the hole', () => {
    const b = board();
    const bb = getSym('bb-half-400');
    const a3 = pinAt(b.c, bb, 'A3');
    const a4 = pinAt(b.c, bb, 'A4');
    let { doc, c } = place(b.doc, 'bb-cap-electrolytic', a3);
    doc = settleMounts({ ...doc, wires: [{ id: 'w', a: { ...a4 }, b: { x: a4.x, y: a4.y + 80 } }] }, [c.id], getSym);
    doc = setLeadTip(doc, c.id, '2', local(comp(doc, c.id), pinAt(b.c, bb, 'B6')), getSym);
    expect(doc.wires[0].a).toEqual(a4);
  });
});

describe('persistence, clipboard and export', () => {
  const stretchedDoc = () => {
    const r = place(emptyDoc(), 'bb-resistor', { x: 0, y: 0 });
    return { doc: setLeadTip(r.doc, r.c.id, '2', { x: 30, y: 30 }, getSym), id: r.c.id };
  };
  it('save / load keep the tips; untrusted values are cleaned', () => {
    const { doc, id } = stretchedDoc();
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(comp(back, id).leads).toEqual({ '2': { x: 30, y: 30 } });
    expect(parseLeads({ '2': { x: 1, y: 'a' }, '<x>': { x: 1, y: 1 }, '1': { x: 1.234, y: 2 } })).toEqual({ '1': { x: 1.23, y: 2 } });
    expect(parseLeads([])).toBeUndefined();
  });
  it('copy / paste and duplicate carry the tips', () => {
    const { doc, id } = stretchedDoc();
    const pasted = pasteClipboard(doc, extractClipboard(doc, new Set([id])), { x: 100, y: 0 }, getSym);
    const k = comp(pasted.doc, pasted.ids.find((x) => x !== id && pasted.doc.components.some((c) => c.id === x))!);
    expect(k.leads).toEqual({ '2': { x: 30, y: 30 } });
  });
  it('No Connect markers sit on the stretched tip', () => {
    const { doc, id } = stretchedDoc();
    const withNc = { ...doc, noConnects: [{ id: 'n', component: id, pin: '2' }] };
    expect(placedNoConnects(withNc, getSym)[0].p).toEqual({ x: 30, y: 30 });
  });
  it('SVG export (full and Selected Region) draws the stretched lead and includes its tip', () => {
    const { doc } = stretchedDoc();
    const base = { theme: THEMES.modern, getSym, background: 'white' as const, padding: 0, includeRefImage: false, refImage: null };
    const full = buildExportSvg(doc, base)!;
    expect(full.svg).toContain('30,30"');
    expect(full.height).toBeGreaterThanOrEqual(30);
    const region = buildExportSvg(doc, { ...base, region: { x: 20, y: 20, w: 20, h: 20 } })!;
    expect(region.svg).toContain('30,30"');
  });
});
