// Workspace layout (V2.0.1): the sizes of the resizable panels, remembered per browser.
//
// Sizes are in interface units (CSS px before the Interface Scale zoom), so a panel keeps its
// proportions when the scale changes. They are local preferences only: never in project files,
// share links, embeds or history. Double-click on a divider resets that panel; "Reset Workspace
// Layout" (More menu) resets them all.
import { create } from 'zustand';
import { storageKey } from '../persistence/storageKeys';
import { useUiScale, viewportUnits } from './scale';

export type PanelId = 'library' | 'explanation' | 'sim' | 'waves';

interface Limits {
  def: number;
  min: number;
  max: number;
}

export const PANEL_LIMITS: Record<PanelId, Limits> = {
  /** Component Library width. */
  library: { def: 300, min: 200, max: 520 },
  /** Explanation panel width. */
  explanation: { def: 360, min: 280, max: 680 },
  /** Simulation Results panel width. */
  sim: { def: 340, min: 280, max: 560 },
  /** Waveforms panel height. */
  waves: { def: 420, min: 220, max: 900 },
};

// The library keeps its v0.9.7 key, so a width chosen before V2.0.1 is still honoured.
const LIBRARY_KEY = storageKey('sidebar-width');
const KEY = storageKey('workspace');

/** Below this viewport width (interface units) the side panels are capped proportionally. */
const CROWDED_W = 1200;
/** No panel is ever narrower / lower than this (interface units). */
const FLOOR = 160;

/** Room left for a panel so the canvas keeps a usable area (interface units). */
function room(id: PanelId): number {
  if (typeof window === 'undefined') return PANEL_LIMITS[id].max;
  const vw = viewportUnits();
  const vh = window.innerHeight / (useUiScale.getState().effective || 1);
  // A crowded window (a large Interface Scale on a smaller screen): the side panels share it
  // proportionally so the canvas keeps a usable width.
  const crowded = vw < CROWDED_W;
  switch (id) {
    case 'library':
      return Math.min(vw / 2, vw - 360, crowded ? vw * 0.28 : Infinity);
    case 'explanation':
      return Math.min(vw * 0.36, vw - 420, crowded ? vw * 0.3 : Infinity);
    case 'sim': {
      // Never wider than the canvas area (minus margins).
      const a = useArea.getState();
      const mainW = a.w > 0 ? a.w / (useUiScale.getState().effective || 1) : vw;
      return Math.min(vw * 0.5, mainW - 24);
    }
    case 'waves':
      return vh * 0.8;
  }
}

/** The canvas area (<main>) in visual px, measured by App; the waveform viewer's drawn height (units). */
export const useArea = create<{ w: number; h: number; waves: number }>(() => ({ w: 0, h: 0, waves: 0 }));

/** Smallest useful width of the waveform viewer beside the results panel (interface units). */
export const WAVES_MIN_W = 460;

/**
 * Simulation panel layout in the canvas area (interface units). Side by side when the waveform
 * viewer keeps WAVES_MIN_W next to the results panel; otherwise stacked: the viewer spans the
 * whole width and the results panel sits above it.
 */
export function useSimLayout(): { stacked: boolean; w: number; h: number } {
  const ui = useUiScale((s) => s.effective) || 1;
  const a = useArea();
  const sim = useWorkspace((s) => s.sizes.sim);
  const w = a.w / ui;
  const h = a.h / ui;
  const simW = Math.min(sim, Math.max(PANEL_LIMITS.sim.min, w - 24));
  return { stacked: w > 0 && w - simW - 36 < WAVES_MIN_W, w, h };
}

/** Clamp a size to its limits and to the room the window allows. */
export function clampPanel(id: PanelId, v: number): number {
  const { min, max } = PANEL_LIMITS[id];
  // The room may be below the normal minimum in a crowded window (never below FLOOR).
  const hi = Math.max(FLOOR, Math.min(max, room(id)));
  return Math.round(Math.max(Math.min(min, hi), Math.min(hi, v)));
}

type Sizes = Record<PanelId, number>;
const defaults = (): Sizes => ({
  library: PANEL_LIMITS.library.def,
  explanation: PANEL_LIMITS.explanation.def,
  sim: PANEL_LIMITS.sim.def,
  waves: PANEL_LIMITS.waves.def,
});

function valid(id: PanelId, v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.max(PANEL_LIMITS[id].min, Math.min(PANEL_LIMITS[id].max, n)) : null;
}

/** Read the saved layout (absent or broken entries = defaults). */
export function readWorkspace(): Sizes {
  const out = defaults();
  try {
    const lib = localStorage.getItem(LIBRARY_KEY);
    if (lib !== null) out.library = valid('library', lib) ?? out.library;
    const raw = localStorage.getItem(KEY);
    const data: unknown = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object') {
      const d = data as Record<string, unknown>;
      for (const id of ['explanation', 'sim', 'waves'] as const) out[id] = valid(id, d[id]) ?? out[id];
    }
  } catch {
    /* storage unavailable or broken: defaults */
  }
  return out;
}

function save(s: Sizes) {
  try {
    if (s.library === PANEL_LIMITS.library.def) localStorage.removeItem(LIBRARY_KEY);
    else localStorage.setItem(LIBRARY_KEY, String(s.library));
    const rest: Partial<Sizes> = {};
    for (const id of ['explanation', 'sim', 'waves'] as const) if (s[id] !== PANEL_LIMITS[id].def) rest[id] = s[id];
    if (Object.keys(rest).length) localStorage.setItem(KEY, JSON.stringify(rest));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: the layout lasts for this session */
  }
}

interface WorkspaceState {
  sizes: Sizes;
  /** Whether sizes are saved (false in embeds: no browser storage). */
  stored: boolean;
  /** Set one size (clamped). `persist` false while dragging. */
  setSize: (id: PanelId, v: number, persist?: boolean) => void;
  /** Reset one panel to its default size. */
  resetPanel: (id: PanelId) => void;
  /** Reset Workspace Layout. */
  resetAll: () => void;
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  sizes: defaults(),
  stored: true,
  setSize: (id, v, persist = true) => {
    const sizes = { ...get().sizes, [id]: clampPanel(id, v) };
    set({ sizes });
    if (persist && get().stored) save(sizes);
  },
  resetPanel: (id) => get().setSize(id, PANEL_LIMITS[id].def),
  resetAll: () => {
    const sizes = defaults();
    set({ sizes });
    if (get().stored) save(sizes);
  },
}));

/** Start-up: restore the saved layout (`stored` false = embeds, which never touch storage). */
export function initWorkspace(stored = true) {
  useWorkspace.setState({ sizes: stored ? readWorkspace() : defaults(), stored });
}

/** The displayed size of a panel: the saved size, fitted to the current window. */
export function usePanelSize(id: PanelId): number {
  const v = useWorkspace((s) => s.sizes[id]);
  // Re-render on scale / window changes so the clamp follows them.
  useUiScale((s) => s.effective);
  return clampPanel(id, v);
}

/**
 * Pointer handler for a divider. `axis` x: dragging right adds `dir` × distance; y: dragging up
 * adds `dir` × distance. Pointer distance is in visual px and converted to interface units.
 */
export function startResize(e: React.PointerEvent, id: PanelId, axis: 'x' | 'y', dir: 1 | -1) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const el = e.currentTarget as HTMLElement;
  el.setPointerCapture?.(e.pointerId);
  const z = useUiScale.getState().effective || 1;
  const p0 = axis === 'x' ? e.clientX : e.clientY;
  const v0 = clampPanel(id, useWorkspace.getState().sizes[id]);
  const at = (ev: PointerEvent) => {
    const d = ((axis === 'x' ? ev.clientX : ev.clientY) - p0) / z;
    return v0 + (axis === 'x' ? d : -d) * dir;
  };
  const move = (ev: PointerEvent) => useWorkspace.getState().setSize(id, at(ev), false);
  const up = (ev: PointerEvent) => {
    useWorkspace.getState().setSize(id, at(ev), true);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    document.body.classList.remove('ui-resizing');
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  document.body.classList.add('ui-resizing');
}
