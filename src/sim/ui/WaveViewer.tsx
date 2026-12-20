// Generic waveform viewer for transient simulation (V2 Milestone 3). Editor UI only: never in
// renderScene, exports or autosave. Waveforms, cursors and the zoom are session state; the
// analysis settings (duration, maximum step, initial state) and a probe's visibility are document
// data (undoable).
//
// Interaction: click = cursor A, Shift+click = cursor B, drag a cursor to move it, wheel = zoom
// time about the pointer, drag = pan (when zoomed), double-click = fit. Values on the schematic
// (probe tags, hover, panel) show the instant of cursor A, else the end of the run.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { analysisOf, withSimSetup } from '../setup';
import { measure, type Measure } from '../transient';
import { updateProbe } from '../probes';
import { shownRows, waveRows, yScaleFor, type WaveRow } from './waveData';
import { formatSi } from '../models/values';
import { formatQuantity, parseQuantity } from '../models/waves';
import { DIV_X, DIV_Y, fmtT, STEPS_125, tracePath, valueAt, type YScale } from './plot';
import { setCursor, setViewerMax, useSim } from './simStore';
import { SCOPE_PREFIX, scopeProbes } from './scopeProbes';
import type { Probe } from '../../types';
import { rasterizeSvg } from '../../export/exporters';
import { downloadBlob } from '../../persistence/projectFiles';
import { buildWaveformSvg, resultsStatus, type ResultsInput } from '../export/results';
import { waveformCsv } from './waveData';
import { PlaybackBar, Playhead } from '../playback/PlaybackBar';
import { usePlayback } from '../playback/lock';
import { shows } from '../../share/embed';
import { useArea, usePanelSize, useSimLayout } from '../../ui/workspace';
import { Divider } from '../../ui/Divider';

// The viewer ends left of the results panel (its width from the workspace layout, + margins).
const PANEL_GAP = 24;
const MAX_SETUP = 1e4; // s (parseSimSetup accepts up to this)

export function WaveViewer() {
  const running = useSim((s) => s.running);
  const tranDoc = useEditor((s) => analysisOf(s.doc) === 'tran');
  if (!running || !tranDoc) return null;
  return <Viewer />;
}

type Row = WaveRow;

function Viewer() {
  const run = useSim((s) => s.tran);
  const progress = useSim((s) => s.progress);
  const ms = useSim((s) => s.ms);
  const cursorA = useSim((s) => s.cursorA);
  const cursorB = useSim((s) => s.cursorB);
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const commit = useEditor((s) => s.commit);
  const setTool = useEditor((s) => s.setTool);
  const [collapsed, setCollapsed] = useState(false);
  const maximized = useSim((s) => s.viewerMax);
  const setMaximized = (f: (m: boolean) => boolean) => setViewerMax(f(useSim.getState().viewerMax));
  const simResult = useSim((s) => s.result);
  // Zoolark oscilloscope channels shown in the viewer (session only: never document probes).
  const [scopeHidden, setScopeHidden] = useState<ReadonlySet<string>>(new Set());
  // V2.0.1: the height is a workspace preference (remembered per browser; double-click resets).
  const height = usePanelSize('waves');
  const simW = usePanelSize('sim');
  // Narrow canvas area: the viewer spans the full width, the results panel stacks above it.
  const layout = useSimLayout();
  const shownH = layout.stacked && layout.h > 0 ? Math.max(160, Math.min(height, layout.h * 0.62, layout.h - 200)) : height;
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => useArea.setState({ waves: el.offsetHeight }));
    ro.observe(el);
    useArea.setState({ waves: el.offsetHeight });
    return () => {
      ro.disconnect();
      useArea.setState({ waves: 0 });
    };
  }, []);
  const [view, setView] = useState<{ t0: number; tdiv: number } | null>(null);
  const [vdiv, setVdiv] = useState<number | null>(null);
  const [adiv, setAdiv] = useState<number | null>(null);

  const tr = run?.tran ?? null;
  const stop = run?.settings.stop ?? 0;
  const probes = doc.probes;
  const scopes = useMemo(() => scopeProbes(doc, getSym, simResult), [doc.components, getSym, simResult]);
  const scopeKey = scopes.map((s) => s.p.id).join('|');
  const rows: Row[] = useMemo(
    () => waveRows(doc, getSym, run, simResult, scopeHidden),
    // Labels depend on the document only through the probes and part names; recomputing on every
    // document change is cheap compared with the traces, which depend on the run.
    [run, probes, doc.components, scopeKey, scopeHidden],
  );

  // Zoom: null = the whole run.
  const full = stop > 0 ? stop / DIV_X : 1e-3;
  const tdiv = view ? view.tdiv : full;
  const t0 = view ? view.t0 : 0;
  const t1 = t0 + tdiv * DIV_X;
  useEffect(() => {
    // A new duration resets the zoom.
    setView(null);
  }, [stop]);

  const shown = shownRows(rows);
  const yV = useMemo(() => yScaleFor(shown, 'V', vdiv), [shown.length, rows, vdiv]);
  const yA = useMemo(() => yScaleFor(shown, 'A', adiv), [shown.length, rows, adiv]);
  // Publish the window and scales (session state) so exports draw exactly this view.
  useEffect(() => {
    useSim.setState({ plotView: { t0, t1, vdiv, adiv, scopeHidden: [...scopeHidden] } });
  }, [t0, t1, vdiv, adiv, scopeHidden]);
  useEffect(() => () => useSim.setState({ plotView: null }), []);

  // Measurement window: between the cursors when both are set, else the visible time range.
  const win: [number, number] = cursorA !== null && cursorB !== null ? [Math.min(cursorA, cursorB), Math.max(cursorA, cursorB)] : [t0, t1];
  const meas = useMemo(() => {
    const m = new Map<string, Measure>();
    if (!tr) return m;
    for (const r of rows) if (r.trace) m.set(r.p.id, measure(tr.t, r.trace.y, win[0], win[1]));
    return m;
  }, [tr, rows, win[0], win[1]]);

  const failed = run && tr && !tr.ok;
  const status =
    progress !== null
      ? `Simulating… ${Math.round(progress * 100)} %`
      : !run
        ? 'Starting…'
        : !tr
          ? 'Nothing to simulate'
          : failed
            ? `Stopped at ${fmtT(tr.failedAt ?? 0)}`
            : `${tr.points.toLocaleString('en')} points · ${ms < 1 ? '<1' : Math.round(ms)} ms`;

  return (
    <div
      className="absolute bottom-3 left-3 z-20 flex flex-col rounded-lg border border-slate-200 bg-white text-[12px] text-slate-700 shadow-lg"
      ref={rootRef}
      style={{ right: layout.stacked ? 12 : simW + PANEL_GAP, top: maximized && !collapsed ? 12 : undefined, height: collapsed || maximized ? undefined : shownH }}
      data-testid="wave-viewer"
      data-layout={layout.stacked ? 'stacked' : 'side'}
      data-maximized={maximized && !collapsed ? 'true' : 'false'}
    >
      {!collapsed && !maximized && <Divider id="waves" edge="top" label="Resize the waveform viewer" size={height} />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 px-3 py-1.5">
        <span className="font-semibold text-slate-800">Waveforms</span>
        <span className={`tabular-nums ${failed ? 'text-red-600' : 'text-slate-500'}`} data-testid="wave-status" data-state={progress !== null ? 'running' : failed ? 'failed' : tr ? 'done' : 'idle'}>
          {status}
        </span>
        {progress !== null && (
          <span className="h-1.5 w-24 overflow-hidden rounded bg-slate-200" data-testid="wave-progress">
            <span className="block h-full bg-emerald-500 transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </span>
        )}
        <SetupFields />
        <span className="ml-auto flex items-center gap-1">
          <WaveExport rows={rows} />
          <button className="rounded px-1.5 py-0.5 text-slate-600 hover:bg-slate-100" onClick={() => setView(null)} title="Show the whole run (double-click the plot)" data-testid="wave-fit">
            Fit
          </button>
          <button
            className="rounded px-1.5 text-[13px] leading-none text-slate-500 hover:bg-slate-100"
            onClick={() => {
              setMaximized((m) => !m);
              setCollapsed(false);
            }}
            title={maximized ? 'Restore the viewer size' : 'Maximize the viewer (the whole canvas height)'}
            aria-pressed={maximized}
            data-testid="wave-maximize"
          >
            {maximized ? '❐' : '□'}
          </button>
          <button className="rounded px-1.5 text-[11px] text-slate-500 hover:bg-slate-100" onClick={() => setCollapsed((c) => !c)} title={collapsed ? 'Expand' : 'Collapse'} data-testid="wave-collapse">
            {collapsed ? '▴' : '▾'}
          </button>
        </span>
      </div>
      {/* Embeds show playback only when the link asks for it (show=playback); it never autoplays. */}
      {/* V2.0.1: the body scrolls inside the viewer when the viewer is lower than its content. */}
      {!collapsed && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-testid="wave-body">
          {tr && shows('playback') && <PlaybackBar />}
          {rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-4 text-center text-slate-500" data-testid="wave-empty">
              <p>
                No probes yet.{' '}
                <button className="text-blue-700 underline" onClick={() => setTool({ kind: 'probe' })}>
                  Use the Probe tool
                </button>{' '}
                and click a wire or pin (voltage) or a part (current) to plot it here.
              </p>
            </div>
          ) : (
            <>
              <ScaleBar tdiv={tdiv} zoomed={!!view} stop={stop} onTdiv={(d) => setView(d === null ? null : { t0: clampT0((t0 + t1) / 2 - (d * DIV_X) / 2, d, stop), tdiv: d })} yV={yV} yA={yA} vdiv={vdiv} adiv={adiv} onVdiv={setVdiv} onAdiv={setAdiv} />
              <Plot
                rows={shown}
                t={tr?.t ?? null}
                t0={t0}
                t1={t1}
                yV={yV}
                yA={yA}
                cursorA={cursorA}
                cursorB={cursorB}
                stop={stop}
                end={tr && tr.points ? tr.t[tr.points - 1] : 0}
                onView={setView}
              />
              <Readouts rows={rows} t={tr?.t ?? null} meas={meas} cursorA={cursorA} cursorB={cursorB} cursors={cursorA !== null && cursorB !== null} onToggle={(p) => {
                  if (!p.id.startsWith(SCOPE_PREFIX)) return commit(updateProbe(doc, p.id, { hidden: !p.hidden }));
                  const next = new Set(scopeHidden);
                  if (next.has(p.id)) next.delete(p.id);
                  else next.add(p.id);
                  setScopeHidden(next);
                }} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Plot units per visual px: the svg's own width over its drawn width (1 without a scale). */
function plotUnits(el: SVGSVGElement): number {
  const w = el.getBoundingClientRect().width;
  const u = el.width.baseVal.value;
  return w > 0 && u > 0 ? u / w : 1;
}

const clampT0 = (t0: number, tdiv: number, stop: number) => Math.max(0, Math.min(t0, Math.max(0, stop - tdiv * DIV_X)));

/**
 * Duration, maximum time step and initial state: document data (simSetup), undoable. Shown in the
 * viewer header and, before a run, in the toolbar's transient settings (`stacked`).
 */
export function SetupFields({ prefix = 'wave', stacked = false }: { prefix?: string; stacked?: boolean }) {
  const setup = useEditor((s) => s.doc.simSetup);
  const run = useSim((s) => s.tran);
  const set = (patch: Parameters<typeof withSimSetup>[1]) => {
    const s = useEditor.getState();
    const next = withSimSetup(s.doc, patch);
    if (JSON.stringify(next.simSetup) !== JSON.stringify(s.doc.simSetup)) s.commit(next);
  };
  const autoStop = run?.settings.autoStop ? run.settings.stop : undefined;
  const autoStep = run?.settings.autoStep ? run.settings.maxStep : undefined;
  // Locked while a run is replayed: a new setting would start a new run (Simulation Playback).
  const locked = usePlayback((s) => s.mode !== 'idle');
  return (
    <fieldset disabled={locked} className="contents" data-testid={`${prefix}-setup-fields`}>
    <span className={stacked ? 'grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-2' : 'flex flex-wrap items-center gap-x-2 gap-y-1'}>
      <TimeField label="Duration" value={setup?.stop} auto={autoStop} onSet={(v) => set({ stop: v })} testid={`${prefix}-duration`} stacked={stacked} />
      <TimeField label="Max step" value={setup?.maxStep} auto={autoStep} onSet={(v) => set({ maxStep: v })} testid={`${prefix}-maxstep`} stacked={stacked} />
      <label className={stacked ? 'contents text-slate-500' : 'flex items-center gap-1 whitespace-nowrap text-slate-500'} title="Initial state at t = 0">
        <span className="text-slate-500">Start</span>
        <select
          className="rounded border border-slate-200 px-1 py-0.5 text-[12px] text-slate-700"
          value={setup?.start ?? 'op'}
          onChange={(e) => {
            set({ start: e.target.value === 'zero' ? 'zero' : undefined });
            e.currentTarget.blur();
          }}
          data-testid={`${prefix}-start`}
        >
          <option value="op">DC operating point</option>
          <option value="zero">Discharged (0 V, 0 A)</option>
        </select>
      </label>
    </span>
    </fieldset>
  );
}

function TimeField({ label, value, auto, onSet, testid, stacked }: { label: string; value: number | undefined; auto: number | undefined; onSet: (v: number | undefined) => void; testid: string; stacked?: boolean }) {
  const [text, setText] = useState(value !== undefined ? formatQuantity(value, 's') : '');
  const [bad, setBad] = useState(false);
  const skipBlur = useRef(false);
  useEffect(() => {
    setText(value !== undefined ? formatQuantity(value, 's') : '');
    setBad(false);
  }, [value]);
  const apply = () => {
    if (skipBlur.current) {
      skipBlur.current = false;
      return;
    }
    if (!text.trim()) {
      setBad(false);
      onSet(undefined);
      return;
    }
    const v = parseQuantity(text, 's');
    if (v === null || !(v > 0) || v > MAX_SETUP) {
      setBad(true);
      return;
    }
    setBad(false);
    onSet(v);
  };
  return (
    <label className={stacked ? 'contents text-slate-500' : 'flex items-center gap-1 whitespace-nowrap text-slate-500'}>
      <span className="text-slate-500">{label}</span>
      <input
        className={`${stacked ? 'w-[96px]' : 'w-[72px]'} rounded border px-1 py-0.5 text-[12px] text-slate-800 focus:outline-none ${bad ? 'border-red-400 bg-red-50' : 'border-slate-200 focus:border-blue-400'}`}
        value={text}
        placeholder={auto !== undefined ? `auto ${fmtT(auto, 3).replace(' ', '')}` : 'auto'}
        onChange={(e) => setText(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            // Cancel the edit and give the keyboard back to the editor.
            setText(value !== undefined ? formatQuantity(value, 's') : '');
            setBad(false);
            skipBlur.current = true;
            (e.target as HTMLInputElement).blur();
          }
        }}
        title={`${label} in seconds (e.g. 20m = 20 ms, 500u = 500 µs). Empty = automatic.${bad ? ' Enter a time greater than 0 and at most 10 000 s.' : ''}`}
        data-testid={testid}
        aria-invalid={bad}
      />
    </label>
  );
}

function ScaleBar(props: {
  tdiv: number;
  zoomed: boolean;
  stop: number;
  onTdiv: (d: number | null) => void;
  yV: YScale | null;
  yA: YScale | null;
  vdiv: number | null;
  adiv: number | null;
  onVdiv: (d: number | null) => void;
  onAdiv: (d: number | null) => void;
}) {
  const { tdiv, zoomed, stop } = props;
  const tOptions = STEPS_125.filter((s) => s * DIV_X < stop && s * DIV_X >= stop / 1e5);
  const sel = 'rounded border border-slate-200 px-1 py-0.5 text-[12px] text-slate-700';
  const yOptions = (unit: 'V' | 'A') => STEPS_125.filter((s) => (unit === 'V' ? s >= 1e-3 && s <= 1e3 : s >= 1e-6 && s <= 10));
  const ySelect = (unit: 'V' | 'A', y: YScale | null, fixed: number | null, on: (d: number | null) => void) =>
    y && (
      <label className="flex items-center gap-1 text-slate-500">
        {unit}/div
        <select className={sel} value={fixed ?? 'auto'} onChange={(e) => on(e.target.value === 'auto' ? null : Number(e.target.value))} data-testid={unit === 'V' ? 'wave-vdiv' : 'wave-adiv'}>
          <option value="auto">Auto ({formatSi(y.div, unit, 3).replace(/\.0+ /, ' ')})</option>
          {yOptions(unit).map((s) => (
            <option key={s} value={s}>
              {formatSi(s, unit, 3).replace(/\.0+ /, ' ')}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-1.5">
      <label className="flex items-center gap-1 text-slate-500">
        Time/div
        <select className={sel} value={zoomed ? tdiv : 'fit'} onChange={(e) => props.onTdiv(e.target.value === 'fit' ? null : Number(e.target.value))} data-testid="wave-tdiv">
          <option value="fit">Fit ({fmtT(stop / DIV_X, 3)})</option>
          {zoomed && !tOptions.includes(tdiv) && <option value={tdiv}>{fmtT(tdiv, 3)}</option>}
          {tOptions.map((s) => (
            <option key={s} value={s}>
              {fmtT(s, 3)}
            </option>
          ))}
        </select>
      </label>
      {ySelect('V', props.yV, props.vdiv, props.onVdiv)}
      {ySelect('A', props.yA, props.adiv, props.onAdiv)}
      <span className="text-[11px] text-slate-400">Click: cursor A · Shift+click: B · wheel: zoom · drag: pan</span>
    </div>
  );
}

const M = { l: 58, r: 58, t: 8, b: 20 };

function Plot(props: {
  rows: Row[];
  t: Float64Array | null;
  t0: number;
  t1: number;
  yV: YScale | null;
  yA: YScale | null;
  cursorA: number | null;
  cursorB: number | null;
  stop: number;
  end: number;
  onView: (v: { t0: number; tdiv: number } | null) => void;
}) {
  const { rows, t, t0, t1, yV, yA, cursorA, cursorB, stop, end, onView } = props;
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 600, h: 160 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const ml = M.l;
  const mr = yA ? M.r : 12;
  const pw = Math.max(10, size.w - ml - mr);
  const ph = Math.max(10, size.h - M.t - M.b);
  const span = t1 - t0;
  const xOf = (time: number) => ml + ((time - t0) / span) * pw;
  const tOf = (x: number) => t0 + ((x - ml) / pw) * span;
  const yOf = (s: YScale) => (v: number) => M.t + ph / 2 - ((v - s.center) / s.div) * (ph / DIV_Y);

  // Wheel zoom (native listener: React's wheel listeners are passive).
  const viewRef = useRef({ t0, span, stop, end });
  viewRef.current = { t0, span, stop, end };
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      if (!(v.stop > 0)) return;
      const rect = el.getBoundingClientRect();
      // Pointer px → plot units (the viewer may be drawn at an Interface Scale).
      const frac = Math.max(0, Math.min(1, ((e.clientX - rect.left) * plotUnits(el) - ml) / pw));
      const at = v.t0 + frac * v.span;
      const nextSpan = Math.max(v.stop / 1e5, Math.min(v.stop, v.span * (e.deltaY > 0 ? 1.25 : 0.8)));
      if (nextSpan >= v.stop * 0.9999) {
        onView(null);
        return;
      }
      onView({ t0: clampT0(at - frac * nextSpan, nextSpan / DIV_X, v.stop), tdiv: nextSpan / DIV_X });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ml, pw, onView]);

  const drag = useRef<{ kind: 'a' | 'b' | 'pan' | 'pending'; x0: number; t0: number; shift: boolean } | null>(null);
  // Pointer x in plot units (visual px divided by the viewer's Interface Scale zoom).
  const localX = (e: React.PointerEvent) => (e.clientX - svg.current!.getBoundingClientRect().left) * plotUnits(svg.current!);
  const clampT = (time: number) => Math.max(0, Math.min(end, time));
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !t) return;
    const x = localX(e);
    const near = (c: number | null) => c !== null && Math.abs(xOf(c) - x) <= 6;
    drag.current = { kind: near(cursorA) ? 'a' : near(cursorB) ? 'b' : 'pending', x0: x, t0, shift: e.shiftKey };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const x = localX(e);
    if (d.kind === 'a' || d.kind === 'b') setCursor(d.kind, clampT(tOf(x)));
    else if (d.kind === 'pending' && Math.abs(x - d.x0) > 3) d.kind = 'pan';
    if (d.kind === 'pan' && span < stop * 0.9999) onView({ t0: clampT0(d.t0 - ((x - d.x0) / pw) * span, span / DIV_X, stop), tdiv: span / DIV_X });
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind !== 'pending') return;
    const x = localX(e);
    if (x < ml || x > ml + pw) return;
    setCursor(d.shift || e.shiftKey ? 'b' : 'a', clampT(tOf(x)));
  };

  const grid: React.ReactNode[] = [];
  for (let i = 0; i <= DIV_X; i++) {
    const x = ml + (i * pw) / DIV_X;
    grid.push(<line key={`gx${i}`} x1={x} x2={x} y1={M.t} y2={M.t + ph} stroke={i === DIV_X / 2 ? '#cbd5e1' : '#eef2f7'} />);
    if (i % 2 === 0) {
      grid.push(
        <text key={`tx${i}`} x={x} y={M.t + ph + 14} textAnchor={i === 0 ? 'start' : i === DIV_X ? 'end' : 'middle'} fontSize={10} fill="#64748b">
          {fmtT(t0 + (i * span) / DIV_X, 3)}
        </text>,
      );
    }
  }
  for (let j = 0; j <= DIV_Y; j++) {
    const y = M.t + (j * ph) / DIV_Y;
    grid.push(<line key={`gy${j}`} x1={ml} x2={ml + pw} y1={y} y2={y} stroke={j === DIV_Y / 2 ? '#cbd5e1' : '#eef2f7'} />);
    if (j % 2 === 0) {
      if (yV)
        grid.push(
          <text key={`ty${j}`} x={ml - 4} y={y + 3} textAnchor="end" fontSize={10} fill="#64748b">
            {formatSi(yV.center + (DIV_Y / 2 - j) * yV.div, 'V', 3)}
          </text>,
        );
      if (yA)
        grid.push(
          <text key={`ta${j}`} x={ml + pw + 4} y={y + 3} textAnchor="start" fontSize={10} fill="#64748b">
            {formatSi(yA.center + (DIV_Y / 2 - j) * yA.div, 'A', 3)}
          </text>,
        );
    }
  }
  const cursorLine = (c: number | null, name: 'A' | 'B') =>
    c !== null &&
    c >= t0 &&
    c <= t1 && (
      <g key={name} data-testid={`wave-cursor-${name.toLowerCase()}`} data-t={c}>
        <line x1={xOf(c)} x2={xOf(c)} y1={M.t} y2={M.t + ph} stroke="#0f172a" strokeWidth={1} strokeDasharray={name === 'B' ? '4 3' : undefined} />
        <rect x={xOf(c) - 7} y={M.t} width={14} height={13} rx={2} fill="#0f172a" />
        <text x={xOf(c)} y={M.t + 10} textAnchor="middle" fontSize={10} fill="#fff" fontWeight={600}>
          {name}
        </text>
      </g>
    );

  return (
    <div ref={box} className="relative min-h-[120px] flex-1 px-1">
      <svg
        ref={svg}
        width={size.w}
        height={size.h}
        className="absolute inset-0 select-none"
        style={{ cursor: 'crosshair', touchAction: 'none' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onDoubleClick={() => onView(null)}
        data-testid="wave-plot"
        data-t0={t0}
        data-t1={t1}
        data-plot-left={ml}
        data-plot-width={pw}
      >
        <defs>
          <clipPath id="wave-clip">
            <rect x={ml} y={M.t} width={pw} height={ph} />
          </clipPath>
        </defs>
        <rect x={ml} y={M.t} width={pw} height={ph} fill="#fcfdff" stroke="#cbd5e1" />
        {grid}
        <g clipPath="url(#wave-clip)">
          {t &&
            rows.map((r) => {
              const s = r.trace!.unit === 'V' ? yV : yA;
              if (!s) return null;
              const yPx = yOf(s);
              const d = tracePath(t, r.trace!.y, t0, t1, pw, (v) => yPx(v));
              return <path key={r.p.id} d={d} transform={`translate(${ml} 0)`} fill="none" stroke={r.color} strokeWidth={1.6} strokeLinejoin="round" data-testid="wave-trace" data-probe={r.p.id} />;
            })}
        </g>
        {cursorLine(cursorA, 'A')}
        {cursorLine(cursorB, 'B')}
        <Playhead x={xOf} top={M.t} height={ph} t0={t0} t1={t1} />
      </svg>
    </div>
  );
}

function Readouts(props: {
  rows: Row[];
  t: Float64Array | null;
  meas: Map<string, Measure>;
  cursorA: number | null;
  cursorB: number | null;
  cursors: boolean;
  onToggle: (p: Probe) => void;
}) {
  const { rows, t, meas, cursorA, cursorB } = props;
  const dt = cursorA !== null && cursorB !== null ? cursorB - cursorA : NaN;
  const cell = 'px-1.5 py-0.5 text-right font-mono tabular-nums';
  const f = (v: number, unit: string) => (Number.isFinite(v) ? formatSi(v, unit, 4) : '—');
  return (
    <div className="max-h-[min(36%,220px)] min-h-[64px] overflow-auto border-t border-slate-100 px-2 pb-1.5 pt-1" data-testid="wave-readouts">
      <div className="flex flex-wrap gap-x-4 px-1 pb-1 text-[11.5px] text-slate-500" data-testid="wave-cursor-readout">
        <span>
          A <b className="font-mono text-slate-800">{cursorA !== null ? fmtT(cursorA) : '—'}</b>
        </span>
        <span>
          B <b className="font-mono text-slate-800">{cursorB !== null ? fmtT(cursorB) : '—'}</b>
        </span>
        <span>
          Δt <b className="font-mono text-slate-800" data-testid="wave-dt">{Number.isFinite(dt) ? fmtT(dt) : '—'}</b>
        </span>
        <span>
          1/Δt <b className="font-mono text-slate-800">{Number.isFinite(dt) && dt !== 0 ? formatSi(1 / Math.abs(dt), 'Hz', 4) : '—'}</b>
        </span>
        <span className="ml-auto">Measured over {props.cursors ? 'A–B' : 'the visible time'}</span>
        {(cursorA !== null || cursorB !== null) && (
          <button
            className="text-blue-700 hover:underline"
            onClick={() => {
              setCursor('a', null);
              setCursor('b', null);
            }}
            data-testid="wave-clear-cursors"
          >
            Clear cursors
          </button>
        )}
      </div>
      <table className="w-full border-collapse whitespace-nowrap text-[11.5px]">
        <thead>
          <tr className="text-slate-400">
            <th className="px-1 text-left font-medium">Probe</th>
            <th className={`${cell} font-medium`}>at A</th>
            <th className={`${cell} font-medium`}>at B</th>
            <th className={`${cell} font-medium`}>B − A</th>
            <th className={`${cell} font-medium`}>Peak-peak</th>
            <th className={`${cell} font-medium`}>Min</th>
            <th className={`${cell} font-medium`}>Max</th>
            <th className={`${cell} font-medium`}>Average</th>
            <th className={`${cell} font-medium`}>RMS</th>
            <th className={`${cell} font-medium`}>Frequency</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const u = r.trace?.unit ?? (r.p.kind === 'current' ? 'A' : 'V');
            const m = meas.get(r.p.id);
            const a = t && r.trace && cursorA !== null ? valueAt(t, r.trace.y, cursorA) : NaN;
            const b = t && r.trace && cursorB !== null ? valueAt(t, r.trace.y, cursorB) : NaN;
            return (
              <tr key={r.p.id} className={r.p.hidden ? 'text-slate-400' : 'text-slate-800'} data-testid="wave-row" data-probe={r.p.id}>
                <td className="px-1 py-0.5">
                  <label className="flex items-center gap-1.5" title={r.p.hidden ? 'Show this trace' : 'Hide this trace'}>
                    <input
                      type="checkbox"
                      checked={!r.p.hidden}
                      onChange={(e) => {
                        props.onToggle(r.p);
                        // Give keyboard shortcuts (Ctrl+Z …) back to the editor.
                        e.currentTarget.blur();
                      }}
                      data-testid="wave-visible"
                    />
                    <span className="h-0.5 w-3 shrink-0 rounded" style={{ background: r.color, height: 3 }} />
                    <span className="max-w-[120px] truncate">{r.name}</span>
                    {!r.trace && <span className="text-slate-400">(not simulated)</span>}
                  </label>
                </td>
                <td className={cell} data-testid="wave-at-a">{f(a, u)}</td>
                <td className={cell}>{f(b, u)}</td>
                <td className={cell}>{f(b - a, u)}</td>
                <td className={cell} data-testid="wave-pp">{f(m?.pp ?? NaN, u)}</td>
                <td className={cell}>{f(m?.min ?? NaN, u)}</td>
                <td className={cell}>{f(m?.max ?? NaN, u)}</td>
                <td className={cell}>{f(m?.avg ?? NaN, u)}</td>
                <td className={cell}>{f(m?.rms ?? NaN, u)}</td>
                <td className={cell} data-testid="wave-freq">{f(m?.frequency ?? NaN, 'Hz')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Export menu of the viewer: the plot as PNG / SVG (as shown), or the visible traces as CSV. */
function WaveExport({ rows }: { rows: Row[] }) {
  const [open, setOpen] = useState(false);
  const tran = useSim((s) => s.tran);
  const ready = !!tran?.tran?.points;
  const run = async (kind: 'png' | 'svg' | 'csv') => {
    setOpen(false);
    const ed = useEditor.getState();
    const sim = useSim.getState();
    const tr = sim.tran?.tran;
    if (!tr || !tr.points) return;
    const base = (ed.fileName ?? 'schematic').replace(/\.schematic\.json$|\.json$/i, '') + '-waveforms';
    try {
      if (kind === 'csv') {
        const cols = rows.filter((r) => r.trace && !r.p.hidden);
        if (!cols.length) throw new Error('no visible traces');
        downloadBlob(new Blob([waveformCsv(tr.t, cols)], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
      } else {
        const ri: ResultsInput = {
          status: resultsStatus(sim, ed.doc),
          analysis: sim.analysis,
          result: sim.result,
          tran: sim.tran,
          pressed: sim.pressed,
          off: sim.off,
          cursorA: sim.cursorA,
          cursorB: sim.cursorB,
          view: sim.plotView,
          progress: sim.progress,
        };
        const svg = buildWaveformSvg(ed.doc, ed.getSym, ri);
        if (!svg) throw new Error('no waveforms');
        if (kind === 'svg') downloadBlob(new Blob([svg.svg], { type: 'image/svg+xml' }), `${base}.svg`);
        else {
          const blob = await rasterizeSvg(svg, 'white', 2);
          if (!blob) throw new Error('could not draw the image');
          downloadBlob(blob, `${base}@2x.png`);
        }
      }
      ed.showToast('Waveforms exported');
    } catch (e) {
      ed.showToast(`Export failed: ${(e as Error).message}`);
    }
  };
  return (
    <span className="relative">
      <button
        className="rounded px-1.5 py-0.5 text-slate-600 hover:bg-slate-100 disabled:text-slate-300"
        disabled={!ready}
        onClick={() => setOpen((o) => !o)}
        title="Export the waveforms: image (PNG / SVG, as shown) or data (CSV of the visible traces)"
        data-testid="wave-export"
      >
        Export ▾
      </button>
      {open && (
        <span className="absolute right-0 top-full z-30 mt-1 flex w-56 flex-col rounded-md border border-slate-200 bg-white py-1 shadow-lg" data-testid="wave-export-menu">
          <button className="px-3 py-1 text-left hover:bg-slate-100" onClick={() => void run('png')} data-testid="wave-export-png">
            PNG image (as shown)
          </button>
          <button className="px-3 py-1 text-left hover:bg-slate-100" onClick={() => void run('svg')} data-testid="wave-export-svg">
            SVG image (as shown)
          </button>
          <button className="px-3 py-1 text-left hover:bg-slate-100" onClick={() => void run('csv')} data-testid="wave-export-csv">
            CSV data (time + visible traces)
          </button>
        </span>
      )}
    </span>
  );
}
