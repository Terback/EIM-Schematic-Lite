// v0.9.4: text box layout modes (Auto Wrap, Fit Text to Box, Manual).
import { describe, expect, it } from 'vitest';
import type { Shape, ShapeText } from '../types';
import { approxMeasure, breakPieces, layoutTextBox, measureText, wrapText, LINE_HEIGHT, MIN_FIT_SIZE } from './text/textLayout';
import { applyShapeStyle, createShape, textOverflowRect } from './geometry/shapes';
import { renderShape } from './renderer/shapeRender';
import { docBounds } from './geometry/bounds';
import { emptyDoc } from './tools/docOps';
import { parseShape } from '../persistence/serialize';
import { resolveSymbol } from '../library/registry';

const FONT = 'Arial';
const st = (size = 12) => ({ size, font: FONT, bold: false, italic: false });
const width = (s: string, size = 12) => measureText(s, size, FONT, false, false);
const box = (o: Partial<Shape> & { label: ShapeText }): Shape => ({
  id: 't',
  type: 'textbox',
  x: 0,
  y: 0,
  w: 120,
  h: 60,
  rotation: 0,
  stroke: null,
  strokeWidth: 1,
  dash: 'solid',
  fill: null,
  fillOpacity: 1,
  layer: 'front',
  ...o,
});
const label = (text: string, o: Partial<ShapeText> = {}): ShapeText => ({ text, size: 12, color: '#1f2937', align: 'left', ...o });
const tspans = (svg: string) => [...svg.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((m) => m[1]);
const PARA = 'The quick brown fox jumps over the lazy dog and keeps running across the field.';

describe('line breaking', () => {
  it('words wrap within the width; no line is wider; the text is kept (spaces only at breaks)', () => {
    const r = wrapText(PARA, 100, st());
    expect(r.lines.length).toBeGreaterThan(2);
    for (const l of r.lines) expect(width(l)).toBeLessThanOrEqual(100);
    expect(r.lines.join(' ')).toBe(PARA);
    expect(r.broke).toBe(false);
  });
  it('explicit line breaks and empty paragraphs are kept', () => {
    expect(wrapText('One\n\nTwo', 500, st()).lines).toEqual(['One', '', 'Two']);
  });
  it('a long word or URL is broken (after / and - first, then between characters)', () => {
    expect(breakPieces('https://example.com/a-b/c')).toEqual(['https:/', '/', 'example.com/', 'a-', 'b/', 'c']);
    const r = wrapText('see https://example.com/some/very/long/path/to/a/resource.html', 60, st());
    for (const l of r.lines) expect(width(l)).toBeLessThanOrEqual(60);
    expect(r.lines.join('').replace(/\s/g, '')).toBe('seehttps://example.com/some/very/long/path/to/a/resource.html');
    const word = wrapText('Supercalifragilisticexpialidocious', 40, st());
    expect(word.broke).toBe(true);
    expect(word.lines.join('')).toBe('Supercalifragilisticexpialidocious');
    for (const l of word.lines) expect(width(l)).toBeLessThanOrEqual(40);
  });
  it('Chinese text breaks between characters; closing punctuation stays on its line', () => {
    const zh = '这是一个用于测试自动换行功能的中文段落，没有空格分隔的单词。';
    const r = wrapText(zh, 60, st());
    expect(r.lines.length).toBeGreaterThan(3);
    expect(r.lines.join('')).toBe(zh);
    for (const l of r.lines) expect(width(l)).toBeLessThanOrEqual(60);
    expect(r.lines.some((l) => l.startsWith('，') || l.startsWith('。'))).toBe(false);
    // Mixed scripts; full-width closing punctuation never starts a piece.
    expect(breakPieces('EIM中文ok')).toEqual(['EIM', '中', '文', 'ok']);
    expect(breakPieces('换行符。 https://x')).toEqual(['换', '行', '符。 ', 'https:/', '/', 'x']);
    expect(breakPieces('中文，好')).toEqual(['中', '文，', '好']);
    expect(breakPieces('word。中')).toEqual(['word。', '中']);
  });
  it('the fallback measurer is deterministic and proportional', () => {
    expect(approxMeasure('iiii', 10, FONT, false, false)).toBeLessThan(approxMeasure('MMMM', 10, FONT, false, false));
    expect(approxMeasure('中', 10, FONT, false, false)).toBe(10);
  });
});

describe('layout modes', () => {
  it('Manual (and old boxes without a mode): the stored lines, exactly as before v0.9.4', () => {
    const old = box({ label: label('Line one is quite long indeed\nTwo') });
    const svg = renderShape(old, FONT, false);
    expect(tspans(svg)).toEqual(['Line one is quite long indeed', 'Two']);
    // Same markup as the pre-v0.9.4 renderer: x = left + 4, centre of the block at the box centre.
    expect(svg).toContain('<tspan x="4" y="22.8" dy="0.35em">');
    expect(svg).toContain('font-size="12"');
  });
  it('Auto Wrap: wraps to the inner width at the chosen size; reflows when the box changes', () => {
    const s = box({ label: label(PARA, { layout: 'wrap' }) });
    const t = layoutTextBox(s.label!, { x: 0, y: 0, w: 120, h: 60, stroke: 0 }, FONT);
    expect(t.size).toBe(12);
    for (const l of t.lines) expect(width(l)).toBeLessThanOrEqual(112);
    const wide = layoutTextBox(s.label!, { x: 0, y: 0, w: 400, h: 60, stroke: 0 }, FONT);
    expect(wide.lines.length).toBeLessThan(t.lines.length);
    expect(tspans(renderShape(s, FONT, false))).toEqual(t.lines);
    // Stored text unchanged.
    expect(s.label!.text).toBe(PARA);
  });
  it('Auto Wrap: text taller than the box overflows (flagged, nothing dropped) and is in the bounds', () => {
    const s = box({ h: 20, label: label(PARA, { layout: 'wrap', valign: 'top' }) });
    const t = layoutTextBox(s.label!, { x: 0, y: 0, w: 120, h: 20, stroke: 0 }, FONT);
    expect(t.overflow).toBe(true);
    expect(t.lines.join(' ')).toBe(PARA);
    const o = textOverflowRect(s)!;
    expect(o.y + o.h).toBeGreaterThan(20);
    const b = docBounds({ ...emptyDoc(), shapes: [s] }, resolveSymbol)!;
    expect(b.y + b.h).toBeGreaterThan(20);
    expect(textOverflowRect({ ...s, h: 200 })).toBeNull();
    expect(textOverflowRect({ ...s, label: { ...s.label!, layout: 'manual' } })).toBeNull();
  });
  it('Fit Text to Box: shrinks only as needed, never enlarges, fits width and height', () => {
    const fits = (o: Partial<ShapeText>, w: number, h: number) => layoutTextBox(label(PARA, { layout: 'fit', ...o }), { x: 0, y: 0, w, h, stroke: 0 }, FONT);
    const big = fits({ size: 12 }, 600, 200);
    expect(big.size).toBe(12);
    const small = fits({ size: 12 }, 120, 40);
    expect(small.size).toBeLessThan(12);
    expect(small.size).toBeGreaterThanOrEqual(MIN_FIT_SIZE);
    expect(small.lines.length * small.size * LINE_HEIGHT).toBeLessThanOrEqual(40 - 8 + 1e-6);
    for (const l of small.lines) expect(width(l, small.size)).toBeLessThanOrEqual(112);
    expect(small.overflow).toBe(false);
    // Largest fitting size (0.25 px steps): a quarter more no longer fits.
    const up = layoutTextBox(label(PARA, { layout: 'fit', size: small.size + 0.25 }), { x: 0, y: 0, w: 120, h: 40, stroke: 0 }, FONT);
    expect(up.size).toBeLessThan(small.size + 0.25);
    // Short text in a large box keeps the configured size (no enlarging).
    expect(layoutTextBox(label('Hi', { layout: 'fit', size: 10 }), { x: 0, y: 0, w: 300, h: 300, stroke: 0 }, FONT).size).toBe(10);
  });
  it('alignment and padding: horizontal anchor, vertical top / middle / bottom', () => {
    const g = { x: 10, y: 20, w: 100, h: 80, stroke: 2 };
    const at = (o: Partial<ShapeText>) => layoutTextBox(label('A\nB', { layout: 'wrap', ...o }), g, FONT);
    expect(at({ align: 'left', padding: 6 }).x).toBe(10 + 6 + 1);
    expect(at({ align: 'right', padding: 6 }).x).toBe(110 - 7);
    expect(at({ align: 'center' }).x).toBe(60);
    const blockH = 2 * 12 * LINE_HEIGHT;
    expect(at({ valign: 'top', padding: 0 }).cy).toBeCloseTo(20 + 1 + blockH / 2);
    expect(at({ valign: 'bottom', padding: 0 }).cy).toBeCloseTo(100 - 1 - blockH / 2);
    expect(at({ valign: 'middle' }).cy).toBe(60);
  });
  it('font family: serif / monospace / theme', () => {
    const svg = renderShape(box({ label: label('x', { layout: 'wrap', font: 'mono' }) }), FONT, false);
    expect(svg).toMatch(/font-family="Consolas/);
    expect(renderShape(box({ label: label('x', { layout: 'wrap' }) }), 'ThemeFont', false)).toContain('font-family="ThemeFont"');
  });
});

describe('creation, editing and persistence', () => {
  it('new text boxes default to Auto Wrap (from the top)', () => {
    const s = createShape('textbox', { x: 0, y: 0 }, { x: 100, y: 40 }, 'n');
    expect(s.label).toMatchObject({ layout: 'wrap', valign: 'top' });
  });
  it('style edits set the mode, padding (clamped) and font; Theme font removes it', () => {
    const s = createShape('textbox', { x: 0, y: 0 }, { x: 100, y: 40 }, 'n');
    const e = applyShapeStyle(s, { label: { layout: 'fit', padding: 500, font: 'serif' } });
    expect(e.label).toMatchObject({ layout: 'fit', padding: 100, font: 'serif' });
    expect(applyShapeStyle(e, { label: { font: undefined } }).label!.font).toBeUndefined();
  });
  it('save / load keeps the settings; untrusted values are dropped; old boxes stay Manual', () => {
    const s = box({ label: label('x', { layout: 'fit', valign: 'bottom', padding: 7, font: 'mono' }) });
    expect(parseShape(JSON.parse(JSON.stringify(s)))!.label).toEqual(s.label);
    const bad = parseShape({ ...s, label: { ...s.label, layout: 'justify', valign: 'up', padding: 'x', font: 'comic' } })!;
    expect(bad.label).toEqual(label('x'));
    expect(parseShape({ ...s, label: label('old') })!.label!.layout).toBeUndefined();
  });
});
