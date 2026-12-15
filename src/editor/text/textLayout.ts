// v0.9.4: text box layout (Auto Wrap, Fit Text to Box, Manual), shared by the canvas and every
// export. Pure: text width comes from a measurer. The app installs an accurate canvas-based one
// at start-up (`installCanvasMeasurer`); without it (unit tests, scripts) a per-character width
// table is used. Visual line breaks are computed for drawing only; the stored text never changes.
import type { ShapeText, TextBoxLayout, TextFontFamily, TextVAlign } from '../../types';

/** Width of `text` at `size` px in `font` (a CSS font-family list), bold / italic. */
export type TextMeasurer = (text: string, size: number, font: string, bold: boolean, italic: boolean) => number;

/** Line height factor (as `textBlock`). */
export const LINE_HEIGHT = 1.2;
/** Smallest font size Fit Text to Box goes down to. */
export const MIN_FIT_SIZE = 4;
/** Default inner padding (the pre-v0.9.4 value), before half the outline width. */
export const DEFAULT_PADDING = 4;

// ───────────────────────── Measurement ─────────────────────────

const isWide = (cp: number) =>
  (cp >= 0x1100 && cp <= 0x115f) ||
  (cp >= 0x2e80 && cp <= 0xa4cf) ||
  (cp >= 0xac00 && cp <= 0xd7a3) ||
  (cp >= 0xf900 && cp <= 0xfaff) ||
  (cp >= 0xfe30 && cp <= 0xfe4f) ||
  (cp >= 0xff00 && cp <= 0xff60) ||
  (cp >= 0xffe0 && cp <= 0xffe6) ||
  (cp >= 0x20000 && cp <= 0x3fffd);

/** Approximate advance widths (em) of a proportional sans-serif face. */
function approxEm(ch: string): number {
  const cp = ch.codePointAt(0)!;
  if (isWide(cp)) return 1;
  if (' '.includes(ch)) return 0.28;
  if ('il.,:;|!\'`'.includes(ch)) return 0.25;
  if ('fjrtI()[]{}/\\-'.includes(ch)) return 0.34;
  if ('mwMW@'.includes(ch)) return 0.85;
  if (ch >= 'A' && ch <= 'Z') return 0.66;
  if (ch >= '0' && ch <= '9') return 0.56;
  return 0.52;
}

/** Deterministic fallback measurer (no DOM). */
export const approxMeasure: TextMeasurer = (text, size, font, bold) => {
  let em = 0;
  for (const ch of text) em += approxEm(ch);
  const mono = /mono|courier|consolas/i.test(font);
  if (mono) em = [...text].reduce((a, ch) => a + (isWide(ch.codePointAt(0)!) ? 1 : 0.6), 0);
  return em * size * (bold ? 1.06 : 1);
};

let measurer: TextMeasurer = approxMeasure;
export function setTextMeasurer(m: TextMeasurer | null): void {
  measurer = m ?? approxMeasure;
}
export const measureText: TextMeasurer = (t, s, f, b, i) => measurer(t, s, f, b, i);

/** Accurate measurer from a 2D canvas (browser only), with a small cache. */
export function installCanvasMeasurer(): void {
  if (typeof document === 'undefined') return;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return;
  const cache = new Map<string, number>();
  setTextMeasurer((text, size, font, bold, italic) => {
    // Measure at 100 px and scale: one cache entry per text and style.
    const k = `${bold ? 'b' : ''}${italic ? 'i' : ''}|${font}|${text}`;
    let w = cache.get(k);
    if (w === undefined) {
      ctx.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}100px ${font}`;
      w = ctx.measureText(text).width;
      if (cache.size > 5000) cache.clear();
      cache.set(k, w);
    }
    return (w * size) / 100;
  });
}

// ───────────────────────── Fonts ─────────────────────────

export const FONT_FAMILIES: Record<TextFontFamily, string> = {
  sans: 'Arial, Helvetica, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'Consolas, "Courier New", monospace',
};
/** The CSS font list of a label: its family, else the theme font. */
export const labelFont = (l: ShapeText, themeFont: string): string => (l.font ? FONT_FAMILIES[l.font] : themeFont);

// ───────────────────────── Line breaking ─────────────────────────

/** CJK and similar scripts break between any two characters. */
const breaksAnywhere = (ch: string) => isWide(ch.codePointAt(0)!);
/** Punctuation that never starts a line (kept with the character before it). */
const CLOSING = /[、。，．！？：；）」』】〉》”’,.!?:;)\]}]/;

/**
 * Split a paragraph into unbreakable pieces. A break is allowed after spaces, after '-' and '/'
 * (URLs, paths), and before / after every wide (CJK) character. Spaces stay attached to the
 * piece before them so they can be dropped at the end of a line.
 */
export function breakPieces(p: string): string[] {
  const out: string[] = [];
  let cur = '';
  const chars = [...p];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (breaksAnywhere(ch)) {
      // Closing punctuation stays with the piece before it; any other wide character starts one.
      if (cur && !CLOSING.test(ch)) {
        out.push(cur);
        cur = '';
      }
      cur += ch;
      // A break after it, unless spaces or closing punctuation follow.
      if (next && !/\s/.test(next) && !CLOSING.test(next)) {
        out.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
    if (ch === ' ' || ch === '\t') {
      if (next !== ' ' && next !== '\t') {
        out.push(cur);
        cur = '';
      }
    } else if ((ch === '-' || ch === '/') && next && next !== ' ') {
      out.push(cur);
      cur = '';
    } else if (next && breaksAnywhere(next) && !CLOSING.test(next)) {
      out.push(cur);
      cur = '';
    }
  }
  if (cur) out.push(cur);
  return out;
}

export interface WrapStyle {
  size: number;
  font: string;
  bold: boolean;
  italic: boolean;
}

/**
 * Greedy line breaking of `text` into lines no wider than `width` (explicit line breaks kept).
 * A piece wider than a whole line (a long word or URL) is broken between characters.
 * `broke` tells whether any piece had to be broken that way.
 */
export function wrapText(text: string, width: number, st: WrapStyle): { lines: string[]; broke: boolean } {
  const w = (s: string) => measureText(s, st.size, st.font, st.bold, st.italic);
  const lines: string[] = [];
  let broke = false;
  for (const para of text.split('\n')) {
    if (!para) {
      lines.push('');
      continue;
    }
    let line = '';
    const flush = () => {
      lines.push(line.replace(/[ \t]+$/, ''));
      line = '';
    };
    for (const piece of breakPieces(para)) {
      const cand = line + piece;
      if (!line || w(cand.replace(/[ \t]+$/, '')) <= width) {
        if (!line && w(piece.replace(/[ \t]+$/, '')) > width) {
          // Too long for any line: break between characters.
          broke = true;
          for (const ch of piece) {
            if (line && w((line + ch).replace(/[ \t]+$/, '')) > width) flush();
            if (!line && (ch === ' ' || ch === '\t')) continue;
            line += ch;
          }
          continue;
        }
        line = cand;
        continue;
      }
      flush();
      if (w(piece.replace(/[ \t]+$/, '')) > width) {
        broke = true;
        for (const ch of piece) {
          if (line && w((line + ch).replace(/[ \t]+$/, '')) > width) flush();
          if (!line && (ch === ' ' || ch === '\t')) continue;
          line += ch;
        }
      } else line = piece.replace(/^[ \t]+/, '');
    }
    flush();
  }
  return { lines, broke };
}

// ───────────────────────── Box layout ─────────────────────────

export interface TextBoxGeometry {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Outline width when the box has an outline, else 0. */
  stroke: number;
}

export interface TextBoxLayoutResult {
  mode: TextBoxLayout;
  lines: string[];
  size: number;
  font: string;
  /** Anchor x of every line and the vertical centre of the block (as `textBlock` takes them). */
  x: number;
  cy: number;
  /** The text needs more height than the box has (shown in the editor, never cut off). */
  overflow: boolean;
  /** Block size (for bounds). */
  blockW: number;
  blockH: number;
}

export const layoutMode = (l: ShapeText): TextBoxLayout => l.layout ?? 'manual';
export const vAlignOf = (l: ShapeText): TextVAlign => l.valign ?? 'middle';
export const paddingOf = (l: ShapeText): number => l.padding ?? DEFAULT_PADDING;

/**
 * Layout of a text box label inside its (unrotated) box. Manual: the stored lines at the stored
 * size (the pre-v0.9.4 drawing). Auto Wrap: wrapped to the inner width at the stored size.
 * Fit Text to Box: wrapped, and the size reduced (never enlarged) only as far as needed for the
 * whole text to fit the inner width and height without breaking words, down to MIN_FIT_SIZE.
 */
export function layoutTextBox(l: ShapeText, box: TextBoxGeometry, themeFont: string): TextBoxLayoutResult {
  const font = labelFont(l, themeFont);
  const pad = paddingOf(l) + box.stroke / 2;
  const innerW = Math.max(1, box.w - 2 * pad);
  const innerH = Math.max(1, box.h - 2 * pad);
  const mode = layoutMode(l);
  const style = (size: number): WrapStyle => ({ size, font, bold: !!l.bold, italic: !!l.italic });
  let size = l.size;
  let lines: string[];
  if (mode === 'manual') lines = l.text.split('\n');
  else if (mode === 'wrap') lines = wrapText(l.text, innerW, style(size)).lines;
  else {
    const fits = (s: number) => {
      const r = wrapText(l.text, innerW, style(s));
      return { ok: !r.broke && r.lines.length * s * LINE_HEIGHT <= innerH + 1e-6, lines: r.lines };
    };
    let best = fits(size);
    if (!best.ok) {
      // Largest size (0.25 px steps) that fits; at the minimum, wrap anyway.
      let lo = MIN_FIT_SIZE;
      let hi = size;
      while (hi - lo > 0.25) {
        const mid = Math.round(((lo + hi) / 2) * 4) / 4;
        if (fits(mid).ok) lo = mid;
        else hi = mid;
      }
      size = lo;
      best = fits(size);
    }
    lines = best.lines;
  }
  const lh = size * LINE_HEIGHT;
  const blockH = lines.length * lh;
  const blockW = Math.max(0, ...lines.map((t) => measureText(t, size, font, !!l.bold, !!l.italic)));
  const v = vAlignOf(l);
  const cy = v === 'top' ? box.y + pad + blockH / 2 : v === 'bottom' ? box.y + box.h - pad - blockH / 2 : box.y + box.h / 2;
  const x = l.align === 'center' ? box.x + box.w / 2 : l.align === 'right' ? box.x + box.w - pad : box.x + pad;
  return { mode, lines, size, font, x, cy, overflow: blockH > innerH + 0.5, blockW, blockH };
}
