// Structural and safety validation of symbol data from files (.symbol.json, .library.json,
// the Standard Library manifest). Pure and DOM-free on purpose: the Node scripts
// `npm run library:sync` / `library:validate` import this file directly, so it must not import
// runtime code (type-only imports are fine) and must only use erasable TypeScript syntax.
//
// Validation REJECTS unsafe or malformed data with a reason. Accepted markup is additionally
// passed through the allow-list sanitiser in the browser before use (defence in depth).

export const SYMBOL_FILE_FORMAT = 'schematic-lite-symbol';
export const LIBRARY_FILE_FORMAT = 'schematic-lite-library';
export const MANIFEST_FORMAT = 'schematic-lite-manifest';
export const LIBRARY_SCHEMA_VERSION = 1;

export const SYMBOL_FILE_EXTENSION = '.symbol.json';
export const LIBRARY_FILE_EXTENSION = '.library.json';

export const SAFE_ID = /^[A-Za-z0-9_\-:.]{1,80}$/;
export const REPRESENTATIONS = ['schematic', 'illustration', 'block'] as const;

const MAX_COORD = 100_000;
const MAX_PINS = 2000;
const MAX_MARKUP = 2_000_000;
const MAX_FIELD = 500;
const SAFE_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Reasons why SVG markup is unsafe (scripts, handlers, external references …); empty = safe. */
export function unsafeMarkupReasons(markup: string): string[] {
  const out: string[] = [];
  if (/<\s*script\b/i.test(markup)) out.push('contains a <script> element');
  const bad = /<\s*(foreignObject|iframe|object|embed|audio|video|link|meta|base|style|animate|animateMotion|animateTransform|set|handler|listener)\b/i.exec(markup);
  if (bad) out.push(`contains a disallowed <${bad[1]}> element`);
  if (/<[^>]*\son[a-z]+\s*=/i.test(markup)) out.push('contains an event handler attribute (on…)');
  if (/(javascript|vbscript)\s*:/i.test(markup)) out.push('contains a script URL');
  if (/<!\s*(DOCTYPE|ENTITY)/i.test(markup)) out.push('contains a DOCTYPE / ENTITY declaration');
  if (/@import|\bexpression\s*\(|-moz-binding|behavior\s*:/i.test(markup)) out.push('contains unsafe CSS');
  const href = /\s(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gi;
  let m: RegExpExecArray | null;
  while ((m = href.exec(markup))) {
    const v = m[2].trim();
    if (!v.startsWith('#') && !SAFE_IMAGE.test(v)) {
      out.push(`references an external resource (${v.slice(0, 60)})`);
      break;
    }
  }
  const url = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
  while ((m = url.exec(markup))) {
    if (!m[2].trim().startsWith('#')) {
      out.push(`references an external resource (url(${m[2].slice(0, 60)}))`);
      break;
    }
  }
  return out;
}

function checkPoint(v: unknown, what: string, errors: string[], optional = false): void {
  if (v === undefined && optional) return;
  if (!isObj(v) || !finite(v.x) || !finite(v.y)) {
    errors.push(`${what} must be {x, y} with finite numbers`);
    return;
  }
  if (Math.abs(v.x) > MAX_COORD || Math.abs(v.y) > MAX_COORD) errors.push(`${what} is out of range`);
}

function checkString(v: unknown, what: string, errors: string[], opts: { required?: boolean; max?: number } = {}): void {
  if (v === undefined && !opts.required) return;
  if (typeof v !== 'string') return void errors.push(`${what} must be a string`);
  if (opts.required && !v.trim()) errors.push(`${what} must not be empty`);
  if (v.length > (opts.max ?? MAX_FIELD)) errors.push(`${what} is too long`);
}

/** Validate a symbol definition object. Returns a list of problems (empty = valid). */
export function checkSymbol(raw: unknown): string[] {
  const e: string[] = [];
  if (!isObj(raw)) return ['symbol must be an object'];
  if (typeof raw.id !== 'string' || !SAFE_ID.test(raw.id)) e.push('id must be 1–80 characters of A–Z a–z 0–9 _ - : .');
  checkString(raw.name, 'name', e, { required: true, max: 200 });
  checkString(raw.category, 'category', e, { max: 100 });
  checkString(raw.refPrefix, 'refPrefix', e, { max: 20 });
  checkString(raw.defaultValue, 'defaultValue', e, { max: 200 });
  for (const f of ['description', 'manufacturer', 'product', 'family', 'version'] as const) checkString(raw[f], f, e);
  if (raw.representation !== undefined && !(REPRESENTATIONS as readonly unknown[]).includes(raw.representation)) {
    e.push(`representation must be one of ${REPRESENTATIONS.join(', ')}`);
  }
  if (raw.kind !== undefined && raw.kind !== 'svg' && raw.kind !== 'ic') e.push('kind must be "svg" or "ic"');
  if (raw.keywords !== undefined && (!Array.isArray(raw.keywords) || raw.keywords.some((k) => typeof k !== 'string' || k.length > 100))) {
    e.push('keywords must be a list of short strings');
  }

  for (const f of ['body', 'colorBody'] as const) {
    const v = raw[f];
    if (v === undefined && f === 'colorBody') continue;
    if (typeof v !== 'string') {
      e.push(`${f} must be a string of SVG markup`);
      continue;
    }
    if (v.length > MAX_MARKUP) e.push(`${f} is too large`);
    for (const r of unsafeMarkupReasons(v)) e.push(`${f} ${r}`);
  }

  if (!isObj(raw.bounds) || ![raw.bounds.x, raw.bounds.y, raw.bounds.w, raw.bounds.h].every(finite)) {
    e.push('bounds must be {x, y, w, h} with finite numbers');
  } else if ((raw.bounds.w as number) <= 0 || (raw.bounds.h as number) <= 0 || (raw.bounds.w as number) > MAX_COORD || (raw.bounds.h as number) > MAX_COORD) {
    e.push('bounds width and height must be positive and in range');
  }
  checkPoint(raw.refPos, 'refPos', e);
  checkPoint(raw.valuePos, 'valuePos', e);

  if (!Array.isArray(raw.pins)) e.push('pins must be a list');
  else {
    if (raw.pins.length > MAX_PINS) e.push('too many pins');
    const ids = new Set<string>();
    raw.pins.forEach((p, i) => {
      if (!isObj(p)) return void e.push(`pin ${i + 1} must be an object`);
      if (typeof p.id !== 'string' || !p.id || p.id.length > 80) e.push(`pin ${i + 1} needs a string id`);
      else if (ids.has(p.id)) e.push(`duplicate pin id "${p.id}"`);
      else ids.add(p.id);
      checkPoint(p, `pin ${i + 1}`, e);
      checkString(p.name, `pin ${i + 1} name`, e, { max: 80 });
      checkString(p.number, `pin ${i + 1} number`, e, { max: 40 });
      checkString(p.alt, `pin ${i + 1} alternate functions`, e, { max: 200 });
    });
  }
  if (raw.texts !== undefined) {
    if (!Array.isArray(raw.texts)) e.push('texts must be a list');
    else
      raw.texts.forEach((t, i) => {
        if (!isObj(t) || !finite(t.x) || !finite(t.y) || typeof t.text !== 'string' || (t.size !== undefined && !finite(t.size))) {
          e.push(`text ${i + 1} is malformed`);
        } else {
          if (t.role !== undefined && t.role !== 'pin-name' && t.role !== 'pin-number') e.push(`text ${i + 1} role must be pin-name or pin-number`);
          if (t.solo !== undefined) checkPoint(t.solo, `text ${i + 1} solo position`, e);
        }
      });
  }
  if (raw.ic !== undefined && (!isObj(raw.ic) || !Array.isArray(raw.ic.pins))) e.push('ic must be an IC spec with a pins list');
  if (raw.instrument !== undefined) checkInstrument(raw.instrument, e, raw.pins);
  return e;
}

/**
 * Insertion footprint: existing, distinct pin ids whose positions all lie on the breadboard
 * lattice (whole multiples of 10 units from the first), so the part can seat without distortion.
 */
function checkMountPins(v: unknown, pins: unknown, e: string[]): void {
  if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === 'string')) return void e.push('instrument mountPins must be a non-empty list of pin ids');
  if (new Set(v).size !== v.length) e.push('instrument mountPins has duplicate pin ids');
  const list = Array.isArray(pins) ? pins.filter(isObj) : [];
  const at = v.map((id) => list.find((p) => p.id === id));
  const missing = v.filter((_, i) => !at[i]);
  if (missing.length) return void e.push(`instrument mountPins names unknown pins: ${missing.slice(0, 5).join(', ')}`);
  const [x0, y0] = [Number(at[0]!.x), Number(at[0]!.y)];
  const off = (d: number) => Math.abs(d / 10 - Math.round(d / 10)) > 0.001;
  if (at.some((p) => off(Number(p!.x) - x0) || off(Number(p!.y) - y0))) e.push('instrument mountPins must lie on the 10-unit (2.54 mm) lattice');
}

export const INSTRUMENT_TYPES = ['mego', 'vego', 'zoolark', 'mego-dual', 'board', 'module'] as const;

/** Configurable instrument data: known type, a display rectangle, safe mode artwork. */
function checkInstrument(v: unknown, e: string[], pins?: unknown): void {
  if (!isObj(v)) return void e.push('instrument must be an object');
  if (!(INSTRUMENT_TYPES as readonly unknown[]).includes(v.type)) e.push(`instrument type must be one of ${INSTRUMENT_TYPES.join(', ')}`);
  const d = v.display;
  if (!isObj(d) || ![d.x, d.y, d.w, d.h].every(finite) || (d.w as number) <= 0 || (d.h as number) <= 0) {
    e.push('instrument display must be {x, y, w, h} with a positive size');
  }
  if (v.layers !== undefined) {
    if (!isObj(v.layers)) e.push('instrument layers must be an object of SVG markup');
    else
      for (const [k, m] of Object.entries(v.layers)) {
        if (!/^[a-z][a-z0-9-]{0,39}$/.test(k)) e.push(`instrument layer name "${k.slice(0, 40)}" is invalid`);
        if (typeof m !== 'string') e.push(`instrument layer ${k} must be SVG markup`);
        else {
          if (m.length > MAX_MARKUP) e.push(`instrument layer ${k} is too large`);
          for (const r of unsafeMarkupReasons(m)) e.push(`instrument layer ${k} ${r}`);
        }
      }
  }
  if (v.terminals !== undefined) {
    if (typeof v.terminals !== 'string') e.push('instrument terminals must be SVG markup');
    else {
      if (v.terminals.length > MAX_MARKUP) e.push('instrument terminals are too large');
      for (const r of unsafeMarkupReasons(v.terminals)) e.push(`instrument terminals ${r}`);
    }
  }
  if (v.pinLabels !== undefined && (!isObj(v.pinLabels) || typeof v.pinLabels.names !== 'boolean' || typeof v.pinLabels.numbers !== 'boolean')) {
    e.push('instrument pinLabels must be {names, numbers} booleans');
  }
  if (v.mountPins !== undefined) checkMountPins(v.mountPins, pins, e);
  if (v.fields !== undefined) {
    if (!isObj(v.fields)) e.push('instrument fields must be an object');
    else
      for (const [k, f] of Object.entries(v.fields)) {
        if (!isObj(f) || ![f.x, f.y, f.size, f.maxWidth].every(finite)) e.push(`instrument field ${k.slice(0, 40)} is malformed`);
      }
  }
}

/**
 * A manifest / library path must be a plain relative path to a .symbol.json file inside the
 * library folder: no absolute paths, URLs, backslashes, "." or ".." segments.
 */
export function checkLibraryPath(p: unknown): string | null {
  if (typeof p !== 'string' || !p) return 'path must be a non-empty string';
  if (p.length > 200) return 'path is too long';
  if (!/^[A-Za-z0-9_\-./]+$/.test(p)) return 'path may only contain A–Z a–z 0–9 _ - . /';
  if (p.startsWith('/')) return 'path must be relative';
  if (p.split('/').some((s) => s === '' || s === '.' || s === '..')) return 'path must not contain empty, "." or ".." segments';
  if (!p.endsWith(SYMBOL_FILE_EXTENSION)) return `path must end with ${SYMBOL_FILE_EXTENSION}`;
  return null;
}

export interface ManifestEntry {
  id: string;
  name: string;
  category: string;
  path: string;
  description?: string;
  manufacturer?: string;
  product?: string;
  family?: string;
  representation?: string;
  keywords?: string[];
  version?: string;
}

export interface Manifest {
  format: string;
  schemaVersion: number;
  library: string;
  symbols: ManifestEntry[];
}

/** Validate a manifest. Valid entries are returned even when others have problems. */
export function checkManifest(raw: unknown): { errors: string[]; entries: ManifestEntry[] } {
  const errors: string[] = [];
  const entries: ManifestEntry[] = [];
  if (!isObj(raw)) return { errors: ['manifest must be a JSON object'], entries };
  if (raw.format !== MANIFEST_FORMAT) errors.push(`manifest format must be "${MANIFEST_FORMAT}"`);
  if (raw.schemaVersion !== LIBRARY_SCHEMA_VERSION) errors.push(`unsupported manifest schemaVersion ${String(raw.schemaVersion)}`);
  if (!Array.isArray(raw.symbols)) return { errors: [...errors, 'manifest symbols must be a list'], entries };
  const ids = new Set<string>();
  const paths = new Set<string>();
  raw.symbols.forEach((s, i) => {
    const where = `entry ${i + 1}`;
    if (!isObj(s)) return void errors.push(`${where} must be an object`);
    const e: string[] = [];
    if (typeof s.id !== 'string' || !SAFE_ID.test(s.id)) e.push('invalid id');
    else if (ids.has(s.id)) e.push(`duplicate id "${s.id}"`);
    checkString(s.name, 'name', e, { required: true, max: 200 });
    checkString(s.category, 'category', e, { required: true, max: 100 });
    const pe = checkLibraryPath(s.path);
    if (pe) e.push(pe);
    else if (paths.has(s.path as string)) e.push(`duplicate path "${String(s.path)}"`);
    for (const f of ['description', 'manufacturer', 'product', 'family', 'representation', 'version'] as const) checkString(s[f], f, e);
    if (s.keywords !== undefined && (!Array.isArray(s.keywords) || s.keywords.some((k) => typeof k !== 'string'))) e.push('keywords must be strings');
    if (e.length) return void errors.push(`${where}${typeof s.id === 'string' ? ` (${s.id})` : ''}: ${e.join('; ')}`);
    ids.add(s.id as string);
    paths.add(s.path as string);
    entries.push(s as unknown as ManifestEntry);
  });
  return { errors, entries };
}

/** Validate a .symbol.json file object; returns problems and the inner symbol object. */
export function checkSymbolFile(raw: unknown): { errors: string[]; symbol: Obj | null } {
  if (!isObj(raw)) return { errors: ['file must contain a JSON object'], symbol: null };
  if (raw.format !== SYMBOL_FILE_FORMAT) return { errors: [`not a symbol file (format must be "${SYMBOL_FILE_FORMAT}")`], symbol: null };
  if (raw.schemaVersion !== LIBRARY_SCHEMA_VERSION) return { errors: [`unsupported schemaVersion ${String(raw.schemaVersion)}`], symbol: null };
  const errors = checkSymbol(raw.symbol);
  return { errors, symbol: isObj(raw.symbol) ? raw.symbol : null };
}

/** Manifest entry (search metadata) derived from a symbol and its relative path. */
export function manifestEntryFor(sym: Obj, path: string): ManifestEntry {
  const opt = (k: string) => (typeof sym[k] === 'string' && (sym[k] as string).trim() ? { [k]: sym[k] as string } : {});
  return {
    id: sym.id as string,
    name: sym.name as string,
    category: typeof sym.category === 'string' && sym.category ? sym.category : 'Other Components',
    path,
    ...opt('description'),
    ...opt('manufacturer'),
    ...opt('product'),
    ...opt('family'),
    ...opt('representation'),
    ...(Array.isArray(sym.keywords) && sym.keywords.length ? { keywords: sym.keywords as string[] } : {}),
    ...opt('version'),
  };
}
