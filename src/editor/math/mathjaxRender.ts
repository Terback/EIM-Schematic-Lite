// LaTeX → standalone SVG geometry with MathJax (bundled, no network, no fonts to load).
// Imported dynamically by the equation editor only, so MathJax stays out of the main bundle.
//
// Safety: only the `base` and `ams` TeX packages are loaded, so commands that could add links,
// styles, classes, HTML or load extensions (\href, \style, \class, \cssId, \require, \unicode …)
// do not exist and are reported as errors. Output uses `fontCache: 'none'` (glyphs as inline
// paths: no <defs>, no ids that could collide between equations) and then goes through the same
// SVG sanitiser as imported symbols.

import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import type { Rect } from '../../types';
import { sanitizeFragment } from '../../library/custom/svgSanitize';
import { latexInputError, MAX_EQUATION_SVG, renderableLatex } from './equation';

export type LatexResult = { ok: true; vb: Rect; svg: string } | { ok: false; error: string };

type Converter = (latex: string) => { viewBox: string | null; inner: string };
let converter: Converter | null = null;

function getConverter(): Converter {
  if (converter) return converter;
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const tex = new TeX({
    packages: ['base', 'ams'],
    // Report errors instead of drawing them in red inside the equation.
    formatError: (_jax: unknown, err: Error) => {
      throw err;
    },
  });
  const svg = new SVG({ fontCache: 'none' });
  const doc = mathjax.document('', { InputJax: tex, OutputJax: svg });
  converter = (latex) => {
    const container = doc.convert(latex, { display: true });
    const root = adaptor.firstChild(container) as Parameters<typeof adaptor.getAttribute>[0];
    return { viewBox: adaptor.getAttribute(root, 'viewBox'), inner: adaptor.innerHTML(root) };
  };
  return converter;
}

/** Render LaTeX source (as typed by the user) to sanitised vector geometry, or an error message. */
export function renderLatex(src: string): LatexResult {
  const pre = latexInputError(src);
  if (pre) return { ok: false, error: pre };
  let out: { viewBox: string | null; inner: string };
  try {
    out = getConverter()(renderableLatex(src));
  } catch (e) {
    // MathJax's TeX errors are not Error instances, but carry a readable message.
    const m = (e as { message?: unknown } | null)?.message;
    const msg = typeof m === 'string' && m.trim() ? m.trim() : 'The equation could not be read.';
    return { ok: false, error: msg };
  }
  const n = (out.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  if (n.length !== 4 || !n.every(Number.isFinite) || n[2] <= 0 || n[3] <= 0) return { ok: false, error: 'The equation is empty.' };
  const svg = sanitizeFragment(out.inner);
  if (!svg) return { ok: false, error: 'The equation could not be drawn.' };
  if (svg.length > MAX_EQUATION_SVG) return { ok: false, error: 'The equation is too large.' };
  return { ok: true, vb: { x: n[0], y: n[1], w: n[2], h: n[3] }, svg };
}
