// Session state of opened content (V2): the Explanation panel and the ORIGIN of the drawing (an
// example, a shared link or an embed) that Reset restores. Never saved, never autosaved.
import { create } from 'zustand';
import { useEditor } from '../store/editorStore';
import type { SchematicDoc } from '../types';
import { loadUntitledCopy } from '../persistence/projectFiles';
import { fitAll } from '../editor/actions';

export interface Origin {
  kind: 'example' | 'share';
  /** Shown in the Explanation panel and the Reset confirmation. */
  title: string;
  /** The untouched document to restore. */
  doc: SchematicDoc;
  fileName: string;
  /** Example id and content selection, for "Reset example". */
  example?: { id: string; schematic: boolean; breadboard: boolean; explanation: boolean };
}

interface ContentState {
  /** Explanation panel shown (when the drawing has an explanation). */
  panelOpen: boolean;
  origin: Origin | null;
  /** Current guide step (index into the applicable steps). */
  step: number;
  setPanelOpen: (open: boolean) => void;
  setOrigin: (o: Origin | null) => void;
  setStep: (n: number) => void;
}

export const useContent = create<ContentState>((set) => ({
  panelOpen: true,
  origin: null,
  step: 0,
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setOrigin: (origin) => set({ origin, step: 0, ...(origin ? { panelOpen: true } : {}) }),
  setStep: (step) => set({ step }),
}));

// An origin belongs to the drawing it was opened as: loading another document drops it (the same
// test as the comparison reference: only loadDocument empties both history stacks). Content that
// sets an origin does so right after loading.
useEditor.subscribe((s, prev) => {
  if (s.doc !== prev.doc && s.past !== prev.past && s.past.length === 0 && s.future.length === 0) {
    const c = useContent.getState();
    if (c.origin) c.setOrigin(null);
    if (c.step) c.setStep(0);
  }
});

/** Open content as an untitled, editable copy and remember its origin for Reset. */
export async function openContent(doc: SchematicDoc, fileName: string, origin: Omit<Origin, 'doc' | 'fileName'>) {
  loadUntitledCopy(structuredClone(doc), fileName);
  useContent.getState().setOrigin({ ...origin, doc, fileName });
  // The Explanation panel may have just appeared and narrowed the canvas: fit again once the
  // canvas has its new size (its ResizeObserver updates the viewport).
  if (typeof requestAnimationFrame === 'function') {
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))));
    fitAll();
  }
}

/** Restore the opened content exactly as it was opened (asks first when it was edited). */
export async function resetToOrigin(ask = true): Promise<boolean> {
  const o = useContent.getState().origin;
  if (!o) return false;
  const s = useEditor.getState();
  if (ask && s.past.length && !window.confirm(`Reset "${o.title}"? Your changes to this copy will be lost.`)) return false;
  await openContent(o.doc, o.fileName, { kind: o.kind, title: o.title, ...(o.example ? { example: o.example } : {}) });
  return true;
}
