// V2 simulation panel (shown while the DC simulation runs): status, simulation messages, pinned
// probes with live values, and the circuit's interactive parts. Switch, SPDT and potentiometer
// changes are ordinary undoable document edits; push buttons are runtime only (hold to press).

import { useRef, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import type { SchematicDoc } from '../../types';
import type { Severity } from '../netlist/types';
import { removeProbe, updateProbe, probeLabel, probeReading, PROBE_COLORS, autoProbeLabel } from '../probes';
import { simBindingOf } from '../models/compile';
import { partName } from '../netlist/identity';
import { naturalCompare } from '../netlist/identity';
import { showDiagnostic } from './netUi';
import { SEVERITY_COLOR } from './NetOverlay';
import { press, release, setWiper, stopSim, toggleSwitch, useSim } from './simStore';
import { fmtT } from './plot';

const SEVERITY_LABEL: Record<Severity, string> = { error: 'Error', warning: 'Warning', info: 'Note' };

export function SimPanel() {
  const running = useSim((s) => s.running);
  const res = useSim((s) => s.result);
  const ms = useSim((s) => s.ms);
  const pressed = useSim((s) => s.pressed);
  const analysis = useSim((s) => s.analysis);
  const tranRun = useSim((s) => s.tran);
  const progress = useSim((s) => s.progress);
  const cursorA = useSim((s) => s.cursorA);
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const commit = useEditor((s) => s.commit);
  const setTool = useEditor((s) => s.setTool);
  const probing = useEditor((s) => s.tool.kind === 'probe');
  const [collapsed, setCollapsed] = useState(false);
  const sliderBase = useRef<SchematicDoc | null>(null);
  if (!running) return null;

  const diags = (res?.diagnostics ?? []).filter((d) => d.code.startsWith('sim-'));
  const errors = diags.filter((d) => d.severity === 'error').length;
  const tr = tranRun?.tran;
  const tranEnd = tr && tr.points ? tr.t[tr.points - 1] : 0;
  const status = analysis === 'tran'
    ? progress !== null && !res
      ? 'Simulating…'
      : !res
        ? 'Starting…'
        : !res.stats.elements
          ? 'Nothing to simulate'
          : cursorA !== null
            ? `values at A = ${fmtT(cursorA)}`
            : `values at t = ${fmtT(tranEnd)}`
    : !res
    ? 'Starting…'
    : !res.stats.elements
      ? 'Nothing to simulate'
      : !res.ok
        ? 'No solution'
        : `${res.stats.nodes} ${res.stats.nodes === 1 ? 'node' : 'nodes'} · ${ms < 1 ? '<1' : Math.round(ms)} ms`;

  const controls = doc.components
    .map((c) => ({ c, model: simBindingOf(getSym(c.symbolId))?.model, name: partName(c, getSym(c.symbolId)) }))
    .filter((x) => x.model === 'switch' || x.model === 'spdt' || x.model === 'pushbutton' || x.model === 'potentiometer')
    .sort((a, b) => naturalCompare(a.name, b.name));
  const probes = doc.probes ?? [];

  return (
    <div
      className="absolute bottom-3 right-3 z-20 flex max-h-[55%] w-[320px] flex-col rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700 shadow-lg"
      data-testid="sim-panel"
    >
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
        <span className={`h-2 w-2 rounded-full ${errors || (res && !res.ok) ? 'bg-red-500' : 'bg-emerald-500'}`} />
        <span className="font-semibold text-slate-800">{analysis === 'tran' ? 'Transient' : 'DC simulation'}</span>
        <span className="tabular-nums text-slate-500" data-testid="sim-status">
          {status}
        </span>
        <button className="ml-auto rounded px-1.5 text-[11px] text-slate-500 hover:bg-slate-100" onClick={() => setCollapsed((c) => !c)} title={collapsed ? 'Expand' : 'Collapse'}>
          {collapsed ? '▴' : '▾'}
        </button>
        <button className="rounded px-1.5 text-[15px] leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Stop simulation" onClick={stopSim} data-testid="sim-close">
          ×
        </button>
      </div>
      {!collapsed && (
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {diags.map((d, i) => (
            <button
              key={`${d.code}-${i}`}
              className="flex w-full gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-50"
              onClick={() => res && showDiagnostic(d, res.nl)}
              data-testid="sim-diagnostic"
              data-code={d.code}
              data-severity={d.severity}
            >
              <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full" style={{ background: SEVERITY_COLOR[d.severity] }} title={SEVERITY_LABEL[d.severity]} />
              <span className="min-w-0">
                <span className="block">{d.message}</span>
                {d.hint && <span className="block text-[11.5px] text-slate-500">{d.hint}</span>}
              </span>
            </button>
          ))}

          <Section title="Probes">
            {probes.length === 0 ? (
              <p className="px-2 py-1 text-slate-500">
                Hover a wire or part to read it. To keep a reading on screen,{' '}
                <button className="text-blue-700 underline" onClick={() => setTool(probing ? { kind: 'select' } : { kind: 'probe' })}>
                  use the Probe tool
                </button>
                .
              </p>
            ) : (
              probes.map((p) => {
                const r = res ? probeReading(p, res.nl, res) : null;
                return (
                  <div key={p.id} className="flex items-center gap-1.5 px-2 py-1" data-testid="probe-row" data-probe={p.id}>
                    <button
                      className="h-3.5 w-3.5 shrink-0 rounded-full border border-white shadow-[0_0_0_1px_#cbd5e1]"
                      style={{ background: p.color ?? PROBE_COLORS[0] }}
                      title="Change colour"
                      onClick={() => {
                        const i = PROBE_COLORS.indexOf(p.color ?? PROBE_COLORS[0]);
                        commit(updateProbe(doc, p.id, { color: PROBE_COLORS[(i + 1) % PROBE_COLORS.length] }));
                      }}
                    />
                    <input
                      className="min-w-0 flex-1 rounded border border-transparent px-1 py-0.5 hover:border-slate-200 focus:border-blue-400 focus:outline-none"
                      defaultValue={p.label ?? ''}
                      placeholder={autoProbeLabel(p, doc, getSym)}
                      key={`${p.id}-${p.label ?? ''}`}
                      title={`Name (empty = ${autoProbeLabel(p, doc, getSym)})`}
                      onBlur={(e) => {
                        if ((e.target.value.trim() || undefined) !== p.label) commit(updateProbe(doc, p.id, { label: e.target.value }));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      aria-label={`Probe ${probeLabel(p, doc, getSym)}`}
                    />
                    <span className={`shrink-0 font-mono tabular-nums ${r?.ok ? 'text-slate-900' : 'text-slate-400'}`} data-testid="probe-value">
                      {r?.text ?? '—'}
                    </span>
                    <button className="shrink-0 rounded px-1 text-slate-400 hover:bg-slate-100 hover:text-red-600" title="Remove probe" onClick={() => commit(removeProbe(doc, p.id))}>
                      ×
                    </button>
                  </div>
                );
              })
            )}
          </Section>

          {controls.length > 0 && (
            <Section title="Controls">
              {controls.map(({ c, model, name }) => (
                <div key={c.id} className="flex items-center gap-2 px-2 py-1" data-testid="sim-control" data-part={name}>
                  <span className="w-12 shrink-0 font-medium">{name}</span>
                  {model === 'switch' && (
                    <button className={`rounded px-2 py-0.5 ${c.config?.switchClosed ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}`} onClick={() => toggleSwitch(c.id)} data-testid="switch-toggle">
                      {c.config?.switchClosed ? 'Closed' : 'Open'}
                    </button>
                  )}
                  {model === 'spdt' && (
                    <button className="rounded bg-slate-200 px-2 py-0.5 text-slate-700" onClick={() => toggleSwitch(c.id)} data-testid="switch-toggle">
                      Common → {c.config?.switchThrow === '3' ? '3' : '2'}
                    </button>
                  )}
                  {model === 'pushbutton' && (
                    <button
                      className={`select-none rounded px-2 py-0.5 ${pressed.has(c.id) ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}`}
                      onPointerDown={(e) => {
                        (e.target as Element).setPointerCapture?.(e.pointerId);
                        press(c.id);
                      }}
                      onPointerUp={() => release(c.id)}
                      onPointerCancel={() => release(c.id)}
                      data-testid="button-press"
                    >
                      {pressed.has(c.id) ? 'Pressed' : 'Hold to press'}
                    </button>
                  )}
                  {model === 'potentiometer' && (
                    <>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={c.config?.wiper ?? 50}
                        className="min-w-0 flex-1"
                        aria-label={`${name} wiper position`}
                        data-testid="pot-slider"
                        onPointerDown={() => (sliderBase.current = useEditor.getState().doc)}
                        onChange={(e) => setWiper(c.id, Number(e.target.value), sliderBase.current !== null)}
                        onPointerUp={() => {
                          const base = sliderBase.current;
                          sliderBase.current = null;
                          const s = useEditor.getState();
                          if (base && base !== s.doc) s.commit(s.doc, base);
                        }}
                      />
                      <span className="w-10 shrink-0 text-right tabular-nums">{Math.round(c.config?.wiper ?? 50)} %</span>
                    </>
                  )}
                </div>
              ))}
            </Section>
          )}
          <p className="px-2 pb-1 pt-2 text-[11px] text-slate-400">
            {analysis === 'tran' ? 'Ideal models · transient · values at cursor A, else the end of the run · not saved' : 'Ideal models · DC operating point · values are not saved'}
          </p>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-1 border-t border-slate-100 pt-1">
      <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{title}</div>
      {children}
    </div>
  );
}
