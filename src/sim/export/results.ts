// Simulation Results Export (V2). Pure, DOM-free: builds the SVG that the Export dialog previews,
// saves as SVG and rasterises to PNG. It extends the V1 exporter instead of replacing it:
//  - every result option off (the default, "Clean Diagram") = `buildExportSvg` unchanged, so the
//    V1 clean export stays byte-identical;
//  - otherwise the circuit is drawn by the same renderer and export framing (whole drawing or the
//    selected region with its clip path), optionally with the simulated state of the parts
//    (`simBody`, LED glow, state badges), live instrument displays (`simLive`) and probe tags, and
//    result panels are placed below or beside it: waveforms (as the viewer shows them), the
//    measurement table and a simulation summary.
// Only actual results are used: values come from the run passed in, never from settings or the
// artwork. Results that failed, are still being computed or belong to an older version of the
// circuit are labelled as such on the export.

import type { ComponentInstance, Point, Probe, Rect, SchematicDoc, SymbolDef } from '../../types';
import { buildExportSvg, docInRegion, exportBounds, REGION_CLIP_ID, type ExportOptions, type ExportResult } from '../../export/exporters';
import { escapeXml, renderReferenceImage, renderScene, type SimLive } from '../../editor/renderer/scene';
import { componentBodyRect, componentOrientation, unionRect } from '../../editor/geometry/bounds';
import { instancePins } from '../../editor/geometry/leads';
import { localToWorld } from '../../editor/geometry/orientation';
import { componentConfig } from '../../editor/instruments';
import type { SimResult } from '../analyze';
import type { Compiled } from '../models/compile';
import type { Netlist } from '../netlist/types';
import { partName } from '../netlist/identity';
import { measure, type TranRun } from '../transient';
import { probeLabel, probeReading } from '../probes';
import { formatSi } from '../models/values';
import { instPanelText } from '../instrumentReadings';
import { DIV_X, DIV_Y, fmtT, tracePath, valueAt, type YScale } from '../ui/plot';
import { segmentGlowSvg, simBody, simLive } from '../ui/simArtwork';
import { placeTags } from '../ui/tagLayout';
import { scopeNoData } from '../ui/scopeScreen';
import { shownRows, waveRows, yScaleFor, type PlotView, type WaveRow } from '../ui/waveData';

// ───────────── Options ─────────────

export interface ResultsOptions {
  probes: boolean;
  instruments: boolean;
  states: boolean;
  waveforms: boolean;
  table: boolean;
  summary: boolean;
  /** Where the result panels go relative to the circuit. */
  layout: 'below' | 'beside';
}

export type ResultsFlag = Exclude<keyof ResultsOptions, 'layout'>;
export const RESULT_FLAGS: ResultsFlag[] = ['probes', 'instruments', 'states', 'waveforms', 'table', 'summary'];

export type PresetId = 'clean' | 'annotated' | 'waveform' | 'report';
const P = (on: ResultsFlag[]): Record<ResultsFlag, boolean> => Object.fromEntries(RESULT_FLAGS.map((f) => [f, on.includes(f)])) as Record<ResultsFlag, boolean>;
export const PRESETS: Record<PresetId, Record<ResultsFlag, boolean>> = {
  clean: P([]),
  annotated: P(['probes', 'instruments', 'states']),
  waveform: P(['waveforms', 'table']),
  report: P(RESULT_FLAGS),
};

/** The default: nothing from the simulation (the V1 clean export). */
export const CLEAN_RESULTS: ResultsOptions = { ...PRESETS.clean, layout: 'below' };

export const anyResults = (o: ResultsOptions) => RESULT_FLAGS.some((f) => o[f]);

/** The preset these options equal, or null (a custom combination). */
export function presetOf(o: ResultsOptions): PresetId | null {
  for (const id of Object.keys(PRESETS) as PresetId[]) if (RESULT_FLAGS.every((f) => PRESETS[id][f] === o[f])) return id;
  return null;
}

// ───────────── Input: the session's results ─────────────

/**
 * none: no simulation running (no results); running: a transient run is still being computed
 * (incomplete); outdated: the circuit changed after these results; failed: the analysis did not
 * converge or stopped early; ok: complete results for the circuit as drawn.
 */
export type ResultsStatus = 'none' | 'running' | 'outdated' | 'failed' | 'ok';

export interface ResultsInput {
  status: ResultsStatus;
  analysis: 'dc' | 'tran';
  /**
   * DC result, or the transient snapshot shown on the schematic (cursor A, else the end; with
   * `playT`, the Simulation Playback instant: a static snapshot of that time).
   */
  result: (SimResult & { nl: Netlist; compiled: Compiled; playT?: number }) | null;
  tran: TranRun | null;
  pressed: ReadonlySet<string>;
  off: ReadonlySet<string>;
  cursorA: number | null;
  cursorB: number | null;
  /** The viewer's window and scales; null = the whole run, automatic scales. */
  view: PlotView | null;
  /** Fraction of a transient run in progress (status 'running'). */
  progress?: number | null;
  /** Shown in the summary (the caller's clock; omitted in tests for deterministic output). */
  generatedAt?: string;
}

/** Where the circuit values come from (export labels): instantaneous values at one time point. */
function valuesWhen(ri: ResultsInput): string {
  const p = ri.result?.playT;
  if (p !== undefined) return `at playback time ${fmtT(p)} (instantaneous; LED brightness averaged over the visible playback window)`;
  return ri.cursorA !== null ? `at cursor A (${fmtT(ri.cursorA)})` : 'at the end of the run';
}

/** Status of the session's results for the current document. */
export function resultsStatus(s: { running: boolean; result: unknown; tran: TranRun | null; progress: number | null; analysis: 'dc' | 'tran'; docOf: SchematicDoc | null }, doc: SchematicDoc): ResultsStatus {
  if (!s.running || (!s.result && !s.tran)) return s.running && s.progress !== null ? 'running' : 'none';
  if (s.progress !== null) return 'running';
  if (s.docOf !== doc) return 'outdated';
  if (s.analysis === 'tran') return s.tran && s.tran.ok && (!s.tran.tran || s.tran.tran.ok) ? 'ok' : 'failed';
  const r = s.result as SimResult | null;
  return r && r.ok ? 'ok' : 'failed';
}

export function statusText(ri: Pick<ResultsInput, 'status' | 'tran' | 'progress' | 'result'>): string {
  switch (ri.status) {
    case 'none':
      return 'No simulation results: start the simulation to include them.';
    case 'running':
      return `INCOMPLETE: the simulation was still running${ri.progress != null ? ` (${Math.round(ri.progress * 100)} %)` : ''}; these are not final results.`;
    case 'outdated':
      return 'OUTDATED: the circuit changed after these results were computed.';
    case 'failed': {
      const tr = ri.tran?.tran;
      if (tr && !tr.ok) return `FAILED: the transient analysis stopped at ${fmtT(tr.failedAt ?? 0)}${tr.error ? ` (${tr.error})` : ''}; results are shown only up to there.`;
      const err = (ri.tran?.diagnostics ?? ri.result?.diagnostics ?? []).find((d) => d.severity === 'error');
      return `FAILED: the simulation did not produce valid results${err ? ` (${err.message})` : ''}.`;
    }
    default:
      return '';
  }
}

// ───────────── Shared marks (same geometry as the editor overlay at 100 %) ─────────────

export const LED_GLOW: Record<string, string> = {
  Red: '#ff2a2a',
  Orange: '#ff8a00',
  Yellow: '#ffe14d',
  Green: '#2bff6a',
  Blue: '#3d7bff',
  White: '#ffffff',
  Purple: '#b04dff',
};

const r2 = (v: number) => Math.round(v * 100) / 100;
const esc = escapeXml;
const SANS = 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
/** Approximate advance widths (layout only; the text itself is always real text). */
const sansW = (s: string, fs: number) => s.length * fs * 0.56;

function pinPoint(c: ComponentInstance, sym: SymbolDef, pin: string): Point | null {
  const p = instancePins(c, sym).find((x) => x.id === pin);
  return p ? localToWorld(p, componentOrientation(c)) : null;
}

interface Mark {
  svg: string;
  box: Rect;
}

/** LED glow and switch / button / potentiometer state badges (the overlay's, at 100 %). */
function stateMarks(doc: SchematicDoc, getSym: ExportOptions['getSym'], res: SimResult & { compiled: Compiled }): Mark[] {
  const out: Mark[] = [];
  for (const c of doc.components) {
    const r = res.parts.get(c.id);
    if (!r) continue;
    const sym = getSym(c.symbolId);
    const body = componentBodyRect(c, sym);
    const cx = body.x + body.w / 2;
    const cy = body.y + body.h / 2;
    if (r.brightness !== undefined && r.brightness > 0.002) {
      const colour = LED_GLOW[res.compiled.parts.get(c.id)?.led?.colour ?? 'Red'] ?? LED_GLOW.Red;
      const rad = Math.max(body.w, body.h) * (0.45 + 0.35 * r.brightness);
      const id = `eim-glow-${c.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      out.push({
        svg:
          `<g data-sim="led-glow" data-brightness="${r.brightness.toFixed(3)}"><defs><radialGradient id="${id}">` +
          `<stop offset="0" stop-color="${colour}" stop-opacity="${r2(0.15 + 0.7 * r.brightness)}"/>` +
          `<stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient></defs>` +
          `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(rad)}" fill="url(#${id})"/></g>`,
        box: { x: cx - rad, y: cy - rad, w: rad * 2, h: rad * 2 },
      });
    }
    const seg = segmentGlowSvg(c, sym, r.segments);
    if (seg) out.push({ svg: seg, box: body });
    if (r.state2 && r.model !== 'capacitor' && r.model !== 'inductor') {
      const on = r.state2 === 'closed' || r.state2 === 'pressed';
      const text = r.model === 'potentiometer' ? r.state2.replace('wiper ', '') : r.model === 'spdt' ? r.state2.replace('common ', '') : r.state2;
      const w = text.length * 6 + 8;
      const top = r.model === 'timer' ? cy - 7 : body.y + body.h + 3;
      out.push({
        svg:
          `<g data-sim="state" data-state="${esc(r.state2)}"><rect x="${r2(cx - w / 2)}" y="${r2(top)}" width="${r2(w)}" height="14" rx="7" fill="${on ? '#16a34a' : '#e2e8f0'}"/>` +
          `<text x="${r2(cx)}" y="${r2(top + 7)}" text-anchor="middle" dominant-baseline="central" font-size="10" font-family="${SANS}" fill="${on ? '#ffffff' : '#334155'}">${esc(text)}</text></g>`,
        box: { x: cx - w / 2, y: top, w, h: 14 },
      });
    }
  }
  return out;
}

/**
 * Probe markers and value tags (the overlay's, at 100 %, with each tag's saved offset; tags
 * without one are kept clear of each other as in the editor, `placeTags`).
 */
function probeMarks(doc: SchematicDoc, getSym: ExportOptions['getSym'], res: SimResult & { nl: Netlist }): Mark[] {
  const out: Mark[] = [];
  const byId = new Map(doc.components.map((c) => [c.id, c]));
  const items: { p: Probe; at: Point; text: string; reading: { text: string }; color: string }[] = [];
  for (const p of doc.probes ?? []) {
    const c = byId.get(p.component);
    if (!c) continue;
    const sym = getSym(c.symbolId);
    const color = p.color ?? '#2563eb';
    let at: Point | null;
    if (p.kind === 'voltage') at = pinPoint(c, sym, p.pin ?? '');
    else {
      const b = componentBodyRect(c, sym);
      at = { x: b.x + b.w, y: b.y };
    }
    if (!at) continue;
    const reading = probeReading(p, res.nl, res);
    items.push({ p, at, text: `${probeLabel(p, doc, getSym)} = ${reading.text}`, reading, color });
  }
  const offs = placeTags(items.map((t) => ({ at: t.at, text: t.text, off: t.p.tagOffset })), 1);
  items.forEach(({ p, at, text, reading, color }, i) => {
    const w = text.length * 6.3 + 10;
    const h = 16;
    const x = at.x + 6 + (offs[i]?.x ?? 0);
    const y = at.y - h - 6 + (offs[i]?.y ?? 0);
    const lx = Math.max(x, Math.min(at.x, x + w));
    const ly = Math.max(y, Math.min(at.y, y + h));
    const marker =
      p.kind === 'voltage'
        ? `<circle cx="${r2(at.x)}" cy="${r2(at.y)}" r="4" fill="${color}" stroke="#ffffff" stroke-width="1.2"/>`
        : `<path d="M${r2(at.x - 4)} ${r2(at.y + 4)}L${r2(at.x + 4)} ${r2(at.y - 4)}" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/>`;
    out.push({
      svg:
        `<g data-sim="probe" data-probe="${esc(p.id)}" data-value="${esc(reading.text)}">${marker}` +
        `<line x1="${r2(at.x)}" y1="${r2(at.y)}" x2="${r2(lx)}" y2="${r2(ly)}" stroke="${color}" stroke-width="1.2"/>` +
        `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${h}" rx="3" fill="#ffffff" fill-opacity="0.94" stroke="${color}" stroke-width="1.2"/>` +
        `<text x="${r2(x + 5)}" y="${r2(y + h / 2)}" dominant-baseline="central" font-size="11" font-family="${MONO}" fill="#0f172a">${esc(text)}</text></g>`,
      box: unionRect({ x, y, w, h }, { x: at.x - 4, y: at.y - 4, w: 8, h: 8 })!,
    });
  });
  return out;
}

/**
 * Instruments when their readings are not exported: no simulated values, and never Zoolark's
 * illustrative waveform presented next to simulation results (its screen says why it is empty).
 */
function withheldLive(c: ComponentInstance, sym: SymbolDef): SimLive | null {
  const type = sym.instrument?.type;
  if (type === 'vego') return { config: { showReading: false } };
  if (type === 'zoolark' && sym.instrument && componentConfig(c).instrumentMode === 'oscilloscope') return { extra: scopeNoData(sym.instrument.display, 'readings not exported', c.mirror) };
  return null;
}

// ───────────── Panels ─────────────

interface Panel {
  svg: string;
  h: number;
}

const PANEL_W = 820;
const GAP = 24;

function banner(text: string, x: number, y: number, w: number, tone: 'red' | 'amber', kind: 'status' | 'note' = 'status'): Panel {
  const [bg, edge, ink] = tone === 'red' ? ['#fef2f2', '#fca5a5', '#991b1b'] : ['#fffbeb', '#fcd34d', '#92400e'];
  const lines = wrap(text, w - 20, 12);
  const h = 12 + lines.length * 16;
  return {
    svg:
      `<g data-sim="${kind}"><rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${h}" rx="4" fill="${bg}" stroke="${edge}"/>` +
      lines.map((l, i) => `<text x="${r2(x + 10)}" y="${r2(y + 18 + i * 16)}" font-size="12" font-weight="600" font-family="${SANS}" fill="${ink}">${esc(l)}</text>`).join('') +
      `</g>`,
    h,
  };
}

/** Greedy word wrap with the approximate sans width. */
function wrap(text: string, width: number, fs: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && sansW(next, fs) > width) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export interface WavePlotInput {
  rows: WaveRow[];
  t: Float64Array;
  t0: number;
  t1: number;
  yV: YScale | null;
  yA: YScale | null;
  cursorA: number | null;
  cursorB: number | null;
  /** Simulation Playback instant of the snapshot (marked in the plot), if any. */
  playT?: number;
}

/** Plot input from a run and the viewer's view (whole run and automatic scales without one). */
export function wavePlotInput(doc: SchematicDoc, getSym: ExportOptions['getSym'], ri: ResultsInput): WavePlotInput | null {
  const run = ri.tran;
  const tr = run?.tran;
  if (!run || !tr || !tr.points) return null;
  const rows = waveRows(doc, getSym, run, ri.result, ri.view?.scopeHidden ?? []);
  const shown = shownRows(rows);
  const stop = run.settings.stop;
  const t0 = ri.view ? ri.view.t0 : 0;
  const t1 = ri.view ? ri.view.t1 : stop > 0 ? stop : tr.t[tr.points - 1];
  return {
    rows,
    t: tr.t,
    t0,
    t1,
    yV: yScaleFor(shown, 'V', ri.view?.vdiv ?? null),
    yA: yScaleFor(shown, 'A', ri.view?.adiv ?? null),
    cursorA: ri.cursorA,
    cursorB: ri.cursorB,
    playT: ri.result?.playT,
  };
}

let clipSeq = 0;

/**
 * The waveform plot as the viewer draws it: 10 × 8 divisions, time axis, voltage axis on the left
 * and current axis on the right (with units), traces in the probe colours, cursors A (solid) and
 * B (dashed), a scale line and a legend. Hidden traces are left out, as in the viewer.
 */
export function wavePlotSvg(w: WavePlotInput, x: number, y: number, width: number, plotH = 230, clipId?: string): Panel {
  const { t, t0, t1, yV, yA } = w;
  const shown = shownRows(w.rows);
  const ml = 64;
  const mr = yA ? 64 : 16;
  const top = y + 24;
  const pw = Math.max(10, width - ml - mr);
  const ph = plotH;
  const span = t1 - t0;
  const xOf = (time: number) => x + ml + ((time - t0) / span) * pw;
  const yOf = (s: YScale) => (v: number) => top + ph / 2 - ((v - s.center) / s.div) * (ph / DIV_Y);
  const id = clipId ?? `eim-wave-clip-${++clipSeq}`;
  const parts: string[] = [];
  const tdiv = span / DIV_X;
  // As the viewer's scale bar writes them ("2 V", not "2.00 V").
  const per = (v: number, u: string) => formatSi(v, u, 3).replace(/\.0+ /, ' ');
  const scale = [`Time/div ${fmtT(tdiv, 3)}`, yV ? `V/div ${per(yV.div, 'V')}` : '', yA ? `A/div ${per(yA.div, 'A')}` : ''].filter(Boolean).join('  ·  ');
  parts.push(`<text x="${r2(x)}" y="${r2(y + 13)}" font-size="13" font-weight="700" font-family="${SANS}" fill="#0f172a">Waveforms</text>`);
  parts.push(`<text x="${r2(x + width)}" y="${r2(y + 13)}" text-anchor="end" font-size="11" font-family="${SANS}" fill="#475569" data-sim="scale">${esc(scale)}</text>`);
  parts.push(`<defs><clipPath id="${id}"><rect x="${r2(x + ml)}" y="${r2(top)}" width="${r2(pw)}" height="${r2(ph)}"/></clipPath></defs>`);
  parts.push(`<rect x="${r2(x + ml)}" y="${r2(top)}" width="${r2(pw)}" height="${r2(ph)}" fill="#fcfdff" stroke="#cbd5e1"/>`);
  const label = (tx: number, ty: number, anchor: string, text: string) => `<text x="${r2(tx)}" y="${r2(ty)}" text-anchor="${anchor}" font-size="10" font-family="${SANS}" fill="#64748b">${esc(text)}</text>`;
  for (let i = 0; i <= DIV_X; i++) {
    const gx = x + ml + (i * pw) / DIV_X;
    parts.push(`<line x1="${r2(gx)}" x2="${r2(gx)}" y1="${r2(top)}" y2="${r2(top + ph)}" stroke="${i === DIV_X / 2 ? '#cbd5e1' : '#eef2f7'}"/>`);
    if (i % 2 === 0) parts.push(label(gx, top + ph + 14, i === 0 ? 'start' : i === DIV_X ? 'end' : 'middle', fmtT(t0 + (i * span) / DIV_X, 3)));
  }
  for (let j = 0; j <= DIV_Y; j++) {
    const gy = top + (j * ph) / DIV_Y;
    parts.push(`<line x1="${r2(x + ml)}" x2="${r2(x + ml + pw)}" y1="${r2(gy)}" y2="${r2(gy)}" stroke="${j === DIV_Y / 2 ? '#cbd5e1' : '#eef2f7'}"/>`);
    if (j % 2 === 0) {
      if (yV) parts.push(label(x + ml - 4, gy + 3, 'end', formatSi(yV.center + (DIV_Y / 2 - j) * yV.div, 'V', 3)));
      if (yA) parts.push(label(x + ml + pw + 4, gy + 3, 'start', formatSi(yA.center + (DIV_Y / 2 - j) * yA.div, 'A', 3)));
    }
  }
  // Axis titles.
  parts.push(`<text x="${r2(x + ml + pw / 2)}" y="${r2(top + ph + 30)}" text-anchor="middle" font-size="10.5" font-family="${SANS}" fill="#334155">Time (s)</text>`);
  if (yV) parts.push(`<text transform="translate(${r2(x + 10)} ${r2(top + ph / 2)}) rotate(-90)" text-anchor="middle" font-size="10.5" font-family="${SANS}" fill="#334155">Voltage (V)</text>`);
  if (yA) parts.push(`<text transform="translate(${r2(x + width - 6)} ${r2(top + ph / 2)}) rotate(90)" text-anchor="middle" font-size="10.5" font-family="${SANS}" fill="#334155">Current (A)</text>`);
  // Traces.
  const traces: string[] = [];
  for (const r of shown) {
    const s = r.trace!.unit === 'V' ? yV : yA;
    if (!s) continue;
    const yPx = yOf(s);
    const d = tracePath(t, r.trace!.y, t0, t1, pw, yPx);
    if (d) traces.push(`<path d="${d}" transform="translate(${r2(x + ml)} 0)" fill="none" stroke="${r.color}" stroke-width="1.6" stroke-linejoin="round" data-sim="trace" data-probe="${esc(r.p.id)}"/>`);
  }
  parts.push(`<g clip-path="url(#${id})">${traces.join('')}</g>`);
  // Cursors.
  for (const [c, name] of [[w.cursorA, 'A'], [w.cursorB, 'B']] as const) {
    if (c === null || c < t0 || c > t1) continue;
    const cx = xOf(c);
    parts.push(
      `<g data-sim="cursor" data-cursor="${name}" data-t="${c}"><line x1="${r2(cx)}" x2="${r2(cx)}" y1="${r2(top)}" y2="${r2(top + ph)}" stroke="#0f172a"${name === 'B' ? ' stroke-dasharray="4 3"' : ''}/>` +
        `<rect x="${r2(cx - 7)}" y="${r2(top)}" width="14" height="13" rx="2" fill="#0f172a"/>` +
        `<text x="${r2(cx)}" y="${r2(top + 10)}" text-anchor="middle" font-size="10" font-weight="600" font-family="${SANS}" fill="#ffffff">${name}</text></g>`,
    );
  }
  if (w.playT !== undefined && w.playT >= t0 && w.playT <= t1) {
    const px = xOf(w.playT);
    parts.push(`<g data-sim="playhead" data-t="${w.playT}"><line x1="${r2(px)}" x2="${r2(px)}" y1="${r2(top)}" y2="${r2(top + ph)}" stroke="#d97706" stroke-width="1.5"/><path d="M${r2(px - 5)} ${r2(top)}h10l-5 6z" fill="#d97706"/></g>`);
  }
  // Legend (traces drawn, in order).
  let lx = x + ml;
  let ly = top + ph + 48;
  for (const r of shown) {
    const text = `${r.name} (${r.trace!.unit})`;
    const iw = 22 + sansW(text, 11) + 18;
    if (lx + iw > x + width && lx > x + ml) {
      lx = x + ml;
      ly += 18;
    }
    parts.push(
      `<g data-sim="legend" data-probe="${esc(r.p.id)}"><line x1="${r2(lx)}" x2="${r2(lx + 16)}" y1="${r2(ly - 4)}" y2="${r2(ly - 4)}" stroke="${r.color}" stroke-width="3" stroke-linecap="round"/>` +
        `<text x="${r2(lx + 22)}" y="${r2(ly)}" font-size="11" font-family="${SANS}" fill="#0f172a">${esc(text)}</text></g>`,
    );
    lx += iw;
  }
  if (!shown.length) parts.push(`<text x="${r2(x + ml + pw / 2)}" y="${r2(top + ph / 2)}" text-anchor="middle" font-size="12" font-family="${SANS}" fill="#64748b">No traces: add probes (Probe tool) and show them in the viewer.</text>`);
  return { svg: `<g data-sim="waveforms">${parts.join('')}</g>`, h: ly + 8 - y };
}

/** A simple table: header row, then rows; numbers right-aligned in monospace. */
function table(title: string, note: string, head: string[], rows: { cells: string[]; color?: string }[], x: number, y: number, width: number, firstW: number): Panel {
  const parts: string[] = [];
  parts.push(`<text x="${r2(x)}" y="${r2(y + 13)}" font-size="13" font-weight="700" font-family="${SANS}" fill="#0f172a">${esc(title)}</text>`);
  let yy = y + 22;
  if (note) {
    for (const l of wrap(note, width, 11)) {
      parts.push(`<text x="${r2(x)}" y="${r2(yy + 11)}" font-size="11" font-family="${SANS}" fill="#475569">${esc(l)}</text>`);
      yy += 15;
    }
    yy += 3;
  }
  const n = head.length - 1;
  const cw = n ? (width - firstW) / n : 0;
  const colX = (i: number) => (i === 0 ? x + 4 : x + firstW + cw * i);
  const rowH = 18;
  parts.push(`<rect x="${r2(x)}" y="${r2(yy)}" width="${r2(width)}" height="${rowH}" fill="#f1f5f9"/>`);
  head.forEach((hd, i) => parts.push(`<text x="${r2(i === 0 ? colX(0) : colX(i) - 4)}" y="${r2(yy + 12.5)}" ${i === 0 ? '' : 'text-anchor="end" '}font-size="10.5" font-weight="600" font-family="${SANS}" fill="#475569">${esc(hd)}</text>`));
  yy += rowH;
  rows.forEach((r, k) => {
    if (k % 2 === 1) parts.push(`<rect x="${r2(x)}" y="${r2(yy)}" width="${r2(width)}" height="${rowH}" fill="#f8fafc"/>`);
    r.cells.forEach((cell, i) => {
      if (i === 0) {
        const sw = r.color ? 14 : 0;
        if (r.color) parts.push(`<line x1="${r2(x + 4)}" x2="${r2(x + 14)}" y1="${r2(yy + 9)}" y2="${r2(yy + 9)}" stroke="${r.color}" stroke-width="3" stroke-linecap="round"/>`);
        const maxChars = Math.max(4, Math.floor((firstW - sw - 8) / (11 * 0.56)));
        const text = cell.length > maxChars ? `${cell.slice(0, maxChars - 1)}…` : cell;
        parts.push(`<text x="${r2(x + 4 + sw)}" y="${r2(yy + 12.5)}" font-size="11" font-family="${SANS}" fill="#0f172a">${esc(text)}</text>`);
      } else parts.push(`<text x="${r2(colX(i) - 4)}" y="${r2(yy + 12.5)}" text-anchor="end" font-size="10.5" font-family="${MONO}" fill="#0f172a">${esc(cell)}</text>`);
    });
    yy += rowH;
  });
  parts.push(`<line x1="${r2(x)}" x2="${r2(x + width)}" y1="${r2(yy)}" y2="${r2(yy)}" stroke="#cbd5e1"/>`);
  return { svg: parts.join(''), h: yy - y };
}

const f = (v: number, unit: string) => (Number.isFinite(v) ? formatSi(v, unit, 4) : '—');

/** Measurement table: transient = the viewer's readouts; DC = each probe's value; plus instruments. */
function measurementPanel(doc: SchematicDoc, getSym: ExportOptions['getSym'], ri: ResultsInput, withInstruments: boolean, x: number, y: number, width: number): Panel {
  const res = ri.result;
  const parts: string[] = [];
  let h = 0;
  const push = (p: Panel) => {
    parts.push(p.svg);
    h += p.h + 14;
  };
  const tr = ri.tran?.tran;
  if (ri.analysis === 'tran' && ri.tran && tr && tr.points) {
    const w = wavePlotInput(doc, getSym, ri)!;
    const both = ri.cursorA !== null && ri.cursorB !== null;
    const win: [number, number] = both ? [Math.min(ri.cursorA!, ri.cursorB!), Math.max(ri.cursorA!, ri.cursorB!)] : [w.t0, w.t1];
    const dt = both ? ri.cursorB! - ri.cursorA! : NaN;
    const note =
      `Cursor A ${ri.cursorA !== null ? fmtT(ri.cursorA) : '—'} · B ${ri.cursorB !== null ? fmtT(ri.cursorB) : '—'} · Δt ${Number.isFinite(dt) ? fmtT(dt) : '—'} · 1/Δt ${Number.isFinite(dt) && dt !== 0 ? formatSi(1 / Math.abs(dt), 'Hz', 4) : '—'}` +
      ` · Measured over ${both ? 'A–B' : `${fmtT(win[0], 3)} – ${fmtT(win[1], 3)}`}`;
    const rows = w.rows.map((r) => {
      const u = r.trace?.unit ?? (r.p.kind === 'current' ? 'A' : 'V');
      if (!r.trace) return { cells: [`${r.name} (not simulated)`, '—', '—', '—', '—', '—', '—', '—', '—', '—'], color: r.color };
      const m = measure(w.t, r.trace.y, win[0], win[1]);
      const a = ri.cursorA !== null ? valueAt(w.t, r.trace.y, ri.cursorA) : NaN;
      const b = ri.cursorB !== null ? valueAt(w.t, r.trace.y, ri.cursorB) : NaN;
      return { cells: [`${r.name}${r.p.hidden ? ' (hidden)' : ''}`, f(a, u), f(b, u), f(b - a, u), f(m.pp, u), f(m.min, u), f(m.max, u), f(m.avg, u), f(m.rms, u), f(m.frequency, 'Hz')], color: r.color };
    });
    push(table('Measurements', note, ['Probe', 'at A', 'at B', 'B − A', 'Peak-peak', 'Min', 'Max', 'Average', 'RMS', 'Frequency'], rows.length ? rows : [{ cells: ['No probes', '', '', '', '', '', '', '', '', ''] }], x, y + h, width, 170));
  } else if (res) {
    const rows = (doc.probes ?? []).map((p) => ({ cells: [probeLabel(p, doc, getSym), probeReading(p, res.nl, res).text], color: p.color ?? '#2563eb' }));
    push(table('Measurements', 'DC operating point.', ['Probe', 'Value'], rows.length ? rows : [{ cells: ['No probes', ''] }], x, y + h, Math.min(width, 420), 260));
  }
  if (withInstruments && res) {
    const rows: { cells: string[] }[] = [];
    for (const c of doc.components) {
      const inst = res.parts.get(c.id)?.inst;
      if (!inst) continue;
      const sym = getSym(c.symbolId);
      const kind = inst.mego ? 'MEGO output' : inst.megoDual ? 'MEGO Dual + / − outputs' : inst.vego ? 'VEGO display' : 'Zoolark CH1 / CH2';
      rows.push({ cells: [partName(c, sym), kind, instPanelText(inst, ri.off.has(c.id)) || '—'] });
    }
    if (rows.length) {
      const when = ri.analysis === 'tran' ? ` ${valuesWhen(ri)}` : '';
      push(table('Instrument readings', `Idealized EIM instrument models${when}.`, ['Instrument', 'Shows', 'Reading'], rows, x, y + h, Math.min(width, 520), 150));
    }
  }
  return { svg: `<g data-sim="table">${parts.join('')}</g>`, h: Math.max(0, h - 14) };
}

function summaryPanel(ri: ResultsInput, x: number, y: number, width: number): Panel {
  const res = ri.result;
  const lines: [string, string][] = [];
  const st = { none: 'No results', running: 'Incomplete (still running)', outdated: 'Outdated', failed: 'Failed', ok: 'Complete' }[ri.status];
  lines.push(['Status', st]);
  const run = ri.tran;
  if (ri.analysis === 'tran' && run) {
    const s = run.settings;
    lines.push(['Analysis', 'Transient']);
    lines.push(['Duration', `${fmtT(s.stop)}${s.autoStop ? ' (automatic)' : ''}`]);
    lines.push(['Maximum step', `${fmtT(s.maxStep)}${s.autoStep ? ' (automatic)' : ''}`]);
    lines.push(['Initial state', s.start === 'zero' ? 'Discharged (0 V, 0 A)' : 'DC operating point']);
    if (run.tran) lines.push(['Time points', `${run.tran.points.toLocaleString('en')}${run.tran.ok ? '' : ` (stopped at ${fmtT(run.tran.failedAt ?? 0)})`}`]);
    lines.push(['Values on the circuit', valuesWhen(ri)]);
    if (ri.result?.playT !== undefined) lines.push(['Rating warnings', 'worst case over the whole run (not only this instant)']);
  } else lines.push(['Analysis', 'DC operating point']);
  if (res) {
    lines.push(['Simulated parts', String([...res.parts.values()].filter((p) => p.state === 'ok').length)]);
    lines.push(['Nets', String(res.nl.nets.length)]);
  }
  const diags = (ri.analysis === 'tran' ? run?.diagnostics : res?.diagnostics) ?? [];
  const errors = diags.filter((d) => d.severity === 'error');
  const warnings = diags.filter((d) => d.severity === 'warning');
  lines.push(['Diagnostics', `${errors.length} error${errors.length === 1 ? '' : 's'}, ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`]);
  if (ri.generatedAt) lines.push(['Exported', ri.generatedAt]);
  const parts: string[] = [];
  parts.push(`<text x="${r2(x)}" y="${r2(y + 13)}" font-size="13" font-weight="700" font-family="${SANS}" fill="#0f172a">Simulation summary</text>`);
  let yy = y + 32;
  const kw = 150;
  for (const [k, v] of lines) {
    parts.push(`<text x="${r2(x)}" y="${r2(yy)}" font-size="11" font-family="${SANS}" fill="#475569">${esc(k)}</text>`);
    parts.push(`<text x="${r2(x + kw)}" y="${r2(yy)}" font-size="11" font-family="${SANS}" fill="#0f172a"${k === 'Status' && ri.status !== 'ok' ? ' font-weight="700"' : ''}>${esc(v)}</text>`);
    yy += 16;
  }
  const shown = [...errors, ...warnings].slice(0, 12);
  for (const d of shown) {
    const ls = wrap(`${d.severity === 'error' ? 'Error' : 'Warning'}: ${d.message}`, width - 12, 11);
    ls.forEach((l, i) => {
      parts.push(`<text x="${r2(x + (i ? 12 : 0))}" y="${r2(yy)}" font-size="11" font-family="${SANS}" fill="${d.severity === 'error' ? '#b91c1c' : '#92400e'}">${esc(l)}</text>`);
      yy += 15;
    });
  }
  if (errors.length + warnings.length > shown.length) {
    parts.push(`<text x="${r2(x)}" y="${r2(yy)}" font-size="11" font-family="${SANS}" fill="#475569">… and ${errors.length + warnings.length - shown.length} more.</text>`);
    yy += 15;
  }
  for (const l of wrap('Educational simulation with ideal component models; EIM instruments are idealized functional models (no internal circuitry or hardware non-idealities).', width, 10.5)) {
    parts.push(`<text x="${r2(x)}" y="${r2(yy + 4)}" font-size="10.5" font-style="italic" font-family="${SANS}" fill="#64748b">${esc(l)}</text>`);
    yy += 14;
  }
  return { svg: `<g data-sim="summary">${parts.join('')}</g>`, h: yy - y };
}

// ───────────── Composition ─────────────

/**
 * The export with simulation results. Every option off = `buildExportSvg(doc, o)` exactly (the V1
 * clean export). Never changes the document or the view: it only reads them.
 */
export function buildResultsSvg(doc: SchematicDoc, o: ExportOptions, ri: ResultsInput, ro: ResultsOptions): ExportResult | null {
  if (!anyResults(ro)) return buildExportSvg(doc, o);
  const res = ri.result;
  const hasRes = !!res && ri.status !== 'none';
  const region = o.region ?? null;
  const pad = Math.max(0, o.padding);
  const shown = region ? docInRegion(doc, region, o.getSym) : doc;

  // Circuit, with the simulated state only where asked for.
  const scene = renderScene(shown, {
    theme: o.theme,
    getSym: o.getSym,
    ...(ro.states && hasRes ? { simBody: (c: ComponentInstance, sym: SymbolDef) => simBody(c, sym, ri.pressed) } : {}),
    simLive: (c: ComponentInstance, sym: SymbolDef) => (ro.instruments && hasRes ? simLive(c, sym, res, ri.analysis === 'tran' ? ri.tran : null, ri.off, res?.playT) : withheldLive(c, sym)),
  });
  const marks: Mark[] = [];
  if (hasRes && ro.states) marks.push(...stateMarks(shown, o.getSym, res!));
  if (hasRes && ro.probes) marks.push(...probeMarks(doc, o.getSym, res!));
  const img = o.includeRefImage && o.refImage?.visible ? renderReferenceImage(o.refImage) : '';

  // Circuit frame: the region exactly, or the content (with the marks) cropped.
  let cb: Rect | null;
  if (region) {
    if (!(region.w > 0 && region.h > 0)) return null;
    cb = { ...region };
  } else {
    cb = exportBounds(doc, o);
    for (const m of marks) cb = unionRect(cb, m.box);
  }
  if (!cb) return null;
  const cx = region ? cb.x - pad : Math.floor(cb.x - pad);
  const cy = region ? cb.y - pad : Math.floor(cb.y - pad);
  const cw = region ? cb.w + pad * 2 : Math.ceil(cb.x + cb.w + pad) - cx;
  const ch = region ? cb.h + pad * 2 : Math.ceil(cb.y + cb.h + pad) - cy;
  const circuit = region
    ? `<defs><clipPath id="${REGION_CLIP_ID}" clipPathUnits="userSpaceOnUse"><rect x="${r2(region.x)}" y="${r2(region.y)}" width="${r2(region.w)}" height="${r2(region.h)}"/></clipPath></defs>` +
      `<g clip-path="url(#${REGION_CLIP_ID})">${img}${scene}<g data-sim="marks">${marks.map((m) => m.svg).join('')}</g></g>`
    : `${img}${scene}<g data-sim="marks">${marks.map((m) => m.svg).join('')}</g>`;

  // Result panels.
  const panelsWanted = ro.waveforms || ro.table || ro.summary;
  const beside = ro.layout === 'beside';
  const pw = beside ? PANEL_W : Math.max(cw - pad * 2, PANEL_W);
  const px = beside ? cx + cw + GAP : cx + pad;
  let py = beside ? cy + pad : cy + ch + (pad > 0 ? 0 : GAP);
  const y0 = py;
  const panels: string[] = [];
  const add = (p: Panel) => {
    panels.push(p.svg);
    py += p.h + GAP;
  };
  const status = statusText({ ...ri, status: hasRes ? ri.status : 'none' });
  if (status && (panelsWanted || ro.probes || ro.instruments || ro.states)) add(banner(status, px, py, pw, ri.status === 'failed' || !hasRes ? 'red' : 'amber'));
  if (hasRes && ro.waveforms) {
    if (ri.analysis === 'tran') {
      const w = wavePlotInput(doc, o.getSym, ri);
      if (w) add(wavePlotSvg(w, px, py, pw, 230, 'eim-export-wave-clip'));
      else add(banner('No waveforms: the transient analysis produced no time points.', px, py, pw, 'amber', 'note'));
    } else add(banner('Waveforms need a transient analysis (Simulation → Transient); this is a DC operating point.', px, py, pw, 'amber', 'note'));
  }
  if (hasRes && ro.table) add(measurementPanel(doc, o.getSym, ri, ro.instruments, px, py, pw));
  if (ro.summary) add(summaryPanel(hasRes ? ri : { ...ri, status: 'none' }, px, py, pw));
  const panelsH = panels.length ? py - GAP - y0 : 0;

  // Whole picture.
  const x = cx;
  const y = cy;
  const width = beside && panels.length ? cw + GAP + pw + pad : Math.max(cw, panels.length ? pw + pad * 2 : 0);
  const height = beside && panels.length ? Math.max(ch, panelsH + pad * 2) : panels.length ? y0 - cy + panelsH + Math.max(pad, 12) : ch;
  const bg = o.background === 'white' ? `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(width)}" height="${r2(height)}" fill="#ffffff"/>` : '';
  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${r2(width)}" height="${r2(height)}" viewBox="${r2(x)} ${r2(y)} ${r2(width)} ${r2(height)}">\n` +
    `<!-- Created with EIM Schematic Lite (simulation results${region ? ', selected region' : ''}) -->\n` +
    `${bg}<g data-sim="circuit">${circuit}</g>${panels.length ? `<g data-sim="panels">${panels.join('')}</g>` : ''}\n</svg>\n`;
  return { svg, width: r2(width), height: r2(height) };
}

/** Standalone waveform image (viewer's PNG / SVG export): the plot with its legend and status. */
export function buildWaveformSvg(doc: SchematicDoc, getSym: ExportOptions['getSym'], ri: ResultsInput, background: 'white' | 'transparent' = 'white', width = 900): ExportResult | null {
  const w = wavePlotInput(doc, getSym, ri);
  if (!w) return null;
  const pad = 16;
  let y = pad;
  const parts: string[] = [];
  const status = statusText(ri);
  if (status) {
    const b = banner(status, pad, y, width - pad * 2, ri.status === 'failed' ? 'red' : 'amber');
    parts.push(b.svg);
    y += b.h + 12;
  }
  const p = wavePlotSvg(w, pad, y, width - pad * 2, 300, 'eim-wave-clip');
  parts.push(p.svg);
  const height = Math.ceil(y + p.h + pad);
  const bg = background === 'white' ? `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>` : '';
  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n` +
    `<!-- Created with EIM Schematic Lite (waveforms) -->\n${bg}${parts.join('')}\n</svg>\n`;
  return { svg, width, height };
}
