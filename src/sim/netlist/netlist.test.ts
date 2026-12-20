import { describe, expect, it } from 'vitest';
import type { ComponentInstance, Point, SchematicDoc, Wire } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { BUILTIN_BY_ID } from '../../library/builtin/symbols';
import { addComponent, commitWirePath, createComponent, emptyDoc } from '../../editor/tools/docOps';
import { autoJunctionPoints, danglingEnds, endpointInfo } from '../../editor/geometry/junctions';
import { pointKey } from '../../editor/geometry/snap';
import { pinWorldPositions } from '../../editor/geometry/bounds';
import { parseProject } from '../../persistence/serialize';
import { parseAsc } from '../../import/ltspice/asc';
import { convertAsc } from '../../import/ltspice/convert';
import { comparePartitions, sourcePartition, type Partition } from '../../import/ltspice/connectivity';
import { extractNetlist, netAtPoint, netOfAnchor, terminalKey, type Netlist } from '.';

const getSym = (id: string) => resolveSymbol(id);
const P = (x: number, y: number): Point => ({ x, y });
let nid = 0;
const W = (a: Point, b: Point, extra: Partial<Wire> = {}): Wire => ({ id: `w${++nid}`, a, b, ...extra });

/** Place a built-in symbol at a point (rotation 0); returns the doc and the instance. */
function place(doc: SchematicDoc, symbolId: string, at: Point, patch: Partial<ComponentInstance> = {}): [SchematicDoc, ComponentInstance] {
  const sym = BUILTIN_BY_ID[symbolId];
  const c = { ...createComponent(doc, sym, at), ...patch };
  return [addComponent(doc, c, sym), c];
}
const net = (nl: Netlist, c: ComponentInstance, pin: string) => nl.netOfTerminal.get(terminalKey({ component: c.id, pin }))!;
const codes = (nl: Netlist) => nl.diagnostics.map((d) => d.code);
const withWires = (doc: SchematicDoc, ...wires: Wire[]): SchematicDoc => ({ ...doc, wires: [...doc.wires, ...wires] });

/** Two resistors side by side: R1 pins at (-30,0)/(30,0), R2 pins at (70,0)/(130,0). */
function twoResistors() {
  let doc = emptyDoc();
  let r1: ComponentInstance, r2: ComponentInstance;
  [doc, r1] = place(doc, 'resistor_us', P(0, 0));
  [doc, r2] = place(doc, 'resistor_us', P(100, 0));
  return { doc, r1, r2 };
}

describe('connectivity rules', () => {
  it('R1/R2: a wire from pin to pin connects them (no junction dot needed)', () => {
    const { doc, r1, r2 } = twoResistors();
    const d = withWires(doc, W(P(30, 0), P(70, 0)));
    const nl = extractNetlist(d, getSym);
    expect(net(nl, r1, '2')).toBe(net(nl, r2, '1'));
    expect(net(nl, r1, '1')).not.toBe(net(nl, r1, '2'));
    expect(autoJunctionPoints(d, getSym)).toEqual([]); // no dot, still connected
  });

  it('R2: wire end to wire end connects without a dot (two branches)', () => {
    const { doc, r1, r2 } = twoResistors();
    const d = withWires(doc, W(P(30, 0), P(50, 0)), W(P(50, 0), P(70, 0)));
    const nl = extractNetlist(d, getSym);
    expect(net(nl, r1, '2')).toBe(net(nl, r2, '1'));
  });

  it('R2: a wire ending on the middle of another wire joins it (T), even if not split', () => {
    const { doc, r1, r2 } = twoResistors();
    const d = withWires(doc, W(P(30, 0), P(70, 0)), W(P(50, 0), P(50, 50)));
    const nl = extractNetlist(d, getSym);
    const tWire = d.wires[1].id;
    expect(nl.netOfWire.get(tWire)).toBe(net(nl, r1, '2'));
    expect(net(nl, r2, '1')).toBe(net(nl, r1, '2'));
  });

  it('R3: wires that only cross do not connect', () => {
    const d = withWires(emptyDoc(), W(P(0, 0), P(100, 0)), W(P(50, -50), P(50, 50)));
    const nl = extractNetlist(d, getSym);
    expect(nl.netOfWire.get(d.wires[0].id)).not.toBe(nl.netOfWire.get(d.wires[1].id));
  });

  it('R4: an explicit junction at a crossing connects both wires', () => {
    const d: SchematicDoc = { ...withWires(emptyDoc(), W(P(0, 0), P(100, 0)), W(P(50, -50), P(50, 50))), junctions: [{ id: 'j1', x: 50, y: 0 }] };
    const nl = extractNetlist(d, getSym);
    expect(nl.netOfWire.get(d.wires[0].id)).toBe(nl.netOfWire.get(d.wires[1].id));
    expect(nl.netOfJunction.get('j1')).toBe(nl.netOfWire.get(d.wires[0].id));
  });

  it('R5: a pin inside a wire with no wire end there is not connected, and is reported', () => {
    const { doc, r1 } = twoResistors();
    const d = withWires(doc, W(P(30, -40), P(30, 40)));
    const nl = extractNetlist(d, getSym);
    expect(nl.netOfWire.get(d.wires[0].id)).not.toBe(net(nl, r1, '2'));
    const diag = nl.diagnostics.find((x) => x.code === 'pin-on-wire-interior');
    expect(diag?.at.terminals).toEqual([{ component: r1.id, pin: '2' }]);
    expect(diag?.message).toMatch(/R1 pin 2 touches the middle of a wire/);
  });

  it('R6: pins touching pins connect without a wire (reported as info)', () => {
    let doc = emptyDoc();
    let r1: ComponentInstance, r2: ComponentInstance;
    [doc, r1] = place(doc, 'resistor_us', P(0, 0));
    [doc, r2] = place(doc, 'resistor_us', P(60, 0));
    const nl = extractNetlist(doc, getSym);
    expect(net(nl, r1, '2')).toBe(net(nl, r2, '1'));
    expect(nl.diagnostics.find((x) => x.code === 'pin-pin-contact')?.severity).toBe('info');
  });

  it('R7: labels connect what is at their anchor and join by exact name', () => {
    const { doc, r1, r2 } = twoResistors();
    const d: SchematicDoc = {
      ...withWires(doc, W(P(30, 0), P(30, 40)), W(P(70, 0), P(70, 40))),
      texts: [
        { id: 'l1', kind: 'label', x: 30, y: 40, text: 'VOUT', size: 10, rotation: 0 },
        { id: 'l2', kind: 'label', x: 70, y: 40, text: 'VOUT', size: 10, rotation: 0 },
      ],
    };
    const nl = extractNetlist(d, getSym);
    expect(net(nl, r1, '2')).toBe(net(nl, r2, '1'));
    expect(nl.nets[net(nl, r1, '2')].key).toBe('VOUT');
  });

  it('R7: a label on the middle of a wire names that wire', () => {
    const d: SchematicDoc = { ...withWires(emptyDoc(), W(P(0, 0), P(100, 0))), texts: [{ id: 'l1', kind: 'label', x: 40, y: 0, text: 'A', size: 10, rotation: 0 }] };
    const nl = extractNetlist(d, getSym);
    expect(nl.netOfLabel.get('l1')).toBe(nl.netOfWire.get(d.wires[0].id));
  });

  it('R7: names are case-sensitive and the difference is reported', () => {
    const { doc, r1, r2 } = twoResistors();
    const d: SchematicDoc = {
      ...doc,
      texts: [
        { id: 'l1', kind: 'label', x: 30, y: 0, text: 'Vout', size: 10, rotation: 0 },
        { id: 'l2', kind: 'label', x: 70, y: 0, text: 'VOUT', size: 10, rotation: 0 },
      ],
    };
    const nl = extractNetlist(d, getSym);
    expect(net(nl, r1, '2')).not.toBe(net(nl, r2, '1'));
    expect(codes(nl)).toContain('label-case');
  });

  it('R8: power symbols join by name; GND marks ground; VCC is only a name', () => {
    let doc = emptyDoc();
    let r1: ComponentInstance, g1: ComponentInstance, g2: ComponentInstance, v1: ComponentInstance;
    [doc, r1] = place(doc, 'resistor_us', P(0, 0));
    [doc, g1] = place(doc, 'gnd', P(30, 0));
    [doc, g2] = place(doc, 'gnd', P(300, 300));
    [doc, v1] = place(doc, 'vcc', P(-30, 0));
    const nl = extractNetlist(doc, getSym);
    const gnd = nl.nets[net(nl, r1, '2')];
    expect(gnd.key).toBe('GND');
    expect(gnd.isGround).toBe(true);
    expect(net(nl, g2, '1')).toBe(gnd.index);
    expect(net(nl, g1, '1')).toBe(gnd.index);
    const vcc = nl.nets[net(nl, v1, '1')];
    expect(vcc.key).toBe('VCC');
    expect(vcc.isGround).toBe(false);
    expect(net(nl, r1, '1')).toBe(vcc.index);
  });

  it('R1: a flexible jumper connects only at its ends', () => {
    const d = withWires(emptyDoc(), W(P(0, 0), P(100, 0), { style: 'jumper', route: 'curve', via: [P(50, 40)] }), W(P(50, -50), P(50, 0)));
    const nl = extractNetlist(d, getSym);
    // The orthogonal wire ends at (50, 0), which lies on the jumper's straight chord, not on the jumper.
    expect(nl.netOfWire.get(d.wires[0].id)).not.toBe(nl.netOfWire.get(d.wires[1].id));
  });

  it('R9/R10: wire colour, style, z and no-connect markers never change nets', () => {
    const { doc, r1, r2 } = twoResistors();
    const plain = withWires(doc, W(P(30, 0), P(70, 0)));
    const styled: SchematicDoc = {
      ...plain,
      wires: plain.wires.map((w) => ({ ...w, color: '#ff0000', z: 5, style: 'jumper' as const, width: 4 })),
      noConnects: [{ id: 'nc', component: r1.id, pin: '1' }],
    };
    const a = extractNetlist(plain, getSym);
    const b = extractNetlist(styled, getSym);
    expect(b.nets.map((n) => n.key)).toEqual(a.nets.map((n) => n.key));
    expect(net(b, r1, '2')).toBe(net(b, r2, '1'));
  });

  it('wires drawn with the editor (auto split) give the same nets as raw wires', () => {
    const { doc, r1, r2 } = twoResistors();
    const drawn = commitWirePath(withWires(doc, W(P(30, 0), P(70, 0))), [P(50, 0), P(50, 50)]).doc;
    const nl = extractNetlist(drawn, getSym);
    expect(drawn.wires.length).toBe(3);
    expect(net(nl, r1, '2')).toBe(net(nl, r2, '1'));
    expect(new Set(drawn.wires.map((w) => nl.netOfWire.get(w.id))).size).toBe(1);
  });
});

describe('identities, keys and islands', () => {
  it('net keys are deterministic and follow the first terminal by reference', () => {
    const { doc, r1 } = twoResistors();
    const d = withWires(doc, W(P(30, 0), P(70, 0)));
    const a = extractNetlist(d, getSym);
    const b = extractNetlist(JSON.parse(JSON.stringify(d)), getSym);
    expect(a.nets.map((n) => n.key)).toEqual(b.nets.map((n) => n.key));
    expect(a.nets[net(a, r1, '2')].key).toBe('N(R1.2)');
  });

  it('every pin of every component has a terminal and a net', () => {
    const { doc } = twoResistors();
    const nl = extractNetlist(doc, getSym);
    expect(nl.components.map((c) => c.pins.length)).toEqual([2, 2]);
    expect(nl.netOfTerminal.size).toBe(4);
  });

  it('islands join nets through parts; separate circuits are separate islands', () => {
    const { doc, r1, r2 } = twoResistors();
    const nl = extractNetlist(doc, getSym);
    const isl = (c: ComponentInstance, p: string) => nl.nets[net(nl, c, p)].island;
    expect(isl(r1, '1')).toBe(isl(r1, '2'));
    expect(isl(r1, '1')).not.toBe(isl(r2, '1'));
    const joined = extractNetlist(withWires(doc, W(P(30, 0), P(70, 0))), getSym);
    expect(joined.islandCount).toBe(1);
  });

  it('anchors re-resolve to a net after unrelated edits', () => {
    const { doc, r1 } = twoResistors();
    const d = withWires(doc, W(P(30, 0), P(70, 0)));
    const wire = d.wires[0].id;
    const before = netOfAnchor(extractNetlist(d, getSym), { wire })!;
    const moved = { ...d, components: [...d.components, { ...d.components[1], id: 'r3', ref: 'R3', x: 400, y: 400 }] };
    const after = netOfAnchor(extractNetlist(moved, getSym), { wire })!;
    expect(after.key).toBe(before.key);
    expect(netAtPoint(extractNetlist(d, getSym), r1.id, P(29, 1), 3)?.terminal.pin).toBe('2');
  });
});

describe('diagnostics', () => {
  it('reports unconnected pins of a partly wired part, with a student-facing message', () => {
    const { doc, r1, r2 } = twoResistors();
    const nl = extractNetlist(withWires(doc, W(P(30, 0), P(70, 0))), getSym);
    const open = nl.diagnostics.filter((d) => d.code === 'unconnected-pin').map((d) => d.at.terminals?.[0]);
    expect(open).toEqual([{ component: r1.id, pin: '1' }, { component: r2.id, pin: '2' }]);
    expect(nl.diagnostics.find((d) => d.code === 'unconnected-pin')?.message).toBe('R1 pin 1 is not connected.');
  });

  it('a No Connect marker silences an unconnected pin, and is reported when connected', () => {
    const { doc, r1 } = twoResistors();
    const d: SchematicDoc = { ...withWires(doc, W(P(30, 0), P(70, 0))), noConnects: [{ id: 'nc1', component: r1.id, pin: '1' }, { id: 'nc2', component: r1.id, pin: '2' }] };
    const nl = extractNetlist(d, getSym);
    expect(nl.diagnostics.some((x) => x.code === 'unconnected-pin' && x.at.terminals?.[0].pin === '1' && x.at.terminals[0].component === r1.id)).toBe(false);
    expect(nl.diagnostics.find((x) => x.code === 'nc-pin-connected')?.at.terminals).toEqual([{ component: r1.id, pin: '2' }]);
  });

  it('reports open wire ends exactly where the editor shows them', () => {
    const { doc } = twoResistors();
    const d = withWires(doc, W(P(30, 0), P(30, 60)));
    const nl = extractNetlist(d, getSym);
    expect(nl.openEnds.map((e) => pointKey(e.p))).toEqual(danglingEnds(d, getSym).map(pointKey));
    expect(codes(nl)).toContain('open-wire-end');
  });

  it('reports a near miss between a wire end and a pin', () => {
    const { doc, r2 } = twoResistors();
    const nl = extractNetlist(withWires(doc, W(P(30, 0), P(68, 0))), getSym);
    const d = nl.diagnostics.find((x) => x.code === 'near-miss');
    expect(d?.at.terminals).toEqual([{ component: r2.id, pin: '1' }]);
    expect(d?.message).toMatch(/almost touches R2 pin 1/);
  });

  it('reports a wire end stopping just short of another wire', () => {
    const d = withWires(emptyDoc(), W(P(0, 0), P(100, 0)), W(P(50, -50), P(50, -2)));
    const nl = extractNetlist(d, getSym);
    expect(codes(nl)).toContain('near-miss');
  });

  it('reports labels attached to nothing, nets with two names and duplicate references', () => {
    const { doc } = twoResistors();
    const d: SchematicDoc = {
      ...withWires(doc, W(P(30, 0), P(70, 0))),
      components: doc.components.map((c) => ({ ...c, ref: 'R1' })),
      texts: [
        { id: 'l1', kind: 'label', x: 500, y: 500, text: 'LOST', size: 10, rotation: 0 },
        { id: 'l2', kind: 'label', x: 30, y: 0, text: 'A', size: 10, rotation: 0 },
        { id: 'l3', kind: 'label', x: 70, y: 0, text: 'B', size: 10, rotation: 0 },
      ],
    };
    const nl = extractNetlist(d, getSym);
    expect(codes(nl)).toEqual(expect.arrayContaining(['label-alone', 'multi-name-net', 'duplicate-ref']));
  });

  it('reports parts whose symbol is unavailable', () => {
    const d: SchematicDoc = { ...emptyDoc(), components: [{ ...twoResistors().r1, symbolId: 'no-such-symbol' }] };
    expect(codes(extractNetlist(d, getSym))).toContain('unresolved-symbol');
  });

  it('a clean, fully wired circuit has no warnings', () => {
    const { doc } = twoResistors();
    const d = withWires(doc, W(P(30, 0), P(70, 0)), W(P(-30, 0), P(-30, 50)), W(P(-30, 50), P(130, 50)), W(P(130, 50), P(130, 0)));
    const nl = extractNetlist(d, getSym);
    expect(nl.diagnostics.filter((x) => x.severity !== 'info')).toEqual([]);
  });
});

// ── Invariants on real projects: the netlist agrees with what the editor draws ──

// Paths relative to the repository root (Vitest's working directory).
const fs: { readFileSync(p: string, enc?: 'utf8'): Uint8Array | string; readdirSync(p: string): string[] } = await import('node:' + 'fs');
const projectFiles = ['examples/', 'review/v0.9.3/', 'review/v0.9.4/', 'e2e/fixtures/'].flatMap((dir) =>
  fs.readdirSync(dir).filter((f) => f.endsWith('.schematic.json')).map((f) => dir + f),
);

describe('invariants on example and review projects', () => {
  it('finds the project fixtures', () => expect(projectFiles.length).toBeGreaterThanOrEqual(8));
  for (const file of projectFiles) {
    it(file, () => {
      const { doc } = parseProject(fs.readFileSync(file, 'utf8') as string);
      const gs = (id: string) => resolveSymbol(id, doc.symbols);
      const nl = extractNetlist(doc, gs);
      // Every point where the editor considers wires joined (a wire ends there) is one net.
      for (const e of endpointInfo(doc, gs).values()) {
        const nets = new Set([...e.ends, ...e.through].map((w) => nl.netOfWire.get(w.id)));
        expect(nets.size, `${file} at ${pointKey(e.p)}`).toBe(1);
      }
      // A wire end attached to a pin (the editor's attachment) is on that pin's net.
      for (const c of doc.components) {
        const sym = gs(c.symbolId);
        pinWorldPositions(c, sym).forEach((p, i) => {
          const e = endpointInfo(doc, gs).get(pointKey(p));
          if (e?.ends.length) expect(nl.netOfWire.get(e.ends[0].id)).toBe(nl.netOfTerminal.get(terminalKey({ component: c.id, pin: sym.pins[i].id })));
        });
      }
      // Open ends match the editor's open-end markers.
      expect(nl.openEnds.map((e) => pointKey(e.p)).sort()).toEqual(danglingEnds(doc, gs).map(pointKey).sort());
      // Deterministic.
      expect(extractNetlist(doc, gs).nets.map((n) => n.key)).toEqual(nl.nets.map((n) => n.key));
    });
  }
});

// ── Cross-check with the LTspice importer's independent source connectivity ──

const fixtureDir = 'src/import/ltspice/fixtures/';
const ascFiles = ['synthetic/', 'real/'].flatMap((d) => fs.readdirSync(fixtureDir + d).filter((f) => f.endsWith('.asc')).map((f) => d + f));

describe('LTspice fixtures: extracted nets equal the source file nets', () => {
  for (const rel of ascFiles) {
    it(rel, () => {
      const file = parseAsc(new Uint8Array(fs.readFileSync(fixtureDir + rel) as Uint8Array));
      const res = convertAsc(file, rel, {});
      if (res.report.unresolved?.length) return; // a partial import is not a valid reference
      const gs = (id: string) => BUILTIN_BY_ID[id];
      const nl = extractNetlist(res.doc, gs);
      const nat: Partition = { net: new Map(), touching: new Set() };
      for (const [cid, pins] of res.owners.pins) for (const [pin, member] of pins) nat.net.set(member, `n${nl.netOfTerminal.get(terminalKey({ component: cid, pin }))}`);
      for (const [id, member] of res.owners.flags) {
        const label = nl.netOfLabel.get(id);
        if (label !== undefined) nat.net.set(member, `n${label}`);
        else {
          const c = res.doc.components.find((x) => x.id === id);
          if (c) nat.net.set(member, `n${nl.netOfTerminal.get(terminalKey({ component: c.id, pin: gs(c.symbolId).pins[0].id }))}`);
        }
      }
      const cmp = comparePartitions(sourcePartition(file), nat);
      expect(cmp).toEqual({ lost: [], merged: [] });
    });
  }
});
