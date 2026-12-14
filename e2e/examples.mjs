// Builds the three v0.9.0 example projects in the running app (Microsoft Edge via playwright-core),
// checks them, then saves each as .schematic.json and exports PNG + SVG through the normal UI.
//   node examples.mjs <app url> <output folder>
// Checks per example: every physical part is mounted with all pins in holes, every jumper end
// lands on a hole or an instrument terminal (or a corner of the same jumper), and no jumper end
// lands on another wire's interior. The circuits are described in examples/README.md.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'examples-out';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
await ctx.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
let failed = 0;
const check = (name, ok, info = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));

const RED = '#d83a32';
const BLACK = '#222222';
const YELLOW = '#e8b10c';
const GREEN = '#16a34a';
const ROWS = { J: -50, I: -40, H: -30, G: -20, F: -10, E: 20, D: 30, C: 40, B: 50, A: 60, TN: -90, TP: -80, BN: 90, BP: 100 };

/** Example definitions in world coordinates (boards at the origin). */
function build(kind) {
  const mid = kind === 'full' ? 32 : 15;
  const h = (id) => {
    const m = /^(TN|TP|BN|BP|[A-J])(\d+)$/.exec(id);
    return { x: (Number(m[2]) - mid) * 10, y: ROWS[m[1]] };
  };
  let n = 0;
  const comps = [];
  const wires = [];
  const texts = [];
  const C = (symbolId, x, y, o = {}) => {
    const c = { id: `${symbolId.replace(/[^a-z0-9]/g, '')}-${++n}`, symbolId, name: '', ref: o.ref ?? '', value: o.value ?? '', x, y, rotation: o.rotation ?? 0, mirror: false, showRef: false, showValue: false, ...o };
    comps.push(c);
    return c;
  };
  const J = (color, pts, capA = 'male', capB = 'male') => {
    for (let i = 0; i < pts.length - 1; i++) {
      const w = { id: `j${++n}`, a: { ...pts[i] }, b: { ...pts[i + 1] }, style: 'jumper', color };
      if (i === 0 && capA !== 'none') w.capA = capA;
      if (i === pts.length - 2 && capB !== 'none') w.capB = capB;
      wires.push(w);
    }
  };
  const T = (x, y, text, o = {}) => texts.push({ id: `t${++n}`, kind: 'text', x, y, text, size: o.size ?? 10, rotation: 0, ...o });
  return { h, C, J, T, comps, wires, texts };
}

const EXAMPLES = {
  'A-led-breadboard': () => {
    const e = build('half');
    const { h, C, J, T } = e;
    const board = C('bb-half-400', 0, 0, { ref: 'BB1' });
    C('eim-mego', -250, 0, { ref: 'PS1', config: { outputVoltage: 5 } }); // upright beside the board; terminals: red (−200, −90), black (−200, −80)
    J(RED, [{ x: -200, y: -90 }, { x: -170, y: -90 }, { x: -170, y: -50 }, h('J1')], 'clip', 'male'); // + into column 1
    J(BLACK, [{ x: -200, y: -80 }, { x: -180, y: -80 }, { x: -180, y: 90 }, h('BN2')], 'clip', 'male');
    C('bb-resistor', -120, h('F1').y, { ref: 'R1', value: '330' }); // F1 – F5
    C('bb-led', h('G5').x, h('G5').y, { ref: 'D1', value: 'Red', color: '#e5322d' }); // anode G5, cathode G6
    J(GREEN, [h('F6'), h('E6')]);
    J(BLACK, [h('A6'), h('BN6')]);
    T(-370, -260, 'Example A — LED on a breadboard', { size: 16, bold: true });
    T(-370, -238, 'MEGO 5 V (+) → column 1 → R1 330 Ω → LED anode (long lead, column 5); cathode (column 6) → jumpers → − rail.', { mount: board.id });
    T(-370, -224, 'LED current ≈ (5 V − 2 V) / 330 Ω ≈ 9 mA (red LED, illustrative).', { mount: board.id });
    return e;
  },
  'B-ne555-blinker': () => {
    const e = build('full');
    const { h, C, J, T } = e;
    const board = C('bb-full-830', 0, 0, { ref: 'BB1' });
    C('eim-mego', -410, 0, { ref: 'PS1', config: { outputVoltage: 5 } }); // upright beside the board; terminals: red (−360, −90), black (−360, −80)
    J(RED, [{ x: -360, y: -90 }, { x: -340, y: -90 }, { x: -340, y: -80 }, h('TP3')], 'clip', 'male');
    J(BLACK, [{ x: -360, y: -80 }, { x: -350, y: -80 }, { x: -350, y: 90 }, h('BN3')], 'clip', 'male');
    // NE555: pin 1 in E21 (1 GND, 2 TRIG, 3 OUT, 4 RESET along row E; 8 VCC … 5 CTRL along row F).
    C('bb-dip-8', h('E21').x, h('E21').y, { ref: 'U1', value: 'NE555' });
    J(RED, [h('J21'), h('TP21')]); // pin 8 VCC
    J(BLACK, [h('B21'), h('BN21')]); // pin 1 GND
    C('bb-resistor', h('I22').x, -60, { ref: 'R1', value: '10k', rotation: 90 }); // TP22 – I22: VCC – pin 7
    C('bb-resistor', -80, h('G22').y, { ref: 'R2', value: '47k' }); // G22 – G26: pin 7 – (col 26)
    J(YELLOW, [h('J26'), h('J23')]); // col 26 → pin 6 THR
    J(YELLOW, [h('D22'), { x: -130, y: 30 }, { x: -130, y: -30 }, h('H23')]); // pin 2 TRIG ↔ pin 6 THR
    J(YELLOW, [h('A22'), h('A18')]); // TRIG → column 18
    C('bb-cap-electrolytic', h('B18').x, h('B18').y, { ref: 'C1', value: '10µF', mirror: true }); // mirrored: + B18 (TRIG), − B17 (stripe side)
    J(BLACK, [h('A17'), h('BN17')]); // C1 − → GND
    J(RED, [h('D24'), { x: -70, y: 30 }, h('TP25')]); // pin 4 RESET → VCC
    C('bb-resistor', -70, h('C23').y, { ref: 'R3', value: '470' }); // C23 (OUT) – C27
    C('bb-led', h('B27').x, h('B27').y, { ref: 'D1', value: 'Red', color: '#e5322d' }); // anode B27, cathode B28
    J(BLACK, [h('A28'), h('BN28')]);
    T(-520, -280, 'Example B — NE555 LED blinker (astable)', { size: 16, bold: true });
    T(-520, -258, 'NE555 pins: 1 GND · 2 TRIG · 3 OUT · 4 RESET · 5 CTRL · 6 THR · 7 DIS · 8 VCC (pin 1 = E21, notch left).', { mount: board.id });
    T(-520, -244, 'R1 10 kΩ VCC–DIS, R2 47 kΩ DIS–THR, TRIG tied to THR, C1 10 µF TRIG–GND (column 18), RESET to VCC, OUT → R3 470 Ω → LED → GND.', { mount: board.id });
    T(-520, -230, 'f ≈ 1.44 / ((R1 + 2·R2) · C1) ≈ 1.4 Hz. CTRL (pin 5) is left open here; a 10 nF capacitor to GND is often added.', { mount: board.id });
    return e;
  },
  'C-mixed-instruments': () => {
    const e = build('half');
    const { h, C, J, T } = e;
    const board = C('bb-half-400', 0, 0, { ref: 'BB1' });
    C('eim-mego', -250, 0, { ref: 'PS1', config: { outputVoltage: 5 } }); // upright beside the board; terminals: red (−200, −90), black (−200, −80)
    J(RED, [{ x: -200, y: -90 }, { x: -170, y: -90 }, { x: -170, y: -80 }, h('TP2')], 'clip', 'male');
    J(BLACK, [{ x: -200, y: -80 }, { x: -190, y: -80 }, { x: -190, y: 90 }, h('BN2')], 'clip', 'male');
    C('bb-resistor', h('I22').x, -60, { ref: 'R1', value: '10k', rotation: 90 }); // TP22 – I22
    C('bb-resistor', 90, h('H22').y, { ref: 'R2', value: '10k' }); // H22 – H26
    J(GREEN, [h('F26'), h('E26')]);
    J(BLACK, [h('A26'), h('BN26')]);
    C('eim-vego', 250, -150, { ref: 'M1', config: { measurementMode: 'V', showReading: true, displayReading: '2.50' } });
    J(RED, [{ x: 220, y: -100 }, { x: 220, y: -20 }, h('G22')], 'clip', 'male');
    J(BLACK, [{ x: 250, y: -90 }, { x: 250, y: 90 }, h('BN30')], 'clip', 'male');
    C('eim-zoolark', -300, 230, { ref: 'M2', config: { instrumentMode: 'oscilloscope' } });
    J(YELLOW, [{ x: -240, y: 220 }, { x: 70, y: 220 }, h('F22')], 'clip', 'male');
    J(BLACK, [{ x: -240, y: 260 }, { x: -120, y: 260 }, h('BN3')], 'clip', 'male');
    T(-370, -260, 'Example C — supply, divider and two instruments', { size: 16, bold: true });
    T(-370, -238, 'MEGO 5 V feeds R1 10 kΩ + R2 10 kΩ in series; the midpoint (column 22) is 2.5 V.', { mount: board.id });
    T(-370, -224, 'VEGO (red lead + GND) and Zoolark CH1 + GND both connect to the midpoint with jumper wires.', { mount: board.id });
    T(-370, -210, 'Check the VEGO manual for which red terminal is the voltage input. Instrument readings are illustrative.', { mount: board.id });
    return e;
  },
};

for (const [name, make] of Object.entries(EXAMPLES)) {
  const e = make();
  const data = { components: e.comps, wires: e.wires, texts: e.texts };
  const res = await page.evaluate(({ components, wires, texts }) => {
    const s = window.__schematic.getState();
    // Mark mountable parts with a placeholder mount: the commit keeps it only when every pin sits
    // on a hole of the board, and fixes the hole id from pin 1.
    const board = components.find((c) => c.symbolId.startsWith('bb-') && s.getSym(c.symbolId).physical?.kind === 'breadboard');
    const comps = components.map((c) => (s.getSym(c.symbolId).physical?.kind === 'part' ? { ...c, mount: { board: board.id, hole: 'A1' } } : c));
    s.loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} });
    s.commit({ components: comps, wires, junctions: [], texts, shapes: [], symbols: {} });
    const doc = window.__schematic.getState().doc;
    const key = (p) => `${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`;
    const pinPos = (c) => {
      const sym = s.getSym(c.symbolId);
      return sym.pins.map((p) => {
        const x = c.mirror ? -p.x : p.x;
        const r = { 0: [x, p.y], 90: [p.y, -x], 180: [-x, -p.y], 270: [-p.y, x] }[c.rotation];
        return { x: r[0] + c.x, y: r[1] + c.y };
      });
    };
    const holes = new Set(pinPos(doc.components.find((c) => c.id === board.id)).map(key));
    const pins = new Set(doc.components.filter((c) => c.id !== board.id).flatMap(pinPos).map(key));
    const unmounted = doc.components.filter((c) => s.getSym(c.symbolId).physical?.kind === 'part' && !c.mount).map((c) => c.ref);
    const ends = new Map();
    for (const w of doc.wires) for (const p of [w.a, w.b]) ends.set(key(p), (ends.get(key(p)) ?? 0) + 1);
    const bad = [];
    for (const w of doc.wires) {
      for (const p of [w.a, w.b]) {
        const k = key(p);
        const free = ends.get(k) === 1;
        if (free && !holes.has(k) && !pins.has(k)) bad.push(`free end ${k}`);
        if (holes.has(k) && pins.has(k)) bad.push(`jumper and a part pin share hole ${k}`);
        for (const o of doc.wires) {
          if (o === w) continue;
          const onX = o.a.x === o.b.x && p.x === o.a.x && p.y > Math.min(o.a.y, o.b.y) && p.y < Math.max(o.a.y, o.b.y);
          const onY = o.a.y === o.b.y && p.y === o.a.y && p.x > Math.min(o.a.x, o.b.x) && p.x < Math.max(o.a.x, o.b.x);
          if (onX || onY) bad.push(`end ${k} on another wire`);
        }
      }
    }
    // Two part pins in one hole would be physically impossible.
    const partPins = doc.components.filter((c) => c.id !== board.id && s.getSym(c.symbolId).physical).flatMap(pinPos).map(key);
    const dup = partPins.filter((k, i) => partPins.indexOf(k) !== i);
    return { unmounted, bad, dup, parts: doc.components.length, wires: doc.wires.length };
  }, data);
  check(`${name}: every physical part mounted`, res.unmounted.length === 0, res.unmounted.join(' '));
  check(`${name}: every jumper end in a hole or on a terminal, none on another wire`, res.bad.length === 0, res.bad.slice(0, 4).join('; '));
  check(`${name}: no two leads share a hole`, res.dup.length === 0, res.dup.join(' '));
  await page.keyboard.press('Home');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `${name}-editor.png`) });
  const [saveDl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  await saveDl.saveAs(path.join(OUT, `${name}.schematic.json`));
  for (const fmt of ['PNG', 'SVG']) {
    await page.keyboard.press('Control+e');
    await page.waitForSelector('[data-testid=export-go]');
    await page.click(`button:text-is("${fmt}")`);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
    await dl.saveAs(path.join(OUT, `${name}.${fmt.toLowerCase()}`));
  }
  console.log(`      ${name}: ${res.parts} components, ${res.wires} jumper segments`);
}
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
