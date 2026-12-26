// Example Library (examples/v2/library): every example opens in every non-empty combination of
// views, simulates to the values of its source drawings, never joins its schematic to its build,
// and its two views are equivalent for M7. Its explanation is clean and every formula renders.
// Regenerate the files with
//   UPDATE_V2_EXAMPLES=1 npx vitest run src/sim/examples
import { describe, expect, it } from 'vitest';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS } from '../../store/editorStore';
import { resolveSymbol } from '../../library/registry';
import { simulateDc } from '../analyze';
import { probeReading } from '../probes';
import { measure, probeTrace, simulateTran } from '../transient';
import { formatSi } from '../models/values';
import { valueAt } from '../ui/plot';
import { instText } from '../instrumentReadings';
import { extractNetlist } from '../netlist/extract';
import { compareDocument } from '../verify/compare';
import { buildLibrary } from './library';
import { EXAMPLES, effectiveSelection, filterExamples } from '../../content/examples';
import { selectViews, selectionValid, viewOfId, type ViewSelection } from '../../content/exampleViews';
import { GUIDE_TARGETS, guideFor, parseExplanation } from '../../content/explanation';
import { renderLatex } from '../../editor/math/mathjaxRender';
import type { SchematicDoc, SymbolDef } from '../../types';
import type { Example } from './build';
import { LAB_HEADINGS } from './libraryLab';

const fs: {
  readFileSync(p: string, enc: 'utf8'): string;
  writeFileSync(p: string, d: string): void;
  mkdirSync(p: string, o: { recursive: boolean }): void;
  readdirSync(p: string): string[];
} = await import('node:' + 'fs');
const env = ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}) as Record<string, string | undefined>;

const DIR = 'examples/v2/library';
const library = buildLibrary();
if (env.UPDATE_V2_EXAMPLES) {
  fs.mkdirSync(DIR, { recursive: true });
  for (const ex of library) fs.writeFileSync(`${DIR}/${ex.entry.id}.schematic.json`, serializeProject(ex.doc, DEFAULT_SETTINGS, null) + '\n');
}

const load = (id: string): SchematicDoc => parseProject(fs.readFileSync(`${DIR}/${id}.schematic.json`, 'utf8')).doc;
const getSymOf = (doc: SchematicDoc) => (id: string): SymbolDef | undefined => doc.symbols[id] ?? resolveSymbol(id);

const ALL: ViewSelection[] = [];
for (const schematic of [false, true]) for (const breadboard of [false, true]) for (const explanation of [false, true]) ALL.push({ schematic, breadboard, explanation });

/** Readings of the probes of a document, checked like examples.test.ts does. */
function check(doc: SchematicDoc, src: Example) {
  const getSym = getSymOf(doc) as (id: string) => SymbolDef;
  if (src.tran) {
    const run = simulateTran(doc, getSym);
    expect(run.ok).toBe(true);
    expect(run.diagnostics.filter((d) => d.severity !== 'info').map((d) => d.message)).toEqual([]);
    const got = src.tran.map((c) => {
      const p = doc.probes!.find((x) => x.label === c.probe)!;
      const tr = probeTrace(run, p)!;
      const t = run.tran!.t;
      const v = c.at !== undefined ? valueAt(t, tr.y, c.at) : measure(t, tr.y, c.from, c.to)[c.measure!];
      return { ...c, text: formatSi(v, c.measure === 'frequency' ? 'Hz' : tr.unit) };
    });
    expect(got).toEqual(src.tran);
    return;
  }
  const res = simulateDc(doc, getSym);
  const readings = Object.fromEntries((doc.probes ?? []).map((p) => [p.label!, probeReading(p, res.nl, res).text]));
  expect(readings).toEqual(src.expect);
  // Instrument displays: every component with the ref (one per view) shows the source reading.
  for (const [ref, text] of Object.entries(src.inst ?? {})) {
    const shown = doc.components.filter((c) => c.ref === ref).map((c) => instText(res.parts.get(c.id)?.inst));
    expect(shown.length).toBeGreaterThan(0);
    for (const t of shown) expect(t).toBe(text);
  }
  expect(res.diagnostics.filter((d) => d.severity !== 'info').map((d) => d.code)).toEqual([]);
  expect(res.nl.diagnostics.filter((d) => d.severity !== 'info').map((d) => `${d.code}: ${d.message}`)).toEqual([]);
}

describe('Example Library registry', () => {
  it('has a file for every entry and no stray files', () => {
    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.schematic.json')).sort();
    expect(files).toEqual(EXAMPLES.map((e) => `${e.id}.schematic.json`).sort());
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length);
  });

  it('has the eight flagship examples, at least one battery-powered', () => {
    expect(EXAMPLES.filter((e) => e.flagship).map((e) => e.title)).toEqual([
      'Voltage Divider',
      'Potentiometer LED Dimmer',
      'RC Charging and Discharging',
      'RC Low-Pass Filter',
      'Half-Wave Rectifier',
      'BJT LED Switch',
      'Op-Amp Inverting Amplifier',
      'NE555 Astable',
    ]);
    expect(EXAMPLES.some((e) => load(e.id).components.some((c) => c.symbolId.startsWith('bb-battery-')))).toBe(true);
  });

  it('every example without a build says why', () => {
    for (const e of EXAMPLES) expect(!!e.limitation).toBe(!e.views.breadboard);
  });

  it('filters by search text and category', () => {
    expect(filterExamples(EXAMPLES, '555', 'all').map((e) => e.id)).toEqual([
      'ne555-astable', 'ne555-monostable',
      // V2.2.0 digital examples clocked by an NE555 (named in their summaries).
      'three-led-sequencer', 'ten-led-chaser', 'traffic-light-controller', 'automatic-digital-counter',
    ]);
    expect(filterExamples(EXAMPLES, '', 'RC circuits').map((e) => e.id)).toEqual(['rc-charge-discharge', 'rc-low-pass', 'rc-charging', 'rc-high-pass']);
    expect(filterExamples(EXAMPLES, 'LED', 'Basics').length).toBeGreaterThanOrEqual(3);
    expect(filterExamples(EXAMPLES, 'no such thing', 'all')).toEqual([]);
  });

  it('the empty selection is invalid, every other one is valid', () => {
    expect(ALL.filter(selectionValid).length).toBe(7);
    expect(selectionValid({ schematic: false, breadboard: false, explanation: false })).toBe(false);
  });
});

describe.each(library.map((l) => [l.entry.id, l] as const))('Example %s', (id, l) => {
  const doc = load(id);
  const getSym = getSymOf(doc) as (id: string) => SymbolDef;

  it('every object belongs to exactly one view, as the registry says', () => {
    const ids = [...doc.components, ...doc.wires, ...doc.junctions, ...doc.texts, ...doc.shapes, ...(doc.probes ?? [])].map((x) => x.id);
    expect(ids.every((x) => viewOfId(x) !== null)).toBe(true);
    expect(doc.components.some((c) => viewOfId(c.id) === 'schematic')).toBe(l.entry.views.schematic);
    expect(doc.components.some((c) => viewOfId(c.id) === 'breadboard')).toBe(l.entry.views.breadboard);
    // No developer notes: free text is not part of an example.
    expect(doc.texts.filter((t) => t.kind === 'text')).toEqual([]);
  });

  it('the schematic and the build never connect', () => {
    const nl = extractNetlist(doc, getSym);
    for (const n of nl.nets) expect(new Set(n.terminals.map((t) => viewOfId(t.component))).size).toBe(1);
    // The build lies entirely to the right of the schematic.
    if (l.entry.views.schematic && l.entry.views.breadboard) {
      const xs = (v: 'schematic' | 'breadboard') => doc.components.filter((c) => viewOfId(c.id) === v).map((c) => c.x);
      expect(Math.min(...xs('breadboard'))).toBeGreaterThan(Math.max(...xs('schematic')));
    }
  });

  it.each(ALL.filter(selectionValid).map((s) => [JSON.stringify(s), s] as const))('opens as %s and simulates to the documented values', (_n, sel) => {
    const eff = effectiveSelection(l.entry, sel);
    const d = selectViews(doc, eff);
    expect(!!d.explanation).toBe(sel.explanation);
    if (!eff.schematic && !eff.breadboard) {
      expect(d.components).toEqual([]);
      expect(d.wires).toEqual([]);
      expect(d.probes).toBeUndefined();
      expect(d.simSetup).toBeUndefined();
      return;
    }
    // Readings: the schematic's probes when it is open, else the build's.
    const src = eff.schematic ? l.schematic! : l.breadboard!;
    expect((d.probes ?? []).every((p) => viewOfId(p.id) === (eff.schematic ? 'schematic' : 'breadboard'))).toBe(true);
    check(d, src);
  });

  it.runIf(l.entry.views.schematic && l.entry.views.breadboard)('the two views are equivalent for M7', () => {
    const r = compareDocument(doc, getSym, extractNetlist(doc, getSym));
    expect(r.findings.filter((f) => f.severity !== 'info').map((f) => f.message)).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('has a clean explanation whose formulas all render', () => {
    const e = doc.explanation!;
    expect(parseExplanation(e)).toEqual(e);
    expect(e.title).toBe(l.entry.title);
    for (const s of e.guide ?? []) if (s.target) expect(GUIDE_TARGETS.has(s.target)).toBe(true);
    // The guide adapts: explanation-only skips every step about the circuit.
    expect(guideFor(e, { schematic: false, breadboard: false, circuit: false }).every((s) => !s.needs?.length)).toBe(true);
    const tex = [...`${e.body}\n${(e.tryIt ?? []).join('\n')}`.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$/g)].map((m) => (m[1] ?? m[2]).trim());
    expect(tex.length).toBeGreaterThan(2);
    // At least one display formula, on lines of its own (how Markdown.tsx recognises display math).
    const display = e.body.split('\n').filter((line) => line.trim().startsWith('$$'));
    expect(display.length).toBeGreaterThan(0);
    for (const line of display) expect(line.trim().endsWith('$$') && line.trim().length > 4, line).toBe(true);
    for (const t of tex) expect(renderLatex(t), t).toMatchObject({ ok: true });
  });

  it('explains the theory, the experiment, the EIM measurements and the model limits', () => {
    const e = doc.explanation!;
    const headings = e.body.split('\n').filter((line) => line.startsWith('## '));
    const required = ['## Objective', '## Principle', '## Substitution', '## Theory and simulation', ...LAB_HEADINGS];
    expect(headings.filter((h) => required.includes(h))).toEqual(required);
    expect(headings.slice(-3)).toEqual([...LAB_HEADINGS]);
    const steps = e.body.slice(e.body.indexOf(LAB_HEADINGS[0])).split('\n').filter((line) => /^\d+\. /.test(line));
    expect(steps.length).toBeGreaterThan(1);
    expect((e.tryIt ?? []).length).toBeGreaterThan(1);
    // Simulated results are quoted in bold next to the theory.
    expect(e.body.slice(e.body.indexOf('## Theory and simulation'))).toMatch(/\*\*[^*]+\*\*/);
  });
});
