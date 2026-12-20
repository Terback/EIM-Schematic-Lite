// More → Examples… (V2 Example Library): a compact list with search and a category filter. Each row
// chooses its views (Schematic / Breadboard / Explanation, all ticked by default; at least one)
// and opens an untitled, editable copy. Unsaved work is protected: Save and Open / Discard and
// Open / Cancel.
import { useMemo, useState } from 'react';
import { useEditor } from '../store/editorStore';
import { Modal } from '../components/dialogs/Modal';
import { saveProject } from '../persistence/projectFiles';
import { EXAMPLES, EXAMPLE_CATEGORIES, EXAMPLE_NOTE, effectiveSelection, exampleDoc, exampleFileName, filterExamples, type ExampleCategory, type ExampleEntry } from './examples';
import { selectionValid, type ViewSelection } from './exampleViews';
import { openContent } from './contentStore';

const ALL_VIEWS: ViewSelection = { schematic: true, breadboard: true, explanation: true };

/** Open an example (the caller has dealt with unsaved work). */
export async function openExample(e: ExampleEntry, sel: ViewSelection): Promise<boolean> {
  const s = useEditor.getState();
  const eff = effectiveSelection(e, sel);
  if (!selectionValid(eff)) return false;
  try {
    const doc = await exampleDoc(e, eff);
    await openContent(doc, exampleFileName(e), { kind: 'example', title: e.title, example: { id: e.id, ...eff } });
    s.showToast(`Opened a copy of “${e.title}”. The example itself stays unchanged.`);
    return true;
  } catch (err) {
    s.showToast(`Could not open the example: ${(err as Error).message}`);
    return false;
  }
}

function Check({ label, checked, disabled, onChange, testId, title }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; testId: string; title?: string }) {
  return (
    <label className={`flex items-center gap-1 text-[11.5px] ${disabled ? 'text-slate-300' : 'text-slate-600'}`} title={title}>
      <input type="checkbox" className="h-3.5 w-3.5" checked={checked && !disabled} disabled={disabled} onChange={(ev) => onChange(ev.target.checked)} data-testid={testId} />
      {label}
    </label>
  );
}

export function ExamplesDialog() {
  const setDialog = useEditor((s) => s.setDialog);
  const dirty = useEditor((s) => s.dirty);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ExampleCategory | 'all'>('all');
  const [sel, setSel] = useState<Record<string, ViewSelection>>({});
  const [pending, setPending] = useState<ExampleEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => filterExamples(EXAMPLES, query, category), [query, category]);
  const close = () => setDialog(null);
  const selOf = (e: ExampleEntry) => sel[e.id] ?? ALL_VIEWS;
  const set = (e: ExampleEntry, k: keyof ViewSelection, v: boolean) => setSel((m) => ({ ...m, [e.id]: { ...selOf(e), [k]: v } }));

  const go = async (e: ExampleEntry) => {
    setBusy(true);
    const ok = await openExample(e, selOf(e));
    setBusy(false);
    if (ok) close();
  };
  const open = (e: ExampleEntry) => (dirty ? setPending(e) : void go(e));
  const saveAndOpen = async () => {
    const e = pending!;
    setBusy(true);
    await saveProject(false);
    setBusy(false);
    // Saving can be cancelled in the file picker: then nothing is opened.
    if (useEditor.getState().dirty) return;
    setPending(null);
    await go(e);
  };

  return (
    <Modal title="Examples" onClose={close} width={880} maxHeight={88}>
      <div className="-m-4 flex max-h-[calc(88vh/var(--ui,1)_-_64px)] flex-col text-[13px] text-slate-700" data-testid="examples-dialog">
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2">
          <input
            className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-[13px]"
            placeholder="Search examples"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            autoFocus
            data-testid="examples-search"
          />
          <select className="rounded border border-slate-300 px-1.5 py-1 text-[12.5px]" value={category} onChange={(ev) => setCategory(ev.target.value as ExampleCategory | 'all')} data-testid="examples-category">
            <option value="all">All categories</option>
            {EXAMPLE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-4" data-testid="examples-list">
          {list.map((e) => {
            const s = selOf(e);
            const valid = selectionValid(effectiveSelection(e, s));
            return (
              <li key={e.id} className="flex items-center gap-3 py-2" data-testid="example" data-id={e.id}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13.5px] font-medium text-slate-800">{e.title}</span>
                    <span className={`rounded px-1 py-px text-[10px] font-medium ${e.analysis === 'dc' ? 'bg-sky-50 text-sky-700' : 'bg-violet-50 text-violet-700'}`} data-testid="example-analysis">
                      {e.analysis === 'dc' ? 'DC' : 'Transient'}
                    </span>
                    <span className="text-[11.5px] text-slate-400">{e.category}</span>
                  </div>
                  <div className="text-[12.5px] text-slate-500">{e.summary}</div>
                  {e.limitation && (
                    <div className="text-[12px] text-amber-700" data-testid="example-limitation">
                      {e.limitation}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-col gap-0.5">
                  <Check label="Schematic" checked={s.schematic} disabled={!e.views.schematic} onChange={(v) => set(e, 'schematic', v)} testId="example-schematic" />
                  <Check
                    label="Breadboard"
                    checked={s.breadboard}
                    disabled={!e.views.breadboard}
                    onChange={(v) => set(e, 'breadboard', v)}
                    testId="example-breadboard"
                    title={e.views.breadboard ? undefined : e.limitation}
                  />
                  <Check label="Explanation" checked={s.explanation} onChange={(v) => set(e, 'explanation', v)} testId="example-explanation" />
                </div>
                <button
                  className="shrink-0 rounded bg-blue-600 px-3 py-1 text-[12px] font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                  disabled={busy || !valid}
                  title={valid ? 'Open an editable copy' : 'Choose at least one view'}
                  onClick={() => open(e)}
                  data-testid="example-open"
                >
                  Open
                </button>
              </li>
            );
          })}
          {list.length === 0 && (
            <li className="py-6 text-center text-slate-400" data-testid="examples-empty">
              No example matches.
            </li>
          )}
        </ul>
        <div className="border-t border-slate-200 px-4 py-2 text-[12px] text-slate-500" data-testid="examples-note">
          {EXAMPLE_NOTE} Each example opens as an editable copy; Reset in the Explanation panel restores it.
        </div>
      </div>
      {pending && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/20" data-testid="unsaved-prompt">
          <div className="w-[380px] rounded-lg border border-slate-200 bg-white p-4 shadow-xl">
            <div className="mb-1 text-[13px] font-semibold text-slate-800">Unsaved changes</div>
            <p className="mb-3 text-[12.5px] text-slate-600">The current drawing has changes that are not saved. Opening “{pending.title}” replaces it.</p>
            <div className="flex justify-end gap-2">
              <button className="rounded border border-slate-300 px-2.5 py-1 text-[12px] hover:bg-slate-50" onClick={() => setPending(null)} data-testid="unsaved-cancel">
                Cancel
              </button>
              <button
                className="rounded border border-slate-300 px-2.5 py-1 text-[12px] hover:bg-slate-50 disabled:opacity-40"
                disabled={busy}
                onClick={() => {
                  const e = pending;
                  setPending(null);
                  void go(e);
                }}
                data-testid="unsaved-discard"
              >
                Discard and Open
              </button>
              <button className="rounded bg-blue-600 px-2.5 py-1 text-[12px] font-medium text-white hover:bg-blue-700 disabled:opacity-40" disabled={busy} onClick={() => void saveAndOpen()} data-testid="unsaved-save">
                Save and Open
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
