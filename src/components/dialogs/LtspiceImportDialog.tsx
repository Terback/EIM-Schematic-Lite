import { useMemo, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { confirmDiscard, loadImportedDocument, pickFile } from '../../persistence/projectFiles';
import { AscError, parseAsc } from '../../import/ltspice/asc';
import { convertAsc, type ImportReport } from '../../import/ltspice/convert';
import { LAYOUT_MODES, type LayoutMode } from '../../import/ltspice/compact';
import { Modal } from './Modal';

/** Largest .asc file accepted (real schematics are a few hundred kB at most). */
const MAX_ASC_BYTES = 10 * 1024 * 1024;

/** File → Import LTspice: choose a file (user gesture), then show the summary dialog. */
export async function openLtspiceImport(): Promise<void> {
  const s = useEditor.getState();
  const f = await pickFile('.asc');
  if (!f) return;
  if (f.size > MAX_ASC_BYTES) {
    s.setDialog({ type: 'import-ltspice', fileName: f.name, error: 'The file is too large for an LTspice schematic (max 10 MB).' });
    return;
  }
  const bytes = new Uint8Array(await f.arrayBuffer());
  s.setDialog({ type: 'import-ltspice', fileName: f.name, bytes });
}

function Count({ label, value, id, warn }: { label: string; value: string | number; id: string; warn?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-1 text-[12.5px]">
      <span className="text-slate-600">{label}</span>
      <span className={`font-medium tabular-nums ${warn ? 'text-amber-700' : 'text-slate-900'}`} data-testid={`lt-count-${id}`}>
        {value}
      </span>
    </div>
  );
}

export function LtspiceImportDialog({ fileName, bytes, error }: { fileName: string; bytes?: Uint8Array; error?: string }) {
  const setDialog = useEditor((s) => s.setDialog);
  const [includeDirectives, setIncludeDirectives] = useState(false);
  const [layout, setLayout] = useState<LayoutMode>('compact');
  const close = () => setDialog(null);

  const parsed = useMemo(() => {
    if (error || !bytes) return { error: error ?? 'No file was read.' };
    try {
      return { file: parseAsc(bytes) };
    } catch (e) {
      const msg = e instanceof AscError ? e.message : `Unexpected problem while reading the file (${(e as Error).message}).`;
      return { error: msg };
    }
  }, [bytes, error]);

  const result = useMemo(() => {
    if (!parsed.file) return null;
    try {
      return convertAsc(parsed.file, fileName, { includeDirectives, layout });
    } catch (e) {
      return { error: `The schematic could not be converted (${(e as Error).message}).` };
    }
  }, [parsed, fileName, includeDirectives, layout]);

  const failure = parsed.error ?? (result && 'error' in result ? result.error : undefined);
  const ok = result && 'doc' in result ? result : null;
  const r: ImportReport | null = ok?.report ?? null;

  const doImport = () => {
    if (!ok) return;
    // Same protection as New / Open: nothing changes unless the user agrees to discard edits.
    if (!confirmDiscard()) return;
    loadImportedDocument(ok.doc, fileName);
    close();
  };

  const unsupportedByName = r
    ? Object.entries(r.unsupported.reduce<Record<string, number>>((a, u) => ({ ...a, [u.name]: (a[u.name] ?? 0) + 1 }), {}))
    : [];

  return (
    <Modal
      title="Import LTspice Schematic"
      onClose={close}
      width={560}
      footer={
        <>
          <button className="btn" onClick={close} data-testid="lt-cancel">
            Cancel
          </button>
          {!failure && (
            <button className="btn-primary" disabled={!ok} onClick={doImport} data-testid="lt-import">
              Import
            </button>
          )}
        </>
      }
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0 truncate text-[13px] font-medium text-slate-800" title={fileName} data-testid="lt-file">
          {fileName}
        </div>
        {r && (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${
              r.status === 'complete' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
            }`}
            data-testid="lt-status"
            data-status={r.status}
          >
            {r.status === 'complete' ? 'Complete import' : 'Partial import'}
          </span>
        )}
      </div>

      {failure && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-800" data-testid="lt-error">
          <div className="font-semibold">This file cannot be imported.</div>
          <div className="mt-0.5">{failure}</div>
          <div className="mt-1 text-red-700/80">Your current drawing has not been changed.</div>
        </div>
      )}

      {r && (
        <>
          <div className="grid grid-cols-2 gap-x-6">
            <div>
              <Count id="components" label="Components" value={r.components} />
              <Count id="mapped" label="Mapped to the library" value={r.mapped} />
              <Count id="unsupported" label="Unsupported" value={r.unsupported.length} warn={r.unsupported.length > 0} />
              <Count id="wires" label="Wire segments" value={r.wireSegments} />
              <Count id="grounds" label="Ground symbols" value={r.grounds} />
            </div>
            <div>
              <Count id="labels" label="Net labels" value={r.netLabels} />
              <Count id="texts" label="Text annotations" value={r.texts} />
              <Count id="directives" label="SPICE directives" value={r.directives.found ? `${r.directives.imported} of ${r.directives.found}` : 0} />
              <Count id="nets" label="Nets checked" value={r.netsChecked} />
              <Count id="unresolved" label="Unresolved connections" value={r.unresolved.length} warn={r.unresolved.length > 0} />
            </div>
          </div>

          <p className="mt-3 text-[12px] leading-snug text-slate-600" data-testid="lt-verdict">
            {r.status === 'complete'
              ? 'Every component was mapped, and the connections of the imported drawing match the LTspice file.'
              : 'Some parts of this schematic could not be reproduced exactly. They are listed below and marked in the drawing.'}
          </p>

          {unsupportedByName.length > 0 && (
            <div className="mt-2 text-[12px] text-slate-700" data-testid="lt-unsupported">
              <span className="font-semibold">Unsupported symbols (shown as placeholders): </span>
              {unsupportedByName.map(([n, c]) => `${n}${c > 1 ? ` ×${c}` : ''}`).join(', ')}
            </div>
          )}

          {r.unresolved.length > 0 && (
            <details className="mt-2" open={r.unresolved.length <= 6}>
              <summary className="cursor-pointer text-[12px] font-semibold text-amber-800">Unresolved ({r.unresolved.length})</summary>
              <ul className="mt-1 max-h-36 list-disc space-y-0.5 overflow-auto pl-5 text-[11.5px] text-slate-700" data-testid="lt-unresolved">
                {r.unresolved.map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
              </ul>
            </details>
          )}

          {r.warnings.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-[12px] font-semibold text-slate-600">Import notes ({r.warnings.length})</summary>
              <ul className="mt-1 max-h-28 list-disc space-y-0.5 overflow-auto pl-5 text-[11.5px] text-slate-600" data-testid="lt-warnings">
                {r.warnings.map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
              </ul>
            </details>
          )}

          <label className="mt-3 flex items-center gap-2 text-[12.5px] text-slate-700">
            <input
              type="checkbox"
              checked={includeDirectives}
              onChange={(e) => setIncludeDirectives(e.target.checked)}
              data-testid="lt-directives"
            />
            Include SPICE directives as text
          </label>
          <div className="mt-2 flex items-center gap-2 text-[12.5px] text-slate-700">
            <label htmlFor="lt-layout">Layout</label>
            <select
              id="lt-layout"
              className="input w-auto px-1 py-1"
              value={layout}
              onChange={(e) => setLayout(e.target.value as LayoutMode)}
              data-testid="lt-layout"
            >
              {LAYOUT_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <span className="whitespace-nowrap text-[11.5px] text-slate-500" data-testid="lt-size">
              {r.layout.mode === 'original'
                ? `Size ${r.layout.after.w} × ${r.layout.after.h}`
                : `Size ${r.layout.before.w} × ${r.layout.before.h} → ${r.layout.after.w} × ${r.layout.after.h}`}
            </span>
          </div>
          <p className="mt-2 text-[11.5px] leading-snug text-slate-500">
            The import opens as a new drawing. Nothing is simulated and no model files are read.
          </p>
        </>
      )}
    </Modal>
  );
}
