import { useState } from 'react';
import type { InstrumentType } from '../../types';
import {
  FREQUENCY_UNITS,
  MEASUREMENT_MODES,
  VOLTAGE_PRESETS,
  ZOOLARK_MODES,
  ZOOLARK_WAVES,
  ZOOLARK_AMPLITUDE_NOTE,
  MEGO_MAX_V,
  MEGO_MIN_V,
  dualDisplayText,
  formatVoltage,
  megoVoltageInRange,
  vegoReadingLabel,
  type ResolvedConfig,
} from '../../editor/instruments';

const seg = (on: boolean) =>
  `flex-1 rounded px-2 py-1 text-[12px] ${on ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'}`;

/**
 * Instrument settings inside the Properties dialog (MEGO, VEGO, Zoolark). Values are
 * illustrative display content; nothing is simulated.
 */
export function InstrumentFields({
  type,
  cfg,
  voltageText,
  onVoltageText,
  onVoltageBlur,
  onChange,
}: {
  type: InstrumentType;
  cfg: ResolvedConfig;
  /** MEGO voltage as typed (kept separately so partial input like "3." is not lost). */
  voltageText: string;
  onVoltageText: (s: string) => void;
  /** The voltage field lost focus (the range message may show from now on). */
  onVoltageBlur?: () => void;
  onChange: (patch: Partial<ResolvedConfig>) => void;
}) {
  if (type === 'mego') {
    return (
      <div className="col-span-2 rounded-md border border-slate-200 bg-slate-50 p-2.5" data-testid="inst-mego">
        <label className="label">Output voltage (V)</label>
        <div className="flex items-center gap-2">
          <input
            type="number"
            className="input w-28"
            min={MEGO_MIN_V}
            max={MEGO_MAX_V}
            step={0.01}
            value={voltageText}
            onChange={(e) => onVoltageText(e.target.value)}
            onBlur={onVoltageBlur}
            data-testid="inst-voltage"
          />
          <span className="text-[12px] text-slate-500">
            Display:{' '}
            <b className="font-mono text-red-600" data-testid="inst-voltage-display">
              {voltageText.trim() !== '' && megoVoltageInRange(Number(voltageText)) ? formatVoltage(Number(voltageText)) : '—'}
            </b>
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {VOLTAGE_PRESETS.map((v) => (
            <button
              key={v}
              type="button"
              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11.5px] text-slate-700 hover:bg-slate-100"
              onClick={() => onVoltageText(String(v))}
              data-testid={`inst-preset-${v}`}
            >
              {formatVoltage(v)} V
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-slate-400">
          Output range {MEGO_MIN_V}–{MEGO_MAX_V} V (decimals allowed). An out-of-range value is not applied; the previous voltage is kept.
        </p>
      </div>
    );
  }

  if (type === 'mego-dual') return <MegoDualFields cfg={cfg} onChange={onChange} />;

  if (type === 'zoolark') {
    const fg = cfg.instrumentMode === 'function-generator';
    return (
      <div className="col-span-2 rounded-md border border-slate-200 bg-slate-50 p-2.5" data-testid="inst-zoolark">
        <label className="label">Instrument mode</label>
        <div className="flex gap-1 rounded-md border border-slate-200 p-0.5">
          {ZOOLARK_MODES.map((m) => (
            <button key={m.id} type="button" className={seg(cfg.instrumentMode === m.id)} onClick={() => onChange({ instrumentMode: m.id })} data-testid={`inst-mode-${m.id}`}>
              {m.label}
            </button>
          ))}
        </div>
        {fg ? (
          <div className="mt-2.5 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1.5 text-[12px] text-slate-600">
            <span>Waveform</span>
            <div className="col-span-2 flex gap-1 rounded-md border border-slate-200 p-0.5">
              {ZOOLARK_WAVES.map((w) => (
                <button key={w.id} type="button" className={seg(cfg.waveform === w.id)} onClick={() => onChange({ waveform: w.id })} data-testid={`inst-wave-${w.id}`}>
                  {w.label}
                </button>
              ))}
            </div>
            <span title={ZOOLARK_AMPLITUDE_NOTE}>Amplitude (peak)</span>
            <input className="input" value={cfg.amplitude} onChange={(e) => onChange({ amplitude: e.target.value })} title={ZOOLARK_AMPLITUDE_NOTE} data-testid="inst-amplitude" />
            <span title={ZOOLARK_AMPLITUDE_NOTE} data-testid="inst-amplitude-unit">Vpk</span>
            <span>Frequency</span>
            <input className="input" value={cfg.frequency} onChange={(e) => onChange({ frequency: e.target.value })} data-testid="inst-frequency" />
            <select
              className="input w-auto py-0.5"
              value={cfg.frequencyUnit}
              onChange={(e) => onChange({ frequencyUnit: e.target.value as ResolvedConfig['frequencyUnit'] })}
              data-testid="inst-frequency-unit"
            >
              {FREQUENCY_UNITS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
            <span>DC offset</span>
            <input className="input" value={cfg.dcOffset} onChange={(e) => onChange({ dcOffset: e.target.value })} data-testid="inst-offset" />
            <span>V</span>
            <label className="col-span-3 mt-0.5 flex items-center gap-1.5">
              <input type="checkbox" checked={cfg.showValues} onChange={(e) => onChange({ showValues: e.target.checked })} data-testid="inst-show-values" />
              Show values on display
            </label>
          </div>
        ) : (
          <p className="mt-2 text-[11.5px] text-slate-500" data-testid="inst-osc-note">
            Static oscilloscope screen. The Function Generator settings are kept and return when you switch back.
          </p>
        )}
      </div>
    );
  }

  // VEGO
  return (
    <div className="col-span-2 rounded-md border border-slate-200 bg-slate-50 p-2.5" data-testid="inst-vego">
      <label className="label">Measurement mode</label>
      <div className="flex gap-1 rounded-md border border-slate-200 p-0.5">
        {MEASUREMENT_MODES.map((m) => (
          <button key={m} type="button" className={seg(cfg.measurementMode === m)} onClick={() => onChange({ measurementMode: m })} data-testid={`inst-measure-${m}`}>
            {m}
          </button>
        ))}
      </div>
      <label className="mt-2.5 flex items-center gap-1.5 text-[12px] text-slate-600">
        <input type="checkbox" checked={cfg.showReading} onChange={(e) => onChange({ showReading: e.target.checked })} data-testid="inst-show-reading" />
        Show a reading on the display
      </label>
      {cfg.showReading && (
        <div className="mt-1.5 flex items-center gap-2 text-[12px] text-slate-600">
          <input
            className="input w-28"
            value={cfg.displayReading}
            placeholder={cfg.measurementMode === 'Ω' ? 'e.g. 4.7k' : 'e.g. 5.00'}
            onChange={(e) => onChange({ displayReading: e.target.value })}
            data-testid="inst-reading"
          />
          <span>{cfg.measurementMode}</span>
          <span className="ml-auto">
            Display: <b className="font-mono" data-testid="inst-reading-display">{vegoReadingLabel(cfg.displayReading, cfg.measurementMode)}</b>
          </span>
        </div>
      )}
      <p className="mt-1.5 text-[11px] text-slate-400">
        {cfg.showReading && cfg.measurementMode === 'Ω' ? 'Ohms, or with k / M (2.2k, 1M); shown as Ω, kΩ or MΩ. ' : ''}
        Four-digit display; illustrative only, no measurement is simulated.
      </p>
    </div>
  );
}

const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

/**
 * MEGO Dual: the two output voltages, signed (positive ≥ 0 on the left of the display, negative
 * ≤ 0 on the right). Typed text is kept locally so partial input like "-" or "4." is not lost.
 */
function MegoDualFields({ cfg, onChange }: { cfg: ResolvedConfig; onChange: (patch: Partial<ResolvedConfig>) => void }) {
  const [pos, setPos] = useState(() => String(cfg.positiveVoltage));
  const [neg, setNeg] = useState(() => String(cfg.negativeVoltage));
  return (
    <div className="col-span-2 rounded-md border border-slate-200 bg-slate-50 p-2.5" data-testid="inst-mego-dual">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1.5 text-[12px] text-slate-600">
        <label htmlFor="inst-positive">Positive voltage</label>
        <input
          id="inst-positive"
          type="number"
          className="input"
          min={0}
          step={0.1}
          value={pos}
          onChange={(e) => {
            setPos(e.target.value);
            onChange({ positiveVoltage: num(e.target.value) });
          }}
          data-testid="inst-positive"
        />
        <b className="w-14 font-mono text-red-600" data-testid="inst-positive-display">
          {dualDisplayText(num(pos), 'positive')}
        </b>
        <label htmlFor="inst-negative">Negative voltage</label>
        <input
          id="inst-negative"
          type="number"
          className="input"
          max={0}
          step={0.1}
          value={neg}
          onChange={(e) => {
            setNeg(e.target.value);
            onChange({ negativeVoltage: num(e.target.value) });
          }}
          data-testid="inst-negative"
        />
        <b className="w-14 font-mono text-blue-600" data-testid="inst-negative-display">
          {dualDisplayText(num(neg), 'negative')}
        </b>
      </div>
      <p className="mt-1.5 text-[11px] text-slate-400">
        Enter the negative output with its minus sign (e.g. −4.5). Shown with one decimal; illustrative values, not hardware limits.
      </p>
    </div>
  );
}
