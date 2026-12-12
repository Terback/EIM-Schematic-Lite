// Regression tests for v0.3.1: internal symbol text of resized modules was rotated, re-anchored
// and overlapping (readableText treated the scaled direction vector (s, 0) as "not horizontal").
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, Rotation, SymbolDef } from '../../types';
import { componentBodyTexts, componentLabels, LABEL_SIZE, pinWorldPositions, textRect } from './bounds';
import { readableText } from './orientation';
import { generateIcSymbol } from '../../library/custom/icGenerator';
import { buildSvgSymbol } from '../../library/custom/svgImport';
import { parseSymbolFile } from '../../library/symbolFiles';
import { addComponent, commitWirePath, createComponent, emptyDoc, mirrorItems, rotateItems, scaleComponents } from '../tools/docOps';
import { renderScene } from '../renderer/scene';
import { THEMES } from '../renderer/themes';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { buildExportSvg } from '../../export/exporters';
import { DEFAULT_SETTINGS } from '../../store/editorStore';

const SIZES = [0.5, 1, 1.5, 2, 3];
const ROTATIONS: Rotation[] = [0, 90, 180, 270];

const raw = import.meta.glob('/public/library/symbols/sensors-modules/generic-i2c-module.symbol.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const I2C = parseSymbolFile(Object.values(raw)[0]);

const IC = generateIcSymbol({
  id: 'ic-scale-test',
  name: 'Scale Test',
  refPrefix: 'U',
  pins: [
    { number: '1', name: 'VCC', side: 'left' },
    { number: '2', name: 'GND', side: 'left' },
    { number: '3', name: 'SDA', side: 'right' },
    { number: '4', name: 'SCL', side: 'right' },
    { number: '5', name: 'EN', side: 'top' },
    { number: '6', name: 'INT', side: 'bottom' },
  ],
});

const SVG_ILLUSTRATION = buildSvgSymbol({
  svg: { inner: '<rect x="0" y="0" width="40" height="20" fill="#2e7d32"/><text x="20" y="12" fill="#fff">MOD</text>', viewBox: { x: 0, y: 0, w: 40, h: 20 } },
  width: 40,
  name: 'Fixture SVG',
  category: 'Custom',
  refPrefix: 'U',
  defaultValue: 'Mod',
  pins: [
    { id: '1', x: -30, y: 0 },
    { id: '2', x: 30, y: 0 },
  ],
  representation: 'illustration',
});

const inst = (sym: SymbolDef, o: Partial<ComponentInstance> = {}): ComponentInstance => ({
  ...createComponent(emptyDoc(), sym, { x: 100, y: 50 }),
  ...o,
});
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

describe('readableText ignores instance size', () => {
  it('direction depends only on rotation and mirror', () => {
    for (const rotation of ROTATIONS)
      for (const mirror of [false, true])
        for (const vertical of [false, true])
          for (const s of SIZES) {
            expect(readableText(vertical, 'start', { rotation, mirror, scale: s })).toEqual(readableText(vertical, 'start', { rotation, mirror }));
          }
  });
});

describe.each([
  ['official I²C module', I2C],
  ['generated IC', IC],
])('internal text of a resized %s', (_name, sym) => {
  it.each(SIZES)('size %s: orientation, anchor and relative position match 100 %, scaled', (s) => {
    for (const rotation of ROTATIONS)
      for (const mirror of [false, true]) {
        const base = componentBodyTexts(inst(sym, { rotation, mirror }), sym);
        const scaled = componentBodyTexts(inst(sym, { rotation, mirror, scale: s }), sym);
        expect(scaled).toHaveLength(base.length);
        scaled.forEach((t, i) => {
          const b = base[i];
          expect(t.text).toBe(b.text);
          expect(t.angle).toBe(b.angle); // no unexpected rotation
          expect(t.anchor).toBe(b.anchor);
          expect(t.size).toBeCloseTo(b.size * s); // proportional font size
          expect(t.x - 100).toBeCloseTo((b.x - 100) * s); // same relative position, scaled
          expect(t.y - 50).toBeCloseTo((b.y - 50) * s);
        });
      }
  });

  it.each(SIZES)('size %s: internal texts that did not overlap at 100 % do not overlap', (s) => {
    for (const rotation of ROTATIONS) {
      const rects = (scale: number) =>
        componentBodyTexts(inst(sym, { rotation, scale }), sym).map((t) => textRect(t.x, t.y, t.text, t.size, t.anchor, t.angle));
      const base = rects(1);
      const scaled = rects(s);
      for (let i = 0; i < scaled.length; i++)
        for (let j = i + 1; j < scaled.length; j++) {
          if (!overlap(base[i], base[j])) expect(overlap(scaled[i], scaled[j]), `${rotation}° ${i}/${j}`).toBe(false);
        }
    }
  });

  it('upright text at 0° stays unrotated in the rendered SVG at every size', () => {
    for (const s of SIZES) {
      let doc = emptyDoc();
      doc = addComponent(doc, inst(sym, { scale: s === 1 ? undefined : s }), sym);
      const svg = renderScene(doc, { theme: THEMES.monochrome, getSym: () => sym });
      const texts = [...svg.matchAll(/<text [^>]*>/g)].map((m) => m[0]);
      const horizontal = componentBodyTexts(doc.components[0], sym).filter((t) => t.angle === 0).length;
      expect(texts.filter((t) => !t.includes('rotate(')).length, `size ${s}`).toBeGreaterThanOrEqual(horizontal);
      if (sym === I2C) expect(texts.some((t) => t.includes('rotate(')), `size ${s}`).toBe(false);
    }
  });
});

describe('labels, anchors and wires of resized modules', () => {
  it.each(SIZES)('size %s: reference / value keep the schematic font size and stay outside the body', (s) => {
    for (const rotation of ROTATIONS) {
      const c = inst(I2C, { rotation, scale: s });
      const labels = componentLabels(c, I2C);
      expect(labels.map((l) => l.kind).sort()).toEqual(['ref', 'value']);
      for (const l of labels) expect(l.rect.h).toBeCloseTo(textRect(0, 0, l.text, LABEL_SIZE, 'middle').h);
      // Label anchor points move with the body edge (symbol-local positions scaled).
      const ref = labels.find((l) => l.kind === 'ref')!;
      const base = componentLabels(inst(I2C, { rotation }), I2C).find((l) => l.kind === 'ref')!;
      if (rotation === 0) expect(ref.y - 50).toBeCloseTo((base.y - 50) * s);
    }
  });

  it.each(SIZES)('size %s: pins scale and attached wires follow (rotated and mirrored)', (s) => {
    for (const rotation of ROTATIONS)
      for (const mirror of [false, true]) {
        let doc = emptyDoc();
        const c = inst(I2C, { rotation, mirror });
        doc = addComponent(doc, c, I2C);
        const p = pinWorldPositions(c, I2C)[0];
        doc = commitWirePath(doc, [p, { x: p.x - 200, y: p.y }]).doc;
        const out = scaleComponents(doc, [c.id], s, () => I2C);
        const np = pinWorldPositions(out.components[0], I2C)[0];
        expect(np.x - 100).toBeCloseTo((p.x - 100) * s);
        expect(np.y - 50).toBeCloseTo((p.y - 50) * s);
        expect(out.wires.some((w) => (w.a.x === np.x && w.a.y === np.y) || (w.b.x === np.x && w.b.y === np.y))).toBe(true);
        expect(out.wires.every((w) => w.a.x === w.b.x || w.a.y === w.b.y)).toBe(true);
      }
  });

  it('rotate / mirror after resizing keeps text readable; save/load and SVG export keep it', () => {
    let doc = emptyDoc();
    doc = addComponent(doc, inst(I2C), I2C);
    const id = doc.components[0].id;
    doc = scaleComponents(doc, [id], 2, () => I2C);
    const rotated = rotateItems(doc, new Set([id]), { x: 100, y: 50 });
    const mirrored = mirrorItems(rotated, new Set([id]), { x: 100, y: 50 }, 'y');
    for (const d of [rotated, mirrored]) {
      const c = d.components[0];
      expect(c.scale).toBe(2);
      const expected = componentBodyTexts({ ...c, scale: undefined }, I2C);
      expect(componentBodyTexts(c, I2C).map((t) => [t.angle, t.anchor])).toEqual(expected.map((t) => [t.angle, t.anchor]));
    }
    const back = parseProject(serializeProject(mirrored, DEFAULT_SETTINGS, null)).doc;
    back.symbols[I2C.id] = I2C;
    expect(componentBodyTexts(back.components[0], I2C)).toEqual(componentBodyTexts(mirrored.components[0], I2C));
    const exp = buildExportSvg(doc, { theme: THEMES.monochrome, getSym: () => I2C, background: 'white', padding: 10, includeRefImage: false, refImage: null });
    expect(exp?.svg).toBeTruthy();
    expect(exp!.svg).not.toMatch(/<text [^>]*rotate\(/); // unrotated 200 % module: no rotated text in export
    expect(exp!.svg).toContain('font-size="14"'); // 7 × 2
  });
});

describe('imported SVG illustration', () => {
  it.each(SIZES)('size %s: artwork scales as one group (text inside the artwork scales with it)', (s) => {
    let doc = emptyDoc();
    doc = addComponent(doc, inst(SVG_ILLUSTRATION, { scale: s === 1 ? undefined : s }), SVG_ILLUSTRATION);
    const svg = renderScene(doc, { theme: THEMES.kicad, getSym: () => SVG_ILLUSTRATION });
    const use = svg.match(/<use [^>]*>/)![0];
    if (s === 1) expect(use).not.toContain('scale(');
    else expect(use).toContain(`scale(${s})`);
    expect(svg).toContain('>MOD</text>'); // artwork text lives inside the scaled definition
    expect(svg).toContain('fill="#2e7d32"');
  });
});
