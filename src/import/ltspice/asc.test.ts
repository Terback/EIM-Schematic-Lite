import { describe, expect, it } from 'vitest';
import { AscError, decodeAsc, parseAsc, symbolKey } from './asc';
import { ltTransform } from './symbols';

const enc = new TextEncoder();

function utf16le(s: string, bom: boolean): Uint8Array {
  const out = new Uint8Array((bom ? 2 : 0) + s.length * 2);
  let o = 0;
  if (bom) {
    out[o++] = 0xff;
    out[o++] = 0xfe;
  }
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[o++] = c & 0xff;
    out[o++] = c >> 8;
  }
  return out;
}

const SAMPLE = [
  'Version 4',
  'SHEET 1 880 680',
  'WIRE -64 32 -128 32',
  'FLAG -128 32 in',
  'SYMBOL res 16 -16 R90',
  'WINDOW 0 0 56 VBottom 2',
  'WINDOW 3 32 56 Invisible 2',
  'SYMATTR InstName R1',
  'SYMATTR Value 10k',
  'SYMBOL voltage -128 16 M180',
  'SYMATTR InstName V1',
  'SYMATTR Value SINE(0 1 1k)',
  'SYMATTR SpiceLine Rser=1 Cpar=1p',
  'TEXT -100 200 Left 2 !.tran 10m',
  'TEXT -100 240 Left 2 ;A note',
].join('\n');

describe('parseAsc: records', () => {
  it('reads the mixed-case Version header and every record type', () => {
    const f = parseAsc(SAMPLE);
    expect(f.version).toBe('4');
    expect(f.sheet).toEqual({ n: 1, w: 880, h: 680 });
    expect(f.wires).toEqual([{ a: { x: -64, y: 32 }, b: { x: -128, y: 32 }, line: 3 }]);
    expect(f.flags[0]).toMatchObject({ x: -128, y: 32, name: 'in' });
    expect(f.symbols).toHaveLength(2);
    expect(f.texts.map((t) => [t.kind, t.text])).toEqual([
      ['directive', '.tran 10m'],
      ['comment', 'A note'],
    ]);
  });

  it('keeps negative coordinates and associates SYMATTR / WINDOW with the right symbol', () => {
    const [r1, v1] = parseAsc(SAMPLE).symbols;
    expect(r1).toMatchObject({ name: 'res', key: 'res', x: 16, y: -16, orientation: 'R90' });
    expect(r1.attrs).toEqual({ InstName: 'R1', Value: '10k' });
    expect(r1.windows).toEqual([
      { attr: 0, x: 0, y: 56, justify: 'VBottom', size: 2 },
      { attr: 3, x: 32, y: 56, justify: 'Invisible', size: 2 },
    ]);
    expect(v1.orientation).toBe('M180');
    expect(v1.attrs.Value).toBe('SINE(0 1 1k)');
    expect(v1.attrs.SpiceLine).toBe('Rser=1 Cpar=1p');
    expect(v1.windows).toEqual([]);
  });

  it('accepts upper-case keywords, CRLF / CR line endings, blank lines and extra whitespace', () => {
    const text = 'VERSION 4.1\r\n\r\n  WIRE   0  0   32 0  \r\nFLAG\t32 0\tout\rSYMBOL   cap   0 0   r0\r\nSYMATTR  Value   100n  \r\n';
    const f = parseAsc(text);
    expect(f.version).toBe('4.1');
    expect(f.wires[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 32, y: 0 } });
    expect(f.flags[0].name).toBe('out');
    expect(f.symbols[0]).toMatchObject({ key: 'cap', orientation: 'R0' });
    expect(f.symbols[0].attrs.Value).toBe('100n');
  });

  it('preserves complete attribute values, including inner spaces, braces and an empty "" value', () => {
    const f = parseAsc('Version 4\nSYMBOL voltage 0 0 R0\nSYMATTR Value PULSE(0 12 5m 1n 1n 200u {1/F})\nSYMATTR Value2 AC  1\nSYMATTR SpiceLine ""');
    expect(f.symbols[0].attrs).toEqual({ Value: 'PULSE(0 12 5m 1n 1n 200u {1/F})', Value2: 'AC  1', SpiceLine: '' });
  });

  it('turns LTspice line breaks (\\n) into new lines and keeps texts without a marker as comments', () => {
    const f = parseAsc('Version 4\nTEXT 0 0 Left 2 ;line one\\nline two\nTEXT 0 0 Left 2 !.step param R list 1 2\\n.op\nTEXT 0 0 Center 4 plain');
    expect(f.texts.map((t) => [t.kind, t.text, t.justify, t.size])).toEqual([
      ['comment', 'line one\nline two', 'Left', 2],
      ['directive', '.step param R list 1 2\n.op', 'Left', 2],
      ['comment', 'plain', 'Center', 4],
    ]);
  });

  it('normalises folder separators in symbol names', () => {
    expect(symbolKey('Opamps\\\\opamp2')).toBe('opamps/opamp2');
    expect(symbolKey('OpAmps\\UniversalOpamp2')).toBe('opamps/universalopamp2');
    expect(parseAsc('Version 4\nSYMBOL Opamps\\\\opamp2 0 0 R0').symbols[0].key).toBe('opamps/opamp2');
  });

  it('links IOPIN to the FLAG at the same position', () => {
    const f = parseAsc('Version 4\nFLAG 16 32 OUT\nIOPIN 16 32 Out\nFLAG 0 0 IN\nIOPIN 0 0 In\nIOPIN 99 99 BiDir');
    expect(f.flags.map((x) => x.io)).toEqual(['Out', 'In']);
    expect(f.warnings.some((w) => w.includes('IOPIN without a FLAG'))).toBe(true);
  });

  it('collects unknown records and keeps going', () => {
    const f = parseAsc('Version 4\nBUSTAP 0 0 16 16\nDATAFLAG 0 0 "V(a)"\nWIRE 0 0 16 0\nFOO bar');
    expect(f.unsupported).toEqual({ BUSTAP: 1, DATAFLAG: 1, FOO: 1 });
    expect(f.wires).toHaveLength(1);
  });

  it('reads drawing records (LINE, RECTANGLE, CIRCLE, ARC) with their line style', () => {
    const f = parseAsc('Version 4\nLINE Normal 0 0 64 0 2\nRECTANGLE Normal -16 -16 96 64\nCIRCLE Normal 0 0 32 32 1\nARC Normal 0 0 32 32 0 16 32 16');
    expect(f.graphics.map((g) => [g.type, g.style])).toEqual([
      ['LINE', 2],
      ['RECTANGLE', 0],
      ['CIRCLE', 1],
      ['ARC', 0],
    ]);
  });
});

describe('decodeAsc: encodings', () => {
  const text = 'Version 4\nSYMBOL cap 0 0 R0\nSYMATTR Value 10µ\n';
  it('UTF-16LE with and without a BOM', () => {
    expect(decodeAsc(utf16le(text, true))).toBe(text);
    expect(decodeAsc(utf16le(text, false))).toBe(text);
    expect(parseAsc(utf16le(text, false)).symbols[0].attrs.Value).toBe('10µ');
  });
  it('UTF-8 with and without a BOM', () => {
    expect(decodeAsc(new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode(text)]))).toBe(text);
    expect(decodeAsc(enc.encode(text))).toBe(text);
  });
  it('Windows-1252 (8-bit LTspice files: µ is byte 0xB5)', () => {
    const bytes = Uint8Array.from([...'Version 4\nSYMBOL cap 0 0 R0\nSYMATTR Value 10'].map((c) => c.charCodeAt(0)).concat([0xb5]));
    expect(parseAsc(bytes).symbols[0].attrs.Value).toBe('10µ');
  });
});

describe('parseAsc: malformed input (nothing is imported, the message says why)', () => {
  const bad: [string, string | Uint8Array, RegExp][] = [
    ['empty file', '', /empty/],
    ['blank lines only', '\n\n  \n', /empty/],
    ['not an LTspice file', 'Hello world\nWIRE 0 0 1 1', /must start with a "Version" line/],
    ['a KiCad file', '(kicad_sch (version 20230121))', /not an LTspice schematic/],
    ['binary data', new Uint8Array([0x56, 0x65, 0x72, 0x00, 0x00, 0x01, 0x02, 0x03]), /binary|Version/],
    ['bad WIRE coordinates', 'Version 4\nWIRE 0 0 abc 16', /Line 2: WIRE needs 4 whole-number coordinates/],
    ['missing WIRE coordinates', 'Version 4\nWIRE 0 0 16', /Line 2: WIRE/],
    ['decimal FLAG position', 'Version 4\nFLAG 1.5 0 a', /Line 2: FLAG/],
    ['FLAG without a name', 'Version 4\nFLAG 0 0', /Line 2: FLAG has no net name/],
    ['bad orientation', 'Version 4\nSYMBOL res 0 0 R45', /Line 2: unknown symbol orientation "R45"/],
    ['short SYMBOL', 'Version 4\nSYMBOL res 0', /Line 2: SYMBOL needs/],
  ];
  for (const [name, input, msg] of bad) {
    it(name, () => {
      expect(() => parseAsc(input)).toThrow(AscError);
      expect(() => parseAsc(input)).toThrow(msg);
    });
  }

  it('SYMATTR / WINDOW without a symbol are warnings, not errors', () => {
    const f = parseAsc('Version 4\nSYMATTR Value 1k\nWINDOW 0 0 0 Left 2');
    expect(f.warnings).toHaveLength(2);
  });
});

describe('LTspice orientation transform', () => {
  // R90 turns clockwise on screen (y down); Mn = Rn followed by a left-right mirror.
  it.each([
    ['R0', { x: 16, y: 0 }],
    ['R90', { x: 0, y: 16 }],
    ['R180', { x: -16, y: 0 }],
    ['R270', { x: 0, y: -16 }],
    ['M0', { x: -16, y: 0 }],
    ['M90', { x: 0, y: 16 }],
    ['M180', { x: 16, y: 0 }],
    ['M270', { x: 0, y: -16 }],
  ] as const)('%s', (o, p) => {
    expect(ltTransform(o, { x: 16, y: 0 })).toEqual(p);
  });
  it('M90 maps (x, y) to (y, x)', () => {
    expect(ltTransform('M90', { x: 64, y: 96 })).toEqual({ x: 96, y: 64 });
  });
});
