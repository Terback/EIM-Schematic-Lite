// Engineering value parser for simulation (V2 Milestone 2). Pure.
//
// Accepts what students write on schematics: "10k", "4.7k", "4k7", "2R2", "1M", "1meg", "100n",
// "0.5mA", "5V", "9 V", "10kΩ", "330 ohm", "1e3". A value that cannot be read is an ERROR with a
// suggestion: it is never replaced by a default (design §17 D6).

export type Unit = 'Ω' | 'V' | 'A' | 'F' | 'H';

export type ParsedValue = { ok: true; value: number } | { ok: false; error: string; hint?: string };

const PREFIX: Record<string, number> = {
  f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3,
  k: 1e3, K: 1e3, M: 1e6, meg: 1e6, MEG: 1e6, Meg: 1e6, G: 1e9,
};

const UNIT_WORDS: Record<Unit, RegExp> = {
  Ω: /(?:Ω|ω|Ohms?|ohms?|OHMS?)$/,
  V: /(?:V|v|volts?|Volts?)$/,
  A: /(?:A|amps?|Amps?)$/,
  F: /F$/,
  H: /H$/,
};

const NAMES: Record<Unit, string> = { Ω: 'resistance', V: 'voltage', A: 'current', F: 'capacitance', H: 'inductance' };
const EXAMPLES: Record<Unit, string> = { Ω: '10k, 4.7k, 4k7, 220, 1M', V: '5V, 3.3, 9 V, 1.5V', A: '1mA, 20m, 0.5A', F: '100n, 10uF, 1µ', H: '10u, 1mH' };

/**
 * Parse `text` as a quantity in `unit`. The unit symbol is optional; SI prefixes f p n u µ m k M
 * (or meg) G; RKM notation puts the prefix in place of the decimal point (4k7 = 4.7k, 2R2 = 2.2 Ω,
 * 1V5 = 1.5 V). "m" is milli, "M" / "meg" is mega.
 */
export function parseValue(text: string, unit: Unit): ParsedValue {
  const raw = text.trim();
  const bad = (why?: string): ParsedValue => ({
    ok: false,
    error: raw ? `“${raw}” is not a ${NAMES[unit]} value${why ? ` (${why})` : ''}` : `No ${NAMES[unit]} value is given`,
    hint: `Write a number with an optional prefix, e.g. ${EXAMPLES[unit]}.`,
  });
  if (!raw) return bad();
  let s = raw.replace(/\s+/g, '');
  // Strip the unit word. For F and H the bare letter is only a unit after a number or prefix.
  const m = UNIT_WORDS[unit].exec(s);
  if (m && m.index > 0) s = s.slice(0, m.index);
  if (unit === 'Ω' && /^[0-9.]+R$/i.test(s)) s = s.slice(0, -1); // "220R"
  if (!s) return bad();

  // Plain or exponent number with an optional prefix suffix.
  const plain = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(meg|MEG|Meg|[fpnuµμmkKMG])?$/.exec(s);
  if (plain) {
    const v = parseFloat(plain[1]) * (plain[2] ? PREFIX[plain[2]] : 1);
    return Number.isFinite(v) ? { ok: true, value: v } : bad();
  }
  // RKM: digits, prefix (or R / the unit letter as the decimal point), digits.
  const point = unit === 'Ω' ? 'R' : unit;
  const rkm = new RegExp(`^(\\d+)(meg|[fpnuµμmkKMG]|${point}|${point.toLowerCase()})(\\d+)$`).exec(s);
  if (rkm) {
    const scale = rkm[2].toUpperCase() === point.toUpperCase() ? 1 : PREFIX[rkm[2]];
    const v = parseFloat(`${rkm[1]}.${rkm[3]}`) * scale;
    return Number.isFinite(v) ? { ok: true, value: v } : bad();
  }
  return bad();
}

/** Format a number with an SI prefix and unit, e.g. 2.5 → "2.500 V", 0.00125 → "1.250 mA". */
export function formatSi(v: number, unit: string, digits = 4): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a < 1e-15) return `0 ${unit}`.trim();
  const steps: [number, string][] = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f']];
  let [scale, pre] = steps[steps.length - 1];
  for (const st of steps) {
    if (a >= st[0] * 0.9995) {
      [scale, pre] = st;
      break;
    }
  }
  const x = v / scale;
  const ax = Math.abs(x);
  const dec = Math.max(0, digits - (ax >= 100 ? 3 : ax >= 10 ? 2 : 1));
  return `${x.toFixed(dec)} ${pre}${unit}`;
}
