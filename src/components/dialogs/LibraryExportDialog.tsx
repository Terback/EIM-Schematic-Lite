import { useMemo, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { exportLibrary } from '../../library/libraryActions';
import { SymbolPreview } from '../SymbolPreview';
import { Modal } from './Modal';

/** Export My Library (all or selected symbols) as a .library.json pack. */
export function LibraryExportDialog() {
  const setDialog = useEditor((s) => s.setDialog);
  const showToast = useEditor((s) => s.showToast);
  const mine = useEditor((s) => s.customLibrary);
  const list = useMemo(() => Object.values(mine).sort((a, b) => a.name.localeCompare(b.name)), [mine]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(list.map((s) => s.id)));
  const [name, setName] = useState('My Library');
  const close = () => setDialog(null);
  const chosen = list.filter((s) => picked.has(s.id));
  const toggle = (id: string) => {
    const n = new Set(picked);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setPicked(n);
  };
  const run = () => {
    exportLibrary(chosen, name.trim() || 'My Library');
    showToast(`Exported ${chosen.length} symbol${chosen.length === 1 ? '' : 's'}`);
    close();
  };

  return (
    <Modal
      title="Export My Library"
      onClose={close}
      width={480}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" disabled={!chosen.length} onClick={run} data-testid="export-library-run">
            Export {chosen.length} symbol{chosen.length === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="label">Library name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {list.length ? (
          <>
            <div className="flex gap-3 text-[12px]">
              <button className="text-blue-700 hover:underline" onClick={() => setPicked(new Set(list.map((s) => s.id)))}>
                Select all
              </button>
              <button className="text-blue-700 hover:underline" onClick={() => setPicked(new Set())}>
                Select none
              </button>
            </div>
            <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
              {list.map((s) => (
                <label key={s.id} className="flex cursor-pointer items-center gap-2 px-2 py-1 hover:bg-slate-50">
                  <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} />
                  <SymbolPreview sym={s} size={26} />
                  <span className="min-w-0 flex-1 truncate text-[12.5px]">{s.name}</span>
                  <span className="text-[11px] text-slate-400">{s.category}</span>
                </label>
              ))}
            </div>
          </>
        ) : (
          <p className="text-slate-400">My Library is empty.</p>
        )}
        <p className="text-[11.5px] leading-snug text-slate-500">
          The .library.json file contains the complete symbol definitions. Import it on another computer or site (for example the GitHub Pages
          version) with “Import…” in the My Library section.
        </p>
      </div>
    </Modal>
  );
}
