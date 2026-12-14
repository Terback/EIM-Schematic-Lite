// Four-band resistor colour code (IEC 60062): two significant digits, a multiplier, tolerance.
// Only values that four bands represent exactly get bands; anything else returns null so the
// illustration never shows a misleading code.

export const BAND_COLORS: Record<string, string> = {
  black: '#1b1b1b',
  brown: '#7a4a24',
  red: '#d12a22',
  orange: '#ee7a1a',
  yellow: '#f3d21c',
  green: '#2e9b46',
  blue: '#2f62c8',
  violet: '#8a45b8',
  grey: '#8d8d8d',
  white: '#f5f5f5',
  gold: '#c9a23a',
  silver: '#b9bcc1',
};

const DIGITS = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white'];
/** Multiplier exponent → band colour (10^-2 silver … 10^9 white). */
const MULT: Record<number, string> = { [-2]: 'silver', [-1]: 'gold', 0: 'black', 1: 'brown', 2: 'red', 3: 'orange', 4: 'yellow', 5: 'green', 6: 'blue', 7: 'violet', 8: 'grey', 9: 'white' };

/**
 * Resistance in ohms from a value label: "220", "4.7k", "4k7", "10 kΩ", "1M", "0.47", "2R2",
 * "100 ohm". Null when it is not a plain resistance.
 */
export function parseResistance(value: string): number | null {
  let s = value.trim().replace(/\s+/g, '').replace(/(Ω|ohms?|Ohms?|OHMS?)$/u, '');
  if (!s) return null;
  // RKM notation: 4k7, 2R2, 1M5.
  const rkm = s.match(/^(\d+)([RrKkMm])(\d+)$/);
  if (rkm) s = `${rkm[1]}.${rkm[3]}${rkm[2].toLowerCase() === 'r' ? '' : rkm[2]}`;
  const m = s.match(/^(\d+(?:\.\d+)?|\.\d+)([kKmMgG]|[Rr])?$/);
  if (!m) return null;
  const mul = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, g: 1e9, G: 1e9, r: 1, R: 1 }[m[2] ?? 'r'] ?? 1;
  const v = Number(m[1]) * mul;
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** The four band colour names for a resistance, or null when four bands cannot show it exactly. */
export function resistorBands(value: string): [string, string, string, string] | null {
  const ohms = parseResistance(value);
  if (ohms === null) return null;
  for (let e = -2; e <= 9; e++) {
    const sig = ohms / 10 ** e;
    const r = Math.round(sig);
    if (r >= 10 && r <= 99 && Math.abs(sig - r) < 1e-6 * Math.max(1, sig)) {
      return [DIGITS[Math.floor(r / 10)], DIGITS[r % 10], MULT[e], 'gold'];
    }
  }
  return null;
}
