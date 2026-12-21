import { beforeEach, describe, expect, it } from 'vitest';
import { GRAPHIC_BY_ID, GRAPHIC_CATEGORIES, GRAPHIC_TEMPLATES, markerText, searchGraphics } from './templates';
import { createGraphic } from './create';
import { renderShape } from '../renderer/shapeRender';
import { applyShapeStyle } from '../geometry/shapes';
import { parseShape } from '../../persistence/serialize';
import { useEditor } from '../../store/editorStore';
import { emptyDoc } from '../tools/docOps';
import { allAnchors } from '../geometry/hitTest';
import { resolveSymbol } from '../../library/registry';
import * as A from '../actions';

describe('graphics library', () => {
  it('68 original templates in six categories + 2 EIM logos + 40 V2.1.1 icons, unique ids', () => {
    expect(GRAPHIC_TEMPLATES).toHaveLength(110);
    const count = (c: string) => GRAPHIC_TEMPLATES.filter((t) => t.category === c).length;
    expect(GRAPHIC_CATEGORIES.map(count)).toEqual([8, 14, 10, 8, 16, 12, 8, 8, 8, 8, 8, 2]);
    expect(new Set(GRAPHIC_TEMPLATES.map((t) => t.id)).size).toBe(110);
  });
  it('every template renders finite vector markup, also resized and rotated', () => {
    for (const t of GRAPHIC_TEMPLATES) {
      for (const [w, h, r] of [[t.w, t.h, 0], [t.w * 2.3, t.h * 0.6, 30]]) {
        const s = { ...createGraphic(t, { x: 50, y: 50 }, 'g1', 3), w, h, rotation: r };
        const svg = renderShape(s, 'Arial', false);
        expect(svg, t.id).not.toMatch(/NaN|undefined|Infinity/);
        expect(svg, t.id).toMatch(/<(path|polygon|rect|ellipse|circle|image)\b/);
        expect(svg).not.toContain('data-id');
      }
    }
  });
  it('step markers are parameterised; letters follow the sequence', () => {
    expect(markerText('letter', 1)).toBe('A');
    expect(markerText('letter', 28)).toBe('AB');
    const t = GRAPHIC_TEMPLATES.find((x) => x.id === 'step-circle')!;
    expect(renderShape(createGraphic(t, { x: 0, y: 0 }, 'a', 12), 'Arial', false)).toContain('>12<');
  });
  it('search by name, category and tags', () => {
    expect(searchGraphics('warning').map((t) => t.id)).toContain('icon-warning');
    expect(searchGraphics('electricity').map((t) => t.id)).toContain('sci-bolt');
    expect(searchGraphics('arrow').length).toBeGreaterThanOrEqual(14);
  });
  it('editable properties and file round trip (clamped)', () => {
    const t = GRAPHIC_TEMPLATES.find((x) => x.id === 'arrow-block')!;
    const s = applyShapeStyle(createGraphic(t, { x: 0, y: 0 }, 'a'), { graphic: { shaft: 999, head: 30, opacity: 0.5 }, fill: '#123456', w: 200, rotation: 45 });
    expect(s.graphic).toMatchObject({ shaft: 200, head: 30, opacity: 0.5 });
    expect([s.w, s.fill, s.rotation]).toEqual([200, '#123456', 45]);
    const back = parseShape(JSON.parse(JSON.stringify(s)));
    expect(back).toEqual(s);
    const callout = createGraphic(GRAPHIC_TEMPLATES.find((x) => x.id === 'callout-round')!, { x: 0, y: 0 }, 'c');
    expect(parseShape(JSON.parse(JSON.stringify(callout)))?.label?.text).toBe('Note');
    expect(parseShape({ ...s, graphic: { template: '<script>' } })).toBeNull();
  });
});

describe('placing graphics and auto numbering', () => {
  beforeEach(() => {
    useEditor.getState().loadDocument(emptyDoc());
    useEditor.setState({ stepAuto: true, stepNext: 1 });
  });
  const markers = () => useEditor.getState().doc.shapes.map((s) => s.graphic?.text);
  it('1 → 2 → 3; cancelled placement does not consume a number; reset / disable', () => {
    A.startGraphic('step-circle');
    A.placeGraphic({ x: 0, y: 0 });
    A.placeGraphic({ x: 50, y: 0 });
    A.escape(); // cancel the third
    expect(useEditor.getState().stepNext).toBe(3);
    A.startGraphic('step-circle');
    A.placeGraphic({ x: 100, y: 0 });
    expect(markers()).toEqual(['1', '2', '3']);
    useEditor.getState().setStepNext(1);
    useEditor.setState({ stepAuto: false });
    A.placeGraphic({ x: 0, y: 50 });
    A.placeGraphic({ x: 50, y: 50 });
    expect(markers().slice(3)).toEqual(['1', '1']);
    useEditor.getState().undo();
    expect(markers()).toHaveLength(4);
  });
  it('graphics are never connection points', () => {
    A.startGraphic('icon-warning');
    A.placeGraphic({ x: 0, y: 0 });
    const s = useEditor.getState();
    expect(allAnchors(s.doc, resolveSymbol)).toEqual([]);
    expect(s.doc.wires).toEqual([]);
  });
});

describe('EIM logos (v0.9.10)', () => {
  it('are the supplied files: the mark path from logoOnly.svg, the wordmark PNG byte for byte', async () => {
    const { EIM_MARK_PATH, EIM_WORDMARK_PNG, EIM_WORDMARK_SIZE } = await import('./eimLogos');
    const svg = Object.values(import.meta.glob('/public/logoOnly.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];
    expect(svg.match(/\sd="([^"]+)"/)![1].replace(/\s+/g, ' ').trim()).toBe(EIM_MARK_PATH);
    const url = Object.values(import.meta.glob('/public/logo-blue-01.png', { query: '?inline', import: 'default', eager: true }) as Record<string, string>)[0];
    expect(url).toBe(`data:image/png;base64,${EIM_WORDMARK_PNG}`);
    const head = atob(EIM_WORDMARK_PNG.slice(0, 40));
    const u32 = (i: number) => ((head.charCodeAt(i) << 24) | (head.charCodeAt(i + 1) << 16) | (head.charCodeAt(i + 2) << 8) | head.charCodeAt(i + 3)) >>> 0;
    expect([u32(16), u32(20)]).toEqual([EIM_WORDMARK_SIZE.w, EIM_WORDMARK_SIZE.h]);
  });
  it('keep their aspect ratio in any box and take the mark colour from the fill', () => {
    for (const id of ['eim-logo-mark', 'eim-logo-wordmark']) {
      const t = GRAPHIC_BY_ID[id];
      expect(t.lockAspect).toBe(true);
      const s = { ...createGraphic(t, { x: 0, y: 0 }, 'g1', 1), w: 300, h: 40 };
      const svg = renderShape(s, 'Arial', false);
      if (id === 'eim-logo-mark') {
        expect(svg).toContain('fill="#1464a0"');
        expect(svg).toMatch(/translate\(130 0\) scale\(2\.52/);
      } else {
        expect(svg).toMatch(/<image x="36\.19" y="0" width="227\.62" height="40" preserveAspectRatio="none" href="data:image\/png;base64,/);
      }
    }
  });
});
