import { useMemo, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import type { SymbolDef } from '../../types';
import { pickFile } from '../../persistence/projectFiles';
import { saveCustomSymbol } from '../../library/custom/storage';
import { isProtectedId } from '../../library/official';
import {
  conflictOf,
  MAX_IMPORT_BYTES,
  parseLibraryFile,
  parseSymbolFile,
  planImport,
  type ImportPlanResult,
  type InvalidEntry,
  type Resolution,
} from '../../library/symbolFiles';
import { LIBRARY_FILE_FORMAT } from '../../library/symbolCheck';
import { SymbolPreview } from '../SymbolPreview';
import { Modal } from './Modal';
import { Icon } from '../Icons';

interface Loaded {
  fileName: string;
  symbols: SymbolDef[];
  invalid: InvalidEntry[];
}

/** Import a .symbol.json or .library.json into My Library, resolving id conflicts. */
export function LibraryImportDialog() {
  const setDialog = useEditor((s) => s.setDialog);
  const mine = useEditor((s) => s.customLibrary);
  const official = useEditor((s) => s.officialLibrary);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState<Record<string, Resolution>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(ImportPlanResult & { invalid: InvalidEntry[]; failed: string[] }) | null>(null);
  const close = () => setDialog(null);

  const choose = async () => {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    setError('');
    setLoaded(null);
    setChoice({});
    if (f.size > MAX_IMPORT_BYTES) return setError('File is too large (max 20 MB).');
    try {
      const text = await f.text();
      if (text.includes(`"${LIBRARY_FILE_FORMAT}"`)) {
        const p = parseLibraryFile(text);
        setLoaded({ fileName: f.name, symbols: p.symbols, invalid: p.invalid });
      } else {
        setLoaded({ fileName: f.name, symbols: [parseSymbolFile(text)], invalid: [] });
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // Recomputed when the Standard Library finishes loading, so protection is always current.
  const conflicts = useMemo(
    () => new Map((loaded?.symbols ?? []).map((s) => [s.id, conflictOf(s.id, mine, isProtectedId)])),
    [loaded, mine, official],
  );
  const nConflicts = [...conflicts.values()].filter((k) => k !== 'none').length;

  const run = async () => {
    if (!loaded) return;
    setBusy(true);
    const plan = planImport(loaded.symbols, mine, isProtectedId, (sym, kind) => choice[sym.id] ?? (kind === 'protected' ? 'keep-both' : 'skip'));
    const failed: string[] = [];
    for (const sym of plan.toSave) {
      try {
        await saveCustomSymbol(sym);
      } catch (e) {
        failed.push(`${sym.name}: ${(e as Error).message}`);
      }
    }
    setBusy(false);
    setResult({ ...plan, invalid: loaded.invalid, failed });
  };

  if (result) {
    const line = (label: string, items: string[], tid: string) =>
      items.length > 0 && (
        <div data-testid={tid}>
          <span className="font-medium">
            {label}: {items.length}
          </span>
          <span className="text-slate-500"> — {items.slice(0, 8).join(', ')}{items.length > 8 ? ', …' : ''}</span>
        </div>
      );
    return (
      <Modal title="Import complete" onClose={close} width={460} footer={<button className="btn-primary" onClick={close} data-testid="import-done">Done</button>}>
        <div className="space-y-1.5 text-[12.5px]" data-testid="import-summary">
          {line('Imported', result.imported, 'sum-imported')}
          {line('Replaced', result.replaced, 'sum-replaced')}
          {line('Kept both (renamed copy)', result.renamed, 'sum-renamed')}
          {line('Skipped', result.skipped, 'sum-skipped')}
          {line('Invalid (not imported)', result.invalid.map((i) => `${i.label} (${i.reason})`), 'sum-invalid')}
          {line('Failed to save', result.failed, 'sum-failed')}
          {!result.imported.length && !result.replaced.length && !result.renamed.length && <p className="text-slate-500">Nothing was added to My Library.</p>}
          <p className="pt-1 text-[11.5px] text-slate-400">No existing symbols were deleted.</p>
        </div>
      </Modal>
    );
  }

  const opt = (sym: SymbolDef) => {
    const kind = conflicts.get(sym.id) ?? 'none';
    if (kind === 'none') return <span className="text-[11.5px] text-green-700">New</span>;
    const value = choice[sym.id] ?? (kind === 'protected' ? 'keep-both' : 'skip');
    return (
      <select
        className="input w-auto py-0.5 text-[12px]"
        value={value}
        onChange={(e) => setChoice({ ...choice, [sym.id]: e.target.value as Resolution })}
        data-testid={`conflict-${sym.id}`}
        title={kind === 'protected' ? 'Same id as a Standard Library symbol, which is read-only' : 'Same id as a symbol in My Library'}
      >
        {kind === 'mine' && <option value="replace">Replace mine</option>}
        <option value="keep-both">Keep both</option>
        <option value="skip">{kind === 'mine' ? 'Skip (keep mine)' : 'Skip'}</option>
      </select>
    );
  };

  return (
    <Modal
      title="Import to My Library"
      onClose={close}
      width={560}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" disabled={!loaded?.symbols.length || busy} onClick={() => void run()} data-testid="import-run">
            Import{loaded?.symbols.length ? ` ${loaded.symbols.length}` : ''}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <button className="btn" onClick={() => void choose()} data-testid="import-choose">
            <Icon.Upload /> {loaded ? 'Choose another file…' : 'Choose file…'}
          </button>
          <span className="truncate text-[12px] text-slate-500">{loaded?.fileName ?? '.symbol.json or .library.json'}</span>
        </div>
        {error && (
          <p className="text-[12px] text-red-600" data-testid="import-error">
            {error}
          </p>
        )}
        {loaded && (
          <>
            {nConflicts > 0 && (
              <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-800">
                {nConflicts} symbol{nConflicts === 1 ? ' has' : 's have'} the same id as an existing symbol. Choose what to do for each. Standard
                Library symbols are never replaced.
              </p>
            )}
            <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200" data-testid="import-list">
              {loaded.symbols.map((s) => (
                <div key={s.id} className="flex items-center gap-2 px-2 py-1">
                  <SymbolPreview sym={s} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px]">{s.name}</div>
                    <div className="truncate text-[11px] text-slate-400">
                      {s.category} · {s.id}
                    </div>
                  </div>
                  {opt(s)}
                </div>
              ))}
              {!loaded.symbols.length && <p className="p-3 text-center text-slate-400">No valid symbols in this file.</p>}
            </div>
            {loaded.invalid.length > 0 && (
              <p className="text-[11.5px] text-red-700" data-testid="import-invalid">
                {loaded.invalid.length} invalid symbol{loaded.invalid.length === 1 ? '' : 's'} will be skipped:{' '}
                {loaded.invalid
                  .slice(0, 4)
                  .map((i) => `${i.label} (${i.reason})`)
                  .join('; ')}
              </p>
            )}
          </>
        )}
        <p className="text-[11.5px] leading-snug text-slate-500">
          Symbols are checked before import: files with scripts, event handlers, external references or invalid numbers are rejected.
        </p>
      </div>
    </Modal>
  );
}
