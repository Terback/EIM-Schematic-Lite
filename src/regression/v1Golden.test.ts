// V1 regression guard (V2 development): exports of the example, review and test projects, and of
// the LTspice fixtures, must stay BYTE-IDENTICAL to v1.0.0. The SHA-256 of each SVG export is
// recorded in v1-golden.json.
//
// Regenerate ONLY from a V1 commit (e.g. `git switch --detach v1.0.0`):
//   UPDATE_V1_GOLDEN=1 npx vitest run src/regression
// A failure here means V2 changed what V1 draws or exports: fix the change, do not regenerate.
//
// Owner-approved exceptions (each listed below with its exact visual difference) update only the
// named hashes in v1-golden.json. The untouched v1.0.0 baseline stays in v1-golden-v1.0.0.json:
// every hash must still equal it except the listed exceptions, and the exceptions must be exactly
// the hashes that differ (no silent additions).
//
// V2.1.11 (connector-to-wire alignment, approved by the owner as a limited exception): 18 hashes,
// six projects × three themes. Differences in their SVG exports, and nothing else:
//   - the <path d> of jumper wires whose first or last leg turned or curved inside a connector body
//     (they now leave the rear centre of the connector along its axis);
//   - review/v0.9.3/A-flexible: the rotation of two auto-angled connectors at (-269.04, 70) and
//     (-269.04, 40) (now along the wire's exit direction) and the export height 475 → 476 (curve
//     bounds). Contact positions, every other element and every other file are byte-identical.

import { describe, expect, it } from 'vitest';
import { parseProject } from '../persistence/serialize';
import { resolveSymbol } from '../library/registry';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import { buildExportSvg } from '../export/exporters';
import { THEMES } from '../editor/renderer/themes';
import { parseAsc } from '../import/ltspice/asc';
import { convertAsc } from '../import/ltspice/convert';
import type { SchematicDoc, ThemeId } from '../types';

const fs: {
  readFileSync(p: string, enc?: 'utf8'): string | Uint8Array;
  readdirSync(p: string): string[];
  writeFileSync(p: string, d: string): void;
  existsSync(p: string): boolean;
} = await import('node:' + 'fs');
const { createHash } = (await import('node:' + 'crypto')) as { createHash(a: string): { update(s: string): { digest(e: 'hex'): string } } };

const THEME_IDS: ThemeId[] = ['monochrome', 'kicad', 'modern'];
const GOLDEN = 'src/regression/v1-golden.json';
const GOLDEN_V100 = 'src/regression/v1-golden-v1.0.0.json';
const THEMED = (files: string[]) => files.flatMap((f) => THEME_IDS.map((t) => `${f} [${t}]`));
/** Owner-approved, documented changes from the v1.0.0 baseline (see the header). */
const APPROVED_EXCEPTIONS: Record<string, string[]> = {
  'V2.1.11 connector alignment': THEMED([
    'examples/B-ne555-blinker.schematic.json',
    'examples/C-mixed-instruments.schematic.json',
    'review/v0.9.3/A-flexible-breadboard-wiring.schematic.json',
    'review/v0.9.3/C-xiao-and-displays.schematic.json',
    'review/v0.9.3/D-third-party-boards.schematic.json',
    'review/v0.9.4/A-stretched-leads.schematic.json',
  ]),
};

function cases(): { name: string; doc: SchematicDoc; getSym: (id: string) => ReturnType<typeof resolveSymbol> }[] {
  const out: ReturnType<typeof cases> = [];
  for (const dir of ['examples/', 'review/v0.9.3/', 'review/v0.9.4/', 'e2e/fixtures/']) {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.schematic.json')).sort()) {
      const { doc } = parseProject(fs.readFileSync(dir + f, 'utf8') as string);
      out.push({ name: dir + f, doc, getSym: (id) => resolveSymbol(id, doc.symbols) });
    }
  }
  const lt = 'src/import/ltspice/fixtures/';
  for (const d of ['synthetic/', 'real/']) {
    for (const f of fs.readdirSync(lt + d).filter((x) => x.endsWith('.asc')).sort()) {
      const file = parseAsc(new Uint8Array(fs.readFileSync(lt + d + f) as Uint8Array));
      out.push({ name: `ltspice/${d}${f}`, doc: convertAsc(file, f, {}).doc, getSym: (id) => BUILTIN_BY_ID[id] ?? resolveSymbol(id) });
    }
  }
  return out;
}

function hashes(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of cases()) {
    for (const theme of THEME_IDS) {
      const r = buildExportSvg(c.doc, { theme: THEMES[theme], getSym: c.getSym, background: 'white', padding: 20, includeRefImage: false, refImage: null });
      out[`${c.name} [${theme}]`] = r ? createHash('sha256').update(r.svg.replace(/\r\n/g, '\n')).digest('hex') : 'empty';
    }
  }
  return out;
}

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

describe('V1 exports stay byte-identical', () => {
  const now = hashes();
  if (env.UPDATE_V1_GOLDEN === '1') {
    fs.writeFileSync(GOLDEN, JSON.stringify(now, null, 2) + '\n');
    it('golden hashes written', () => expect(Object.keys(now).length).toBeGreaterThan(0));
    return;
  }
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8') as string) as Record<string, string>;
  it('covers the same documents', () => expect(Object.keys(now).sort()).toEqual(Object.keys(golden).sort()));
  for (const [name, h] of Object.entries(golden)) it(name, () => expect(now[name]).toBe(h));
});

describe('the v1.0.0 baseline holds except for approved exceptions', () => {
  const v100 = JSON.parse(fs.readFileSync(GOLDEN_V100, 'utf8') as string) as Record<string, string>;
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8') as string) as Record<string, string>;
  const allowed = new Set(Object.values(APPROVED_EXCEPTIONS).flat());
  it('covers the same documents as v1.0.0', () => expect(Object.keys(golden).sort()).toEqual(Object.keys(v100).sort()));
  it('differs from v1.0.0 in exactly the approved exceptions', () => {
    const differing = Object.keys(v100).filter((k) => golden[k] !== v100[k]).sort();
    expect(differing).toEqual([...allowed].sort());
  });
});
