// When a simulation starts, the waveform viewer and the simulation panel open over the bottom of
// the canvas. If they would cover the drawing, the view is fitted into the area above them, once
// per run (V2 usability). The drawing itself never changes; the user can zoom and pan as usual.
//
// The fit is delayed until the panels have rendered. It must never interrupt the user: if they
// press a mouse button, turn the wheel or start any tool operation after Run, the user has taken
// control of the view and the automatic fit is skipped for that run.
import { useEffect } from 'react';
import { useEditor } from '../../store/editorStore';
import { docBounds } from '../../editor/geometry/bounds';
import { fitRect } from '../../editor/geometry/view';
import { isEmptyDoc } from '../../editor/tools/docOps';
import { useSim } from './simStore';

/** Fit the drawing above the open simulation panels when they cover it. Returns true if it moved. */
export function fitClearOfPanels(): boolean {
  const s = useEditor.getState();
  const main = document.querySelector('main')?.getBoundingClientRect();
  const panels = ['wave-viewer', 'sim-panel']
    .map((id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect())
    .filter((r): r is DOMRect => !!r && r.height > 0);
  const b = docBounds(s.doc, s.getSym);
  if (!main || !panels.length || !b || isEmptyDoc(s.doc)) return false;
  // V2.0.1 stacked layout (narrow canvas area): the results panel sits above the waveform
  // viewer on the right, so the free area is above the viewer and left of the results panel.
  const [wave, sim] = ['wave-viewer', 'sim-panel'].map((id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect());
  const stacked = !!wave && !!sim && wave.height > 0 && sim.height > 0 && sim.bottom <= wave.top + 1;
  const free = (stacked ? wave!.top : Math.min(...panels.map((r) => r.top))) - main.top;
  const width = stacked ? sim!.left - main.left : s.viewport.width;
  // Too little room above the panels: keep the view (the panels can be collapsed instead).
  if (free < 160 || width < 160) return false;
  const { zoom, offsetX, offsetY } = s.view;
  if ((b.y + b.h) * zoom + offsetY <= free - 8 && (!stacked || (b.x + b.w) * zoom + offsetX <= width - 8)) return false;
  s.setView(fitRect(b, width, free, 30, 3));
  return true;
}

/** Fit delay after Run (the panels open first). */
export const FIT_DELAY_MS = 400;

export function FitOnRun() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Set by any pointer press / wheel after Run; cleared when a new run starts.
    let touched = false;
    let buttons = 0;
    const onDown = (e: PointerEvent) => {
      touched = true;
      buttons = e.buttons;
    };
    const onUp = (e: PointerEvent) => {
      buttons = e.buttons;
    };
    const onWheel = () => {
      touched = true;
    };
    const onKey = (e: KeyboardEvent) => {
      // Any editing key (move, rotate, zoom …) counts as taking control; modifiers alone do not.
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) touched = true;
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: true });
    window.addEventListener('keydown', onKey, true);
    const unsub = useSim.subscribe((st, prev) => {
      if (st.running && !prev.running) {
        if (timer) clearTimeout(timer);
        touched = false;
        // After the panels have rendered (transient: the viewer opens with its progress bar).
        timer = setTimeout(() => {
          timer = null;
          const tool = useEditor.getState().tool.kind;
          // Never during a drag, a placement or any other operation, and never after the user
          // has started working with the view.
          if (touched || buttons !== 0 || (tool !== 'select' && tool !== 'probe')) return;
          fitClearOfPanels();
        }, FIT_DELAY_MS);
      }
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  return null;
}
