// Experiments (V2 Milestone 7): read-only templates. Starting one opens an untitled copy; the
// template file itself is never changed and stays the reference of the comparison.

import { useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { Modal } from '../../components/dialogs/Modal';
import { confirmDiscard } from '../../persistence/projectFiles';
import { EXPERIMENTS, TEMPLATE_NOTE, type ExperimentTemplate } from '../verify/experiments';
import { startExperiment } from './compareUi';

export function ExperimentsDialog() {
  const setDialog = useEditor((s) => s.setDialog);
  const [busy, setBusy] = useState(false);
  const close = () => setDialog(null);
  const start = async (t: ExperimentTemplate, which: 'schematic' | 'breadboard') => {
    setBusy(true);
    const ok = await startExperiment(t, which, confirmDiscard);
    setBusy(false);
    if (ok) close();
  };
  return (
    <Modal title="Experiments" onClose={close} width={560}>
      <div className="px-4 py-3 text-[12.5px] text-slate-700" data-testid="experiments-dialog">
        <p className="mb-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-900" data-testid="experiments-note">
          {TEMPLATE_NOTE}
        </p>
        <p className="mb-2 text-[12px] text-slate-500">
          Templates are read-only. <b>Build it</b> opens a copy of the schematic: build the circuit on a breadboard next to it and the Compare panel checks your wiring against the template.
          <b> Finished build</b> opens a copy of the solution.
        </p>
        <ul className="divide-y divide-slate-100">
          {EXPERIMENTS.map((t) => (
            <li key={t.id} className="flex items-center gap-3 py-2" data-testid="experiment" data-id={t.id}>
              <div className="min-w-0 flex-1">
                <div className="font-medium text-slate-800">
                  {t.title}
                  {!t.official && <span className="ml-1.5 rounded bg-slate-100 px-1 py-px text-[10.5px] font-normal text-slate-500">practice</span>}
                </div>
                <div className="text-[11.5px] text-slate-500">{t.summary}</div>
              </div>
              <button
                disabled={busy}
                className="shrink-0 rounded bg-blue-600 px-2.5 py-1 text-[12px] font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                onClick={() => void start(t, 'schematic')}
                data-testid="experiment-start"
              >
                Build it
              </button>
              <button
                disabled={busy}
                className="shrink-0 rounded border border-slate-200 px-2.5 py-1 text-[12px] text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                onClick={() => void start(t, 'breadboard')}
                data-testid="experiment-solution"
              >
                Finished build
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
