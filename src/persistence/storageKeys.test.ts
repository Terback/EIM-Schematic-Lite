import { describe, expect, it } from 'vitest';
import { STORAGE_NS, storageKey } from './storageKeys';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');

describe('browser storage namespace', () => {
  it('defaults to the V1 namespace, so existing autosaves and libraries keep working', () => {
    expect(STORAGE_NS).toBe('schematic-lite');
    expect(storageKey('autosave')).toBe('schematic-lite:autosave');
    expect(storageKey('prefs')).toBe('schematic-lite:prefs');
  });

  it('every storage key goes through storageKey', () => {
    for (const f of ['src/persistence/autosave.ts', 'src/library/custom/storage.ts', 'src/components/sidebar/Sidebar.tsx', 'src/components/dialogs/ExportDialog.tsx']) {
      expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/['"`]schematic-lite[:'"`]/);
    }
  });
});
