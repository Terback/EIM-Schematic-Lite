// When a simulation starts, the waveform viewer and the simulation panel open over the bottom of
// the canvas. If they would cover the drawing, the view is fitted into the area above them, once
// per run (V2 usability). The drawing itself never changes; the user can zoom and pan as usual.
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
  const free = Math.min(...panels.map((r) => r.top)) - main.top;
  // Too little room above the panels: keep the view (the panels can be collapsed instead).
  if (free < 160) return false;
  const { zoom, offsetY } = s.view;
  if ((b.y + b.h) * zoom + offsetY <= free - 8) return false;
  s.setView(fitRect(b, s.viewport.width, free, 30, 3));
  return true;
}

export function FitOnRun() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = useSim.subscribe((st, prev) => {
      if (st.running && !prev.running) {
        if (timer) clearTimeout(timer);
        // After the panels have rendered (transient: the viewer opens with its progress bar).
        timer = setTimeout(() => {
          timer = null;
          fitClearOfPanels();
        }, 400);
      }
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, []);
  return null;
}
