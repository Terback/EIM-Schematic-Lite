// v0.6.0: math equation annotations (LaTeX → stored vector geometry).
import { beforeEach, describe, expect, it } from 'vitest';
import type { SchematicDoc, Shape } from '../../types';
import { renderLatex } from './mathjaxRender';
import {
  createEquationShape,
  equationFontSize,
  EQUATION_TEMPLATES,
  insertSnippet,
  MAX_LATEX,
  renderableLatex,
  updateEquationShape,
} from './equation';
import { addShape, addWirePath, emptyDoc, extractClipboard, pasteClipboard, rotateItems } from '../tools/docOps';
import { hitShape, resizeShape, shapeBounds } from '../geometry/shapes';
import { renderShape } from '../renderer/shapeRender';
import { renderScene } from '../renderer/scene';
import { THEMES } from '../renderer/themes';
import { junctionDots } from '../geometry/junctions';
import { buildExportSvg, exportBounds } from '../../export/exporters';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS, useEditor } from '../../store/editorStore';
import { resolveSymbol } from '../../library/registry';

const getSym = (id: string) => resolveSymbol(id);

function ok(src: string) {
  const r = renderLatex(src);
  if (!r.ok) throw new Error(`${src}: ${r.error}`);
  return r;
}
const err = (src: string) => {
  const r = renderLatex(src);
  return r.ok ? null : r.error;
};
function eqShape(id: string, latex: string, x = 0, y = 0, size = 20, color = '#1f2937'): Shape {
  const r = ok(latex);
  return createEquationShape(id, { x, y }, { latex, color, vb: r.vb, svg: r.svg }, size);
}

describe('LaTeX input', () => {
  it('valid input renders to self-contained vector geometry', () => {
    const r = ok('V=IR');
    expect(r.vb.w).toBeGreaterThan(0);
    expect(r.vb.h).toBeGreaterThan(0);
    expect(r.svg).toContain('<path');
    // No ids (cannot clash between equations), no MathJax data attributes, no text fonts.
    expect(r.svg).not.toMatch(/\sid=|data-|<text|<use|<defs|href=/);
  });

  it('invalid input gives a clear message', () => {
    expect(err('')).toBe('Enter an equation.');
    expect(err('   ')).toBe('Enter an equation.');
    expect(err('\\frac{1}{')).toMatch(/Missing close brace/);
    expect(err('x^')).toBeTruthy();
    expect(err('\\undefinedcommand')).toMatch(/Undefined control sequence/);
    expect(err('a'.repeat(MAX_LATEX + 1))).toMatch(/too long/);
  });

  it('unsafe commands (links, styles, classes, HTML, extensions, macros) are not available', () => {
    for (const s of ['\\href{https://evil.example}{x}', '\\style{color:red}{x}', '\\class{a}{x}', '\\cssId{a}{x}', '\\require{html}', '\\unicode{65}', '\\def\\a{b}\\a', '\\newcommand{\\a}{b}', '\\color{red}{x}']) {
      expect(err(s), s).toMatch(/Undefined control sequence/);
    }
  });

  it('fractions draw a bar and stack numerator over denominator', () => {
    const frac = ok('\\frac{a}{b}');
    const flat = ok('ab');
    expect(frac.svg).toContain('<rect'); // the fraction bar
    expect(frac.vb.h).toBeGreaterThan(flat.vb.h * 1.5);
  });

  it('superscripts and subscripts are drawn smaller and raised / lowered', () => {
    const base = ok('x');
    const sup = ok('x^2');
    const sub = ok('x_2');
    for (const r of [sup, sub]) expect(r.svg).toMatch(/scale\(0\.707\)/);
    expect(sup.vb.y).toBeLessThan(base.vb.y); // reaches higher
    expect(sub.vb.y + sub.vb.h).toBeGreaterThan(base.vb.y + base.vb.h); // reaches lower
  });

  it('roots, Greek letters, operators and parentheses render', () => {
    for (const s of ['\\sqrt{2}', '\\alpha\\beta\\pi\\Omega\\Delta', 'a\\times b\\div c\\pm d\\approx e', '\\left(\\frac{a}{b}\\right)', '\\text{V}']) ok(s);
  });

  it('several lines become rows (Enter or \\\\), and a % comment cannot swallow the line break', () => {
    expect(renderableLatex('V=IR')).toBe('V=IR');
    expect(renderableLatex('a=1\nb=2')).toBe('\\begin{gathered}\na=1\n\\\\ b=2\n\\end{gathered}');
    const one = ok('a=1');
    const two = ok('a=1\nb=2');
    expect(two.vb.h).toBeGreaterThan(one.vb.h * 1.8);
    expect(ok('a=1 \\\\ b=2').vb.h).toBeCloseTo(two.vb.h, 0);
    expect(ok('a=1 % note\nb=2').vb.h).toBeCloseTo(two.vb.h, 0);
  });

  it('every template renders', () => {
    for (const t of EQUATION_TEMPLATES) ok(t.latex);
    expect(EQUATION_TEMPLATES.find((t) => t.id === 'divider')?.latex).toBe('V_{out}=V_{in}\\frac{R_2}{R_1+R_2}');
  });

  it('insertion buttons insert at the caret and wrap a selection', () => {
    expect(insertSnippet('V=', 2, 2, '\\frac{$}{}')).toEqual({ text: 'V=\\frac{}{}', caret: 8 });
    expect(insertSnippet('V=ab', 2, 4, '\\frac{$}{}')).toEqual({ text: 'V=\\frac{ab}{}', caret: 10 });
    expect(insertSnippet('x', 1, 1, '^{$}')).toEqual({ text: 'x^{}', caret: 3 });
    expect(insertSnippet('a', 1, 1, '\\pm $')).toEqual({ text: 'a\\pm ', caret: 5 });
  });
});

describe('Equation shapes', () => {
  it('size: the box is the geometry at the font size; resizing keeps proportions and scales the font', () => {
    const s = eqShape('e', 'V_{out}=V_{in}\\frac{R_2}{R_1+R_2}', 100, 50, 20);
    const vb = s.equation!.vb;
    expect(s.w).toBeCloseTo((vb.w * 20) / 1000, 6);
    expect(s.h).toBeCloseTo((vb.h * 20) / 1000, 6);
    expect(s.x + s.w / 2).toBeCloseTo(100, 6);
    expect(equationFontSize(s)).toBeCloseTo(20, 6);
    // Drag the bottom-right corner outwards: aspect kept, font size follows.
    const big = resizeShape(s, { kind: 'box', hx: 1, hy: 1 }, { x: s.x + s.w * 2, y: s.y + s.h * 2 });
    expect(big.w / big.h).toBeCloseTo(s.w / s.h, 6);
    expect(equationFontSize(big)).toBeCloseTo(40, 4);
    expect(big.x).toBeCloseTo(s.x, 6); // opposite corner fixed
    // Font size from the editor: centre stays.
    const small = updateEquationShape(s, s.equation!, 10);
    expect(equationFontSize(small)).toBeCloseTo(10, 6);
    expect(small.x + small.w / 2).toBeCloseTo(s.x + s.w / 2, 6);
    expect(renderShape(big, 'Arial', false)).toMatch(/scale\(0\.04 0\.04\)/);
  });

  it('colour: drawn in the equation colour (geometry uses currentColor)', () => {
    const s = eqShape('e', 'V=IR');
    expect(renderShape(s, 'Arial', false)).toContain('color="#1f2937" fill="currentColor"');
    const red = { ...s, equation: { ...s.equation!, color: '#e53935' } };
    const out = renderShape(red, 'Arial', true);
    expect(out).toContain('color="#e53935"');
    expect(out).toContain('data-id="e"');
    expect(out).toContain('stroke="currentColor"'); // MathJax geometry inherits the colour
  });

  it('rotation (R), hit inside the box, bounds for export; no anchors, junctions or connections', () => {
    let doc = addShape(emptyDoc(), eqShape('e', 'V=IR', 0, 0));
    doc = addWirePath(doc, [{ x: -100, y: 0 }, { x: 100, y: 0 }]).doc; // a wire straight through it
    const s = doc.shapes[0];
    expect(hitShape(s, { x: 0, y: 0 }, 1)).toBe(true);
    expect(hitShape(s, { x: 0, y: s.h }, 1)).toBe(false);
    const r = rotateItems(doc, new Set(['e']), { x: 0, y: 0 }).shapes[0];
    expect(r.rotation).toBe(270);
    expect(renderShape(r, 'Arial', false)).toMatch(/^<g transform="rotate\(270 /);
    expect(junctionDots(doc, getSym)).toEqual([]);
    expect(doc.wires).toHaveLength(1); // the wire was not split by the equation
    const b = exportBounds(doc, { getSym, includeRefImage: false, refImage: null })!;
    const sb = shapeBounds(s);
    expect(b.y).toBeLessThanOrEqual(sb.y);
    expect(b.y + b.h).toBeGreaterThanOrEqual(sb.y + sb.h);
  });

  it('copy / paste and duplicate keep source, colour and geometry; ids stay unique', () => {
    const doc = addShape(emptyDoc(), eqShape('e', 'V=IR', 0, 0, 20, '#1e88e5'));
    const pasted = pasteClipboard(doc, extractClipboard(doc, new Set(['e'])), { x: 0, y: 60 }, getSym).doc;
    expect(pasted.shapes).toHaveLength(2);
    const [a, b] = pasted.shapes;
    expect(b.id).not.toBe(a.id);
    expect(b.equation).toEqual(a.equation);
    expect(b.y - a.y).toBeCloseTo(60, 6);
  });

  it('several equations in one drawing never produce duplicate ids', () => {
    let doc = emptyDoc();
    for (const [i, t] of EQUATION_TEMPLATES.entries()) doc = addShape(doc, eqShape(`e${i}`, t.latex, 0, i * 40));
    const svg = renderScene(doc, { theme: THEMES.monochrome, getSym, editor: true });
    const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    // Even geometry that carries ids (e.g. from a hand-edited file) is scoped per equation.
    const withId = (id: string) => ({ ...eqShape(id, 'x'), equation: { ...eqShape(id, 'x').equation!, svg: '<path id="p" d="M0 0h10"/><use href="#p"/>' } });
    const two = renderScene(addShape(addShape(emptyDoc(), withId('a')), withId('b')), { theme: THEMES.monochrome, getSym });
    expect(two).toContain('id="eq-a-p"');
    expect(two).toContain('id="eq-b-p"');
    expect(two).toContain('href="#eq-b-p"');
  });
});

describe('Persistence and export', () => {
  const sample = (): SchematicDoc => addShape(emptyDoc(), eqShape('e', 'f_c=\\frac{1}{2\\pi RC}', 40, 20, 24, '#e53935'));

  it('save / load keeps the LaTeX source, colour, size and geometry (still editable)', () => {
    const doc = sample();
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.shapes).toEqual(doc.shapes);
    expect(back.shapes[0].equation?.latex).toBe('f_c=\\frac{1}{2\\pi RC}');
    expect(equationFontSize(back.shapes[0])).toBeCloseTo(24, 6);
  });

  it('untrusted files: geometry is sanitised, broken equations are dropped, other shapes stay', () => {
    const raw = JSON.parse(serializeProject(sample(), DEFAULT_SETTINGS, null));
    const good = raw.shapes[0];
    const evil = {
      ...good,
      id: 'evil',
      equation: { ...good.equation, color: 'red;x', svg: '<path d="M0 0h1" onclick="alert(1)"/><script>alert(2)</script><a href="https://evil.example"><path d="M1 1"/></a><image href="https://evil.example/a.png"/>' },
    };
    const broken = [
      { ...good, id: 'b1', equation: { ...good.equation, vb: { x: 0, y: 0, w: 0, h: 5 } } },
      { ...good, id: 'b2', equation: { latex: 'x' } },
      { ...good, id: 'b3', equation: undefined },
    ];
    raw.shapes = [good, evil, ...broken, { ...good, id: 'r', type: 'rect', equation: undefined }];
    const back = parseProject(JSON.stringify(raw)).doc;
    expect(back.shapes.map((s) => s.id)).toEqual(['e', 'evil', 'r']);
    const e = back.shapes[1].equation!;
    expect(e.svg).toContain('<path d="M0 0h1"');
    expect(e.svg).not.toMatch(/onclick|<script|evil\.example/);
    expect(e.color).toBe('#1f2937');
    expect(back.shapes[2].equation).toBeUndefined();
  });

  it('older projects (no equations) load unchanged', () => {
    const doc = addShape(emptyDoc(), { ...eqShape('e', 'x'), type: 'rect', equation: undefined, stroke: '#1e88e5', fill: null, lockAspect: undefined });
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.shapes[0].type).toBe('rect');
  });

  it('standalone SVG export: vector paths in the equation colour, no scripts, fonts or remote assets', () => {
    const exp = buildExportSvg(sample(), { theme: THEMES.kicad, getSym, background: 'white', padding: 10, includeRefImage: false, refImage: null })!;
    expect(exp.svg).toContain('color="#e53935" fill="currentColor"');
    expect((exp.svg.match(/<path /g) ?? []).length).toBeGreaterThan(5);
    expect(exp.svg).not.toMatch(/<script|<text|@font-face|mathjax|https?:\/\/(?!www\.w3\.org)|data-/i);
    expect(exp.width).toBeGreaterThan(sample().shapes[0].w);
  });
});

describe('Undo / redo', () => {
  beforeEach(() => useEditor.getState().loadDocument(emptyDoc()));

  it('adding and editing an equation are separate undo steps', () => {
    const s = useEditor.getState();
    s.commit(addShape(useEditor.getState().doc, eqShape('e', 'V=IR')));
    const first = useEditor.getState().doc.shapes[0];
    const r = ok('V=I\\cdot R');
    const edited = updateEquationShape(first, { latex: 'V=I\\cdot R', color: '#1e88e5', vb: r.vb, svg: r.svg }, 30);
    s.commit({ ...useEditor.getState().doc, shapes: [edited] });
    expect(useEditor.getState().doc.shapes[0].equation?.latex).toBe('V=I\\cdot R');
    useEditor.getState().undo();
    expect(useEditor.getState().doc.shapes[0]).toEqual(first);
    useEditor.getState().undo();
    expect(useEditor.getState().doc.shapes).toEqual([]);
    useEditor.getState().redo();
    useEditor.getState().redo();
    expect(useEditor.getState().doc.shapes[0]).toEqual(edited);
    expect(equationFontSize(useEditor.getState().doc.shapes[0])).toBeCloseTo(30, 6);
  });
});
