// `npm test`: run Vitest from the canonical spelling of the project folder.
//
// On Windows a shell can start in a lower-case drive path (c:\...). Vitest then loads its runner
// through c:\ while test files import `vitest` through the real path C:\. Node treats the two as
// different modules, and every test file fails at `describe` with "Cannot read properties of
// undefined (reading 'config')". realpathSync.native returns the canonical path (C:\...), so
// starting Vitest from there gives one copy. On other systems this is a plain pass-through.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync.native(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const result = spawnSync(
  process.execPath,
  [path.join(root, 'node_modules', 'vitest', 'vitest.mjs'), ...process.argv.slice(2)],
  { cwd: root, stdio: 'inherit' },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
