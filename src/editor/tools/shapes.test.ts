import { beforeEach, describe, expect, it } from 'vitest';
import type { SchematicDoc, Shape } from '../../types';
import {
  addComponent,
  addShape,
  addText,
  addWirePath,
  allIds,
  createComponent,
  deleteItems,
  dragItems,
  emptyDoc,
  extractClipboard,
  mirrorItems,
  pasteClipboard,
  rotateItems,
  selectionRect,
  stackShapes,
  transformPivot,
  translateItems,
  updateText,
} from './docOps';
import {
  applyShapeStyle,
  createShape,
  hitShape,
  resizeShape,
  shapeBounds,
  shapeCenter,
  shapeHandles,
  shapesInLayer,
  styleShapes,
} from '../geometry/shapes';
import { allAnchors, boxSelect, hitTest } from '../geometry/hitTest';
import { junctionDots } from '../geometry/junctions';
import { docBounds, textItemLayout } from '../geometry/bounds';
import { renderScene } from '../renderer/scene';
import { renderShape } from '../renderer/shapeRender';
import { THEMES } from '../renderer/themes';
import { resolveSymbol } from '../../library/registry';
import { parseProject, parseShape, serializeProject } from '../../persistence/serialize';
import { buildExportSvg } from '../../export/exporters';
import { DEFAULT_SETTINGS, useEditor } from '../../store/editorStore';

const getSym = (id: string) => resolveSymbol(id);
const opts = { theme: THEMES.monochrome, getSym };

function rect(id = 's1', over: Partial<Shape> = {}): Shape {
  return { ...createShape('rect', { x: 0, y: 0 }, { x: 100, y: 60 }, id), ...over };
}

/** A small circuit (resistor + wire) with a back-layer highlight and a front arrow. */
function annotated(): SchematicDoc {
  let doc = emptyDoc();
  const r = resolveSymbol('resistor_us');
  doc = addComponent(doc, createComponent(doc, r, { x: 0, y: 0 }), r);
  doc = addWirePath(doc, [{ x: 0, y: 30 }, { x: 0, y: 60 }, { x: 100, y: 60 }]).doc;
  doc = addShape(doc, { ...rect('hl', { x: -40, y: -50, w: 180, h: 140, dash: 'dashed', fill: '#fdd835', fillOpacity: 0.2 }), layer: 'back' });
  doc = addShape(doc, createShape('arrow', { x: 200, y: 0 }, { x: 120, y: 60 }, 'ar'));
  return doc;
}

describe('shape creation', () => {
  it('creates each preset from a drag, normalising the box', () => {
    const r = createShape('rect', { x: 50, y: 40 }, { x: 10, y: 0 }, 'a');
    expect(r).toMatchObject({ type: 'rect', x: 10, y: 0, w: 40, h: 40, rotation: 0, fill: null, layer: 'front' });
    expect(createShape('roundrect', { x: 0, y: 0 }, { x: 40, y: 20 }, 'b').radius).toBeGreaterThan(0);
    const c = createShape('circle', { x: 0, y: 0 }, { x: 40, y: 20 }, 'c');
    expect(c.type).toBe('ellipse');
    expect(c.w).toBe(c.h);
    expect(c.lockAspect).toBe(true);
    const line = createShape('line', { x: 10, y: 10 }, { x: 70, y: 10 }, 'd');
    expect(line).toMatchObject({ type: 'line', x: 10, y: 10, w: 60, h: 0 });
    expect(line.arrowEnd).toBeFalsy();
    expect(createShape('arrow', { x: 0, y: 0 }, { x: 50, y: 0 }, 'e')).toMatchObject({ arrowEnd: true });
    expect(createShape('double-arrow', { x: 0, y: 0 }, { x: 50, y: 0 }, 'f')).toMatchObject({ arrowStart: true, arrowEnd: true });
    const tb = createShape('textbox', { x: 0, y: 0 }, { x: 100, y: 30 }, 'g');
    expect(tb.type).toBe('textbox');
    expect(tb.label).toMatchObject({ text: '', align: 'left' });
  });

  it('gives a click without a drag a usable default size', () => {
    const r = createShape('ellipse', { x: 10, y: 10 }, { x: 10, y: 10 }, 'a');
    expect(r.w).toBeGreaterThan(20);
    expect(r.h).toBeGreaterThan(20);
    const l = createShape('arrow', { x: 10, y: 10 }, { x: 11, y: 10 }, 'b');
    expect(Math.hypot(l.w, l.h)).toBeGreaterThan(20);
  });
});

describe('shape editing', () => {
  it('applies only the style fields that suit each shape type', () => {
    const doc = addShape(addShape(emptyDoc(), rect('r')), createShape('line', { x: 0, y: 0 }, { x: 50, y: 0 }, 'l'));
    const next = styleShapes(doc, ['r', 'l'], { stroke: null, fill: '#e53935', fillOpacity: 0.5, dash: 'dotted', arrowEnd: true, rotation: 30 });
    const [r, l] = next.shapes;
    expect(r).toMatchObject({ stroke: null, fill: '#e53935', fillOpacity: 0.5, dash: 'dotted', rotation: 30 });
    expect(r.arrowEnd).toBeUndefined();
    // A line always keeps a visible stroke and never takes fill or rotation.
    expect(l).toMatchObject({ stroke: '#1f2937', fill: null, dash: 'dotted', rotation: 0, arrowEnd: true });
  });

  it('edits text box text and style; corner radius is clamped', () => {
    const tb = createShape('textbox', { x: 0, y: 0 }, { x: 100, y: 40 }, 't');
    const s = applyShapeStyle(tb, { label: { text: 'Line 1\nLine 2', size: 14, bold: true, align: 'center', color: '#e53935' }, radius: 500 });
    // v0.9.4: new text boxes default to Auto Wrap, text from the top (spec: new boxes Auto Wrap).
    expect(s.label).toEqual({ text: 'Line 1\nLine 2', size: 14, bold: true, color: '#e53935', align: 'center', layout: 'wrap', valign: 'top' });
    expect(s.radius).toBe(20);
    const svg = renderShape(s, 'Arial', false);
    expect(svg).toContain('font-weight="bold"');
    expect(svg).toContain('text-anchor="middle"');
    expect(svg.match(/<tspan/g)).toHaveLength(2);
    expect(svg).toContain('Line 2');
  });

  it('renders dashed / dotted outlines, translucent fills and arrowheads', () => {
    const svg = renderShape(rect('r', { dash: 'dashed', fill: '#fdd835', fillOpacity: 0.2 }), 'Arial', false);
    expect(svg).toContain('stroke-dasharray');
    expect(svg).toContain('fill-opacity="0.2"');
    const arrow = renderShape(createShape('double-arrow', { x: 0, y: 0 }, { x: 80, y: 0 }, 'a'), 'Arial', false);
    expect(arrow.match(/<polygon/g)).toHaveLength(2);
  });

  it('escapes text box content', () => {
    const s = applyShapeStyle(createShape('textbox', { x: 0, y: 0 }, { x: 80, y: 30 }, 't'), { label: { text: '<b>&' } });
    expect(renderShape(s, 'Arial', false)).toContain('&lt;b&gt;&amp;');
  });
});

describe('resize and rotation', () => {
  it('resizes a box from a corner handle with the opposite corner fixed', () => {
    const s = rect();
    const se = shapeHandles(s).find((h) => h.h.kind === 'box' && h.h.hx === 1 && h.h.hy === 1)!;
    expect(se.p).toEqual({ x: 100, y: 60 });
    const r = resizeShape(s, se.h, { x: 140, y: 90 });
    expect(r).toMatchObject({ x: 0, y: 0, w: 140, h: 90 });
    // Never collapses or flips.
    const tiny = resizeShape(s, se.h, { x: -50, y: -50 });
    expect(tiny.w).toBeGreaterThan(0);
    expect(tiny.h).toBeGreaterThan(0);
    expect(tiny.x).toBe(0);
  });

  it('resizes an edge handle along one axis only', () => {
    const e = resizeShape(rect(), { kind: 'box', hx: 1, hy: 0 }, { x: 150, y: 999 });
    expect(e).toMatchObject({ x: 0, y: 0, w: 150, h: 60 });
  });

  it('keeps circles round', () => {
    const c = createShape('circle', { x: 0, y: 0 }, { x: 40, y: 40 }, 'c');
    const r = resizeShape(c, { kind: 'box', hx: 1, hy: 1 }, { x: 100, y: 60 });
    expect(r.w).toBe(r.h);
    expect(r.w).toBe(100);
  });

  it('moves line ends independently', () => {
    const l = createShape('arrow', { x: 0, y: 0 }, { x: 50, y: 0 }, 'a');
    const r = resizeShape(l, { kind: 'end', end: 1 }, { x: 50, y: 40 });
    expect(r).toMatchObject({ x: 0, y: 0, w: 50, h: 40 });
  });

  it('resizes a rotated box in its own frame', () => {
    const s = rect('r', { x: 0, y: 0, w: 100, h: 40, rotation: 90 });
    // After 90° clockwise the local +x side points down (world +y).
    const handle = shapeHandles(s).find((h) => h.h.kind === 'box' && h.h.hx === 1 && h.h.hy === 0)!;
    expect(handle.p.x).toBeCloseTo(50);
    expect(handle.p.y).toBeCloseTo(70);
    const r = resizeShape(s, handle.h, { x: 50, y: 90 });
    expect(r.w).toBeCloseTo(120);
    expect(r.h).toBeCloseTo(40);
  });

  it('rotates a single shape about its own centre with R', () => {
    const doc = addShape(emptyDoc(), rect('r', { x: 3, y: 7 }));
    const ids = new Set(['r']);
    const pivot = transformPivot(doc, ids, getSym, 10)!;
    expect(pivot).toEqual(shapeCenter(doc.shapes[0]));
    const once = rotateItems(doc, ids, pivot);
    expect(once.shapes[0]).toMatchObject({ x: 3, y: 7, w: 100, h: 60, rotation: 270 });
    const four = rotateItems(rotateItems(rotateItems(once, ids, pivot), ids, pivot), ids, pivot);
    expect(four.shapes[0]).toMatchObject({ x: 3, y: 7, rotation: 0 });
  });

  it('rotates and mirrors lines with other items as a group', () => {
    const line = createShape('arrow', { x: 0, y: 0 }, { x: 40, y: 0 }, 'a');
    const doc = addShape(emptyDoc(), line);
    const rotated = rotateItems(doc, new Set(['a']), { x: 0, y: 0 });
    // CCW on screen (y down): +x → −y.
    expect(rotated.shapes[0]).toMatchObject({ x: 0, y: 0, w: 0, h: -40, arrowEnd: true });
    const mirrored = mirrorItems(doc, new Set(['a']), { x: 0, y: 0 }, 'y');
    expect(mirrored.shapes[0]).toMatchObject({ x: 0, y: 0, w: -40, h: 0 });
  });

  it('moves, copies, pastes and deletes shapes like other objects', () => {
    const doc = addShape(emptyDoc(), rect('r'));
    expect(allIds(doc)).toContain('r');
    expect(translateItems(doc, new Set(['r']), { x: 10, y: 20 }).shapes[0]).toMatchObject({ x: 10, y: 20 });
    expect(dragItems(doc, new Set(['r']), { x: 10, y: 0 }, getSym).shapes[0]).toMatchObject({ x: 10 });
    const clip = extractClipboard(doc, new Set(['r']));
    expect(clip.shapes).toHaveLength(1);
    const pasted = pasteClipboard(doc, clip, { x: 50, y: 0 }, getSym);
    expect(pasted.doc.shapes).toHaveLength(2);
    expect(pasted.ids[0]).not.toBe('r');
    expect(pasted.doc.shapes[1]).toMatchObject({ x: 50, y: 0, w: 100 });
    expect(deleteItems(pasted.doc, ['r'], getSym).shapes.map((s) => s.id)).toEqual(pasted.ids);
    expect(selectionRect(doc, new Set(['r']), getSym)).toEqual(shapeBounds(doc.shapes[0]));
  });
});

describe('stacking order', () => {
  const ids = (d: SchematicDoc) => d.shapes.map((s) => `${s.id}:${s.layer}`);
  const base = () => ['a', 'b', 'c'].reduce((d, id) => addShape(d, rect(id)), emptyDoc());

  it('brings to front and sends to back past the circuit', () => {
    let d = base();
    d = stackShapes(d, ['a'], 'front');
    expect(ids(d)).toEqual(['b:front', 'c:front', 'a:front']);
    d = stackShapes(d, ['c'], 'back');
    expect(ids(d)).toEqual(['c:back', 'b:front', 'a:front']);
    expect(shapesInLayer(d, 'back').map((s) => s.id)).toEqual(['c']);
  });

  it('steps forward / backward one place, treating the circuit as one object', () => {
    let d = base();
    d = stackShapes(d, ['a'], 'backward');
    expect(ids(d)).toEqual(['a:back', 'b:front', 'c:front']);
    d = stackShapes(d, ['a'], 'backward');
    expect(ids(d)).toEqual(['a:back', 'b:front', 'c:front']);
    d = stackShapes(d, ['a'], 'forward');
    expect(ids(d)).toEqual(['a:front', 'b:front', 'c:front']);
    d = stackShapes(d, ['a'], 'forward');
    expect(ids(d)).toEqual(['b:front', 'a:front', 'c:front']);
  });

  it('returns the same document when nothing changes', () => {
    const d = base();
    expect(stackShapes(d, ['c'], 'front')).toBe(d);
    expect(stackShapes(d, ['zzz'], 'back')).toBe(d);
  });

  it('draws back shapes below the circuit and front shapes above it', () => {
    const svg = renderScene(annotated(), opts);
    const hl = svg.indexOf('fill="#fdd835"');
    const comp = svg.indexOf('<use');
    const arrow = svg.indexOf('<polygon');
    expect(hl).toBeGreaterThan(-1);
    expect(hl).toBeLessThan(comp);
    expect(arrow).toBeGreaterThan(comp);
  });

  it('picks front shapes first and back shapes only where the circuit is not hit', () => {
    const doc = annotated();
    // On the resistor body: the circuit wins over the back highlight.
    expect(hitTest(doc, { x: 0, y: 0 }, 3, getSym)?.type).toBe('component');
    // Inside the translucent highlight, away from the circuit.
    expect(hitTest(doc, { x: 120, y: 80 }, 3, getSym)).toEqual({ type: 'shape', id: 'hl' });
    // On the arrow.
    expect(hitTest(doc, { x: 160, y: 30 }, 3, getSym)).toEqual({ type: 'shape', id: 'ar' });
    // An unfilled box is picked on its outline only.
    const open = addShape(emptyDoc(), rect('o'));
    expect(hitShape(open.shapes[0], { x: 50, y: 30 }, 3)).toBe(false);
    expect(hitShape(open.shapes[0], { x: 0, y: 30 }, 3)).toBe(true);
    expect(boxSelect(doc, { x: 110, y: -10, w: 100, h: 80 }, false, getSym)).toContain('ar');
  });
});

describe('shapes are not circuit objects', () => {
  it('adds no anchors, junctions or wire changes', () => {
    let doc = emptyDoc();
    doc = addWirePath(doc, [{ x: 0, y: 0 }, { x: 100, y: 0 }]).doc;
    const before = { anchors: allAnchors(doc, getSym), dots: junctionDots(doc, getSym), wires: doc.wires };
    // A line lying along the wire, ending mid-wire, plus a box whose corner sits on the wire.
    doc = addShape(doc, createShape('line', { x: 50, y: 0 }, { x: 50, y: 40 }, 'l'));
    doc = addShape(doc, rect('r', { x: 20, y: 0 }));
    doc = translateItems(doc, new Set(['l', 'r']), { x: 10, y: 0 });
    expect(allAnchors(doc, getSym)).toEqual(before.anchors);
    expect(junctionDots(doc, getSym)).toEqual(before.dots);
    expect(doc.wires).toEqual(before.wires);
    expect(deleteItems(doc, ['l', 'r'], getSym).wires).toEqual(before.wires);
  });
});

describe('text properties', () => {
  it('renders colour, bold, italic and alignment for free text', () => {
    const r = addText(emptyDoc(), { x: 100, y: 50 }, 'Hello\nWorld', 'text');
    const doc = updateText(r.doc, r.id, { color: '#e53935', bold: true, italic: true, align: 'right', size: 14 });
    const svg = renderScene(doc, opts);
    expect(svg).toContain('fill="#e53935"');
    expect(svg).toContain('font-weight="bold"');
    expect(svg).toContain('font-style="italic"');
    expect(svg).toContain('text-anchor="end"');
    const t = doc.texts[0];
    const box = textItemLayout(t).rect;
    // Right aligned: the block ends at the anchor x.
    expect(box.x + box.w).toBeCloseTo(100, 0);
  });

  it('keeps old text items unchanged (theme colour, left aligned)', () => {
    const r = addText(emptyDoc(), { x: 0, y: 0 }, 'Plain', 'text');
    const svg = renderScene(r.doc, opts);
    expect(svg).toContain(`fill="${THEMES.monochrome.text}"`);
    expect(svg).not.toMatch(/font-style|text-anchor="end"/);
  });
});

describe('save / load', () => {
  it('round-trips shapes and text styles', () => {
    let doc = annotated();
    const r = addText(doc, { x: 0, y: 100 }, 'Note', 'text');
    doc = updateText(r.doc, r.id, { color: '#1e88e5', bold: true, align: 'center' });
    doc = addShape(doc, applyShapeStyle(createShape('textbox', { x: 0, y: 120 }, { x: 120, y: 160 }, 'tb'), { label: { text: 'Two\nlines', italic: true, align: 'right' }, fill: '#ffffff', fillOpacity: 1 }));
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.shapes).toEqual(doc.shapes);
    expect(back.texts).toEqual(doc.texts);
  });

  it('opens older files without shapes', () => {
    const old = JSON.stringify({ format: 'schematic-lite', version: 1, components: [], wires: [], junctions: [], texts: [{ id: 't1', kind: 'text', x: 0, y: 0, text: 'x', size: 10, rotation: 0 }] });
    const p = parseProject(old).doc;
    expect(p.shapes).toEqual([]);
    expect(p.texts[0]).toEqual({ id: 't1', kind: 'text', x: 0, y: 0, text: 'x', size: 10, rotation: 0 });
  });

  it('sanitises untrusted shape data', () => {
    expect(parseShape({ type: 'path', d: 'M0 0' })).toBeNull();
    const s = parseShape({ type: 'rect', id: '"><script>', stroke: 'url(javascript:x)', fill: 'red', fillOpacity: 9, strokeWidth: -1, dash: 'weird', layer: 'x', w: -5 })!;
    expect(s.id).not.toContain('<');
    expect(s.stroke).toBe('#1e88e5');
    expect(s.fill).toBeNull();
    expect(s.fillOpacity).toBe(1);
    expect(s.strokeWidth).toBe(0.5);
    expect(s.dash).toBe('solid');
    expect(s.layer).toBe('front');
    expect(s.w).toBeGreaterThan(0);
    const tb = parseShape({ type: 'textbox', label: { text: 'hi', color: 'bad', align: 'middle' } })!;
    expect(tb.label).toEqual({ text: 'hi', size: 12, color: '#1f2937', align: 'left' });
  });
});

describe('undo / redo', () => {
  beforeEach(() => useEditor.getState().loadDocument(emptyDoc()));

  it('records shape creation, style edits and stacking as separate steps', () => {
    const s = useEditor.getState();
    s.commit(addShape(useEditor.getState().doc, rect('r')));
    s.commit(styleShapes(useEditor.getState().doc, ['r'], { dash: 'dashed' }));
    s.commit(stackShapes(useEditor.getState().doc, ['r'], 'back'));
    expect(useEditor.getState().doc.shapes[0]).toMatchObject({ dash: 'dashed', layer: 'back' });
    useEditor.getState().undo();
    expect(useEditor.getState().doc.shapes[0]).toMatchObject({ dash: 'dashed', layer: 'front' });
    useEditor.getState().undo();
    expect(useEditor.getState().doc.shapes[0].dash).toBe('solid');
    useEditor.getState().undo();
    expect(useEditor.getState().doc.shapes).toEqual([]);
    useEditor.getState().redo();
    useEditor.getState().redo();
    expect(useEditor.getState().doc.shapes[0].dash).toBe('dashed');
  });

  it('drops deleted shapes from the selection on undo', () => {
    const s = useEditor.getState();
    s.commit(addShape(useEditor.getState().doc, rect('r')));
    useEditor.getState().setSelection(['r']);
    useEditor.getState().undo();
    expect(useEditor.getState().selection).toEqual([]);
  });
});

describe('export', () => {
  const exportOpts = { theme: THEMES.monochrome, getSym, background: 'white' as const, padding: 10, includeRefImage: false, refImage: null };

  it('includes shapes in the exported SVG, in stacking order, without editor ids', () => {
    const res = buildExportSvg(annotated(), exportOpts)!;
    expect(res.svg).toContain('stroke-dasharray');
    expect(res.svg).toContain('fill="#fdd835"');
    expect(res.svg.match(/<polygon/g)?.length).toBeGreaterThanOrEqual(1);
    expect(res.svg).not.toContain('data-id');
    expect(res.svg.indexOf('fill="#fdd835"')).toBeLessThan(res.svg.indexOf('<use'));
  });

  it('grows the export bounds to include shapes', () => {
    const doc = annotated();
    const b = docBounds(doc, getSym)!;
    for (const s of doc.shapes) {
      const r = shapeBounds(s);
      expect(r.x).toBeGreaterThanOrEqual(b.x);
      expect(r.y).toBeGreaterThanOrEqual(b.y);
      expect(r.x + r.w).toBeLessThanOrEqual(b.x + b.w + 1e-9);
      expect(r.y + r.h).toBeLessThanOrEqual(b.y + b.h + 1e-9);
    }
    // A shape far away widens the export.
    const far = addShape(doc, rect('far', { x: 1000, y: 1000 }));
    expect(buildExportSvg(far, exportOpts)!.width).toBeGreaterThan(buildExportSvg(doc, exportOpts)!.width + 800);
  });

  it('exports a document that only contains shapes', () => {
    expect(buildExportSvg(addShape(emptyDoc(), rect()), exportOpts)).not.toBeNull();
  });
});
