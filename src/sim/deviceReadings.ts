// Readings of Milestone 4 devices: operating-state text and rating checks (DC and over a
// transient run). Pure. Ratings are the part's datasheet / model-card limits; they warn, never
// change the result.

import { OPAMP_UNITS, unitTerm, type PartModel } from './models/compile';
import { opampCurrentLimits, type OpAmpModel } from './models/catalog';
import { formatSi } from './models/values';
import { LOGIC_PINS, SEGMENTS } from './engine/logic';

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
  if (pm.opamp && pm.model === 'opamp2') {
    const used = pm.units ?? [];
    if (!used.length) return 'not used';
    return OPAMP_UNITS.map((u) => `${u}: ${used.includes(u) ? opampState(pm.opamp!, (t) => v(unitTerm(t, u)), (t) => i(unitTerm(t, u))) : 'not used'}`).join(' · ');
  }
  if (pm.opamp) return opampState(pm.opamp, v, i);
  if (pm.comparator) {
    // Open collector: ON = the transistor sinks current into pin 7 (output low), OFF = open.
    const ic = i('c');
    return ic > 1e-6 ? `output on (sinking ${formatSi(ic, 'A', 3)})` : 'output off (open collector)';
  }
  if (pm.timer) return v('out') - v('gnd') > (v('vcc') - v('gnd')) / 2 ? 'output high' : 'output low';
  if (pm.logic) return logicStateText(pm, v);
  return undefined;
}

/**
 * Logic IC state from its output voltages (the same text in DC and at any transient instant): an
 * output is high above half the supply. A 74HC595 with OE high reports its outputs off.
 */
export function logicStateText(pm: PartModel, v: TermV): string {
  const m = pm.logic!;
  const vss = v('vss');
  const half = (v('vdd') - vss) / 2;
  const hi = (t: string) => (v(t) - vss > half ? 1 : 0);
  const outs = LOGIC_PINS[m.part].outs;
  switch (m.part) {
    case 'cd4017': {
      const on = outs.slice(0, 10).filter((t) => hi(t));
      return on.length === 1 ? `count ${on[0].slice(1)} (${on[0].toUpperCase()} high)` : `${on.length ? on.map((t) => t.toUpperCase()).join(', ') : 'no output'} high`;
    }
    case 'cd4026': {
      if (!hi('deo')) return `display off (DISPLAY ENABLE low) · carry ${hi('co')}`;
      const lit = [...'abcdefg'].filter((t) => hi(t)).join('');
      const digit = SEGMENTS.indexOf(lit);
      return digit >= 0 ? `shows ${digit}` : `segments ${lit || 'none'}`;
    }
    case 'cd4013':
      return `Q1 = ${hi('q1')}, Q̄1 = ${hi('nq1')} · Q2 = ${hi('q2')}, Q̄2 = ${hi('nq2')}`;
    case 'cd4093':
      return `outputs ${['y1', 'y2', 'y3', 'y4'].map((t) => hi(t)).join(' ')} (gates A–D)`;
    case 'hc595': {
      const bits = outs.slice(0, 8).map((t) => hi(t)).join('');
      if (hi('oe')) return `outputs off (OE high) · QH′ = ${hi('qh2')}`;
      return `QA…QH = ${bits} · QH′ = ${hi('qh2')}`;
    }
  }
}

/** "V− + 3 V", "V+ − 1.5 V", "V−": a rail with a signed offset. */
const railOffset = (rail: 'V−' | 'V+', off: number) => {
  const a = Math.abs(off);
  if (a < 1e-9) return rail;
  return `${rail} ${off > 0 ? '+' : '−'} ${a >= 1 ? `${+a.toFixed(2)} V` : `${+(a * 1000).toFixed(0)} mV`}`;
};

function opampState(m: OpAmpModel, v: TermV, i: TermI): string {
  const io = -i('out');
  const [isrc, isnk] = opampCurrentLimits(m, v('vp') - v('vn'));
  if (io >= 0.98 * isrc || -io >= 0.98 * isnk) return 'output current limit';
  const vo = v('out');
  if (vo >= v('vp') - m.voh - 0.05) return 'output at + limit';
  if (vo <= v('vn') + m.vol + 0.05) return 'output at − limit';
  return 'linear';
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
    // A dual package: supply checks once, output and input checks per amplifier in use.
    const units = pm.model === 'opamp2' ? (pm.units ?? []) : [null];
    for (const u of units) {
      const tv = u ? (t: string) => v(unitTerm(t, u)) : v;
      const ti = u ? (t: string) => i(unitTerm(t, u)) : i;
      const who = u ? `${n} amplifier ${u}` : n;
      const key = (k: string) => (u ? `${u}:${k}` : k);
      const io = -ti('out');
      const [isrc, isnk] = opampCurrentLimits(m, tv('vp') - tv('vn'));
      if (io >= 0.98 * isrc || -io >= 0.98 * isnk) {
        const lim = io > 0 ? isrc : isnk;
        out.push({ key: key('iout'), excess: Math.abs(io) / lim, message: (w) => `${who}'s output is at its current limit (${formatSi(lim, 'A')})${w}: the load needs more current than the op-amp can ${io > 0 ? 'source' : 'sink'}.`, hint: 'Increase the load resistance, or add a transistor buffer.' });
      }
      if (m.cm) {
        // Stated input common-mode range: V− + lo … V+ + hi (the datasheet's range, 25 °C).
        const cm = m.cm;
        const lo = tv('vn') + cm.lo;
        const hi = tv('vp') + cm.hi;
        const range = `${railOffset('V−', cm.lo)} … ${railOffset('V+', cm.hi)}`;
        for (const [t, label] of [['inp', '+'], ['inn', '−']] as const) {
          const vin = tv(t);
          const beyond = vin > hi ? vin - hi : vin < lo ? lo - vin : 0;
          if (beyond <= 1e-3) continue;
          out.push({
            key: key(`cm-${t}`),
            excess: 1 + beyond,
            message: (w) =>
              `${who}'s ${label} input is at ${formatSi(vin, 'V', 3)}${w}, outside its input common-mode range (${range} = ${formatSi(lo, 'V', 3)} … ${formatSi(hi, 'V', 3)}). Its input stage does not work properly there; the simulation only limits the input to the range.`,
            hint: m.railToRail
              ? 'Keep both inputs within the supply rails (this op-amp accepts inputs slightly beyond them).'
              : `Keep both inputs inside the range: bias them at about half the supply, or raise the supply voltage. This op-amp is not rail-to-rail${cm.lo > 0 ? ': its inputs must stay above V−' : ''}.`,
          });
        }
      }
    }
    const vs = v('vp') - v('vn');
    if (vs > m.vsMax) out.push({ key: 'vsmax', excess: vs / m.vsMax, message: (w) => `${n} has a ${formatSi(vs, 'V', 3)} supply (V+ − V−)${w}, more than its ${formatSi(m.vsMax, 'V')} maximum.`, hint: 'Lower the supply voltage.' });
    if (vs < 0) out.push({ key: 'vsrev', excess: -vs, message: (w) => `${n}'s supply is reversed${w}: V+ is ${formatSi(-vs, 'V', 3)} below V−.`, hint: 'Swap the supply connections: V+ to the positive supply, V− to GND or the negative supply.' });
    else if (m.vsMin && vs < m.vsMin) out.push({ key: 'vsmin', excess: m.vsMin / Math.max(vs, 1e-3), message: (w) => `${n} has only ${formatSi(vs, 'V', 3)} supply${w}, below its ${formatSi(m.vsMin!, 'V')} minimum: a real op-amp would not work properly.`, hint: 'Raise the supply voltage.' });
  }
  if (pm.comparator) {
    const m = pm.comparator;
    const ic = i('c');
    if (ic > m.icMax) out.push({ key: 'ic', excess: ic / m.icMax, message: (w) => `${n}'s output sinks ${formatSi(ic, 'A', 3)}${w}, more than the ${formatSi(m.icMax, 'A')} it is specified for.`, hint: 'Use a larger pull-up / load resistance.' });
    const vc = v('c') - v('vn');
    if (vc > m.vcMax) out.push({ key: 'vc', excess: vc / m.vcMax, message: (w) => `${n}'s collector output is ${formatSi(vc, 'V', 3)} above V−${w}, more than its ${formatSi(m.vcMax, 'V')} rating.`, hint: 'Pull the output up to a lower voltage.' });
    const ve = v('e') - v('vn');
    if (ve > m.veMax) out.push({ key: 've', excess: ve / m.veMax, message: (w) => `${n}'s emitter output is ${formatSi(ve, 'V', 3)} above V−${w}, more than its ${formatSi(m.veMax, 'V')} rating.`, hint: 'Connect the emitter (pin 1) to GND or V−.' });
    const lo = v('vn') + m.cm.lo;
    const hi = v('vp') + m.cm.hi;
    for (const [t, label] of [['inp', '+'], ['inn', '−']] as const) {
      const vin = v(t);
      const beyond = vin > hi ? vin - hi : vin < lo ? lo - vin : 0;
      if (beyond <= 1e-3) continue;
      out.push({
        key: `cm-${t}`,
        excess: 1 + beyond,
        message: (w) => `${n}'s ${label} input is at ${formatSi(vin, 'V', 3)}${w}, outside its input common-mode range (${railOffset('V−', m.cm.lo)} … ${railOffset('V+', m.cm.hi)} = ${formatSi(lo, 'V', 3)} … ${formatSi(hi, 'V', 3)}). The simulation only limits the input to the range.`,
        hint: 'Keep both inputs inside the range (e.g. with a divider), or raise the supply.',
      });
    }
    const vs = v('vp') - v('vn');
    if (vs < 0) out.push({ key: 'vsrev', excess: -vs, message: (w) => `${n}'s supply is reversed${w}: V+ is ${formatSi(-vs, 'V', 3)} below V−.`, hint: 'Pin 8 to the positive supply, pin 4 to GND or the negative supply.' });
    else if (vs > m.vsMax || vs < m.vsMin) out.push({ key: 'vs', excess: vs > m.vsMax ? vs / m.vsMax : m.vsMin / Math.max(vs, 1e-3), message: (w) => `${n} has a ${formatSi(vs, 'V', 3)} supply${w}, outside its ${formatSi(m.vsMin, 'V')} … ${formatSi(m.vsMax, 'V')} range.`, hint: 'Use a supply within the operating range.' });
  }
  if (pm.logic) out.push(...logicRatings(pm, v, i));
  if (pm.timer) {
    const m = pm.timer;
    const vs = v('vcc') - v('gnd');
    if (vs > m.vsMax || vs < m.vsMin) out.push({ key: 'vs', excess: vs > m.vsMax ? vs / m.vsMax : m.vsMin / Math.max(vs, 1e-3), message: (w) => `${n} has a ${formatSi(vs, 'V', 3)} supply${w}, outside its ${formatSi(m.vsMin, 'V')} … ${formatSi(m.vsMax, 'V')} range.`, hint: 'Use a supply within the operating range.' });
    const io = Math.abs(i('out'));
    if (io > m.ioMax) out.push({ key: 'iout', excess: io / m.ioMax, message: (w) => `${n}'s output carries ${formatSi(io, 'A', 3)}${w}, more than its ${formatSi(m.ioMax, 'A')} rating.`, hint: 'Increase the load resistance (an LED needs a series resistor).' });
  }
  return out;
}

/** Supply range, inputs beyond the rails and output loading of a logic IC (datasheet limits). */
function logicRatings(pm: PartModel, v: TermV, i: TermI): RatingHit[] {
  const out: RatingHit[] = [];
  const m = pm.logic!;
  const n = pm.name;
  const vdd = v('vdd');
  const vss = v('vss');
  const vs = vdd - vss;
  if (vs < 0) out.push({ key: 'vsrev', excess: -vs, message: (w) => `${n}'s supply is reversed${w}: VDD is ${formatSi(-vs, 'V', 3)} below VSS.`, hint: `VDD (pin ${pm.terms!.vdd}) to the positive supply, VSS (pin ${pm.terms!.vss}) to GND.` });
  else if (vs > m.vsAbs) out.push({ key: 'vs', excess: vs / m.vsAbs, message: (w) => `${n} has a ${formatSi(vs, 'V', 3)} supply${w}, above its ${formatSi(m.vsAbs, 'V')} absolute maximum: a real ${m.name} would be destroyed. The simulated logic is not meaningful.`, hint: `Use a supply within ${m.vsMin} … ${m.vsMax} V.` });
  else if (vs > m.vsMax || vs < m.vsMin) out.push({ key: 'vs', excess: vs > m.vsMax ? vs / m.vsMax : m.vsMin / Math.max(vs, 1e-3), message: (w) => `${n} has a ${formatSi(vs, 'V', 3)} supply${w}, outside its ${formatSi(m.vsMin, 'V')} … ${formatSi(m.vsMax, 'V')} operating range: its behaviour is not specified there, so the simulated logic may not match a real part.`, hint: `Use a supply within ${m.vsMin} … ${m.vsMax} V${m.family === 'hc' ? ' (74HC: 2 … 6 V, e.g. 5 V)' : ''}.` });
  for (const t of LOGIC_PINS[m.part].ins) {
    const vin = v(t);
    const beyond = vin > vdd + 0.5 ? vin - vdd : vin < vss - 0.5 ? vss - vin : 0;
    if (!beyond) continue;
    out.push({
      key: `in-${t}`,
      excess: 1 + beyond,
      message: (w) => `${n}'s input pin ${pm.terms![t]} is at ${formatSi(vin, 'V', 3)}${w}, more than 0.5 V beyond its supply (${formatSi(vss, 'V', 3)} … ${formatSi(vdd, 'V', 3)}): its input protection diodes would conduct.`,
      hint: 'Drive logic inputs only between VSS and VDD (use the same supply for the driving circuit, or a series resistor / divider).',
    });
  }
  let supplyI = 0;
  for (const t of LOGIC_PINS[m.part].outs) {
    const io = i(t);
    const drop = io < 0 ? vdd - v(t) : v(t) - vss;
    supplyI += Math.abs(io);
    if (m.pOutMax !== undefined && Math.abs(io) * Math.max(drop, 0) > m.pOutMax) {
      const p = Math.abs(io) * drop;
      out.push({ key: `p-${t}`, excess: p / m.pOutMax, message: (w) => `${n}'s output pin ${pm.terms![t]} dissipates ${formatSi(p, 'W', 3)}${w}, more than the ${formatSi(m.pOutMax!, 'W')} rated per output transistor.`, hint: 'Increase the load resistance, or drive the load through a transistor.' });
    }
    if (m.ioMax !== undefined && Math.abs(io) > m.ioMax) {
      out.push({ key: `io-${t}`, excess: Math.abs(io) / m.ioMax, message: (w) => `${n}'s output pin ${pm.terms![t]} carries ${formatSi(Math.abs(io), 'A', 3)}${w}, more than its ${formatSi(m.ioMax!, 'A')} continuous rating.`, hint: 'Increase the series resistance of the load (an LED needs a resistor of a few hundred ohms).' });
    }
  }
  if (m.iSupplyMax !== undefined && supplyI > m.iSupplyMax) {
    out.push({ key: 'isupply', excess: supplyI / m.iSupplyMax, message: (w) => `${n}'s outputs together carry ${formatSi(supplyI, 'A', 3)}${w}, more than the ${formatSi(m.iSupplyMax!, 'A')} allowed through VCC / GND.`, hint: 'Reduce the load currents (larger LED resistors).' });
  }
  return out;
}
