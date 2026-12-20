// Embed (V2): the application inside an <iframe> on another page, opened by a query parameter on
// the ordinary app URL, with the project in the fragment like a shared link:
//
//   <app>?embed=1&mode=viewer&show=schematic,breadboard,explanation,sim#share=s1.…
//
// Modes:
//  - viewer:      look, pan, zoom, run the simulation and read the results; nothing can change;
//  - interactive: viewer + operate the circuit while simulating (switches, buttons,
//                 potentiometers, instrument controls); nothing else can change;
//  - editor:      full editing tools; nothing is saved (Open in EEDraw keeps a copy).
// An embed never reads or writes browser storage (no session restore, no autosave), and Reset
// returns to the embedded snapshot. The iframe permissions belong to the embed route only: the
// hosting server keeps its frame protections for every other page (docs/v2/SHARE_EMBED.md).
import { create } from 'zustand';
import type { SchematicDoc } from '../types';
import { appUrl } from './shareLink';
import { PRODUCT_NAME } from '../brand';
import { playbackLocked } from '../sim/playback/lock';

export type EmbedMode = 'viewer' | 'interactive' | 'editor';
export const EMBED_MODES: EmbedMode[] = ['viewer', 'interactive', 'editor'];

export const EMBED_SHOW = ['schematic', 'breadboard', 'explanation', 'sim', 'instruments', 'waves', 'playback', 'results', 'open'] as const;
export type EmbedShow = (typeof EMBED_SHOW)[number];
export const SHOW_LABELS: Record<EmbedShow, string> = {
  schematic: 'Schematic',
  breadboard: 'Breadboard',
  explanation: 'Explanation',
  sim: 'Simulation controls',
  instruments: 'Instrument controls',
  waves: 'Waveforms',
  playback: 'Simulation playback',
  results: 'Measurement results',
  open: `Open in ${PRODUCT_NAME}`,
};

export interface EmbedConfig {
  mode: EmbedMode;
  show: Set<EmbedShow>;
}

export const DEFAULT_EMBED: EmbedConfig = { mode: 'interactive', show: new Set(EMBED_SHOW) };

/** The embed settings in a query string, or null when this is not an embed. */
export function parseEmbed(search: string): EmbedConfig | null {
  const q = new URLSearchParams(search);
  if (q.get('embed') !== '1') return null;
  const m = q.get('mode');
  const mode: EmbedMode = m === 'viewer' || m === 'interactive' || m === 'editor' ? m : 'viewer';
  const raw = q.get('show');
  const show = raw === null ? new Set(EMBED_SHOW) : new Set(raw.split(',').filter((s): s is EmbedShow => (EMBED_SHOW as readonly string[]).includes(s)));
  return { mode, show };
}

export function embedQuery(cfg: EmbedConfig): string {
  const show = EMBED_SHOW.filter((s) => cfg.show.has(s));
  return `?embed=1&mode=${cfg.mode}&show=${show.join(',')}`;
}

export const embedUrl = (payload: string, cfg: EmbedConfig, base = appUrl()) => `${base}${embedQuery(cfg)}#share=${payload}`;

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The HTML to paste into a page. Responsive: full width, height kept as given. */
export function iframeHtml(url: string, o: { width: number; height: number; responsive: boolean; title: string }): string {
  const size = o.responsive ? `width="100%" height="${o.height}" style="max-width:${o.width}px;border:1px solid #e2e8f0;border-radius:8px"` : `width="${o.width}" height="${o.height}" style="border:1px solid #e2e8f0;border-radius:8px"`;
  return `<iframe src="${attr(url)}" title="${attr(o.title || 'Circuit')}" ${size} loading="lazy" allow="fullscreen; clipboard-write" referrerpolicy="no-referrer"></iframe>`;
}

// ───────────── runtime state (this page is an embed) ─────────────

interface EmbedState {
  cfg: EmbedConfig | null;
  title: string;
  /** The link payload (Open in EEDraw). */
  payload: string | null;
  /** The snapshot as embedded, for Reset. */
  snapshot: SchematicDoc | null;
  error: string | null;
}

export const useEmbed = create<EmbedState>(() => ({ cfg: null, title: '', payload: null, snapshot: null, error: null }));

export const embedConfig = () => useEmbed.getState().cfg;
/** The drawing cannot be edited (embed viewer / interactive, or Simulation Playback active). */
export const readOnly = () => {
  const c = embedConfig();
  return (!!c && c.mode !== 'editor') || playbackLocked();
};
/** Circuit controls (switches, buttons, instruments) can be operated (never during playback). */
export const controlsEnabled = () => {
  const c = embedConfig();
  return (!c || c.mode !== 'viewer') && !playbackLocked();
};
export const shows = (s: EmbedShow) => {
  const c = embedConfig();
  return !c || c.show.has(s);
};

/**
 * Commit guard of a read-only embed: viewer accepts nothing; interactive accepts only changes of
 * component settings (`config`: switch positions, wiper, instrument settings), the same edits the
 * simulation makes when a control is operated. Everything else is refused.
 */
export function embedAllows(next: SchematicDoc, prev: SchematicDoc): boolean {
  const c = embedConfig();
  if (!c || c.mode === 'editor') return true;
  if (c.mode === 'viewer') return false;
  if (next.components.length !== prev.components.length) return false;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (let i = 0; i < next.components.length; i++) {
    const { config: _a, ...a } = next.components[i];
    const { config: _b, ...b } = prev.components[i];
    if (!same(a, b)) return false;
  }
  const { components: _n, ...restN } = next;
  const { components: _p, ...restP } = prev;
  return same(restN, restP);
}
