// V2.0.1 Interface Scale and workspace layout: browser preferences only, independent of the
// drawing (Canvas Zoom, document, exports).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { baseScale, initUiScale, toUnits, UI_SCALES, useUiScale, viewportUnits } from './scale';
import { clampPanel, initWorkspace, PANEL_LIMITS, readWorkspace, useWorkspace } from './workspace';
import { useEditor } from '../store/editorStore';
import { serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';

const setWidth = (w: number, h = 900) => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
};

beforeEach(() => {
  localStorage.clear();
  setWidth(1600);
});
afterEach(() => {
  localStorage.clear();
  useUiScale.setState({ user: 1, effective: 1 });
});

describe('Interface Scale', () => {
  it('offers exactly the required choices', () => {
    expect([...UI_SCALES]).toEqual([0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]);
  });

  it('base factor follows the CSS viewport width (OS scaling and browser zoom are already in it)', () => {
    expect(baseScale(1280)).toBe(1);
    expect(baseScale(1366)).toBe(1);
    expect(baseScale(1439)).toBe(1);
    expect(baseScale(1440)).toBe(1.075);
    expect(baseScale(1536)).toBe(1.075); // 1920 × 1080 at 125 %
    expect(baseScale(1920)).toBe(1.15);
    expect(baseScale(2048)).toBe(1.15); // 2560 × 1440 at 125 %
    expect(baseScale(3840)).toBe(1.15); // no further growth: no duplicate scaling on 4K
  });

  it('effective = base × choice, published as --ui; the choice persists, Default removes the key', () => {
    setWidth(2048);
    initUiScale();
    expect(useUiScale.getState().effective).toBe(1.15);
    expect(document.documentElement.style.getPropertyValue('--ui')).toBe('1.15');
    useUiScale.getState().setUser(1.25);
    expect(useUiScale.getState().effective).toBeCloseTo(1.4375, 3);
    expect(localStorage.getItem('schematic-lite:ui-scale')).toBe('1.25');
    // Reload: restored.
    useUiScale.setState({ user: 1, effective: 1 });
    initUiScale();
    expect(useUiScale.getState().user).toBe(1.25);
    useUiScale.getState().setUser(1);
    expect(localStorage.getItem('schematic-lite:ui-scale')).toBeNull();
  });

  it('ignores invalid stored values and never reads storage in embeds', () => {
    localStorage.setItem('schematic-lite:ui-scale', '7');
    initUiScale();
    expect(useUiScale.getState().user).toBe(1);
    localStorage.setItem('schematic-lite:ui-scale', '1.5');
    initUiScale(false);
    expect(useUiScale.getState().user).toBe(1);
  });

  it('follows window resizes', () => {
    setWidth(1300);
    initUiScale();
    expect(useUiScale.getState().effective).toBe(1);
    setWidth(1920);
    window.dispatchEvent(new Event('resize'));
    expect(useUiScale.getState().effective).toBe(1.15);
  });

  it('converts pointer px to interface units', () => {
    setWidth(2048);
    initUiScale();
    useUiScale.getState().setUser(2);
    expect(toUnits(230)).toBeCloseTo(100, 6);
    expect(viewportUnits()).toBeCloseTo(2048 / 2.3, 6);
  });

  it('never touches the drawing: view, document, history and saved file are unchanged', () => {
    const before = useEditor.getState();
    const view = { ...before.view };
    const strip = (f: string) => f.replace(/"savedAt": "[^"]*"/, '');
    const file = strip(serializeProject(before.doc, DEFAULT_SETTINGS, null));
    const doc = before.doc;
    const past = before.past.length;
    for (const s of UI_SCALES) useUiScale.getState().setUser(s);
    const after = useEditor.getState();
    expect(after.view).toEqual(view);
    expect(after.past.length).toBe(past);
    expect(after.doc).toBe(doc);
    expect(strip(serializeProject(after.doc, DEFAULT_SETTINGS, null))).toBe(file);
    expect(file).not.toContain('ui-scale');
  });
});

describe('Workspace layout', () => {
  beforeEach(() => {
    useUiScale.setState({ user: 1, effective: 1 });
    initWorkspace();
  });

  it('defaults to the documented sizes', () => {
    expect(useWorkspace.getState().sizes).toEqual({ library: 300, explanation: 360, sim: 340, waves: 420 });
  });

  it('clamps to the limits and to the room the window leaves', () => {
    expect(clampPanel('library', 50)).toBe(PANEL_LIMITS.library.min);
    expect(clampPanel('library', 5000)).toBe(PANEL_LIMITS.library.max);
    setWidth(1300, 800);
    expect(clampPanel('library', 520)).toBe(520); // room: half the window = 650
    expect(clampPanel('explanation', 680)).toBe(468); // 36 % of the window
    expect(clampPanel('waves', 900)).toBe(640); // 80 % of the height
    // Crowded (a large Interface Scale on a small window): proportional caps, canvas keeps room.
    setWidth(900, 700);
    expect(clampPanel('library', 520)).toBe(252); // 28 %
    expect(clampPanel('library', 300)).toBe(252);
    expect(clampPanel('explanation', 360)).toBe(270); // 30 %
    useUiScale.setState({ effective: 2.3 }); // 2048 px at 200 % → 900 units: same caps in units
    setWidth(2070, 1152);
    expect(clampPanel('library', 300)).toBe(252);
    setWidth(300, 1152);
    expect(clampPanel('library', 300)).toBe(160); // never below the floor
    useUiScale.setState({ effective: 1 });
  });

  it('persists sizes (the library keeps its v0.9.7 key) and restores them', () => {
    useWorkspace.getState().setSize('library', 410);
    useWorkspace.getState().setSize('waves', 500);
    useWorkspace.getState().setSize('explanation', 420);
    expect(localStorage.getItem('schematic-lite:sidebar-width')).toBe('410');
    expect(JSON.parse(localStorage.getItem('schematic-lite:workspace')!)).toEqual({ explanation: 420, waves: 500 });
    expect(readWorkspace()).toEqual({ library: 410, explanation: 420, sim: 340, waves: 500 });
  });

  it('does not save while dragging (persist false) and in embeds', () => {
    useWorkspace.getState().setSize('sim', 400, false);
    expect(localStorage.getItem('schematic-lite:workspace')).toBeNull();
    initWorkspace(false);
    useWorkspace.getState().setSize('sim', 420);
    expect(localStorage.getItem('schematic-lite:workspace')).toBeNull();
  });

  it('resets one panel and the whole layout', () => {
    useWorkspace.getState().setSize('sim', 450);
    useWorkspace.getState().setSize('library', 400);
    useWorkspace.getState().resetPanel('sim');
    expect(useWorkspace.getState().sizes.sim).toBe(340);
    useWorkspace.getState().resetAll();
    expect(useWorkspace.getState().sizes).toEqual({ library: 300, explanation: 360, sim: 340, waves: 420 });
    expect(localStorage.getItem('schematic-lite:sidebar-width')).toBeNull();
    expect(localStorage.getItem('schematic-lite:workspace')).toBeNull();
  });

  it('broken stored data falls back to defaults', () => {
    localStorage.setItem('schematic-lite:workspace', '{not json');
    localStorage.setItem('schematic-lite:sidebar-width', 'abc');
    expect(readWorkspace()).toEqual({ library: 300, explanation: 360, sim: 340, waves: 420 });
  });
});
