import type { IcPinSpec, IcSpec, PinDef, PinSide, SymbolDef, SymbolText } from '../../types';
// Explicit extension: the EIM board generator script (Node, no bundler) imports this module.
import { line, rect } from '../../symbols/draw.ts';

export type { IcPinSpec, IcSpec, PinSide };

export const PIN_SIDES: PinSide[] = ['left', 'right', 'top', 'bottom'];

/** Give every pin a unique, stable id (kept from the spec when present). */
export function withPinIds(pins: IcPinSpec[]): (IcPinSpec & { id: string })[] {
  const used = new Set<string>();
  return pins.map((p, i) => {
    let id = (p.id || p.number.trim() || `${p.side}${i + 1}`).replace(/[^\w\-:.#+]/g, '_');
    if (used.has(id)) {
      let n = 2;
      while (used.has(`${id}_${n}`)) n++;
      id = `${id}_${n}`;
    }
    used.add(id);
    return { ...p, id };
  });
}

/** Group pins by side (left, right, top, bottom) keeping their order within each side. */
export function groupBySide<T extends { side: PinSide }>(pins: T[]): T[] {
  return PIN_SIDES.flatMap((s) => pins.filter((p) => p.side === s));
}

/**
 * The editable spec of an IC symbol. Newer symbols carry it; for IC symbols saved by older
 * versions it is reconstructed from the pins (side from position, order along the edge).
 */
export function icSpecFromSymbol(sym: SymbolDef): IcSpec {
  if (sym.ic) return { ...sym.ic, pins: withPinIds(sym.ic.pins) };
  const b = sym.bounds;
  const sideOf = (x: number, y: number): PinSide => {
    if (Math.abs(x - b.x) < 0.5) return 'left';
    if (Math.abs(x - (b.x + b.w)) < 0.5) return 'right';
    if (Math.abs(y - b.y) < 0.5) return 'top';
    if (Math.abs(y - (b.y + b.h)) < 0.5) return 'bottom';
    // Fallback: the nearest edge.
    const d = { left: x - b.x, right: b.x + b.w - x, top: y - b.y, bottom: b.y + b.h - y };
    return (Object.entries(d).sort((p, q) => p[1] - q[1])[0][0] as PinSide);
  };
  const pins = sym.pins.map((p) => ({ id: p.id, number: p.id, name: p.name ?? '', side: sideOf(p.x, p.y), x: p.x, y: p.y }));
  // Legacy ids for unnamed pins were "left3" etc.: not a real pin number.
  for (const p of pins) if (/^(left|right|top|bottom)\d+$/.test(p.number)) p.number = '';
  const sorted = PIN_SIDES.flatMap((s) =>
    pins.filter((p) => p.side === s).sort((p, q) => (s === 'left' || s === 'right' ? p.y - q.y : p.x - q.x)),
  );
  return {
    id: sym.id,
    name: sym.name,
    refPrefix: sym.refPrefix,
    category: sym.category,
    defaultValue: sym.defaultValue,
    pins: withPinIds(sorted.map(({ id, number, name, side }) => ({ id, number, name, side }))),
  };
}

/**
 * Bulk pin entry: one pin per line, "1,3V3" / "1<TAB>3V3" / "1;3V3", or just "3V3"
 * (bare names get the next free number). These are free-form labels, not validated pinouts.
 */
export function parseBulkPins(text: string, side: PinSide, existing: { number: string }[]): IcPinSpec[] {
  let next = Math.max(0, ...existing.map((p) => parseInt(p.number, 10) || 0)) + 1;
  const out: IcPinSpec[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/\s*[,;\t]\s*/);
    const number = parts.length >= 2 ? parts[0] : String(next);
    const name = parts.length >= 2 ? parts.slice(1).join(',') : parts[0];
    const n = parseInt(number, 10);
    if (Number.isFinite(n)) next = Math.max(next, n + 1);
    out.push({ number, name, side });
  }
  return out;
}

/** Can this symbol's pins be edited with the IC generator? */
export function isIcSymbol(sym: SymbolDef): boolean {
  return !!sym.ic || sym.kind === 'ic';
}

/** Block Diagram body fill (fixed white, independent of the theme and the export background). */
export const BLOCK_FILL = '#ffffff';

const PITCH = 20;
const PIN_LEN = 20;
const NAME_SIZE = 7;
const NUM_SIZE = 6;
const CHAR_W = NAME_SIZE * 0.6;

const roundUp10 = (v: number) => Math.ceil(v / 10) * 10;

/** Offsets along an edge for `count` pins, centred on 0 and on the 10-unit grid. */
function offsets(count: number): number[] {
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * PITCH);
}

/** Generate a rectangular IC/module symbol with pins, names, numbers and anchors. */
export function generateIcSymbol(input: IcSpec): SymbolDef {
  const spec: IcSpec = { ...input, pins: withPinIds(input.pins) };
  const by = (side: PinSide) => spec.pins.filter((p) => p.side === side);
  const L = by('left');
  const R = by('right');
  const T = by('top');
  const B = by('bottom');
  const longest = (ps: IcPinSpec[]) => Math.max(0, ...ps.map((p) => p.name.length));

  const rows = Math.max(L.length, R.length);
  const cols = Math.max(T.length, B.length);
  // Room taken inside the box by pin names on each edge.
  const wL = L.length ? longest(L) * CHAR_W + 6 : 0;
  const wR = R.length ? longest(R) * CHAR_W + 6 : 0;
  const hT = T.length ? longest(T) * CHAR_W + 6 : 0;
  const hB = B.length ? longest(B) * CHAR_W + 6 : 0;
  // Half-span of the pin rows/columns (pins are centred on the edge).
  const spanX = cols ? ((cols - 1) * PITCH) / 2 : 0;
  const spanY = rows ? ((rows - 1) * PITCH) / 2 : 0;
  // Side names must not reach the top/bottom pin columns (and vice versa), so corners stay clear.
  const halfW = Math.max(
    30,
    roundUp10(Math.max(spanX + 10, (wL + wR) / 2 + 8, cols ? spanX + Math.max(wL, wR) + 6 : 0)),
  );
  const halfH = Math.max(
    20,
    roundUp10(Math.max(spanY + 10, (hT + hB) / 2 + 8, rows ? spanY + Math.max(hT, hB) + 6 : 0)),
  );

  let body = rect(-halfW, -halfH, halfW * 2, halfH * 2);
  if (spec.fill) body = body.replace('<rect ', `<rect fill="${BLOCK_FILL}" `);
  const pins: PinDef[] = [];
  const texts: SymbolText[] = [];

  const add = (p: IcPinSpec, x: number, y: number, side: PinSide) => {
    const id = p.id!;
    let px = x;
    let py = y;
    if (side === 'left') px = -halfW - PIN_LEN;
    if (side === 'right') px = halfW + PIN_LEN;
    if (side === 'top') py = -halfH - PIN_LEN;
    if (side === 'bottom') py = halfH + PIN_LEN;
    body += line(px, py, x, y);
    pins.push({ id, x: px, y: py, name: p.name });
    const nm = p.name.trim();
    const num = p.number.trim();
    const N = 'pin-name' as const;
    const U = 'pin-number' as const;
    if (side === 'left') {
      if (nm) texts.push({ x: x + 4, y, text: nm, size: NAME_SIZE, anchor: 'start', role: N });
      if (num) texts.push({ x: x - PIN_LEN / 2, y: y - 4, text: num, size: NUM_SIZE, anchor: 'middle', role: U });
    } else if (side === 'right') {
      if (nm) texts.push({ x: x - 4, y, text: nm, size: NAME_SIZE, anchor: 'end', role: N });
      if (num) texts.push({ x: x + PIN_LEN / 2, y: y - 4, text: num, size: NUM_SIZE, anchor: 'middle', role: U });
    } else if (side === 'top') {
      if (nm) texts.push({ x, y: y + 4, text: nm, size: NAME_SIZE, anchor: 'end', vertical: true, role: N });
      if (num) texts.push({ x: x - 4, y: y - PIN_LEN / 2, text: num, size: NUM_SIZE, anchor: 'middle', vertical: true, role: U });
    } else {
      if (nm) texts.push({ x, y: y - 4, text: nm, size: NAME_SIZE, anchor: 'start', vertical: true, role: N });
      if (num) texts.push({ x: x - 4, y: y + PIN_LEN / 2, text: num, size: NUM_SIZE, anchor: 'middle', vertical: true, role: U });
    }
  };

  offsets(L.length).forEach((o, i) => add(L[i], -halfW, o, 'left'));
  offsets(R.length).forEach((o, i) => add(R[i], halfW, o, 'right'));
  offsets(T.length).forEach((o, i) => add(T[i], o, -halfH, 'top'));
  offsets(B.length).forEach((o, i) => add(B[i], o, halfH, 'bottom'));

  const extX = halfW + (L.length || R.length ? PIN_LEN : 0);
  const extY = halfH + (T.length || B.length ? PIN_LEN : 0);
  const top = -halfH - (T.length ? PIN_LEN : 0);
  const bottom = halfH + (B.length ? PIN_LEN : 0);

  return {
    id: spec.id,
    name: spec.name,
    category: spec.category ?? 'Custom',
    refPrefix: spec.refPrefix || 'U',
    defaultValue: spec.defaultValue ?? spec.name,
    body,
    pins,
    texts,
    bounds: { x: -extX, y: -extY, w: extX * 2, h: extY * 2 },
    refPos: { x: 0, y: top - 8 },
    valuePos: { x: 0, y: bottom + 8 },
    kind: 'ic',
    keywords: ['ic', 'module', spec.name.toLowerCase()],
    ic: spec,
  };
}
