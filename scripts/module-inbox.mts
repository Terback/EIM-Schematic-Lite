// Module Inbox (internal tooling, never shipped): helps turn supplied module artwork into
// Standard Library modules with the existing pipeline (src/library/devboards/pinmaps.ts →
// scripts/std-boards.mts → npm run library:sync). See CLAUDE.md "Module Inbox workflow" and
// docs/module-inbox.md. The inbox folder is "module inbox/" at the repository root (git-ignored,
// outside public/, so it is never built or served).
//
//   node scripts/module-inbox.mts scan                      report every inbox SVG (read-only)
//   node scripts/module-inbox.mts promote <file> <Name.svg> [dir]
//                                                           copy into public/library/symbols/<dir>/
//                                                           (default sensors-modules); never overwrites
//   node scripts/module-inbox.mts clean <file>...           delete inbox files whose exact bytes are
//                                                           in origin/main (committed and pushed)
//
// `scan` never decides a pinout: it lists what the artwork draws (labels, contact-like shapes,
// rows at the 2.54 mm pitch) so the pin map can be written from the artwork plus a real reference.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const INBOX = join(ROOT, 'module inbox');
const LIBRARY = join(ROOT, 'public', 'library', 'symbols');
const PITCH = 25.4;

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
/** Same drawing regardless of line endings, indentation and comments. */
const normal = (s: string) => sha(s.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim());
const num = (v: string | undefined) => (v === undefined ? NaN : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;

function walk(dir: string, ext: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p, ext) : n.toLowerCase().endsWith(ext) ? [p] : [];
  });
}

export interface Candidate {
  kind: 'circle' | 'translate' | 'rect';
  x: number;
  y: number;
  size: number;
}

export interface ScanReport {
  file: string;
  bytes: number;
  viewBox: string | null;
  problems: string[];
  duplicateOf: string[];
  labels: { text: string; x: number; y: number; rotated: boolean }[];
  rows: { axis: 'x' | 'y'; at: number; from: number; count: number; kind: Candidate['kind'] }[];
  candidates: Candidate[];
}

/** Contact-like shapes: circle centres, group translations and small rect centres. */
export function candidates(svg: string): Candidate[] {
  const out: Candidate[] = [];
  for (const m of svg.matchAll(/<circle\b([^>]*)>/g)) {
    const a = m[1];
    const x = num(/\bcx="([-\d.]+)"/.exec(a)?.[1]);
    const y = num(/\bcy="([-\d.]+)"/.exec(a)?.[1]);
    const r = num(/\br="([-\d.]+)"/.exec(a)?.[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push({ kind: 'circle', x, y, size: r2(r * 2) });
  }
  for (const m of svg.matchAll(/translate\(\s*([-\d.]+)[\s,]+([-\d.]+)\s*\)/g)) out.push({ kind: 'translate', x: +m[1], y: +m[2], size: 0 });
  for (const m of svg.matchAll(/<rect\b([^>]*)>/g)) {
    const a = m[1];
    const x = num(/\bx="([-\d.]+)"/.exec(a)?.[1]);
    const y = num(/\by="([-\d.]+)"/.exec(a)?.[1]);
    const w = num(/\bwidth="([-\d.]+)"/.exec(a)?.[1]);
    const h = num(/\bheight="([-\d.]+)"/.exec(a)?.[1]);
    if ([x, y, w, h].every(Number.isFinite) && Math.min(w, h) <= 20) out.push({ kind: 'rect', x: r2(x + w / 2), y: r2(y + h / 2), size: r2(Math.max(w, h)) });
  }
  return out;
}

/** Runs of ≥ 2 same-kind candidates on one line, spaced by the 2.54 mm pitch (25.4 units). */
export function pitchRows(c: Candidate[]): ScanReport['rows'] {
  const rows: ScanReport['rows'] = [];
  for (const axis of ['y', 'x'] as const) {
    const along = axis === 'y' ? 'x' : 'y';
    const groups = new Map<string, Candidate[]>();
    for (const p of c) {
      const k = `${p.kind}:${r2(p[axis])}`;
      groups.set(k, [...(groups.get(k) ?? []), p]);
    }
    for (const g of groups.values()) {
      const v = [...new Set(g.map((p) => r2(p[along])))].sort((a, b) => a - b);
      let start = 0;
      for (let i = 1; i <= v.length; i++) {
        if (i < v.length && Math.abs(v[i] - v[i - 1] - PITCH) < 0.15) continue;
        if (i - start >= 2) rows.push({ axis, at: r2(g[0][axis]), from: v[start], count: i - start, kind: g[0].kind });
        start = i;
      }
    }
  }
  return rows;
}

export function scanSvg(file: string, text: string, known: Map<string, string[]>): ScanReport {
  const problems: string[] = [];
  const open = /<svg\b[^>]*>/.exec(text);
  const viewBox = open ? (/viewBox="([^"]+)"/.exec(open[0])?.[1] ?? null) : null;
  if (!open) problems.push('no <svg> element');
  else if (!viewBox || !/^0 0 [\d.]+ [\d.]+$/.test(viewBox)) problems.push(`viewBox must be "0 0 w h" for scripts/std-boards.mts (found ${viewBox ?? 'none'})`);
  if (/<script\b|\son\w+=/i.test(text)) problems.push('script or event handler (must be removed by the supplier)');
  if (/<foreignObject\b/i.test(text)) problems.push('foreignObject');
  if (/<image\b/i.test(text)) problems.push('embedded raster <image> (prefer vector artwork)');
  if (/(?:xlink:)?href="(?!#)[^"]+"/i.test(text)) problems.push('external reference (href)');
  const labels = [...text.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)].map((m) => ({
    text: m[2].trim(),
    x: num(/\bx="([-\d.]+)"/.exec(m[1])?.[1]),
    y: num(/\by="([-\d.]+)"/.exec(m[1])?.[1]),
    rotated: /rotate\(/.test(m[1]),
  }));
  const c = candidates(text);
  return {
    file,
    bytes: Buffer.byteLength(text),
    viewBox,
    problems,
    duplicateOf: known.get(normal(text)) ?? [],
    labels,
    rows: pitchRows(c),
    candidates: c,
  };
}

function scan(): ScanReport[] {
  const files = walk(INBOX, '.svg');
  const known = new Map<string, string[]>();
  const add = (k: string, name: string) => known.set(k, [...(known.get(k) ?? []), name]);
  for (const f of walk(LIBRARY, '.svg')) add(normal(readFileSync(f, 'utf8')), relative(ROOT, f).replace(/\\/g, '/'));
  const reports: ScanReport[] = [];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    const r = scanSvg(relative(ROOT, f).replace(/\\/g, '/'), text, known);
    reports.push(r);
    add(normal(text), r.file); // later inbox files see earlier ones as duplicates
  }
  return reports;
}

function printScan(reports: ScanReport[]) {
  if (!reports.length) {
    console.log(`Module inbox: no SVG files in "${relative(ROOT, INBOX)}/".`);
    return;
  }
  for (const r of reports) {
    console.log(`\n■ ${r.file}  (${r.bytes} bytes, viewBox ${r.viewBox ?? '—'})`);
    if (r.duplicateOf.length) console.log(`  DUPLICATE of ${r.duplicateOf.join(', ')}: do not import again.`);
    for (const p of r.problems) console.log(`  PROBLEM: ${p}`);
    console.log(`  labels (↻ = rotated text, position relative to its group): ${r.labels.map((l) => `${l.text}@${r2(l.x)},${r2(l.y)}${l.rotated ? '↻' : ''}`).join('  ') || '—'}`);
    for (const row of r.rows)
      console.log(`  row of ${row.count} ${row.kind}s at ${row.axis} = ${row.at}, ${row.axis === 'y' ? 'x' : 'y'} from ${row.from} step 25.4`);
    if (!r.rows.length) console.log('  no 2.54 mm rows found: read the contact positions from the artwork by hand');
  }
  console.log(`\n${reports.length} file(s); ${reports.filter((r) => r.duplicateOf.length).length} duplicate(s); ${reports.filter((r) => r.problems.length).length} with problems.`);
}

function promote(file: string, name: string, dir = 'sensors-modules') {
  const src = existsSync(file) ? file : join(INBOX, file);
  if (!existsSync(src)) throw new Error(`not found: ${file}`);
  if (!/^[\w .()+-]+\.svg$/i.test(name)) throw new Error(`target name must be a plain file name ending in .svg: ${name}`);
  if (!existsSync(join(LIBRARY, dir))) throw new Error(`no library folder public/library/symbols/${dir}`);
  const dst = join(LIBRARY, dir, name);
  if (existsSync(dst)) throw new Error(`${relative(ROOT, dst)} exists: never overwrite library artwork without approval`);
  copyFileSync(src, dst);
  if (sha(readFileSync(src)) !== sha(readFileSync(dst))) throw new Error('copy differs from the source');
  console.log(`Copied ${basename(src)} → ${relative(ROOT, dst).replace(/\\/g, '/')} (bytes unchanged).`);
}

/** Delete inbox files only when the exact bytes are in a file on origin/main. */
function clean(files: string[]) {
  const git = (...a: string[]) => execFileSync('git', a, { cwd: ROOT, encoding: 'buffer', maxBuffer: 64 << 20 });
  git('fetch', '--quiet', 'origin', 'main');
  const tracked = git('ls-tree', '-r', '--name-only', 'origin/main', '--', 'public/library/symbols').toString().split('\n').filter((p) => p.endsWith('.svg'));
  const onMain = new Map<string, string>();
  for (const p of tracked) onMain.set(normal(git('show', `origin/main:${p}`).toString()), p);
  for (const f of files) {
    const src = resolve(existsSync(f) ? f : join(INBOX, f));
    if (!src.toLowerCase().startsWith(INBOX.toLowerCase())) throw new Error(`only files inside "module inbox/" can be cleaned: ${f}`);
    const hit = onMain.get(normal(readFileSync(src, 'utf8')));
    if (!hit) {
      console.log(`KEPT ${basename(src)}: its artwork is not on origin/main yet.`);
      continue;
    }
    unlinkSync(src);
    console.log(`Deleted ${basename(src)} (preserved as ${hit} on origin/main).`);
  }
}

const [cmd = 'scan', ...args] = process.argv.slice(2);
{
  try {
    if (cmd === 'scan') {
      const reports = scan();
      if (args.includes('--json')) console.log(JSON.stringify(reports, null, 2));
      else printScan(reports);
    } else if (cmd === 'promote') promote(args[0], args[1], args[2]);
    else if (cmd === 'clean') clean(args);
    else throw new Error(`unknown command ${cmd} (scan | promote | clean)`);
  } catch (e) {
    console.error(`module-inbox: ${(e as Error).message}`);
    process.exit(1);
  }
}
