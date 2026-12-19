// V2 example projects: every committed file in examples/v2 is simulated (DC, or transient when the
// file says so) and its pinned probes must read the expected values. Regenerate the files with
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
import { buildExamples, verifyBuilds } from './build';
import { instText } from '../instrumentReadings';
import type { SymbolDef } from '../../types';

const fs: {
  readFileSync(p: string, enc: 'utf8'): string;
  writeFileSync(p: string, d: string): void;
  mkdirSync(p: string, o: { recursive: boolean }): void;
} = await import('node:' + 'fs');
const env = ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}) as Record<string, string | undefined>;

const DIR = 'examples/v2';
// Projects embed official definitions (the EIM instruments): the document first, as in the editor.
let docSymbols: Record<string, SymbolDef> = {};
const getSym = (id: string) => docSymbols[id] ?? resolveSymbol(id);
const examples = buildExamples();

if (env.UPDATE_V2_EXAMPLES) {
  fs.mkdirSync(DIR, { recursive: true });
  for (const ex of examples) fs.writeFileSync(`${DIR}/${ex.file}.schematic.json`, serializeProject(ex.doc, DEFAULT_SETTINGS, null) + '\n');
  // M7: breadboard builds to verify (equivalent layouts and typical mistakes), src/sim/verify/compare.test.ts.
  fs.mkdirSync(`${DIR}/verify`, { recursive: true });
  for (const v of verifyBuilds()) fs.writeFileSync(`${DIR}/verify/${v.file}.schematic.json`, serializeProject(v.doc, DEFAULT_SETTINGS, null) + '\n');
}

describe('V2 example projects (examples/v2)', () => {
  it.each(examples.map((e) => [e.file, e] as const))('%s simulates to the documented values', (file, ex) => {
    const doc = parseProject(fs.readFileSync(`${DIR}/${file}.schematic.json`, 'utf8')).doc;
    docSymbols = doc.symbols;
    if (ex.tran) {
      expect(doc.simSetup?.analysis).toBe('tran');
      const run = simulateTran(doc, getSym);
      expect(run.ok).toBe(true);
      expect(run.diagnostics.filter((d) => d.severity !== 'info').map((d) => d.message)).toEqual([]);
      expect(run.nl.diagnostics.filter((d) => d.severity !== 'info').map((d) => `${d.code}: ${d.message}`)).toEqual([]);
      const got = ex.tran.map((c) => {
        const p = doc.probes!.find((x) => x.label === c.probe)!;
        const tr = probeTrace(run, p)!;
        const t = run.tran!.t;
        const v = c.at !== undefined ? valueAt(t, tr.y, c.at) : measure(t, tr.y, c.from, c.to)[c.measure!];
        return { ...c, text: formatSi(v, c.measure === 'frequency' ? 'Hz' : tr.unit) };
      });
      expect(got).toEqual(ex.tran);
      return;
    }
    const res = simulateDc(doc, getSym);
    if (ex.inst) {
      const shown = Object.fromEntries(Object.keys(ex.inst).map((ref) => [ref, instText(res.parts.get(doc.components.find((c) => c.ref === ref)!.id)?.inst)]));
      expect(shown).toEqual(ex.inst);
    }
    const readings = Object.fromEntries((doc.probes ?? []).map((p) => [p.label!, probeReading(p, res.nl, res).text]));
    expect(readings).toEqual(ex.expect);
    const problems = [...new Set(res.diagnostics.filter((d) => d.severity !== 'info' && d.code.startsWith('sim-')).map((d) => d.code))].sort();
    expect(problems).toEqual(ex.problems ?? []);
    // Drawn cleanly: no connection problems (open wire ends, pins on wires, near misses …).
    if (!ex.problems) expect(res.nl.diagnostics.filter((d) => d.severity !== 'info').map((d) => `${d.code}: ${d.message}`)).toEqual([]);
  });
});
