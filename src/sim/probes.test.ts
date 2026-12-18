// V2 Milestone 2: pinned probes and simulation settings as document data (D8 / D17).
import { describe, expect, it } from 'vitest';
import { parseProject, portableSymbol, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { sameSymbolDef } from '../editor/tools/docOps';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import { autoProbeLabel, probeReading, pruneProbes, toggleProbe, updateProbe, removeProbe } from './probes';
import { simulateDc } from './analyze';
import { circuit, getSym, id } from './testkit';

const divider = () => {
  const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '10k').part('resistor_us', 'R2', '10k');
  b.net('VIN', 'V1.+', 'R1.1').net('OUT', 'R1.2', 'R2.1').net('GND', 'V1.-', 'R2.2');
  return b;
};

describe('pinned probes', () => {
  it('toggle adds a probe with a colour, again removes it; labels are automatic', () => {
    const b = divider();
    let doc = toggleProbe(b.doc, { kind: 'voltage', component: id('R1'), pin: '2' });
    expect(doc.probes).toHaveLength(1);
    expect(doc.probes![0].color).toMatch(/^#[0-9a-f]{6}$/);
    expect(autoProbeLabel(doc.probes![0], doc, getSym)).toBe('V(R1.2)');
    doc = toggleProbe(doc, { kind: 'current', component: id('R2') });
    expect(autoProbeLabel(doc.probes![1], doc, getSym)).toBe('I(R2)');
    expect(doc.probes![1].color).not.toBe(doc.probes![0].color);
    doc = toggleProbe(doc, { kind: 'voltage', component: id('R1'), pin: '2' });
    expect(doc.probes).toHaveLength(1);
    doc = removeProbe(doc, doc.probes![0].id);
    expect('probes' in doc).toBe(false);
  });

  it('readings come from the simulation; nothing numeric is stored', () => {
    const b = divider();
    let doc = toggleProbe(b.doc, { kind: 'voltage', component: id('R1'), pin: '2' });
    doc = toggleProbe(doc, { kind: 'current', component: id('R1') });
    doc = toggleProbe(doc, { kind: 'voltage', component: id('V1'), pin: '+', ref: { component: id('R2'), pin: '1' } });
    const res = simulateDc(doc, getSym);
    expect(doc.probes!.map((p) => probeReading(p, res.nl, res).text)).toEqual(['2.500 V', '250.0 µA', '2.500 V']);
    const file = serializeProject(doc, DEFAULT_SETTINGS, null);
    expect(file).not.toMatch(/2\.5|250|0\.00025/);
    const back = parseProject(file).doc;
    expect(back.probes).toEqual(doc.probes);
  });

  it('labels and colours persist; bad probe JSON is dropped', () => {
    const b = divider();
    let doc = toggleProbe(b.doc, { kind: 'voltage', component: id('R1'), pin: '2' });
    doc = updateProbe(doc, doc.probes![0].id, { label: '  Vout  ', color: '#123abc' });
    const raw = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null));
    expect(raw.probes[0]).toMatchObject({ label: 'Vout', color: '#123abc' });
    raw.probes.push(
      { id: 'x1', kind: 'voltage', component: 'nope', pin: '1' },
      { id: 'x2', kind: 'voltage', component: id('R1') },
      { id: 'x3', kind: 'power', component: id('R1') },
      { id: 'x4', kind: 'current', component: id('R2'), color: 'red', label: 7, value: 3 },
    );
    const back = parseProject(JSON.stringify(raw)).doc;
    expect(back.probes!.map((p) => p.id)).toEqual([doc.probes![0].id, 'x4']);
    expect(back.probes![1]).toEqual({ id: 'x4', kind: 'current', component: id('R2') });
  });

  it('a moved tag keeps its offset in the file; a zero offset is not stored; bad offsets are dropped', () => {
    const b = divider();
    let doc = toggleProbe(b.doc, { kind: 'voltage', component: id('R1'), pin: '2' });
    const pid = doc.probes![0].id;
    doc = updateProbe(doc, pid, { tagOffset: { x: 40, y: -30 } });
    expect(doc.probes![0].tagOffset).toEqual({ x: 40, y: -30 });
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.probes![0].tagOffset).toEqual({ x: 40, y: -30 });
    expect('tagOffset' in updateProbe(doc, pid, { tagOffset: { x: 0, y: 0 } }).probes![0]).toBe(false);
    expect('tagOffset' in updateProbe(doc, pid, { tagOffset: undefined }).probes![0]).toBe(false);
    const raw = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null));
    for (const bad of [{ x: 1e9, y: 0 }, { x: 'a', y: 1 }, { x: 0, y: 0 }, 5, null]) {
      raw.probes[0].tagOffset = bad;
      expect('tagOffset' in parseProject(JSON.stringify(raw)).doc.probes![0]).toBe(false);
    }
  });

  it('a file without probes writes no probes field (V1 files are unchanged)', () => {
    const raw = JSON.parse(serializeProject(divider().doc, DEFAULT_SETTINGS, null));
    expect('probes' in raw).toBe(false);
  });

  it('pruneProbes drops probes of deleted parts / pins and duplicates, keeps the rest; same object if unchanged', () => {
    const b = divider();
    let doc = toggleProbe(b.doc, { kind: 'voltage', component: id('R1'), pin: '2', ref: { component: id('R2'), pin: '2' } });
    doc = toggleProbe(doc, { kind: 'current', component: id('R2') });
    expect(pruneProbes(doc, getSym)).toBe(doc);
    const noR2 = { ...doc, components: doc.components.filter((c) => c.id !== id('R2')) };
    const pruned = pruneProbes(noR2, getSym);
    expect(pruned.probes).toHaveLength(1);
    expect(pruned.probes![0].ref).toBeUndefined();
    const badPin = { ...doc, probes: [{ ...doc.probes![0], pin: '9' }, doc.probes![1], { ...doc.probes![1], id: 'dup' }] };
    expect(pruneProbes(badPin, getSym).probes!.map((p) => p.kind)).toEqual(['current']);
  });
});

describe('simulation settings are document data', () => {
  it('switch, SPDT and wiper settings round-trip; invalid values are dropped', () => {
    const b = circuit().part('switch_spst', 'SW1', '', { config: { switchClosed: true } }).part('switch_spdt', 'SW2', '', { config: { switchThrow: '3' } }).part('potentiometer', 'RV1', '10k', { config: { wiper: 30 } });
    const back = parseProject(serializeProject(b.doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.components.map((c) => c.config)).toEqual([{ switchClosed: true }, { switchThrow: '3' }, { wiper: 30 }]);
    const raw = JSON.parse(serializeProject(b.doc, DEFAULT_SETTINGS, null));
    raw.components[0].config = { switchClosed: 'yes' };
    raw.components[1].config = { switchThrow: '4' };
    raw.components[2].config = { wiper: 150 };
    const bad = parseProject(JSON.stringify(raw)).doc;
    expect(bad.components.map((c) => c.config)).toEqual([undefined, undefined, undefined]);
  });

  it('electrical models are runtime only: never written to files, ignored when comparing symbols', () => {
    const r = BUILTIN_BY_ID.resistor_us;
    expect(r.sim).toEqual({ model: 'resistor', pins: { p: '1', n: '2' } });
    expect('sim' in portableSymbol(r)).toBe(false);
    const { sim: _s, ...bare } = r;
    expect(sameSymbolDef(r, bare)).toBe(true);
    expect(BUILTIN_BY_ID.pin_header_1x2.sim?.model).toBe('connector');
    expect(BUILTIN_BY_ID.conn_2.sim?.model).toBe('connector');
  });

  it('every binding names pins the symbol really has', () => {
    for (const s of Object.values(BUILTIN_BY_ID)) {
      if (!s.sim) continue;
      const pins = new Set(s.pins.map((p) => p.id));
      for (const p of Object.values(s.sim.pins)) expect(pins.has(p), `${s.id} pin ${p}`).toBe(true);
    }
  });
});
