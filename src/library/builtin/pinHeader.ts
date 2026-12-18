// v0.9.9 configurable Pin Header / Connector: ONE generator for every single- and double-row
// variant (1–20 pins per row). Variants are built-in symbols resolved by id, like the Generic
// DIP; pin ids are the pin numbers, so changing the count keeps the retained pins' ids and
// `swapSymbol` carries their wires. Pin names are per instance (`config.pinNames`), drawn through
// the symbol's empty 'pin-name' texts (see componentBodyTexts).

import type { PinDef, SymbolDef, SymbolText } from '../../types';
import { line, rect } from '../../symbols/draw';

export type HeaderRows = 1 | 2;
export const HEADER_MAX_PER_ROW = 20;
/** Presets offered in Properties (pins per row); any 1…20 is allowed as Custom. */
export const HEADER_PRESETS: { rows: HeaderRows; perRow: number }[] = [
  ...[2, 3, 4, 5, 6].map((n) => ({ rows: 1 as HeaderRows, perRow: n })),
  ...[2, 3, 4, 5, 6].map((n) => ({ rows: 2 as HeaderRows, perRow: n })),
];
export const HEADER_DEFAULT_ID = 'pin_header_1x4';
/** Older built-ins replaced by the configurable header (kept for saved projects, not listed). */
export const LEGACY_HEADER_IDS: Record<string, { rows: HeaderRows; perRow: number }> = {
  conn_2: { rows: 1, perRow: 2 },
  pin_header: { rows: 1, perRow: 4 },
};

export const headerSymbolId = (rows: HeaderRows, perRow: number) => `pin_header_${rows}x${perRow}`;
export const headerValue = (rows: HeaderRows, perRow: number) => `Conn_0${rows}x${String(perRow).padStart(2, '0')}`;

/** Rows / pins per row of a header symbol (generated or legacy), else null. */
export function headerShape(sym: SymbolDef): { rows: HeaderRows; perRow: number } | null {
  return sym.header ?? LEGACY_HEADER_IDS[sym.id] ?? null;
}

/**
 * Geometry: pitch 20 (pins on the 10-unit grid), centred on the origin. Single row: pins on the
 * left at x = −30, exactly the old Connector / Pin Header (1x4) drawing, names right of the
 * body. Double row: odd pins left (x = −50), even pins right (x = 50), names inside the body.
 */
export function headerSymbol(rows: HeaderRows, perRow: number): SymbolDef {
  const n = Math.max(1, Math.min(HEADER_MAX_PER_ROW, Math.round(perRow)));
  const ys = Array.from({ length: n }, (_, i) => i * 20 - (n - 1) * 10);
  const top = ys[0] - 8;
  const h = (n - 1) * 20 + 16;
  const pins: PinDef[] = [];
  const texts: SymbolText[] = [];
  let body: string;
  if (rows === 1) {
    body = rect(-10, top, 14, h);
    ys.forEach((y, i) => {
      const id = String(i + 1);
      body += line(-30, y, -10, y) + rect(-5, y - 2.5, 5, 5);
      pins.push({ id, name: id, x: -30, y });
      texts.push({ x: -20, y: y - 2.5, text: id, size: 7, anchor: 'middle', role: 'pin-number' });
      texts.push({ x: 8, y: y + 2.5, text: '', size: 7, anchor: 'start', role: 'pin-name' });
    });
  } else {
    body = rect(-30, top, 60, h);
    ys.forEach((y, i) => {
      const a = String(2 * i + 1);
      const b = String(2 * i + 2);
      body += line(-50, y, -30, y) + rect(-27, y - 2.5, 5, 5) + line(30, y, 50, y) + rect(22, y - 2.5, 5, 5);
      pins.push({ id: a, name: a, x: -50, y }, { id: b, name: b, x: 50, y });
      texts.push({ x: -40, y: y - 2.5, text: a, size: 7, anchor: 'middle', role: 'pin-number' });
      texts.push({ x: 40, y: y - 2.5, text: b, size: 7, anchor: 'middle', role: 'pin-number' });
      texts.push({ x: -19, y: y + 2.5, text: '', size: 7, anchor: 'start', role: 'pin-name' });
      texts.push({ x: 19, y: y + 2.5, text: '', size: 7, anchor: 'end', role: 'pin-name' });
    });
  }
  // Pin-name texts are matched to pins by order: one per pin, in pin order.
  const nameTexts = texts.filter((t) => t.role === 'pin-name');
  nameTexts.forEach((t, i) => (t.pin = pins[i].id));
  const x0 = rows === 1 ? -30 : -50;
  return {
    id: headerSymbolId(rows, n),
    name: `Pin Header / Connector (${rows}x${n})`,
    category: 'Switches & Connectors',
    refPrefix: 'J',
    defaultValue: headerValue(rows, n),
    kind: 'builtin',
    body,
    pins,
    texts,
    bounds: { x: x0, y: top, w: rows === 1 ? 34 : 100, h },
    refPos: { x: rows === 1 ? -3 : 0, y: top - 7 },
    valuePos: { x: rows === 1 ? -3 : 0, y: top + h + 7 },
    keywords: ['header', 'pin header', 'connector', 'terminal', 'jumper', `${rows}x${n}`],
    header: { rows, perRow: n },
    // V2: a connector only joins what is wired to each pin; nothing inside it.
    sim: { model: 'connector', pins: {} },
  };
}

/** Every variant (1x1 … 2x20); 1x4 is the one listed in the Standard Library. */
export const HEADER_VARIANTS: SymbolDef[] = ([1, 2] as HeaderRows[]).flatMap((r) =>
  Array.from({ length: HEADER_MAX_PER_ROW }, (_, i) => headerSymbol(r, i + 1)),
);

/** Ids of retained pins of `from` that the variant `to` no longer has. */
export function removedHeaderPins(from: SymbolDef, to: SymbolDef): string[] {
  const keep = new Set(to.pins.map((p) => p.id));
  return from.pins.filter((p) => !keep.has(p.id)).map((p) => p.id);
}

/** Per-instance pin names, sanitised (≤ 24 characters each, one per pin at most 40). */
export function parsePinNames(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.slice(0, 2 * HEADER_MAX_PER_ROW).map((s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, '').slice(0, 24) : ''));
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out.length ? out : undefined;
}
