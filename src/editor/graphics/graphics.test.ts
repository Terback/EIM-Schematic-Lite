import { beforeEach, describe, expect, it } from 'vitest';
import { GRAPHIC_CATEGORIES, GRAPHIC_TEMPLATES, markerText, searchGraphics } from './templates';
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
  it('68 original templates in six categories, unique ids', () => {
    expect(GRAPHIC_TEMPLATES).toHaveLength(68);
    const count = (c: string) => GRAPHIC_TEMPLATES.filter((t) => t.category === c).length;
    expect(GRAPHIC_CATEGORIES.map(count)).toEqual([8, 14, 10, 8, 16, 12]);
    expect(new Set(GRAPHIC_TEMPLATES.map((t) => t.id)).size).toBe(68);
  });
  it('every template renders finite vector markup, also resized and rotated', () => {
    for (const t of GRAPHIC_TEMPLATES) {
      for (const [w, h, r] of [[t.w, t.h, 0], [t.w * 2.3, t.h * 0.6, 30]]) {
        const s = { ...createGraphic(t, { x: 50, y: 50 }, 'g1', 3), w, h, rotation: r };
        const svg = renderShape(s, 'Arial', false);
        expect(svg, t.id).not.toMatch(/NaN|undefined|Infinity/);
        expect(svg, t.id).toMatch(/<(path|polygon|rect|ellipse|circle)\b/);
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
