// V2.1.9 regression: the status bar Grid dropdown. The status bar clips its content (one line,
// overflow hidden), so the panel was cut off and clicking "Grid 10" showed nothing. The panel
// is now a portal on <body> at the Interface Scale, placed above its button by placeGridPanel.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useEditor } from '../../store/editorStore';
import { GRID_PRESETS, GridSettings, placeGridPanel } from './GridSettings';
import { StatusBar } from './StatusBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('placeGridPanel', () => {
  const btn = { left: 140, top: 1049 };

  it('opens upward: the panel bottom sits a gap above the button, inside the window', () => {
    const p = placeGridPanel(btn, 256, 1920, 1080, 1);
    expect(p.left).toBe(140);
    expect(p.bottom).toBe(1080 - 1049 + 6); // bottom inset = window bottom → button top + gap
    expect(p.maxHeight).toBe(1049 - 6 - 8); // never above the window top (8 px margin)
  });

  it('returns interface units at any Interface Scale (insets of a zoomed element are zoomed)', () => {
    for (const z of [0.8, 1, 1.075, 1.5, 2, 2.3]) {
      const p = placeGridPanel(btn, 256 * z, 1920, 1080, z);
      // Back in visual px: same left edge, panel bottom = button top − gap × z.
      expect(p.left * z).toBeCloseTo(140);
      expect(1080 - p.bottom * z).toBeCloseTo(1049 - 6 * z);
      expect(p.maxHeight * z).toBeCloseTo(1049 - 6 * z - 8);
    }
  });

  it('keeps the panel inside the window horizontally', () => {
    expect(placeGridPanel({ left: 900, top: 500 }, 512, 1000, 540, 2).left * 2).toBe(1000 - 512 - 8);
    expect(placeGridPanel({ left: 2, top: 500 }, 256, 1000, 540, 1).left).toBe(8);
  });

  it('a short window limits the height (the panel scrolls) and never goes negative', () => {
    expect(placeGridPanel({ left: 10, top: 200 }, 256, 800, 232, 1).maxHeight).toBe(186);
    expect(placeGridPanel({ left: 10, top: 4 }, 256, 800, 36, 1).maxHeight).toBe(0);
  });
});

describe('Grid dropdown in the status bar', () => {
  let host: HTMLDivElement;
  let root: Root;
  const initial = useEditor.getState().settings;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    useEditor.getState().setSettings(initial);
  });

  const panel = () => document.querySelector<HTMLElement>('[data-testid=grid-settings]');
  const button = () => document.querySelector<HTMLButtonElement>('[data-testid=grid-settings-btn]')!;
  const click = (el: Element) => act(() => (el as HTMLElement).click());
  const pointerDown = (el: Element) => act(() => el.dispatchEvent(new Event('pointerdown', { bubbles: true })));

  it('opens outside the clipping status bar, at the Interface Scale, in fixed position', () => {
    act(() => root.render(createElement(StatusBar)));
    const footer = host.querySelector('footer')!;
    expect(footer.className).toContain('overflow-hidden'); // the cause: the bar clips its content
    expect(panel()).toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('false');
    click(button());
    const p = panel()!;
    expect(p).not.toBeNull();
    expect(footer.contains(p)).toBe(false);
    expect(p.parentElement).toBe(document.body);
    expect(p.classList.contains('ui-zoom')).toBe(true);
    expect(p.classList.contains('fixed')).toBe(true);
    expect(p.style.bottom).not.toBe('');
    expect(p.style.visibility).not.toBe('hidden');
    expect(button().getAttribute('aria-expanded')).toBe('true');
  });

  it('every option still works and the panel stays open while used', () => {
    act(() => root.render(createElement(GridSettings)));
    click(button());
    for (const g of GRID_PRESETS) {
      const chip = [...panel()!.querySelectorAll('button')].find((b) => b.textContent === String(g))!;
      click(chip);
      expect(useEditor.getState().settings.gridSize).toBe(g);
      expect(button().textContent).toContain(`Grid ${g}`);
      expect(panel()).not.toBeNull();
    }
    const snap = panel()!.querySelector<HTMLInputElement>('[data-testid=grid-snap]')!;
    const before = useEditor.getState().settings.snap;
    click(snap);
    expect(useEditor.getState().settings.snap).toBe(!before);
    click(panel()!.querySelector('[data-testid=grid-show]')!);
    expect(useEditor.getState().settings.gridVisible).toBe(!initial.gridVisible);
    expect(button().textContent).toContain('(hidden)');
    click([...panel()!.querySelectorAll('button')].find((b) => b.textContent === 'Lines')!);
    expect(useEditor.getState().settings.gridStyle).toBe('lines');
  });

  it('closes on an outside pointer, on Escape and on the button; not on a pointer inside', () => {
    act(() => root.render(createElement(GridSettings)));
    click(button());
    pointerDown(panel()!.querySelector('input')!);
    expect(panel()).not.toBeNull();
    pointerDown(document.body);
    expect(panel()).toBeNull();
    click(button());
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(panel()).toBeNull();
    click(button());
    click(button());
    expect(panel()).toBeNull();
  });
});
