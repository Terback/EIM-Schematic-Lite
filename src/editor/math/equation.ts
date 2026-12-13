// Math equation annotations: templates, insertion snippets and the geometry of an equation box.
// Pure (no DOM, no renderer). Rendering LaTeX to vector geometry lives in ./mathjaxRender, which
// is loaded only when the equation editor opens.

import type { Point, Rect, Shape, ShapeEquation } from '../../types';

/** Longest LaTeX source accepted (keeps rendering fast and files small). */
export const MAX_LATEX = 2000;
/** Largest stored geometry (characters of SVG markup). */
export const MAX_EQUATION_SVG = 400_000;
export const DEFAULT_EQUATION_SIZE = 18;
export const MIN_EQUATION_SIZE = 4;
export const MAX_EQUATION_SIZE = 400;
export const DEFAULT_EQUATION_COLOR = '#1f2937';

/** Editable starting points used in electronics teaching. */
export const EQUATION_TEMPLATES: { id: string; label: string; latex: string }[] = [
  { id: 'ohm', label: "Ohm's law", latex: 'V=IR' },
  { id: 'divider', label: 'Voltage divider', latex: 'V_{out}=V_{in}\\frac{R_2}{R_1+R_2}' },
  { id: 'rc', label: 'RC filter cutoff frequency', latex: 'f_c=\\frac{1}{2\\pi RC}' },
  { id: 'inverting', label: 'Inverting amplifier', latex: 'V_{out}=-\\frac{R_f}{R_{in}}V_{in}' },
  { id: 'power', label: 'Electrical power', latex: 'P=VI=I^2R=\\frac{V^2}{R}' },
  { id: 'rms', label: 'RMS voltage', latex: 'V_{RMS}=\\frac{V_{peak}}{\\sqrt{2}}' },
];

/**
 * Insertion buttons. `$` marks where the selected text (if any) goes; the caret ends there, so
 * a placeholder can be typed over straight away.
 */
export const EQUATION_SNIPPETS: { id: string; label: string; title: string; latex: string }[] = [
  { id: 'frac', label: 'a⁄b', title: 'Fraction', latex: '\\frac{$}{}' },
  { id: 'sup', label: 'xⁿ', title: 'Superscript', latex: '^{$}' },
  { id: 'sub', label: 'xₙ', title: 'Subscript', latex: '_{$}' },
  { id: 'sqrt', label: '√x', title: 'Square root', latex: '\\sqrt{$}' },
  { id: 'times', label: '×', title: 'Multiplication', latex: '\\times $' },
  { id: 'div', label: '÷', title: 'Division', latex: '\\div $' },
  { id: 'pm', label: '±', title: 'Plus / minus', latex: '\\pm $' },
  { id: 'approx', label: '≈', title: 'Approximately equal', latex: '\\approx $' },
  { id: 'paren', label: '( )', title: 'Parentheses', latex: '\\left($\\right)' },
];

export const GREEK_LETTERS: { char: string; latex: string }[] = [
  ['α', 'alpha'], ['β', 'beta'], ['γ', 'gamma'], ['δ', 'delta'], ['ε', 'epsilon'], ['θ', 'theta'],
  ['λ', 'lambda'], ['μ', 'mu'], ['π', 'pi'], ['ρ', 'rho'], ['σ', 'sigma'], ['τ', 'tau'],
  ['φ', 'phi'], ['ω', 'omega'], ['Δ', 'Delta'], ['Φ', 'Phi'], ['Ω', 'Omega'],
].map(([char, name]) => ({ char, latex: `\\${name} ` }));

/**
 * Insert a snippet into `text` replacing the selection [start, end). Returns the new text and
 * the caret position (at the `$` marker, after any wrapped selection).
 */
export function insertSnippet(text: string, start: number, end: number, snippet: string): { text: string; caret: number } {
  const sel = text.slice(start, end);
  const at = snippet.indexOf('$');
  const body = at < 0 ? snippet : snippet.slice(0, at) + sel + snippet.slice(at + 1);
  const caret = start + (at < 0 ? body.length : at + sel.length);
  return { text: text.slice(0, start) + body + text.slice(end), caret };
}

/**
 * The LaTeX actually rendered. Several lines (Enter in the editor, or `\\`) become rows of a
 * centred `gathered` block: a bare top-level `\\` would otherwise be dropped. The line break
 * sits before `\\` so a `%` comment can never swallow it.
 */
export function renderableLatex(src: string): string {
  const lines = src
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
  const one = lines.join('\n');
  if (lines.length <= 1 && !one.includes('\\\\')) return one;
  return `\\begin{gathered}\n${lines.join('\n\\\\ ')}\n\\end{gathered}`;
}

/** Problems with the source before rendering (empty, too long). */
export function latexInputError(src: string): string | null {
  if (!src.trim()) return 'Enter an equation.';
  if (src.length > MAX_LATEX) return `The equation is too long (at most ${MAX_LATEX} characters).`;
  return null;
}

export const clampEquationSize = (v: number) => Math.min(MAX_EQUATION_SIZE, Math.max(MIN_EQUATION_SIZE, v));

/** Font size of an equation shape (its box scales the geometry). */
export function equationFontSize(s: Shape): number {
  const vb = s.equation?.vb;
  return vb && vb.w > 0 ? (s.w / vb.w) * 1000 : DEFAULT_EQUATION_SIZE;
}

/** Box size of rendered geometry at a font size. */
export function equationBox(vb: Rect, size: number): { w: number; h: number } {
  const k = size / 1000;
  return { w: Math.max(1, vb.w * k), h: Math.max(1, vb.h * k) };
}

/** A new equation shape centred on `c`. */
export function createEquationShape(id: string, c: Point, eq: ShapeEquation, size: number): Shape {
  const { w, h } = equationBox(eq.vb, clampEquationSize(size));
  return {
    id,
    type: 'equation',
    x: c.x - w / 2,
    y: c.y - h / 2,
    w,
    h,
    rotation: 0,
    stroke: null,
    strokeWidth: 2,
    dash: 'solid',
    fill: null,
    fillOpacity: 0,
    lockAspect: true,
    equation: eq,
    layer: 'front',
  };
}

/** Change an equation's content / size / colour; its centre (and rotation) stay where they are. */
export function updateEquationShape(s: Shape, eq: ShapeEquation, size: number): Shape {
  const { w, h } = equationBox(eq.vb, clampEquationSize(size));
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  return { ...s, x: cx - w / 2, y: cy - h / 2, w, h, equation: eq };
}
