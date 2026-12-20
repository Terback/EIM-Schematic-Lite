// Interface Scale (V2.0.1): the size of the application interface around the canvas.
//
// ONE number, the effective scale, is published as the CSS variable --ui and applied with CSS
// `zoom` (class `ui-zoom`) to every interface region: toolbar, library, status bar, explanation,
// simulation / waveform / compare panels, dialogs, menus and the embed bar. The canvas is never
// zoomed: Canvas Zoom (the view transform) stays the only thing that sizes the drawing, and
// changing the Interface Scale never touches the document, the view, exports or simulation.
//
// effective = base × user choice:
//  - base comes from the CSS viewport width, which already includes the operating system's
//    display scaling and the browser zoom (so nothing is scaled twice): the interface is ~15 %
//    larger than the V2.0.0 design on wide desktop viewports and unchanged on small laptops;
//  - the user choice (80 … 200 %) is a local preference (localStorage), never project data.
//
// Inside a zoomed region lengths are in "interface units" (CSS px before zoom). Pointer
// coordinates (clientX, getBoundingClientRect) are visual px: convert pointer deltas with
// `toUnits` / `zoomOf`. Viewport units (vh) are not adjusted by zoom: write
// calc(<n>vh / var(--ui)) inside zoomed regions.
import { create } from 'zustand';
import { storageKey } from '../persistence/storageKeys';

export const UI_SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
export const UI_SCALE_LABELS: Record<number, string> = { 0.8: 'Compact', 1: 'Default', 1.25: 'Large', 2: 'Presentation' };
const KEY = storageKey('ui-scale');

/** Automatic base factor for a CSS viewport width (px). */
export function baseScale(viewportWidth: number): number {
  if (viewportWidth >= 1800) return 1.15;
  if (viewportWidth >= 1440) return 1.075;
  return 1;
}

function readUser(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return (UI_SCALES as readonly number[]).includes(v) ? v : 1;
  } catch {
    return 1;
  }
}

interface UiScaleState {
  /** The user's Interface Scale (1 = Default). */
  user: number;
  /** base × user, the value of --ui. */
  effective: number;
  setUser: (s: number) => void;
}

const vw = () => (typeof window === 'undefined' ? 1600 : window.innerWidth);

export const useUiScale = create<UiScaleState>((set) => ({
  user: 1,
  effective: 1,
  setUser: (s) => {
    const user = (UI_SCALES as readonly number[]).includes(s) ? s : 1;
    try {
      if (user === 1) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, String(user));
    } catch {
      /* storage unavailable: the choice lasts for this session */
    }
    set({ user });
    apply();
  },
}));

/** Publish the effective scale as --ui (and data-ui-scale for tests). */
function apply() {
  const { user } = useUiScale.getState();
  const effective = Math.round(baseScale(vw()) * user * 1000) / 1000;
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--ui', String(effective));
    document.documentElement.dataset.uiScale = String(user);
  }
  if (useUiScale.getState().effective !== effective) useUiScale.setState({ effective });
}

/** Start-up: restore the saved choice and follow viewport changes. `stored` false = embeds (no storage). */
export function initUiScale(stored = true) {
  useUiScale.setState({ user: stored ? readUser() : 1 });
  apply();
  if (typeof window !== 'undefined') window.addEventListener('resize', apply);
}

/** The effective zoom of a rendered element: visual px per interface unit. */
export function zoomOf(el: Element | null | undefined): number {
  if (!el || !(el instanceof HTMLElement) || !el.offsetWidth) return useUiScale.getState().effective || 1;
  const z = el.getBoundingClientRect().width / el.offsetWidth;
  return Number.isFinite(z) && z > 0 ? z : 1;
}

/** Pointer distance (visual px) → interface units, for the current effective scale. */
export const toUnits = (px: number) => px / (useUiScale.getState().effective || 1);

/** Viewport width in interface units. */
export const viewportUnits = () => vw() / (useUiScale.getState().effective || 1);
