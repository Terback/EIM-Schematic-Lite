// V2 simulation panel (shown while the DC simulation runs): status, simulation messages, pinned
// probes with live values, and the circuit's interactive parts. Switch, SPDT and potentiometer
// changes are ordinary undoable document edits; push buttons are runtime only (hold to press).

import { useRef, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import type { SchematicDoc } from '../../types';
import type { Severity } from '../netlist/types';
import { removeProbe, updateProbe, probeLabel, probeReading, PROBE_COLORS, autoProbeLabel } from '../probes';
import { showDiagnostic } from './netUi';
import { SEVERITY_COLOR } from './NetOverlay';
import { applyFix, press, release, setInstrument, setViewerMax, setWiper, stepDual, stepMego, stopSim, toggleSwitch, togglePower, useSim } from './simStore';
import { FREQUENCY_UNITS, MEASUREMENT_MODES, ZOOLARK_AMPLITUDE_NOTE, ZOOLARK_WAVES, resolveConfig, type ResolvedConfig } from '../../editor/instruments';
import type { FrequencyUnit, MeasurementMode, ZoolarkWave } from '../../types';
import { instPanelText, vegoText } from '../instrumentReadings';
import { dualChannelKey } from '../models/instruments';
import { formatSi } from '../models/values';
import { analysisOf, withSimSetup } from '../setup';
import { controlsEnabled, embedConfig, shows } from '../../share/embed';
import { fmtT } from './plot';
import { usePlayback } from '../playback/lock';
import type { ComponentInstance, SymbolDef } from '../../types';
import { VIEW_TITLE, controlGroups, docViews, type ControlGroup, type ControlRow, type ViewKey } from './controlGroups';
import { useArea, usePanelSize, useSimLayout } from '../../ui/workspace';
import { Divider } from '../../ui/Divider';

/**
 * Rows whose name appears more than once (the same reference in the schematic and in the
 * breadboard build, as in the Example Library) get their view after the name, so two "Z1" rows
 * are never confused. The views come from geometric connectivity (cached per document). Call it
 * on a list already sorted by name: the order is kept (document order for equal names).
 */
export function tagViews<T extends { c: ComponentInstance; name: string }>(list: T[], doc: SchematicDoc, getSym: (id: string) => SymbolDef): T[] {
  const n = new Map<string, number>();
  for (const x of list) n.set(x.name, (n.get(x.name) ?? 0) + 1);
  if (![...n.values()].some((k) => k > 1)) return list;
  const views = docViews(doc, getSym);
  return list.map((x) => ((n.get(x.name) ?? 0) > 1 ? { ...x, name: `${x.name} · ${views.breadboard.has(x.c.id) ? 'breadboard' : 'schematic'}` } : x));
}

const SEVERITY_LABEL: Record<Severity, string> = { error: 'Error', warning: 'Warning', info: 'Note' };

export function SimPanel() {
  const running = useSim((s) => s.running);
  const res = useSim((s) => s.result);
  const ms = useSim((s) => s.ms);
  const pressed = useSim((s) => s.pressed);
  const analysis = useSim((s) => s.analysis);
  // Playback locks the controls (controlsEnabled) and changes which instant is shown.
  const playMode = usePlayback((s) => s.mode);
  const playT = useSim((s) => s.result?.playT);
  const tranRun = useSim((s) => s.tran);
  const progress = useSim((s) => s.progress);
  const cursorA = useSim((s) => s.cursorA);
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const commit = useEditor((s) => s.commit);
  const setTool = useEditor((s) => s.setTool);
  const probing = useEditor((s) => s.tool.kind === 'probe');
  const [collapsed, setCollapsed] = useState(false);
  // V2.2.1: Schematic / Breadboard groups (session only, both open by default).
  const [closedViews, setClosedViews] = useState<ReadonlySet<ViewKey>>(new Set());
  // V2.0.1: width from the workspace layout (drag the left edge; double-click resets).
  const width = usePanelSize('sim');
  // Stacked above the waveform viewer when the canvas area is narrow (see useSimLayout).
  const layout = useSimLayout();
  const wavesH = useArea((s) => s.waves);
  const above = layout.stacked && wavesH > 0 ? wavesH + 24 : 0;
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
          : playMode !== 'idle' && playT !== undefined
            ? `playback at t = ${fmtT(playT, 3)}`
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

  const probes = doc.probes ?? [];
  // V2.2.1: one group per circuit when the document holds a schematic and a breadboard build.
  const groups: ControlGroup[] = controlGroups(doc, getSym);
  const dual = groups.some((g) => g.view !== null);
  const showInst = shows('instruments');
  const renderRows = (g: ControlGroup) => (
    <>
      {g.instruments.length > 0 && (
        <SubHeading title="Instruments" plain={!dual}>
          {g.instruments.map(({ c, model, name }) => (
            <InstrumentControl key={c.id} id={c.id} model={model} name={name} />
          ))}
        </SubHeading>
      )}
      {g.controls.length > 0 && (
        <SubHeading title="Controls" plain={!dual}>
          {g.controls.map((row) => (
            <ControlRowView key={row.c.id} row={row} pressed={pressed.has(row.c.id)} sliderBase={sliderBase} />
          ))}
        </SubHeading>
      )}
    </>
  );

  // V2 embed without results or instrument controls: no panel (probe tags stay on the drawing).
  if (embedConfig() && !shows('results') && !shows('instruments')) return null;
  return (
    <div
      className={`absolute right-3 z-20 flex flex-col rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700 shadow-lg ${above ? '' : 'bottom-3 max-h-[60%]'}`}
      style={above ? { width, bottom: above, maxHeight: Math.max(44, layout.h - above - 12) } : { width }}
      data-layout={above ? 'stacked' : 'side'}
      data-testid="sim-panel"
    >
      <Divider id="sim" edge="left" label="Resize the simulation panel" size={width} />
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
            <div key={`${d.code}-${i}`}>
            <button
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
            {d.fix && (
              <button className="mb-1 ml-6 rounded bg-blue-600 px-2 py-0.5 text-[12px] font-medium text-white hover:bg-blue-700" onClick={() => applyFix(d.fix!)} data-testid="sim-diagnostic-fix">
                {d.fix.label}
              </button>
            )}
            </div>
          ))}

          {shows('results') && (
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
          )}

          <fieldset disabled={!controlsEnabled()} className="contents" data-testid="sim-controls">
          {showInst &&
            groups.map((g) =>
              g.view === null ? (
                <div key="all" data-testid="sim-group" data-view="all">
                  {renderRows(g)}
                </div>
              ) : (
                <ViewGroup
                  key={g.view}
                  view={g.view}
                  count={g.instruments.length + g.controls.length}
                  open={!closedViews.has(g.view)}
                  onToggle={() =>
                    setClosedViews((s) => {
                      const n = new Set(s);
                      if (!n.delete(g.view!)) n.add(g.view!);
                      return n;
                    })
                  }
                >
                  {renderRows(g)}
                </ViewGroup>
              ),
            )}
          </fieldset>
          <p className="px-2 pb-1 pt-2 text-[11px] text-slate-400">
            {analysis === 'tran'
              ? playMode !== 'idle' && playT !== undefined
                ? `Ideal models · playback at ${fmtT(playT, 3)} (instantaneous; LEDs averaged) · controls locked until Stop`
                : 'Ideal models · transient · values at cursor A, else the end of the run · not saved'
              : 'Ideal models · DC operating point · values are not saved'}
          </p>
        </div>
      )}
    </div>
  );
}


/** Live controls of one EIM instrument (Milestone 5). Settings are undoable document edits; power is runtime only. */
function InstrumentControl({ id, model, name }: { id: string; model: string; name: string }) {
  const c = useEditor((s) => s.doc.components.find((x) => x.id === id));
  const sym = useEditor((s) => (c ? s.getSym(c.symbolId) : undefined));
  const off = useSim((s) => s.off.has(id));
  const offPos = useSim((s) => s.off.has(dualChannelKey(id, 'pos')));
  const offNeg = useSim((s) => s.off.has(dualChannelKey(id, 'neg')));
  const reading = useSim((s) => s.result?.parts.get(id)?.inst);
  const tranDoc = useEditor((s) => analysisOf(s.doc) === 'tran');
  const [error, setError] = useState<string | null>(null);
  if (!c || !sym) return null;
  const cfg = resolveConfig(c.config, sym);
  const apply = (patch: Partial<ResolvedConfig>) => {
    const e = setInstrument(id, patch);
    setError(e);
    return e;
  };
  const btn = 'rounded bg-slate-200 px-2 py-0.5 text-slate-700 hover:bg-slate-300';
  let body: React.ReactNode = null;
  let value = '';
  if (model === 'mego') {
    const m = reading?.mego;
    value = off ? 'Off' : m ? instPanelText(reading, off) : '';
    body = (
      <>
        <button className={`rounded px-2 py-0.5 ${off ? 'bg-slate-200 text-slate-700' : 'bg-emerald-600 text-white'}`} onClick={() => togglePower(id)} data-testid="mego-power" title="MEGO's ON/OFF button (also on the instrument)">
          {off ? 'Off' : 'On'}
        </button>
        <button className={btn} onClick={() => setError(stepMego(id, -0.1))} title="−0.1 V" data-testid="mego-down">
          −
        </button>
        <CommitField value={String(cfg.outputVoltage)} unit="V" label={`${name} output voltage`} testid="mego-voltage" onCommit={(t) => apply({ outputVoltage: t.trim() === '' ? NaN : Number(t) })} />
        <button className={btn} onClick={() => setError(stepMego(id, 0.1))} title="+0.1 V" data-testid="mego-up">
          +
        </button>
      </>
    );
  } else if (model === 'mego-dual') {
    const row = (side: 'positive' | 'negative') => {
      const k = side === 'positive' ? 'pos' : 'neg';
      const chOff = k === 'pos' ? offPos : offNeg;
      const sign = k === 'pos' ? '+' : '−';
      const r = reading?.megoDual?.[k];
      return (
        <div className="flex items-center gap-1" key={k}>
          <span className={`w-3 text-center font-semibold ${k === 'pos' ? 'text-red-600' : 'text-blue-600'}`}>{sign}</span>
          <button className={`rounded px-2 py-0.5 ${chOff ? 'bg-slate-200 text-slate-700' : 'bg-emerald-600 text-white'}`} onClick={() => togglePower(dualChannelKey(id, k))} data-testid={`dual-power-${k}`} title={`MEGO Dual's ${side} channel ON/OFF`}>
            {chOff ? 'Off' : 'On'}
          </button>
          <button className={btn} onClick={() => setError(stepDual(id, side, -0.1))} title="−0.1 V" data-testid={`dual-down-${k}`}>
            −
          </button>
          <CommitField value={String(k === 'pos' ? cfg.positiveVoltage : cfg.negativeVoltage)} unit="V" label={`${name} ${side} output voltage`} testid={`dual-voltage-${k}`} onCommit={(t) => apply(k === 'pos' ? { positiveVoltage: t.trim() === '' ? NaN : Number(t) } : { negativeVoltage: t.trim() === '' ? NaN : Number(t) })} />
          <button className={btn} onClick={() => setError(stepDual(id, side, 0.1))} title="+0.1 V" data-testid={`dual-up-${k}`}>
            +
          </button>
          <span className="ml-auto font-mono tabular-nums text-slate-900" data-testid={`dual-value-${k}`}>
            {chOff ? 'Off' : r ? `${formatSi(r.v, 'V', 3)} · ${formatSi(Math.abs(r.i), 'A', 3)}` : ''}
          </span>
        </div>
      );
    };
    body = <div className="flex min-w-0 flex-1 flex-col gap-1">{row('positive')}{row('negative')}</div>;
  } else if (model === 'vego') {
    const v = reading?.vego;
    value = vegoText(v);
    body = (
      <select className="rounded border border-slate-200 px-1 py-0.5" value={cfg.measurementMode} onChange={(e) => apply({ measurementMode: e.target.value as MeasurementMode })} aria-label={`${name} measurement`} data-testid="vego-mode">
        {MEASUREMENT_MODES.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    );
  } else {
    const scope = cfg.instrumentMode === 'oscilloscope';
    body = (
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-1">
          <button className={`rounded px-2 py-0.5 ${!scope ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'}`} onClick={() => apply({ instrumentMode: 'function-generator' })} data-testid="zoolark-fg">
            Generator
          </button>
          <button className={`rounded px-2 py-0.5 ${scope ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'}`} onClick={() => apply({ instrumentMode: 'oscilloscope' })} data-testid="zoolark-scope">
            Scope
          </button>
          <button
            className="ml-auto rounded px-2 py-0.5 text-blue-700 hover:bg-blue-50"
            title="Show CH1 / CH2 in the waveform viewer (switches to Transient); the generator keeps running"
            data-testid="zoolark-expand"
            onClick={() => {
              const s = useEditor.getState();
              if (!tranDoc) s.commit(withSimSetup(s.doc, { analysis: 'tran' }));
              setViewerMax(true);
            }}
          >
            Expand ⤢
          </button>
        </div>
        <div className="flex items-center gap-1">
          <select className="rounded border border-slate-200 px-1 py-0.5" value={cfg.waveform} onChange={(e) => apply({ waveform: e.target.value as ZoolarkWave })} aria-label={`${name} waveform`} data-testid="zoolark-wave">
            {ZOOLARK_WAVES.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
          <CommitField value={cfg.frequency} label={`${name} frequency`} testid="zoolark-frequency" onCommit={(t) => apply({ frequency: t })} />
          <select className="rounded border border-slate-200 px-1 py-0.5" value={cfg.frequencyUnit} onChange={(e) => apply({ frequencyUnit: e.target.value as FrequencyUnit })} aria-label={`${name} frequency unit`} data-testid="zoolark-unit">
            {FREQUENCY_UNITS.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-1 text-slate-500">
          <span title={ZOOLARK_AMPLITUDE_NOTE}>Amp</span>
          <CommitField value={cfg.amplitude} unit="Vpk" label={`${name} amplitude (peak, Vpk)`} testid="zoolark-amplitude" onCommit={(t) => apply({ amplitude: t })} />
          Offset
          <CommitField value={cfg.dcOffset} unit="V" label={`${name} DC offset`} testid="zoolark-offset" onCommit={(t) => apply({ dcOffset: t })} />
        </div>
      </div>
    );
  }
  return (
    <div className="px-2 py-1" data-testid="inst-control" data-part={name} data-model={model}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-12 shrink-0 truncate font-medium" title={name}>
          {name}
        </span>
        {model === 'vego' && body}
        {value && (
          <span className="ml-auto shrink-0 font-mono tabular-nums text-slate-900" data-testid="inst-value">
            {value}
          </span>
        )}
      </div>
      {model !== 'vego' && <div className="mt-1 flex flex-wrap items-center gap-1 pl-[54px]">{body}</div>}
      {error && (
        <p className="pl-14 text-[11.5px] text-red-600" data-testid="inst-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** A small text field that commits on Enter / blur; an invalid value is reported, never applied. */
function CommitField(props: { value: string; unit?: string; label: string; testid: string; onCommit: (text: string) => string | null }) {
  const [text, setText] = useState(props.value);
  const [bad, setBad] = useState(false);
  const shown = useRef(props.value);
  if (shown.current !== props.value) {
    shown.current = props.value;
    setText(props.value);
    setBad(false);
  }
  const commit = () => {
    if (text.trim() === props.value.trim()) return;
    setBad(!!props.onCommit(text));
  };
  return (
    <span className="flex items-center gap-0.5">
      <input
        className={`w-12 rounded border px-1 py-0.5 text-right tabular-nums ${bad ? 'border-red-400 bg-red-50' : 'border-slate-200'}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            setText(props.value);
            setBad(false);
          }
        }}
        aria-label={props.label}
        aria-invalid={bad}
        data-testid={props.testid}
      />
      {props.unit && <span className="text-slate-500">{props.unit}</span>}
    </span>
  );
}

/** One interactive part (switch, SPDT, slide switch, push button, potentiometer). Behaviour unchanged since M2. */
function ControlRowView({ row, pressed, sliderBase }: { row: ControlRow; pressed: boolean; sliderBase: React.MutableRefObject<SchematicDoc | null> }) {
  const { c, model, name } = row;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1" data-testid="sim-control" data-part={name}>
      <span className="w-12 shrink-0 truncate font-medium" title={name}>
        {name}
      </span>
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
      {model === 'slide' && (
        <button className="rounded bg-slate-200 px-2 py-0.5 text-slate-700" onClick={() => toggleSwitch(c.id)} data-testid="switch-toggle">
          Knob {c.config?.switchPosition === 'right' ? 'right (2 → 3)' : 'left (2 → 1)'}
        </button>
      )}
      {model === 'pushbutton' && (
        <button
          className={`select-none rounded px-2 py-0.5 ${pressed ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}`}
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture?.(e.pointerId);
            press(c.id);
          }}
          onPointerUp={() => release(c.id)}
          onPointerCancel={() => release(c.id)}
          data-testid="button-press"
        >
          {pressed ? 'Pressed' : 'Hold to press'}
        </button>
      )}
      {model === 'potentiometer' && (
        <span className="flex min-w-[8rem] flex-1 items-center gap-2">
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
        </span>
      )}
    </div>
  );
}

/** A collapsible group holding every control of one circuit (V2.2.1). */
function ViewGroup({ view, count, open, onToggle, children }: { view: ViewKey; count: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <section className="mt-1.5 rounded-md border border-slate-200" data-testid="sim-group" data-view={view} aria-label={`${VIEW_TITLE[view]} controls`}>
      <button
        className={`flex w-full items-center gap-2 rounded-t-md px-2 py-1.5 text-left font-semibold text-slate-800 hover:bg-slate-50 ${open ? 'border-b border-slate-200 bg-slate-50' : 'rounded-b-md'}`}
        onClick={onToggle}
        aria-expanded={open}
        data-testid="sim-group-toggle"
      >
        <span className="w-3 shrink-0 text-[11px] text-slate-500">{open ? '▾' : '▸'}</span>
        <span className="min-w-0 flex-1 truncate">{VIEW_TITLE[view]}</span>
        <span className="shrink-0 text-[11px] font-normal tabular-nums text-slate-500">{count}</span>
      </button>
      {open && <div className="pb-1">{children}</div>}
    </section>
  );
}

/** Instruments / Controls heading: a section of its own in a single-view panel, a small label inside a group. */
function SubHeading({ title, plain, children }: { title: string; plain: boolean; children: React.ReactNode }) {
  if (plain) return <Section title={title}>{children}</Section>;
  return (
    <div className="pt-1">
      <div className="px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">{title}</div>
      {children}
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
