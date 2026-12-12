// Standard Library maintenance (no dependencies; Node ≥ 22.18 runs this TypeScript directly).
//
//   npm run library:sync      scan public/library for *.symbol.json, validate every file and
//                             write public/library/manifest.json (deterministic, relative paths)
//   npm run library:validate  the same checks, read-only; also fails if manifest.json is
//                             missing or out of date. Used by CI before every deployment.
//
// Nothing is written when any file is invalid.

import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkLibraryPath,
  checkManifest,
  checkSymbolFile,
  LIBRARY_SCHEMA_VERSION,
  manifestEntryFor,
  MANIFEST_FORMAT,
  SYMBOL_FILE_EXTENSION,
  type Manifest,
} from '../src/library/symbolCheck.ts';

const ROOT = fileURLToPath(new URL('../public/library/', import.meta.url));
const MANIFEST = join(ROOT, 'manifest.json');
const MAX_BYTES = 2 * 1024 * 1024;
const LIBRARY_NAME = 'Standard Library';

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (name.endsWith(SYMBOL_FILE_EXTENSION)) out.push(full);
  }
  return out;
}

/** Scan and validate; returns the manifest that should exist plus any problems. */
function build(): { manifest: Manifest; errors: string[] } {
  const errors: string[] = [];
  const entries: Manifest['symbols'] = [];
  const ids = new Map<string, string>();
  if (!existsSync(ROOT)) return { manifest: empty(), errors: [`missing folder ${ROOT}`] };
  for (const file of walk(ROOT)) {
    const rel = relative(ROOT, file).split(sep).join('/');
    const pathErr = checkLibraryPath(rel);
    if (pathErr) {
      errors.push(`${rel}: ${pathErr}`);
      continue;
    }
    if (statSync(file).size > MAX_BYTES) {
      errors.push(`${rel}: file is larger than 2 MB`);
      continue;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      errors.push(`${rel}: not valid JSON (${(e as Error).message})`);
      continue;
    }
    const { errors: se, symbol } = checkSymbolFile(raw);
    if (se.length || !symbol) {
      for (const e of se.length ? se : ['invalid symbol file']) errors.push(`${rel}: ${e}`);
      continue;
    }
    const id = symbol.id as string;
    const prev = ids.get(id);
    if (prev) {
      errors.push(`${rel}: duplicate id "${id}" (also in ${prev})`);
      continue;
    }
    ids.set(id, rel);
    entries.push(manifestEntryFor(symbol, rel));
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { manifest: { ...empty(), symbols: entries }, errors };
}

function empty(): Manifest {
  return { format: MANIFEST_FORMAT, schemaVersion: LIBRARY_SCHEMA_VERSION, library: LIBRARY_NAME, symbols: [] };
}

const serialize = (m: Manifest) => JSON.stringify(m, null, 2) + '\n';

function main(): number {
  const mode = process.argv[2];
  if (mode !== 'sync' && mode !== 'validate') {
    console.error('usage: node scripts/library.mts sync|validate');
    return 2;
  }
  const { manifest, errors } = build();
  const n = manifest.symbols.length;

  if (mode === 'validate') {
    if (!existsSync(MANIFEST)) errors.push('public/library/manifest.json is missing (run npm run library:sync)');
    else {
      const text = readFileSync(MANIFEST, 'utf8');
      let current: unknown;
      try {
        current = JSON.parse(text);
      } catch {
        errors.push('manifest.json is not valid JSON');
      }
      if (current !== undefined) {
        for (const e of checkManifest(current).errors) errors.push(`manifest.json: ${e}`);
        if (text.replace(/\r\n/g, '\n') !== serialize(manifest)) {
          errors.push('manifest.json is out of date with the symbol files (run npm run library:sync)');
        }
      }
    }
  }

  if (errors.length) {
    console.error(`Standard Library: ${errors.length} problem${errors.length === 1 ? '' : 's'}`);
    for (const e of errors) console.error(`  ✗ ${e}`);
    if (mode === 'sync') console.error('manifest.json was NOT written.');
    return 1;
  }
  if (mode === 'sync') {
    writeFileSync(MANIFEST, serialize(manifest));
    console.log(`Standard Library: wrote manifest.json with ${n} symbol${n === 1 ? '' : 's'}.`);
  } else {
    console.log(`Standard Library: ${n} symbol${n === 1 ? '' : 's'} valid; manifest.json is up to date.`);
  }
  return 0;
}

process.exit(main());
