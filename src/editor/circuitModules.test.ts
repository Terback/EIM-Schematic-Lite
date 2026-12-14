// v0.9.2: EIM Circuit Modules (10-bit R2R DAC, Rotary Encoder & Pushbuttons, Speaker Module).
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef } from '../types';
import { checkManifest, checkSymbolFile } from '../library/symbolCheck';
import { parseSymbolFile } from '../library/symbolFiles';
import { libraryOfPath } from '../library/official';
import { EIM_CATEGORIES } from '../library/builtin/symbols';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { addComponent, createComponent, emptyDoc, rotateItems, scaleComponents } from './tools/docOps';
import { pinWorldPositions } from './geometry/bounds';
import { renderScene } from './renderer/scene';
import { THEMES } from './renderer/themes';
import { instrumentDisplay } from './renderer/instrumentRender';
import { configErrors, resolveConfig, storedConfig } from './instruments';
import { buildExportSvg } from '../export/exporters';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\//, ''), v],
  ),
);
const file = (name: string) => RAW[`library/eim/circuit-modules/${name}.symbol.json`];
const load = (name: string): SymbolDef => parseSymbolFile(file(name));
const DAC = load('r2r-dac');
const ENC = load('rotary-encoder');
const SPK = load('speaker-module');
const DUAL = load('mego-dual');
const SYMS: Record<string, SymbolDef> = Object.fromEntries([DAC, ENC, SPK, DUAL].map((s) => [s.id, s]));
const getSym = (id: string) => SYMS[id];
const scene = (doc: SchematicDoc) => renderScene(doc, { theme: THEMES.monochrome, getSym });

const RED = '#dc2626';
const BLACK = '#111111';
const GREEN = '#16a34a';
const YELLOW = '#f2c94c';

function place(doc: SchematicDoc, sym: SymbolDef, x: number, y: number, o: Partial<ComponentInstance> = {}) {
  const c = { ...createComponent(doc, sym, { x, y }), ...o };
  return { doc: addComponent(doc, c, sym), c };
}
/** Terminal dots in drawing order: [x, y, fill]. */
const dots = (s: SymbolDef) =>
  [...s.instrument!.terminals!.matchAll(/<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="3.5" fill="(#[0-9a-f]{6})" stroke="#f2f2f2"/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
    m[3],
  ]);

describe('Circuit Modules: library organisation', () => {
  it('all four modules validate and are listed once under Circuit Modules in the EIM library', () => {
    for (const n of ['r2r-dac', 'rotary-encoder', 'speaker-module', 'mego-dual']) expect(checkSymbolFile(JSON.parse(file(n))).errors, n).toEqual([]);
    const { errors, entries } = checkManifest(JSON.parse(RAW['library/manifest.json']));
    expect(errors).toEqual([]);
    const eim = entries.filter((e) => libraryOfPath(e.path) === 'eim');
    const ids = eim.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    const inCat = (cat: string) => eim.filter((e) => e.category === cat).map((e) => e.id).sort();
    expect(inCat('Circuit Modules')).toEqual(['eim-mego-dual', 'eim-r2r-dac', 'eim-rotary-encoder', 'eim-speaker-module']);
    for (const e of eim) expect(EIM_CATEGORIES, e.id).toContain(e.category);
    for (const e of eim.filter((x) => x.category === 'Circuit Modules')) expect(e.path.startsWith('eim/circuit-modules/'), e.path).toBe(true);
  });
});

describe('Circuit Modules: terminals', () => {
  it('10-bit R2R DAC: D9…D0 and GND along the bottom, GND, GND, AOUT on the connector (14)', () => {
    expect(DAC.pins.map((p) => p.id)).toEqual(['d9', 'd8', 'd7', 'd6', 'd5', 'd4', 'd3', 'd2', 'd1', 'd0', 'gnd', 'gnd-header-1', 'gnd-header-2', 'aout']);
    expect(DAC.pins.map((p) => p.name)).toEqual(['D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0', 'GND', 'GND (connector 1)', 'GND (connector 2)', 'AOUT']);
    const bottom = DAC.pins.slice(0, 11);
    // One row on the grid at the continuous 2.54 mm pitch (10 units, no skipped hole), left to
    // right: eleven adjacent breadboard holes.
    expect(bottom.map((p) => p.x)).toEqual([-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50]);
    expect(bottom.slice(1).every((p, i) => p.x - bottom[i].x === 10)).toBe(true);
    expect(new Set(bottom.map((p) => p.y))).toEqual(new Set([20]));
    // The module is drawn at the same scale: its 11 sockets span 10 pitches, its outline ~124 units.
    expect(DAC.bounds.w).toBeGreaterThan(110);
    expect(DAC.bounds.w).toBeLessThan(130);
    const top = DAC.pins.slice(11);
    expect(new Set(top.map((p) => p.y))).toEqual(new Set([-10]));
    expect(top[0].x).toBeLessThan(top[1].x);
    expect(top[1].x).toBeLessThan(top[2].x);
    expect(dots(DAC).map((d) => d[2])).toEqual([...Array(10).fill(GREEN), BLACK, BLACK, BLACK, YELLOW]);
  });

  it('Rotary Encoder: 3V3, GND on the connector, A, B, S1, K1, K2 along the bottom (7)', () => {
    expect(ENC.pins.map((p) => [p.id, p.name])).toEqual([
      ['3v3', '3V3'],
      ['gnd', 'GND'],
      ['a', 'A'],
      ['b', 'B'],
      ['s1', 'S1'],
      ['k1', 'K1'],
      ['k2', 'K2'],
    ]);
    expect(ENC.pins.slice(2).map((p) => [p.x, p.y])).toEqual([
      [-90, 30],
      [-80, 30],
      [-70, 30],
      [-60, 30],
      [-50, 30],
    ]);
    // The power connector is above the signal row, 3V3 left of GND.
    expect(ENC.pins[0].x).toBeLessThan(ENC.pins[1].x);
    expect(ENC.pins[0].y).toBe(ENC.pins[1].y);
    expect(ENC.pins[0].y).toBeLessThan(0);
    expect(dots(ENC).map((d) => d[2])).toEqual([RED, BLACK, GREEN, GREEN, GREEN, GREEN, GREEN]);
  });

  it('Speaker Module: GND, GND, VCC, AIN on the bottom header (4), no test pads', () => {
    expect(SPK.pins.map((p) => [p.id, p.name, p.x, p.y])).toEqual([
      ['gnd-1', 'GND (1)', -20, 110],
      ['gnd-2', 'GND (2)', -10, 110],
      ['vcc', 'VCC', 0, 110],
      ['ain', 'AIN', 10, 110],
    ]);
    expect(dots(SPK).map((d) => d[2])).toEqual([BLACK, BLACK, RED, GREEN]);
    expect(SPK.pins.some((p) => /pot|ac|put/i.test(p.id))).toBe(false);
  });

  it('every dot is its anchor; anchors are distinct and inside the module outline', () => {
    for (const s of [DAC, ENC, SPK]) {
      expect(dots(s).map((d) => [d[0], d[1]]), s.id).toEqual(s.pins.map((p) => [p.x, p.y]));
      expect(new Set(s.pins.map((p) => `${p.x},${p.y}`)).size, s.id).toBe(s.pins.length);
      expect(new Set(s.pins.map((p) => p.id)).size, s.id).toBe(s.pins.length);
      const b = s.bounds;
      for (const p of s.pins) {
        expect(p.x, `${s.id} ${p.id}`).toBeGreaterThan(b.x);
        expect(p.x, `${s.id} ${p.id}`).toBeLessThan(b.x + b.w);
        expect(p.y, `${s.id} ${p.id}`).toBeGreaterThan(b.y);
        expect(p.y, `${s.id} ${p.id}`).toBeLessThan(b.y + b.h);
      }
    }
  });
});

describe('Circuit Modules: instances', () => {
  it('module type: no display content, opacity only, nothing else stored', () => {
    for (const s of [DAC, ENC, SPK]) {
      expect(s.instrument!.type).toBe('module');
      expect(s.category).toBe('Circuit Modules');
      const { c } = place(emptyDoc(), s, 0, 0);
      expect(instrumentDisplay(c, s)).toBe('');
    }
    expect(storedConfig('module', resolveConfig(undefined))).toEqual({});
    expect(storedConfig('module', resolveConfig({ opacity: 40 }))).toEqual({ opacity: 40 });
    expect(configErrors('module', resolveConfig({ opacity: 140 }))).toHaveLength(1);
  });

  it('opacity fades the artwork only; terminals stay opaque; persists through save / load', () => {
    const { doc } = place(emptyDoc(), DAC, 0, 0, { config: { opacity: 30 } });
    const svg = scene(doc);
    expect(svg).toMatch(/<g opacity="0.3"><use href="#sym-eim-r2r-dac"[^>]*\/>(?:<g[^>]*><\/g>)?<\/g><use href="#sym-eim-r2r-dac--terminals"/);
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.components[0].config).toEqual({ opacity: 30 });
  });

  it('rotate and resize move the anchors with the artwork', () => {
    let { doc, c } = place(emptyDoc(), ENC, 100, 100);
    const before = pinWorldPositions(c, ENC);
    doc = rotateItems(doc, new Set([c.id]), { x: 100, y: 100 });
    const r = doc.components[0];
    expect(r.rotation).toBe(90);
    // Rotation 90 (counter-clockwise): (x, y) → (y, −x) about the origin.
    expect(pinWorldPositions(r, ENC)).toEqual(before.map((p) => ({ x: 100 + (p.y - 100), y: 100 - (p.x - 100) })));
    const scaled = scaleComponents(doc, [r.id], 1.5, getSym).components[0];
    expect(scaled.scale).toBe(1.5);
    expect(pinWorldPositions(scaled, ENC).length).toBe(7);
  });

  it('self-contained export: no external references, ids unique per definition', () => {
    let doc = emptyDoc();
    for (const [i, s] of [DAC, ENC, SPK].entries()) doc = place(doc, s, i * 300, 0).doc;
    const svg = buildExportSvg(doc, { theme: THEMES.monochrome, getSym, background: 'white', padding: 20, includeRefImage: false, refImage: null })!.svg;
    expect(svg).not.toMatch(/href="(?!#|data:)/);
    const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
