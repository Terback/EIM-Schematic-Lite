// Readings of Milestone 4 devices: operating-state text and rating checks (DC and over a
// transient run). Pure. Ratings are the part's datasheet / model-card limits; they warn, never
// change the result.

import type { PartModel } from './models/compile';
import { formatSi } from './models/values';

/** Voltage of a model terminal (V) and current into it (A). */
export type TermV = (term: string) => number;
export type TermI = (term: string) => number;

/** Short operating-state text, e.g. "saturated", "on (linear)", "output at + limit". */
export function deviceState(pm: PartModel, v: TermV, i: TermI): string | undefined {
  if (pm.bjt) {
    const s = pm.bjt.type === 'npn' ? 1 : -1;
    const vbe = s * (v('b') - v('e'));
    const vce = s * (v('c') - v('e'));
    const ic = s * i('c');
    if (vbe < 0.4 || ic < 1e-7) return 'cut-off';
    return vce < 0.3 ? 'saturated' : 'active';
  }
  if (pm.mos) {
    const s = pm.mos.type === 'nmos' ? 1 : -1;
    const vov = s * (v('g') - v('s')) - Math.abs(pm.mos.vto);
    if (vov <= 0) return 'off';
    return s * (v('d') - v('s')) < vov ? 'on (linear)' : 'on (saturation)';
  }
  if (pm.opamp) {
    const m = pm.opamp;
    const io = -i('out');
    if (io >= 0.98 * m.isrc || -io >= 0.98 * m.isnk) return 'output current limit';
    const vo = v('out');
    if (vo >= v('vp') - m.voh - 0.05) return 'output at + limit';
    if (vo <= v('vn') + m.vol + 0.05) return 'output at − limit';
    return 'linear';
  }
  if (pm.timer) return v('out') - v('gnd') > (v('vcc') - v('gnd')) / 2 ? 'output high' : 'output low';
  return undefined;
}

export interface RatingHit {
  /** Stable key (worst value kept per key over a run). */
  key: string;
  /** How far beyond the limit (larger = worse). */
  excess: number;
  message: (when: string) => string;
  hint: string;
}

/** Rating violations at one operating point. `when` in messages: '' or ' (at t = …)'. */
export function deviceRatings(pm: PartModel, v: TermV, i: TermI): RatingHit[] {
  const out: RatingHit[] = [];
  const n = pm.name;
  if (pm.bjt) {
    const m = pm.bjt;
    const vce = Math.abs(v('c') - v('e'));
    const ic = Math.abs(i('c'));
    if (vce > m.vceo) out.push({ key: 'vce', excess: vce / m.vceo, message: (w) => `${n} has ${formatSi(vce, 'V', 3)} between collector and emitter${w}, more than its ${formatSi(m.vceo, 'V')} rating.`, hint: 'Lower the supply voltage or choose a transistor with a higher VCEO.' });
    if (ic > m.icMax) out.push({ key: 'ic', excess: ic / m.icMax, message: (w) => `${n} carries ${formatSi(ic, 'A', 3)} collector current${w}, more than its ${formatSi(m.icMax, 'A')} rating.`, hint: 'Increase the collector (load) resistance, or choose a larger transistor.' });
  }
  if (pm.mos) {
    const m = pm.mos;
    const vds = Math.abs(v('d') - v('s'));
    const id = Math.abs(i('d'));
    if (vds > m.vds) out.push({ key: 'vds', excess: vds / m.vds, message: (w) => `${n} has ${formatSi(vds, 'V', 3)} between drain and source${w}, more than its ${formatSi(m.vds, 'V')} rating.`, hint: 'Lower the supply voltage or choose a MOSFET with a higher VDS rating.' });
    if (m.idMax && id > m.idMax) out.push({ key: 'id', excess: id / m.idMax, message: (w) => `${n} carries ${formatSi(id, 'A', 3)} drain current${w}, more than its ${formatSi(m.idMax!, 'A')} rating.`, hint: 'Increase the load resistance, or choose a larger MOSFET.' });
  }
  if (pm.opamp) {
    const m = pm.opamp;
    const vs = v('vp') - v('vn');
    if (vs > m.vsMax) out.push({ key: 'vsmax', excess: vs / m.vsMax, message: (w) => `${n} has a ${formatSi(vs, 'V', 3)} supply (V+ − V−)${w}, more than its ${formatSi(m.vsMax, 'V')} maximum.`, hint: 'Lower the supply voltage.' });
    if (vs < 0) out.push({ key: 'vsrev', excess: -vs, message: (w) => `${n}'s supply is reversed${w}: V+ is ${formatSi(-vs, 'V', 3)} below V−.`, hint: 'Swap the supply connections: V+ to the positive supply, V− to GND or the negative supply.' });
    else if (m.vsMin && vs < m.vsMin) out.push({ key: 'vsmin', excess: m.vsMin / Math.max(vs, 1e-3), message: (w) => `${n} has only ${formatSi(vs, 'V', 3)} supply${w}, below its ${formatSi(m.vsMin!, 'V')} minimum: a real op-amp would not work properly.`, hint: 'Raise the supply voltage.' });
    const io = -i('out');
    if (io >= 0.98 * m.isrc || -io >= 0.98 * m.isnk) {
      const lim = io > 0 ? m.isrc : m.isnk;
      out.push({ key: 'iout', excess: Math.abs(io) / lim, message: (w) => `${n}'s output is at its current limit (${formatSi(lim, 'A')})${w}: the load needs more current than the op-amp can ${io > 0 ? 'source' : 'sink'}.`, hint: 'Increase the load resistance, or add a transistor buffer.' });
    }
  }
  if (pm.timer) {
    const m = pm.timer;
    const vs = v('vcc') - v('gnd');
    if (vs > m.vsMax || vs < m.vsMin) out.push({ key: 'vs', excess: vs > m.vsMax ? vs / m.vsMax : m.vsMin / Math.max(vs, 1e-3), message: (w) => `${n} has a ${formatSi(vs, 'V', 3)} supply${w}, outside its ${formatSi(m.vsMin, 'V')} … ${formatSi(m.vsMax, 'V')} range.`, hint: 'Use a supply within the operating range.' });
    const io = Math.abs(i('out'));
    if (io > m.ioMax) out.push({ key: 'iout', excess: io / m.ioMax, message: (w) => `${n}'s output carries ${formatSi(io, 'A', 3)}${w}, more than its ${formatSi(m.ioMax, 'A')} rating.`, hint: 'Increase the load resistance (an LED needs a series resistor).' });
  }
  return out;
}
