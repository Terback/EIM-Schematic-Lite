// v0.9.1: four more Breadboard Library parts (slide switch, TO-220 MOSFET, passive buzzer,
// electret microphone): footprints, seating, per-instance settings, rendering, persistence, export.
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { BREADBOARD_CATEGORIES, BREADBOARD_SYMBOLS, isMountable } from '../../library/breadboard';
import { PITCH } from '../../library/breadboard/geometry';
import { pinWorldPositions } from '../geometry/bounds';
import { renderScene } from '../renderer/scene';
import { THEMES } from '../renderer/themes';
import { physicalOverlay } from '../renderer/physicalRender';
import { buildExportSvg } from '../../export/exporters';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS } from '../../store/editorStore';
import { componentConfig, hasPhysicalConfig, parseInstrumentConfig, physicalConfig, resolveConfig } from '../instruments';
import { addComponent, createComponent, deleteItems, emptyDoc, extractClipboard, pasteClipboard, rotateItems, translateItems } from './docOps';
import { boardFit, seatedOn, settleMounts, withAssemblies } from './breadboard';

const getSym = (id: string) => resolveSymbol(id);
const NEW = ['bb-slide-switch', 'bb-mosfet-to220', 'bb-buzzer', 'bb-microphone'];

function place(doc: SchematicDoc, symbolId: string, at = { x: 0, y: 0 }, o: Partial<ComponentInstance> = {}) {
  const sym = getSym(symbolId);
  const c = { ...createComponent(doc, sym, at), ...o };
  return { doc: addComponent(doc, c, sym), c };
}
const comp = (doc: SchematicDoc, id: string) => doc.components.find((c) => c.id === id)!;
/** Half board at the origin; E10 is local (−50, 20). */
function onBoard(symbolId: string, at: { x: number; y: number }, o: Partial<ComponentInstance> = {}) {
  const b = place(emptyDoc(), 'bb-half-400');
  const p = place(b.doc, symbolId, at, o);
  return { doc: settleMounts(p.doc, [p.c.id], getSym), board: b.c.id, part: p.c.id };
}
const svgOf = (doc: SchematicDoc) => renderScene(doc, { getSym, theme: THEMES.modern, editor: true });

describe('new Breadboard Library parts', () => {
  it('are listed once each, in their categories, as mountable physical parts', () => {
    const listed = BREADBOARD_SYMBOLS.filter((s) => NEW.includes(s.id));
    expect(listed.map((s) => [s.id, s.name, s.category])).toEqual([
      ['bb-slide-switch', 'Sliding Switch (3-pin)', 'Switches & Controls'],
      ['bb-mosfet-to220', 'MOSFET (TO-220, 3-pin)', 'Semiconductors'],
      ['bb-buzzer', 'Passive Buzzer (2-pin)', 'Audio'],
      ['bb-microphone', 'Electret Microphone (2-pin)', 'Audio'],
    ]);
    for (const s of listed) {
      expect(BREADBOARD_CATEGORIES).toContain(s.category);
      expect(s.physical?.kind).toBe('part');
      expect(s.representation).toBe('illustration');
      expect(isMountable(s)).toBe(true);
      expect(s.hideValue).toBe(true);
      expect(s.body).not.toMatch(/currentColor|https?:|<script|<image/);
    }
  });

  it('use one fixed footprint each on the 2.54 mm lattice', () => {
    const pins = (id: string) => getSym(id).pins.map((p) => [p.id, p.x, p.y]);
    expect(pins('bb-slide-switch')).toEqual([['1', -10, 0], ['2', 0, 0], ['3', 10, 0]]);
    expect(pins('bb-mosfet-to220')).toEqual([['1', -10, 0], ['2', 0, 0], ['3', 10, 0]]);
    expect(pins('bb-buzzer')).toEqual([['1', 0, 0], ['2', 30, 0]]);
    expect(pins('bb-microphone')).toEqual([['1', 0, 0], ['2', 10, 0]]);
    for (const id of NEW) {
      const s = getSym(id);
      for (const p of s.pins) {
        expect(Math.abs(p.x % PITCH) + Math.abs(p.y % PITCH)).toBe(0);
        // Every pin lies inside the drawn outline.
        expect(p.x >= s.bounds.x && p.x <= s.bounds.x + s.bounds.w && p.y >= s.bounds.y && p.y <= s.bounds.y + s.bounds.h).toBe(true);
      }
    }
  });

  it('seat in breadboard holes, in any 90° orientation, and stay standalone off the board', () => {
    const cases: [string, { x: number; y: number }, string[]][] = [
      ['bb-slide-switch', { x: -40, y: 20 }, ['E10', 'E11', 'E12']],
      ['bb-mosfet-to220', { x: -40, y: 20 }, ['E10', 'E11', 'E12']],
      ['bb-buzzer', { x: -50, y: 20 }, ['E10', 'E13']],
      ['bb-microphone', { x: -50, y: 20 }, ['E10', 'E11']],
    ];
    for (const [id, at, holes] of cases) {
      const { doc, board, part } = onBoard(id, at);
      expect(comp(doc, part).mount, id).toEqual({ board, hole: holes[0] });
      const b = comp(doc, board);
      const ids = pinWorldPositions(comp(doc, part), getSym(id)).map((p) => getSym(b.symbolId).pins.find((h) => h.x === p.x - b.x && h.y === p.y - b.y)?.id);
      expect(ids, id).toEqual(holes);
      // Rotated 90°: still seated (the pins run along column 10).
      const r = onBoard(id, { x: -50, y: 50 }, { rotation: 90 });
      expect(seatedOn(r.doc, comp(r.doc, r.part), getSym), id).not.toBeNull();
      // Off the board: placed, not mounted.
      const alone = place(emptyDoc(), id, { x: 500, y: 500 });
      expect(settleMounts(alone.doc, [alone.c.id], getSym).components[0].mount).toBeUndefined();
    }
  });

  it('snap to the nearest holes within tolerance', () => {
    const b = place(emptyDoc(), 'bb-half-400');
    for (const id of NEW) {
      const c = createComponent(b.doc, getSym(id), { x: -47, y: 22 });
      const fit = boardFit(b.doc, c, getSym(id), getSym, PITCH * 0.6);
      expect(fit?.d, id).toEqual({ x: -3, y: -2 });
    }
  });

  it('move, rotate, copy and delete with their board', () => {
    const { doc, board, part } = onBoard('bb-mosfet-to220', { x: -40, y: 20 }, { value: 'IRLZ34N', config: { showPinNames: true } });
    const ids = withAssemblies(doc, new Set([board]), getSym);
    expect(ids.has(part)).toBe(true);
    const moved = settleMounts(translateItems(doc, ids, { x: 100, y: 50 }), [part], getSym);
    expect(comp(moved, part).mount?.hole).toBe('E10');
    const turned = rotateItems(doc, ids, { x: 0, y: 0 });
    expect(seatedOn(turned, comp(turned, part), getSym)?.hole).toBe('E10');
    const pasted = pasteClipboard(doc, extractClipboard(doc, ids), { x: 0, y: 400 }, getSym);
    const copy = pasted.doc.components.find((c) => c.symbolId === 'bb-mosfet-to220' && c.id !== part)!;
    expect(copy.value).toBe('IRLZ34N');
    expect(copy.config).toEqual({ showPinNames: true });
    expect(copy.mount).toBeDefined();
    expect(deleteItems(doc, ids).components).toHaveLength(0);
  });
});

describe('slide switch knob', () => {
  const sym = getSym('bb-slide-switch');
  const knobX = (c: ComponentInstance) => Number(/<rect x="(-?[\d.]+)" y="[^"]+" width="([\d.]+)"[^>]*fill="#1f1f22"/.exec(physicalOverlay(c, sym))?.[1]);

  it('defaults to the left end and moves to the right end from the instance setting', () => {
    const c = createComponent(emptyDoc(), sym, { x: 0, y: 0 });
    expect(componentConfig(c, sym).switchPosition).toBe('left');
    const left = knobX(c);
    const right = knobX({ ...c, config: { switchPosition: 'right' } });
    expect(left).toBeLessThan(0);
    expect(right).toBeGreaterThan(0);
    // Symmetric about the middle pin, inside the slot.
    const w = sym.physical!.slider!.w;
    expect(left + w / 2).toBeCloseTo(-(right + w / 2), 1);
    expect(Math.abs(right) + w).toBeLessThanOrEqual(sym.bounds.w / 2);
  });

  it('stores only valid positions and only for parts that have them', () => {
    expect(hasPhysicalConfig(sym)).toBe(true);
    expect(hasPhysicalConfig(getSym('bb-buzzer'))).toBe(false);
    expect(hasPhysicalConfig(getSym('bb-resistor'))).toBe(false);
    expect(physicalConfig(sym, resolveConfig({ switchPosition: 'right' }, sym))).toEqual({ switchPosition: 'right' });
    expect(physicalConfig(sym, resolveConfig(undefined, sym))).toEqual({ switchPosition: 'left' });
    expect(parseInstrumentConfig({ switchPosition: 'right' })).toEqual({ switchPosition: 'right' });
    expect(parseInstrumentConfig({ switchPosition: 'center' })).toBeUndefined();
    expect(parseInstrumentConfig({ switchPosition: '<b>' })).toBeUndefined();
  });
});

describe('TO-220 MOSFET labels', () => {
  const sym = getSym('bb-mosfet-to220');
  const texts = (c: ComponentInstance) => [...physicalOverlay(c, sym).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

  it('prints the editable top label and hides the G / D / S letters by default', () => {
    const c = createComponent(emptyDoc(), sym, { x: 0, y: 0 });
    expect(texts(c)).toEqual(['MOSFET']);
    expect(texts({ ...c, value: 'IRFZ44N' })).toEqual(['IRFZ44N']);
    expect(texts({ ...c, value: '<Q1>' })).toEqual(['&lt;Q1&gt;']);
    expect(physicalConfig(sym, resolveConfig(undefined, sym))).toBeUndefined();
  });

  it('shows the pin letters over leads 1, 2, 3 when switched on, upright in every orientation', () => {
    const c = { ...createComponent(emptyDoc(), sym, { x: 0, y: 0 }), value: 'IRLZ34N', config: { showPinNames: true } };
    expect(texts(c)).toEqual(['IRLZ34N', 'G', 'D', 'S']);
    expect(physicalConfig(sym, resolveConfig(c.config, sym))).toEqual({ showPinNames: true });
    const xs = [...physicalOverlay(c, sym).matchAll(/<text x="(-?[\d.]+)"[^>]*>[GDS]</g)].map((m) => Number(m[1]));
    expect(xs).toEqual([-10, 0, 10]);
    for (const rotation of [90, 180, 270] as const) {
      const o = physicalOverlay({ ...c, rotation }, sym);
      expect(o.match(/>[GDS]</g)).toHaveLength(3);
      expect(o).not.toMatch(/rotate\(90 |rotate\(180 |rotate\(-180 /);
    }
  });
});

describe('rendering, persistence and export', () => {
  function sampleDoc() {
    let d = place(emptyDoc(), 'bb-half-400').doc;
    d = place(d, 'bb-slide-switch', { x: -40, y: 20 }, { config: { switchPosition: 'right' } }).doc;
    d = place(d, 'bb-mosfet-to220', { x: 20, y: 20 }, { value: 'IRLZ34N', config: { showPinNames: true } }).doc;
    d = place(d, 'bb-buzzer', { x: -50, y: -30 }).doc;
    d = place(d, 'bb-microphone', { x: 50, y: -30 }).doc;
    return settleMounts(d, d.components.map((c) => c.id), getSym);
  }

  it('renders every new part through the shared scene, drawn after the board', () => {
    const d = sampleDoc();
    const svg = svgOf(d);
    const order = d.components.map((c) => svg.indexOf(`data-id="${c.id}"`));
    expect(order.every((i) => i > -1)).toBe(true);
    expect(order[0]).toBeLessThan(Math.min(...order.slice(1)));
    expect(svg).toContain('>IRLZ34N<');
    expect(svg).toContain('fill="#1f1f22"'); // knob
    expect(d.components.slice(1).every((c) => c.mount)).toBe(true);
  });

  it('round-trips through the project file (settings, labels and mounts)', () => {
    const d = sampleDoc();
    const text = serializeProject(d, DEFAULT_SETTINGS, null);
    const back = parseProject(text).doc;
    expect(back.components).toEqual(d.components);
    expect(JSON.parse(text).symbols ?? {}).not.toHaveProperty('bb-slide-switch');
    // A tampered setting is dropped, not trusted.
    const bad = parseProject(text.replace('"switchPosition": "right"', '"switchPosition": "middle"')).doc;
    expect(bad.components.find((c) => c.symbolId === 'bb-slide-switch')!.config).toBeUndefined();
  });

  it('exports SVG (full and selected region) self-contained, with the knob and labels', () => {
    const d = sampleDoc();
    const base = { theme: THEMES.modern, getSym, background: 'white' as const, padding: 20, includeRefImage: false, refImage: null };
    const full = buildExportSvg(d, base)!.svg;
    expect(full).toContain('>IRLZ34N<');
    expect(full).toContain('>G<');
    expect(full).toContain('fill="#1f1f22"');
    expect(full).not.toMatch(/<image|href="(?!#)/);
    const region = buildExportSvg(d, { ...base, region: { x: -70, y: 0, w: 60, h: 40 } })!.svg;
    expect(region).toContain('eim-export-region');
    expect(region).toContain('fill="#1f1f22"'); // the switch is inside the region
    expect(region).not.toContain('>IRLZ34N<'); // the MOSFET is outside it
  });

  it('leaves the existing parts and boards unchanged', () => {
    expect(BREADBOARD_SYMBOLS.map((s) => s.id).slice(0, 10)).toEqual([
      'bb-half-400', 'bb-full-830', 'bb-resistor', 'bb-cap-ceramic', 'bb-cap-electrolytic', 'bb-led', 'bb-diode', 'bb-to92', 'bb-dip-8', 'bb-button',
    ]);
    for (const id of ['bb-resistor', 'bb-to92', 'bb-dip-8', 'bb-button', 'bb-led']) expect(hasPhysicalConfig(getSym(id)), id).toBe(false);
    const c = createComponent(emptyDoc(), getSym('bb-to92'), { x: 0, y: 0 });
    expect(physicalOverlay(c, getSym('bb-to92'))).toMatch(/^<text[^>]*>2N3904<\/text>$/);
  });
});
