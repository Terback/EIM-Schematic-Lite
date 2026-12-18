// V1 regression guard (V2 development): exports of the example, review and test projects, and of
// the LTspice fixtures, must stay BYTE-IDENTICAL to v1.0.0. The SHA-256 of each SVG export is
// recorded in v1-golden.json.
//
// Regenerate ONLY from a V1 commit (e.g. `git switch --detach v1.0.0`):
//   UPDATE_V1_GOLDEN=1 npx vitest run src/regression
// A failure here means V2 changed what V1 draws or exports: fix the change, do not regenerate.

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

const GOLDEN = 'src/regression/v1-golden.json';
const THEME_IDS: ThemeId[] = ['monochrome', 'kicad', 'modern'];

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
