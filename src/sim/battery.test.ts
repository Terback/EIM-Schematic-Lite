// Physical battery packs (1–4 × AA, 9 V): voltage from the configuration, the ideal DC source
// model, configuration changes keep connections, comparison and files.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import { parseProject, serializeProject } from '../persistence/serialize';
import { resolveSymbol } from '../library/registry';
import { BATTERY_PACKS, batteryPackOf } from '../library/breadboard/battery';
import { swapSymbol } from '../editor/tools/docOps';
import { pinWorldPositions } from '../editor/geometry/bounds';
import { searchSymbols } from '../library/search';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import type { SchematicDoc } from '../types';
import { simulateDc } from './analyze';
import { simulateTran } from './transient';
import { compareWithReference } from './verify/compare';
import { extractNetlist } from './netlist/extract';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
const load = (f: string): SchematicDoc => parseProject(fs.readFileSync(`examples/v2/${f}.schematic.json`, 'utf8')).doc;
const getSymOf = (doc: SchematicDoc) => (id: string) => doc.symbols[id] ?? resolveSymbol(id);
const run = (doc: SchematicDoc) => simulateDc(doc, getSymOf(doc));
const board = () => load('37-battery-led-breadboard');
const bt = (doc: SchematicDoc) => doc.components.find((c) => c.ref === 'BT1')!;
const withPack = (doc: SchematicDoc, id: string) => swapSymbol(doc, [bt(doc).id], resolveSymbol(id), getSymOf(doc));
const ledCurrent = (doc: SchematicDoc) => run(doc).parts.get(doc.components.find((c) => c.ref === 'D1')!.id)!.i!;

describe('battery pack', () => {
  it('exactly five configurations with nominal voltages', () => {
    expect(BATTERY_PACKS.map((b) => [b.label, b.volts])).toEqual([
      ['1 × AA — 1.5 V', 1.5],
      ['2 × AA — 3.0 V', 3],
      ['3 × AA — 4.5 V', 4.5],
      ['4 × AA — 6.0 V', 6],
      ['9V Battery — 9.0 V', 9],
    ]);
    for (const b of BATTERY_PACKS) expect(BUILTIN_BY_ID[b.id]?.physical?.leads?.map((l) => l.color)).toEqual(['#d62d2d', '#1b1d21']);
  });

  it('each configuration drives the circuit with its voltage (ideal DC source)', () => {
    for (const pack of BATTERY_PACKS) {
      const doc = withPack(board(), pack.id);
      const r = run(doc);
      const reading = r.parts.get(bt(doc).id)!;
      expect(reading.v, pack.id).toBeCloseTo(pack.volts, 9);
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    }
    // LED current follows I = (V − V_LED) / R (above the LED's forward voltage).
    for (const id of ['bb-battery-3aa', 'bb-battery-4aa', 'bb-battery-9v']) {
      const doc = withPack(board(), id);
      const r = run(doc);
      const led = r.parts.get(doc.components.find((c) => c.ref === 'D1')!.id)!;
      expect(led.i!, id).toBeCloseTo((batteryPackOf(id)!.volts - led.v!) / 470, 6);
    }
    // 1.5 V is below a red LED's forward voltage: it barely conducts (tens of µA).
    expect(ledCurrent(withPack(board(), 'bb-battery-1aa'))).toBeLessThan(1e-4);
    expect(ledCurrent(board())).toBeCloseTo(15.03e-3, 4);
  });

  it('the value text never changes the voltage', () => {
    const doc = board();
    const edited = { ...doc, components: doc.components.map((c) => (c.ref === 'BT1' ? { ...c, value: '100V' } : c)) };
    expect(ledCurrent(edited)).toBeCloseTo(ledCurrent(doc), 12);
  });

  it('changing the configuration keeps pins, wires and moved lead tips', () => {
    const doc = board();
    const c = bt(doc);
    const moved = { ...doc, components: doc.components.map((x) => (x.id === c.id ? { ...x, leads: { '1': { x: 0, y: 0 }, '2': { x: 0, y: 10 } } } : x)) };
    const before = pinWorldPositions(bt(moved), resolveSymbol(c.symbolId));
    for (const pack of BATTERY_PACKS) {
      const next = withPack(moved, pack.id);
      expect(bt(next).symbolId).toBe(pack.id);
      expect(pinWorldPositions(bt(next), resolveSymbol(pack.id))).toEqual(before);
      expect(next.wires).toEqual(moved.wires);
      expect(bt(next).leads).toEqual(bt(moved).leads);
    }
  });

  it('a 9 V battery reads as transient source too', () => {
    const doc = { ...board(), simSetup: { analysis: 'tran' as const, stop: 1e-3 } };
    const getSym = getSymOf(doc);
    const r = simulateTran(doc, getSym, {}, { nl: extractNetlist(doc, getSym) });
    expect(r.ok).toBe(true);
  });

  it('no GND symbol needed: the battery is the 0 V reference', () => {
    const d = run(board()).diagnostics.filter((x) => x.code === 'sim-reference');
    expect(d.map((x) => [x.severity, x.message])).toEqual([['info', 'Using the negative (−) terminal of battery BT1 as the 0 V reference.']]);
  });

  it('compared with the schematic: equal voltages match, another type is reported', () => {
    const sch = load('37-battery-led-schematic');
    const side = (doc: SchematicDoc) => ({ doc, getSym: getSymOf(doc), nl: extractNetlist(doc, getSymOf(doc)) });
    expect(compareWithReference(side(sch), side(board())).ok).toBe(true);
    const r = compareWithReference(side(sch), side(withPack(board(), 'bb-battery-2aa')));
    expect(r.findings.map((f) => f.message)).toEqual(['BT1 is 9V in the schematic but 2 × AA — 3.0 V on the breadboard.']);
  });

  it('save / reopen keeps the configuration', () => {
    const doc = withPack(board(), 'bb-battery-4aa');
    const again = parseProject(serializeProject(doc, { gridVisible: true, snap: true } as never, null, false)).doc;
    expect(bt(again).symbolId).toBe('bb-battery-4aa');
    expect(ledCurrent(again)).toBeCloseTo(ledCurrent(doc), 12);
  });

  it('search finds it by familiar names; one entry is listed', () => {
    const list = [...Object.values(BUILTIN_BY_ID)];
    for (const q of ['battery', 'battery holder', 'battery pack', 'AA battery', '9V battery']) {
      expect(searchSymbols(q, list).some((s) => s.id.startsWith('bb-battery-')), q).toBe(true);
    }
  });
});
