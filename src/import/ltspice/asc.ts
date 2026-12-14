/**
 * LTspice schematic (.asc) parser. Pure: no DOM, no editor state.
 *
 * An .asc file is a line-oriented list of records after a `Version` header (LTspice writes
 * "Version 4" in mixed case; keywords are matched case-insensitively). Coordinates are integers
 * in LTspice units (one grid step = 16), y pointing down. SYMATTR and WINDOW records belong to
 * the SYMBOL record before them; IOPIN belongs to the FLAG at the same position.
 *
 * Malformed records that would change the circuit (WIRE, FLAG, SYMBOL with bad numbers or a bad
 * orientation) throw an AscError naming the line. Records that only decorate (unknown keywords,
 * graphics we do not convert) are collected in `unsupported` so the import summary can list them.
 */

export type AscOrientation = 'R0' | 'R90' | 'R180' | 'R270' | 'M0' | 'M90' | 'M180' | 'M270';
export const ASC_ORIENTATIONS: readonly AscOrientation[] = ['R0', 'R90', 'R180', 'R270', 'M0', 'M90', 'M180', 'M270'];

export interface AscPoint {
  x: number;
  y: number;
}

export interface AscWire {
  a: AscPoint;
  b: AscPoint;
  line: number;
}

export interface AscFlag extends AscPoint {
  name: string;
  /** IOPIN direction at the same position, if any. */
  io?: 'In' | 'Out' | 'BiDir';
  line: number;
}

export interface AscWindow {
  /** Attribute number: 0 = InstName, 3 = Value, 38 = SpiceModel, 39 = SpiceLine … */
  attr: number;
  x: number;
  y: number;
  justify: string;
  size: number;
}

export interface AscSymbol extends AscPoint {
  /** Name as written (e.g. `res`, `Opamps\\opamp2`). */
  name: string;
  /** Lower case, folders separated by '/' (e.g. `opamps/opamp2`): used for mapping. */
  key: string;
  orientation: AscOrientation;
  /** SYMATTR values by key as written (InstName, Value, SpiceLine …). Values keep their spaces. */
  attrs: Record<string, string>;
  windows: AscWindow[];
  line: number;
}

export type AscTextKind = 'comment' | 'directive';

export interface AscText extends AscPoint {
  justify: string;
  size: number;
  kind: AscTextKind;
  /** Text without its leading ';' or '!', with LTspice line breaks turned into '\n'. */
  text: string;
  line: number;
}

export type AscGraphicType = 'LINE' | 'RECTANGLE' | 'CIRCLE' | 'ARC';

export interface AscGraphic {
  type: AscGraphicType;
  a: AscPoint;
  b: AscPoint;
  /** 0 solid, 1 dash, 2 dot, 3 dash-dot, 4 dash-dot-dot. */
  style: number;
  line: number;
}

export interface AscFile {
  version: string;
  sheet?: { n: number; w: number; h: number };
  wires: AscWire[];
  flags: AscFlag[];
  symbols: AscSymbol[];
  texts: AscText[];
  graphics: AscGraphic[];
  /** Records that were read but are not converted, by keyword (with counts). */
  unsupported: Record<string, number>;
  /** Non-fatal problems (line-numbered). */
  warnings: string[];
}

export class AscError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AscError';
  }
}

/**
 * Decode file bytes. LTspice writes UTF-16LE (often without a BOM) or 8-bit text depending on
 * the version; UTF-8 (with or without BOM) is also accepted. Invalid UTF-8 falls back to
 * Windows-1252 (the encoding of older 8-bit files).
 */
export function decodeAsc(bytes: Uint8Array): string {
  const b = bytes;
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder('utf-8').decode(b.subarray(3));
  // UTF-16LE without BOM: ASCII text has a zero in every odd byte.
  if (b.length >= 4 && b[0] !== 0 && b[1] === 0 && b[2] !== 0 && b[3] === 0) return new TextDecoder('utf-16le').decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}

/** Symbol name → mapping key: lower case, any run of '\' or '/' becomes '/'. */
export function symbolKey(name: string): string {
  return name.replace(/[\\/]+/g, '/').replace(/^\//, '').toLowerCase();
}

const INT = /^-?\d+$/;

function ints(tokens: string[], from: number, count: number, line: number, keyword: string): number[] {
  const out: number[] = [];
  for (let i = from; i < from + count; i++) {
    const t = tokens[i];
    if (t === undefined || !INT.test(t)) {
      throw new AscError(`Line ${line}: ${keyword} needs ${count} whole-number coordinates (found "${tokens.slice(from).join(' ')}").`);
    }
    out.push(parseInt(t, 10));
  }
  return out;
}

/** The rest of a line after `n` whitespace-separated tokens, spaces inside it kept. */
function restAfter(line: string, n: number): string {
  const m = new RegExp(`^\\s*(?:\\S+\\s+){${n}}`).exec(line);
  if (!m) return '';
  return line.slice(m[0].length).replace(/\s+$/, '');
}

/** LTspice line breaks inside a TEXT value: the escape `\n`. */
function textLines(s: string): string {
  return s.replace(/\\n/g, '\n');
}

const IO: Record<string, AscFlag['io']> = { in: 'In', i: 'In', out: 'Out', o: 'Out', bidir: 'BiDir', b: 'BiDir' };

export function parseAsc(input: string | Uint8Array): AscFile {
  const text = typeof input === 'string' ? input.replace(/^﻿/, '') : decodeAsc(input);
  if (text.includes('\u0000')) throw new AscError('This file is not a text file (it contains binary data).');
  const lines = text.split(/\r\n|\r|\n/);

  const file: AscFile = { version: '', wires: [], flags: [], symbols: [], texts: [], graphics: [], unsupported: {}, warnings: [] };
  const skip = (k: string) => (file.unsupported[k] = (file.unsupported[k] ?? 0) + 1);
  let current: AscSymbol | null = null;
  let sawHeader = false;
  const iopins: { x: number; y: number; io: AscFlag['io']; line: number }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const ln = i + 1;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    const kw = tokens[0].toUpperCase();

    if (!sawHeader) {
      if (kw !== 'VERSION') {
        throw new AscError('This is not an LTspice schematic: the file must start with a "Version" line.');
      }
      sawHeader = true;
      file.version = tokens[1] ?? '';
      if (!/^\d+(\.\d+)?$/.test(file.version)) file.warnings.push(`Line ${ln}: unrecognised version "${file.version}".`);
      continue;
    }

    switch (kw) {
      case 'VERSION':
        file.warnings.push(`Line ${ln}: repeated Version line ignored.`);
        break;
      case 'SHEET': {
        const [n, w, h] = ints(tokens, 1, 3, ln, 'SHEET');
        file.sheet = { n, w, h };
        break;
      }
      case 'WIRE': {
        const [x1, y1, x2, y2] = ints(tokens, 1, 4, ln, 'WIRE');
        file.wires.push({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, line: ln });
        current = null;
        break;
      }
      case 'FLAG': {
        const [x, y] = ints(tokens, 1, 2, ln, 'FLAG');
        const name = restAfter(trimmed, 3);
        if (!name) throw new AscError(`Line ${ln}: FLAG has no net name.`);
        file.flags.push({ x, y, name, line: ln });
        current = null;
        break;
      }
      case 'IOPIN': {
        const [x, y] = ints(tokens, 1, 2, ln, 'IOPIN');
        const io = IO[(tokens[3] ?? '').toLowerCase()];
        if (!io) file.warnings.push(`Line ${ln}: unknown IOPIN direction "${tokens[3] ?? ''}".`);
        iopins.push({ x, y, io, line: ln });
        current = null;
        break;
      }
      case 'SYMBOL': {
        if (tokens.length < 5) throw new AscError(`Line ${ln}: SYMBOL needs a name, x, y and an orientation.`);
        // Names never contain spaces in LTspice; the last three tokens are x, y, orientation.
        const name = tokens.slice(1, tokens.length - 3).join(' ');
        const [x, y] = ints(tokens, tokens.length - 3, 2, ln, 'SYMBOL');
        const o = tokens[tokens.length - 1].toUpperCase() as AscOrientation;
        if (!ASC_ORIENTATIONS.includes(o)) throw new AscError(`Line ${ln}: unknown symbol orientation "${tokens[tokens.length - 1]}".`);
        current = { name, key: symbolKey(name), x, y, orientation: o, attrs: {}, windows: [], line: ln };
        file.symbols.push(current);
        break;
      }
      case 'SYMATTR': {
        if (!current) {
          file.warnings.push(`Line ${ln}: SYMATTR without a SYMBOL before it was ignored.`);
          break;
        }
        const key = tokens[1];
        if (!key) break;
        const v = restAfter(trimmed, 2);
        current.attrs[key] = v === '""' ? '' : v;
        break;
      }
      case 'WINDOW': {
        if (!current) {
          file.warnings.push(`Line ${ln}: WINDOW without a SYMBOL before it was ignored.`);
          break;
        }
        const [attr, x, y] = ints(tokens, 1, 3, ln, 'WINDOW');
        const size = INT.test(tokens[5] ?? '') ? parseInt(tokens[5], 10) : 2;
        current.windows.push({ attr, x, y, justify: tokens[4] ?? 'Left', size });
        break;
      }
      case 'TEXT': {
        const [x, y] = ints(tokens, 1, 2, ln, 'TEXT');
        const justify = tokens[3] ?? 'Left';
        const size = INT.test(tokens[4] ?? '') ? parseInt(tokens[4], 10) : 2;
        const value = restAfter(trimmed, 5);
        const kind: AscTextKind = value.startsWith('!') ? 'directive' : 'comment';
        const body = value.startsWith('!') || value.startsWith(';') ? value.slice(1) : value;
        file.texts.push({ x, y, justify, size, kind, text: textLines(body), line: ln });
        current = null;
        break;
      }
      case 'LINE':
      case 'RECTANGLE':
      case 'CIRCLE':
      case 'ARC': {
        // <kw> <width> x1 y1 x2 y2 [...] [style]
        const [x1, y1, x2, y2] = ints(tokens, 2, 4, ln, kw);
        const last = tokens[tokens.length - 1];
        const extra = kw === 'ARC' ? 11 : 7;
        const style = tokens.length >= extra && INT.test(last) ? parseInt(last, 10) : 0;
        file.graphics.push({ type: kw, a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, style, line: ln });
        current = null;
        break;
      }
      default:
        skip(kw);
        current = null;
    }
  }

  if (!sawHeader) throw new AscError('The file is empty.');

  for (const p of iopins) {
    const f = file.flags.find((q) => q.x === p.x && q.y === p.y);
    if (f) f.io = p.io;
    else file.warnings.push(`Line ${p.line}: IOPIN without a FLAG at the same position was ignored.`);
  }
  return file;
}
