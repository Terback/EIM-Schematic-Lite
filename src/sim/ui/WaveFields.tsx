// Properties dialog section for waveform voltage sources (V2 Milestone 3). The settings are
// document data (`config.wave`, undoable through the dialog's OK); the drawing is unchanged.
import type { WaveConfig } from '../../types';
import { formatQuantity, parseQuantity, resolveWave, WAVE_DEFAULTS, WAVE_FIELD_INFO, WAVE_FIELDS, type WaveShape } from '../models/waves';

export type WaveDraft = Partial<Record<keyof WaveConfig, string>>;

/** Editable text of every field of the shape, from stored settings. */
export function waveDraftOf(shape: WaveShape, cfg: WaveConfig | undefined): WaveDraft {
  const w = { ...WAVE_DEFAULTS[shape], ...(cfg ?? {}) };
  const out: WaveDraft = {};
  for (const k of WAVE_FIELDS[shape]) out[k] = formatQuantity(w[k], WAVE_FIELD_INFO[k].unit);
  return out;
}

/** The settings typed in the draft, or the problems with them. */
export function readWaveDraft(shape: WaveShape, d: WaveDraft): { ok: true; wave: WaveConfig } | { ok: false; errors: string[] } {
  const wave: WaveConfig = {};
  const errors: string[] = [];
  for (const k of WAVE_FIELDS[shape]) {
    const info = WAVE_FIELD_INFO[k];
    const v = parseQuantity(d[k] ?? '', info.unit);
    if (v === null) errors.push(`${info.label}: “${d[k] ?? ''}” is not a number`);
    else wave[k] = v;
  }
  if (errors.length) return { ok: false, errors };
  const r = resolveWave(shape, wave);
  return r.ok ? { ok: true, wave } : { ok: false, errors: r.errors };
}

const TITLE: Record<WaveShape, string> = { sine: 'Sine wave', square: 'Square wave', triangle: 'Triangle wave', pulse: 'Pulse' };
const UNIT_HINT: Record<string, string> = { Hz: 'Hz (1k = 1 kHz)', s: 's (1m = 1 ms)', V: 'V', '%': '%', '°': '°' };

export function WaveFields({ shape, draft, onChange, errors }: { shape: WaveShape; draft: WaveDraft; onChange: (d: WaveDraft) => void; errors: string[] }) {
  return (
    <fieldset className="col-span-2 rounded-md border border-slate-200 px-2.5 pb-2.5 pt-1" data-testid="props-wave">
      <legend className="px-1 text-[12px] font-semibold text-slate-600">{TITLE[shape]} (simulation)</legend>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        {WAVE_FIELDS[shape].map((k) => {
          const info = WAVE_FIELD_INFO[k];
          return (
            <label key={k} className="block text-[12px] text-slate-600">
              <span className="label">{info.label}</span>
              <span className="flex items-center gap-1">
                <input className="input min-w-0 flex-1" value={draft[k] ?? ''} onChange={(e) => onChange({ ...draft, [k]: e.target.value })} data-testid={`props-wave-${k}`} />
                <span className="w-6 shrink-0 text-slate-500" title={UNIT_HINT[info.unit]}>
                  {info.unit}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {errors.length > 0 && (
        <ul className="mt-2 text-[11.5px] text-red-600" data-testid="props-wave-errors">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <p className="mt-1.5 text-[11px] text-slate-500">Ideal source. Prefixes: 1k = 1000, 1m = 0.001, 10u = 0.00001.</p>
    </fieldset>
  );
}
