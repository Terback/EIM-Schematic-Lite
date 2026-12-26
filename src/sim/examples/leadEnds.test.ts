// Instrument lead conventions of the generated breadboard drawings (CLAUDE.md, "Instrument leads"):
// VEGO = female Dupont at VEGO, alligator clip at the circuit, red on a measuring jack, black on COM;
// Zoolark = female Dupont at Zoolark, male Dupont at the breadboard; a jumper between two breadboard
// holes has no connector ends (None–None); any other jumper keeps male–male. Every generated file is
// checked, plus the builder itself (examples are files, the builder is the default for new layouts).

import { describe, expect, it, vi } from 'vitest';

import { parseProject } from '../../persistence/serialize';
import { resolveSymbol } from '../../library/registry';
import { pinWorldPositions } from '../../editor/geometry/bounds';
import { MEGO, MEGO_DUAL, VEGO, ZOOLARK } from '../testSymbols';
import { isBreadboard } from '../../library/breadboard';
import { buildExamples, verifyBuilds } from './build';
import type { Point, SchematicDoc, SymbolDef, Wire } from '../../types';

// These checks sweep every example file (V2.2.0 added 30 large ones): allow more than the
// 5 s default on slower CI runners. The assertions are unchanged.
vi.setConfig({ testTimeout: 30_000 });

const fs: {
  readdirSync(p: string): string[];
  readFileSync(p: string, enc: 'utf8'): string;
} = await import('node:' + 'fs');

const OFFICIAL: Record<string, SymbolDef> = { [MEGO.id]: MEGO, [MEGO_DUAL.id]: MEGO_DUAL, [VEGO.id]: VEGO, [ZOOLARK.id]: ZOOLARK };
const baseId = (id: string) => id.replace(/--earlier(-\d+)?$/, '');
const key = (p: Point) => `${p.x},${p.y}`;

interface Lead {
  wire: Wire;
  instrument: 'vego' | 'zoolark';
  /** Which end is on the instrument. */
  end: 'a' | 'b';
  pin: string;
}

/** Every jumper with an end on a VEGO or Zoolark terminal. */
function instrumentLeads(doc: SchematicDoc): Lead[] {
  const at = new Map<string, { instrument: 'vego' | 'zoolark'; pin: string }>();
  for (const c of doc.components) {
    const base = baseId(c.symbolId);
    const instrument = base === VEGO.id ? 'vego' : base === ZOOLARK.id ? 'zoolark' : null;
    if (!instrument) continue;
    const sym = doc.symbols[c.symbolId] ?? OFFICIAL[base] ?? resolveSymbol(c.symbolId);
    if (!sym) throw new Error(`no symbol ${c.symbolId}`);
    pinWorldPositions(c, sym).forEach((p, i) => at.set(key(p), { instrument, pin: sym.pins[i].id }));
  }
  const leads: Lead[] = [];
  for (const w of doc.wires) {
    if (w.style !== 'jumper') continue;
    for (const end of ['a', 'b'] as const) {
      const hit = at.get(key(w[end]));
      if (hit) leads.push({ wire: w, end, ...hit });
    }
  }
  return leads;
}

function checkLeads(doc: SchematicDoc): number {
  const leads = instrumentLeads(doc);
  for (const l of leads) {
    const own = l.end === 'a' ? l.wire.capA : l.wire.capB;
    const other = l.end === 'a' ? l.wire.capB : l.wire.capA;
    expect(own, `${l.wire.id} at ${l.instrument}`).toBe('female');
    if (l.instrument === 'vego') {
      expect(other, `${l.wire.id} circuit end`).toBe('clip');
      expect(l.wire.color, `${l.wire.id} on ${l.pin}`).toBe(l.pin === 'center-terminal' ? '#111111' : '#dc2626');
    } else {
      expect(other, `${l.wire.id} breadboard end`).toBe('male');
    }
  }
  return leads.length;
}

function exampleFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith('.schematic.json')) out.push(`${dir}/${name}`);
    else if (!name.includes('.')) out.push(...exampleFiles(`${dir}/${name}`));
  }
  return out;
}

describe('instrument lead conventions', () => {
  const files = exampleFiles('examples/v2');

  for (const file of files) {
    it(`${file} follows them`, () => {
      checkLeads(parseProject(fs.readFileSync(file, 'utf8')).doc);
    });
  }

  it('covers VEGO and Zoolark leads in the generated examples', () => {
    const all = files.flatMap((f) => instrumentLeads(parseProject(fs.readFileSync(f, 'utf8')).doc));
    expect(all.some((l) => l.instrument === 'vego')).toBe(true);
    expect(all.some((l) => l.instrument === 'zoolark')).toBe(true);
  });

  it('is the default of the example builder', () => {
    let n = 0;
    for (const ex of [...buildExamples(), ...verifyBuilds()]) n += checkLeads(ex.doc);
    expect(n).toBeGreaterThan(0);
  });

  it('draws board-to-board jumpers None–None and every other jumper male–male', () => {
    let internal = 0;
    for (const f of files) {
      const doc = parseProject(fs.readFileSync(f, 'utf8')).doc;
      const leads = new Set(instrumentLeads(doc).map((l) => l.wire.id));
      const holes = new Set<string>();
      for (const c of doc.components) {
        const sym = doc.symbols[c.symbolId] ?? resolveSymbol(c.symbolId);
        if (sym && isBreadboard(sym)) for (const p of pinWorldPositions(c, sym)) holes.add(key(p));
      }
      for (const w of doc.wires) {
        if (w.style !== 'jumper' || leads.has(w.id)) continue;
        if (holes.has(key(w.a)) && holes.has(key(w.b))) {
          internal++;
          expect([w.capA, w.capB], `${f} ${w.id}`).toEqual([undefined, undefined]);
        } else expect([w.capA, w.capB], `${f} ${w.id}`).toEqual(['male', 'male']);
      }
    }
    expect(internal).toBeGreaterThan(0);
  });
});
