// Independent reference values for the V2 Milestone 4 analog models, computed with LTspice.
//
//   node scripts/ltspice-reference.mjs        (Windows, LTspice installed in the default place)
//
// Writes src/sim/fixtures/ltspice-reference.json: plain numbers only. The netlists below are our
// own; transistors use inline .model lines with exactly the parameters of src/sim/models/catalog.ts
// (so LTspice, an independent solver, evaluates the same equations), and the 555 reference uses
// LTspice's own NE555 macromodel from the local installation (a fully independent model). No
// LTspice library file is copied into this repository. src/sim/analog.test.ts compares the
// simulator with these values; it does not need LTspice.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EXE = process.env.LTSPICE ?? path.join(process.env.LOCALAPPDATA ?? '', 'Programs/ADI/LTspice/LTspice.exe');
const OUT = 'src/sim/fixtures/ltspice-reference.json';

const Q2N3904 = '.model Q2N3904 NPN(IS=1e-14 BF=300 BR=4 VAF=100 IKF=0.4 RB=20 RC=0.1 RE=0.1)';
const Q2N3906 = '.model Q2N3906 PNP(IS=1e-14 BF=200 BR=4 VAF=100 IKF=0.4 RB=20 RC=0.1 RE=0.1)';
const QBC547B =
  '.model QBC547B NPN(IS=2.39E-14 NF=1.008 ISE=3.545E-15 NE=1.541 BF=294.3 IKF=0.1357 VAF=63.2 NR=1.004 ISC=6.272E-14 NC=1.243 BR=7.946 IKR=0.1144 VAR=25.9 RB=1 RE=0.4683 RC=0.85)';
const QBC557B =
  '.model QBC557B PNP(IS=3.83E-14 NF=1.008 ISE=1.22E-14 NE=1.528 BF=344.4 IKF=0.08039 VAF=21.11 NR=1.005 ISC=2.85E-13 NC=1.28 BR=14.84 IKR=0.047 VAR=32.02 RB=1 RE=0.6202 RC=0.5713)';
const M2N7000 = '.model M2N7000 VDMOS(Vto=2.1 Kp=0.105 ksubthres=0 Is=1e-30)';
const M2N7002 = '.model M2N7002 VDMOS(Vto=1.6 Kp=.17 mtriode=1.25 Rs=.75 Rd=0 Rb=.14 Is=.04p ksubthres=0)';
const MIRF530 = '.model MIRF530 VDMOS(Vto=4 Kp=5 lambda=.01 Rd=50m Rs=12m Rb=60m Is=52p ksubthres=0)';
const MBSS84 = '.model MBSS84 VDMOS(pchan Vto=-2.1 Kp=.2 Rd=2.4 Rs=1.8 Rb=3 Is=2p ksubthres=0)';

const op = (body, meas) => `* ref\n${body}\n.tran 0 1u 0 1u\n${meas.map((m) => `.meas tran ${m[0]} FIND ${m[1]} AT 1u`).join('\n')}\n.end\n`;

/** name → netlist (every .meas becomes a value). */
const CIRCUITS = {
  bjt_ce_bias: op(
    `V1 vcc 0 12\nR1 vcc b 47k\nR2 b 0 10k\nRC vcc c 2.2k\nRE e 0 1k\nQ1 c b e Q2N3904\n${Q2N3904}`,
    [['vc', 'V(c)'], ['vb', 'V(b)'], ['ve', 'V(e)'], ['ic', 'Ic(Q1)']],
  ),
  bjt_switch: op(`V1 vcc 0 5\nVIN in 0 5\nRB in b 1k\nRC vcc c 470\nQ1 c b 0 Q2N3904\n${Q2N3904}`, [['vc', 'V(c)'], ['ib', 'Ib(Q1)'], ['ic', 'Ic(Q1)']]),
  bjt_pnp: op(`V1 vcc 0 5\nRB b 0 47k\nRC c 0 1k\nQ1 c b vcc Q2N3906\n${Q2N3906}`, [['vc', 'V(c)'], ['vb', 'V(b)']]),
  bjt_bc547b: op(
    `V1 vcc 0 12\nR1 vcc b 47k\nR2 b 0 10k\nRC vcc c 2.2k\nRE e 0 1k\nQ1 c b e QBC547B\n${QBC547B}`,
    [['vc', 'V(c)'], ['ve', 'V(e)']],
  ),
  bjt_bc557b: op(`V1 vcc 0 9\nRB b 0 100k\nRC c 0 2.2k\nQ1 c b vcc QBC557B\n${QBC557B}`, [['vc', 'V(c)'], ['vb', 'V(b)']]),
  mos_2n7000: op(`V1 vdd 0 12\nVG g 0 3\nRD vdd d 1k\nM1 d g 0 M2N7000\n${M2N7000}`, [['vd', 'V(d)']]),
  mos_2n7002: op(`V1 vdd 0 12\nVG g 0 5\nRD vdd d 100\nM1 d g 0 M2N7002\n${M2N7002}`, [['vd', 'V(d)']]),
  mos_irf530: op(`V1 vdd 0 12\nVG g 0 5\nRD vdd d 10\nM1 d g 0 MIRF530\n${MIRF530}`, [['vd', 'V(d)']]),
  mos_bss84: op(`V1 vcc 0 5\nVG g 0 0\nRD d 0 100\nM1 d g vcc MBSS84\n${MBSS84}`, [['vd', 'V(d)']]),
  mos_body: op(`VG g 0 0\nI1 d 0 0.1\nM1 d g 0 MIRF530\n${MIRF530}`, [['vd', 'V(d)']]),
  // Common-emitter stage with a coupling capacitor: 100 mV, 1 kHz in; gain ≈ −RC / RE.
  ce_amp_tran:
    `* ref\nV1 vcc 0 12\nVS s 0 SINE(0 0.1 1k)\nCIN s b 10u\nR1 vcc b 47k\nR2 b 0 10k\nRC vcc c 2.2k\nRE e 0 1k\nQ1 c b e Q2N3904\n${Q2N3904}\n` +
    `.tran 0 20m 0 2u\n.meas tran vmax MAX V(c) FROM 15m TO 20m\n.meas tran vmin MIN V(c) FROM 15m TO 20m\n.end\n`,
  // Sallen–Key unity-gain low-pass (R 10k, 10k; C1 22n feedback, C2 10n) with a single-pole
  // op-amp core equal to the LM358 model in its linear range (A0 1e5, GBW 0.7 MHz), 1073 Hz sine.
  sallen_key_tran:
    `* ref\nVS s 0 SINE(0 1 1073)\nR1 s a 10k\nR2 a p 10k\nC1 a out 22n\nC2 p 0 10n\n` +
    `G1 0 x p out ${2 * Math.PI * 0.7e6 * 1e-9}\nR0 x 0 ${1e5 / (2 * Math.PI * 0.7e6 * 1e-9)}\nC0 x 0 1n\nE1 out 0 x 0 1\n` +
    `.tran 0 20m 0 1u\n.meas tran vmax MAX V(out) FROM 15m TO 20m\n.meas tran vmin MIN V(out) FROM 15m TO 20m\n.end\n`,
  // 555 astable with LTspice's own NE555 macromodel: 9 V, R1 1k, R2 10k, C 100n.
  ne555_astable:
    `* ref\nV1 vcc 0 9\nR1 vcc dis 1k\nR2 dis thr 10k\nC1 thr 0 100n\nC2 cv 0 10n\nXU1 0 thr out vcc cv thr dis vcc NE555\nRL out 0 10k\n.lib NE555.sub\n` +
    `.tran 0 20m 0 0.5u\n.meas tran tr1 WHEN V(out)=4.5 RISE=5\n.meas tran tr2 WHEN V(out)=4.5 RISE=10\n.meas tran tf1 WHEN V(out)=4.5 FALL=5\n.end\n`,
  // 555 monostable: R 10k, C 100n, triggered by a 10 µs low pulse at 1 ms.
  ne555_monostable:
    `* ref\nV1 vcc 0 9\nVT trig 0 PULSE(9 0 1m 1n 1n 10u 10m)\nRA vcc thr 10k\nC1 thr 0 100n\nC2 cv 0 10n\nXU1 0 trig out vcc cv thr thr vcc NE555\nRL out 0 10k\n.lib NE555.sub\n` +
    `.tran 0 4m 0 0.5u\n.meas tran tr WHEN V(out)=4.5 RISE=1\n.meas tran tf WHEN V(out)=4.5 FALL=1 TD=1.0005m\n.end\n`,
};

function run(name, net) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltref-'));
  const f = path.join(dir, `${name}.net`);
  fs.writeFileSync(f, net);
  execFileSync(EXE, ['-b', f], { timeout: 300000 });
  const log = fs.readFileSync(f.replace(/\.net$/, '.log')).toString('latin1').replace(/\0/g, '');
  fs.rmSync(dir, { recursive: true, force: true });
  const out = {};
  // FIND: name: expr=value at t; WHEN: name: expr=level AT time (the time is the result).
  for (const m of log.matchAll(/^(\w+):\s*[^=\n]*=\s*([-+0-9.eE]+)(?:\s+AT\s+([-+0-9.eE]+))?/gm)) out[m[1]] = /WHEN/i.test(net.split('\n').find((l) => l.includes(` ${m[1]} `)) ?? '') ? +m[3] : +m[2];
  if (!Object.keys(out).length) throw new Error(`${name}: no results\n${log}`);
  return out;
}

const version = (() => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ltver-'));
  const f = path.join(d, 'v.net');
  fs.writeFileSync(f, '* v\nV1 a 0 1\nR1 a 0 1\n.tran 0 1u 0 1u\n.end\n');
  execFileSync(EXE, ['-b', f]);
  const v = /LTspice [^\r\n]+/.exec(fs.readFileSync(f.replace(/\.net$/, '.log')).toString('latin1').replace(/\0/g, ''))?.[0] ?? 'LTspice';
  fs.rmSync(d, { recursive: true, force: true });
  return v;
})();

const results = {};
for (const [name, net] of Object.entries(CIRCUITS)) {
  results[name] = run(name, net);
  console.log(name, results[name]);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ generator: 'scripts/ltspice-reference.mjs', simulator: version, results }, null, 2) + '\n');
console.log(`wrote ${OUT}`);
