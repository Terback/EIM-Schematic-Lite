// Builds the v0.9.4 visual acceptance examples A–E in the running app (Microsoft Edge via
// playwright-core), checks them, saves each as an editable .schematic.json and exports PNG + SVG
// through the normal UI, plus an editor screenshot.
//   node review-v094.mjs <app url> <output folder>
// A  Stretched leads on a breadboard: LED across rows, electrolytic across the centre channel,
//    resistor, ceramic, TO-92, the 2.5D microphone and buzzer, the microSD module seated.
// B  Modules and Block Diagrams: ESP-01S and microSD (Board View + Block Diagram), boards and
//    generic modules with white bodies over a coloured background, junction dots in front of and
//    behind a block.
// C  Text boxes: Auto wrap, Fit to box and Manual with the same paragraph; Chinese text, a URL,
//    vertical alignment and padding.
// D  Instruments: MEGO 3.3 V and 24 V; VEGO four-digit readings in Ω / kΩ / MΩ, mA, A, V and OL.
// E  Continuous jumper drawing through the UI: Free Curve, Angled and Orthogonal jumpers whose
//    bends sit over holes and other wires; each connects only at its two ends.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'review-v094';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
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
await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).includes('esp-01s-board'));

// In-page builder: components, wires, texts and shapes in world coordinates; pins by id.
await page.evaluate(() => {
  window.__B = () => {
    const s = window.__schematic.getState();
    const lib = s.officialLibrary;
    const comps = [];
    const wires = [];
    const texts = [];
    const shapes = [];
    const used = {};
    let n = 0;
    const sym = (id) => s.getSym(id);
    const C = (symbolId, x, y, o = {}) => {
      const c = { id: `${symbolId.replace(/[^a-z0-9]/g, '')}-${++n}`, symbolId, name: '', ref: o.ref ?? '', value: o.value ?? '', x, y, rotation: 0, mirror: false, showRef: !!o.ref, showValue: false, ...o };
      comps.push(c);
      if (lib[symbolId]) used[symbolId] = lib[symbolId];
      return c;
    };
    /** World position of a pin (rotation counter-clockwise, no mirror, scale 1). */
    const P = (c, pinId) => {
      const p = sym(c.symbolId).pins.find((q) => q.id === pinId);
      if (!p) throw new Error(`${c.symbolId}: no pin ${pinId}`);
      const r = { 0: [p.x, p.y], 90: [p.y, -p.x], 180: [-p.x, -p.y], 270: [-p.y, p.x] }[c.rotation ?? 0];
      return { x: c.x + r[0], y: c.y + r[1] };
    };
    /** Jumper: orthogonal run through pts (default) or one flexible wire (route + bend points). */
    const J = (color, pts, o = {}) => {
      const { capA = 'male', capB = 'male', route, ...rest } = o;
      if (route) {
        wires.push({ id: `j${++n}`, a: pts[0], b: pts.at(-1), style: 'jumper', color, route, via: pts.slice(1, -1), ...(capA !== 'none' ? { capA } : {}), ...(capB !== 'none' ? { capB } : {}), ...rest });
        return;
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const w = { id: `j${++n}`, a: pts[i], b: pts[i + 1], style: 'jumper', color };
        if (i === 0 && capA !== 'none') w.capA = capA;
        if (i === pts.length - 2 && capB !== 'none') w.capB = capB;
        wires.push(w);
      }
    };
    /** Schematic wire path through pts (orthogonal segments). */
    const W = (pts) => {
      for (let i = 0; i < pts.length - 1; i++) wires.push({ id: `w${++n}`, a: pts[i], b: pts[i + 1] });
    };
    const T = (x, y, text, o = {}) => texts.push({ id: `t${++n}`, kind: 'text', x, y, text, size: o.size ?? 10, rotation: 0, ...o });
    const L = (x, y, text) => texts.push({ id: `l${++n}`, kind: 'label', x, y, text, size: 10, rotation: 0 });
    const A = (x1, y1, x2, y2, color = '#e53935') =>
      shapes.push({ id: `a${++n}`, type: 'line', x: x1, y: y1, w: x2 - x1, h: y2 - y1, rotation: 0, stroke: color, strokeWidth: 2, dash: 'solid', fill: null, fillOpacity: 0, layer: 'front', arrowEnd: true });
    /** Breadboard hole of a half-size board at (bx, by). */
    const ROWS = { J: -50, I: -40, H: -30, G: -20, F: -10, E: 20, D: 30, C: 40, B: 50, A: 60, TN: -90, TP: -80, BN: 90, BP: 100 };
    const H = (board, id) => {
      const m = /^(TN|TP|BN|BP|[A-J])(\d+)$/.exec(id);
      return { x: board.x + (Number(m[2]) - 15) * 10, y: board.y + ROWS[m[1]] };
    };
    /** Place a module so that its pin `pinId` sits at world point `at`. */
    const seat = (symbolId, pinId, at, o = {}) => {
      const p = sym(symbolId).pins.find((q) => q.id === pinId);
      return C(symbolId, at.x - p.x, at.y - p.y, o);
    };
    const commit = (keep = {}) => {
      s.loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} });
      const base = { components: comps, wires, junctions: [], texts, shapes, symbols: used, ...keep };
      window.__schematic.getState().commit(base);
    };
    return { s, C, P, J, W, T, L, A, H, seat, commit, comps, wires, texts, shapes };
  };
});

const fit = async () => {
  await page.mouse.move(5, 5);
  await page.keyboard.press('Home');
  await page.waitForTimeout(400);
};
const save = async (name) => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  await dl.saveAs(path.join(OUT, `${name}.schematic.json`));
};
const exportAs = async (name, fmt, region) => {
  await page.keyboard.press('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  if (region) {
    await page.click('[data-testid=export-area-region]');
    await page.waitForTimeout(150);
    const remembered = (await page.locator('[data-testid=export-region-info]').count()) > 0 && !(await page.evaluate(() => window.__schematic.getState().tool.kind === 'region'));
    if (!remembered) {
    await page.waitForFunction(() => window.__schematic.getState().tool.kind === 'region');
    const v = await page.evaluate(() => window.__schematic.getState().view);
    const box = await page.locator('[data-testid=canvas]').boundingBox();
    const scr = (p) => ({ x: box.x + v.offsetX + p.x * v.zoom, y: box.y + v.offsetY + p.y * v.zoom });
    const p = scr(region.a);
    const q = scr(region.b);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(q.x, q.y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.press('Enter');
    }
    await page.waitForSelector('[data-testid=export-region-info]');
  } else if (await page.locator('[data-testid=export-area-drawing]').count()) {
    await page.click('[data-testid=export-area-drawing]');
  }
  await page.click(`button:text-is("${fmt}")`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  const file = path.join(OUT, `${name}.${fmt.toLowerCase()}`);
  await dl.saveAs(file);
  return file;
};
const outputs = async (name) => {
  await fit();
  await page.screenshot({ path: path.join(OUT, `${name}-editor.png`) });
  await save(name);
  const png = await exportAs(name, 'PNG');
  const svg = await exportAs(name, 'SVG');
  return { png, svg };
};
/** Every flexible / jumper wire end lies on a pin or hole of some component (geometric check). */
const endsOnPins = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    const key = (p) => `${Math.round(p.x * 1000) / 1000},${Math.round(p.y * 1000) / 1000}`;
    const pins = new Set();
    for (const c of s.doc.components) {
      const d = s.getSym(c.symbolId);
      for (const p of d.pins) {
        const x = c.mirror ? -p.x : p.x;
        const r = { 0: [x, p.y], 90: [p.y, -x], 180: [-x, -p.y], 270: [-p.y, x] }[c.rotation ?? 0];
        pins.add(key({ x: c.x + r[0], y: c.y + r[1] }));
      }
    }
    const labels = new Set(s.doc.texts.filter((t) => t.kind === 'label').map(key));
    const ends = new Map();
    for (const w of s.doc.wires) for (const p of [w.a, w.b]) ends.set(key(p), (ends.get(key(p)) ?? 0) + 1);
    const bad = [];
    for (const w of s.doc.wires) for (const p of [w.a, w.b]) if (ends.get(key(p)) === 1 && !pins.has(key(p)) && !labels.has(key(p))) bad.push(key(p));
    return bad;
  });

// ═══════ Example A — Stretched leads ═══════
{
  const res = await page.evaluate(() => {
    const { C, P, J, T, H, seat, commit } = window.__B();
    const bb = C('bb-half-400', 0, 0, { ref: 'BB1' });
    const on = { board: bb.id, hole: 'A1' };
    /** Lead tip of `pin` moved to world point `to` (rotation 0: local = world − position). */
    const lead = (c, pin, to) => (c.leads = { ...(c.leads ?? {}), [pin]: { x: to.x - c.x, y: to.y - c.y } });
    // LED: anode E10, cathode stretched two rows down and one column right (C12).
    const led = C('bb-led', H(bb, 'E10').x, H(bb, 'E10').y, { ref: 'D1', value: 'Red', color: '#e5322d', mount: on, showRef: true });
    lead(led, '2', H(bb, 'C12'));
    // Electrolytic across the centre channel: + in E5, − stretched to F7.
    const ce = C('bb-cap-electrolytic', H(bb, 'E5').x, H(bb, 'E5').y, { ref: 'C1', value: '100µF', mount: on, showRef: true });
    lead(ce, '2', H(bb, 'F7'));
    // Resistor D16–D20, right lead stretched to D24.
    const r = C('bb-resistor', H(bb, 'D18').x, H(bb, 'D18').y, { ref: 'R1', value: '4.7k', mount: on, showRef: true });
    lead(r, '2', H(bb, 'D24'));
    // Ceramic A27–A29, left lead pulled up to C25.
    const cc = C('bb-cap-ceramic', H(bb, 'A28').x, H(bb, 'A28').y, { ref: 'C2', value: '100nF', mount: on, showRef: true });
    lead(cc, '1', H(bb, 'C25'));
    // TO-92 G19–G21, pin 3 spread to I23.
    const q = C('bb-to92', H(bb, 'G20').x, H(bb, 'G20').y, { ref: 'Q1', value: '2N3904', mount: on, showRef: true });
    lead(q, '3', H(bb, 'I23'));
    // Unstretched diode, microphone and buzzer (2.5D artwork), microSD module on row J.
    C('bb-diode', H(bb, 'B3').x, H(bb, 'B3').y, { ref: 'D2', value: '1N4148', mount: on });
    C('bb-microphone', H(bb, 'H27').x, H(bb, 'H27').y, { ref: 'MK1', mount: on, showRef: true });
    C('bb-buzzer', H(bb, 'I2').x, H(bb, 'I2').y, { ref: 'BZ1', mount: on, showRef: true });
    const sd = seat('microsd-module-board', 'vcc', H(bb, 'J8'), { ref: 'U1', mount: on });
    J('#16a34a', [H(bb, 'A12'), { x: H(bb, 'A12').x, y: 75 }, { x: H(bb, 'A16').x, y: 75 }, H(bb, 'A16')]);
    J('#2563eb', [H(bb, 'B24'), { x: H(bb, 'B24').x + 15, y: 90 }, H(bb, 'B27')], { route: 'curve' });
    T(-160, -250, 'Example A — Stretched leads (v0.9.4)', { size: 16, bold: true });
    T(-160, -232, 'LED D1 cathode E11 → C12, C1 − across the channel E6 → F7, R1 D20 → D24, C2 A27 → C25, Q1 pin 3 G21 → I23: every tip in a real hole.');
    T(-160, -218, 'The bodies are not stretched. Microphone and buzzer: 2.5D artwork; microSD module seated on row J (VCC J8 … GND J13).');
    commit();
    const doc = window.__schematic.getState().doc;
    return doc.components.filter((c) => c.symbolId !== 'bb-half-400').map((c) => [c.ref, !!c.mount, c.leads ? Object.keys(c.leads).join('') : '']);
  });
  check('A: every part (stretched or not) still seated', res.every(([, m]) => m), JSON.stringify(res));
  check('A: stretched leads kept', res.filter(([, , l]) => l).length === 5, JSON.stringify(res));
  check('A: every wire end on a pin or hole', (await endsOnPins()).length === 0, (await endsOnPins()).join(' '));
  await outputs('A-stretched-leads');
}

// ═══════ Example B — Modules and Block Diagrams ═══════
{
  const res = await page.evaluate(() => {
    const { C, P, W, T, L, commit, shapes } = window.__B();
    // A coloured background behind the blocks shows their solid white bodies.
    shapes.push({ id: 'bg', type: 'rect', x: -420, y: -60, w: 1020, h: 760, rotation: 0, stroke: null, strokeWidth: 1, dash: 'solid', fill: '#fde68a', fillOpacity: 1, layer: 'back' });
    C('esp-01s-board', -330, 60, { ref: 'U1' });
    const eb = C('esp-01s-block', -150, 60, { ref: 'U1' });
    C('microsd-module-board', 20, 60, { ref: 'U2' });
    const sb = C('microsd-module-block', 210, 60, { ref: 'U2' });
    const gi = C('std-generic-i2c-module', 380, 40, { ref: 'U3' });
    const gs = C('std-generic-sensor-module', 520, 40, { ref: 'U4' });
    C('arduino-uno-block', -300, 420, { ref: 'U5' });
    C('eim-stepico-block', 60, 470, { ref: 'U6' });
    // Labels on the ESP-01S block and microSD block power pins.
    for (const [c, id, name] of [[eb, 'vcc', '3V3'], [eb, 'gnd', 'GND'], [sb, 'vcc', 'VCC'], [sb, 'gnd', 'GND']]) {
      const p = P(c, id);
      const dx = p.x < c.x ? -30 : 30;
      W([p, { x: p.x + dx, y: p.y }]);
      L(p.x + dx, p.y, name);
    }
    // Junction in front (default) and behind the generic sensor block (its wires sent to the back).
    const t1 = P(gi, '1');
    W([{ x: t1.x - 60, y: t1.y }, { x: t1.x - 30, y: t1.y }]);
    W([{ x: t1.x - 30, y: t1.y }, t1]);
    W([{ x: t1.x - 30, y: t1.y }, { x: t1.x - 30, y: t1.y + 60 }]);
    const n0 = window.__B ? 0 : 0;
    const c = { x: gs.x, y: gs.y };
    const back = [
      { id: 'kb1', a: { x: c.x - 60, y: c.y }, b: { x: c.x, y: c.y }, z: -5 },
      { id: 'kb2', a: { x: c.x, y: c.y }, b: { x: c.x + 60, y: c.y }, z: -5 },
      { id: 'kb3', a: { x: c.x, y: c.y }, b: { x: c.x, y: c.y + 80 }, z: -5 },
    ];
    T(-420, -120, 'Example B — Modules and Block Diagrams (v0.9.4)', { size: 16, bold: true });
    T(-420, -102, 'ESP-01S (ESP8266) and MicroSD Card Module: Board View + Block Diagram from one pin map. Block Diagrams have a solid white body (here over a yellow background).');
    T(-420, -88, 'Right: a junction in front of the I²C module (default), and one whose wires were sent behind the sensor module — its dot is hidden with them.');
    commit();
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, wires: [...s.doc.wires, ...back] });
    void n0;
    return Object.values(s.officialLibrary).filter((x) => x.representation === 'block').every((x) => x.body.includes('fill="#ffffff"'));
  });
  check('B: every Block Diagram has a white body', res);
  const html = await page.locator('[data-testid=canvas]').innerHTML();
  const dot = html.indexOf('<circle cx="520" cy="40"');
  check('B: the junction behind the sensor module is drawn before (under) it', dot >= 0 && dot < html.lastIndexOf('std-generic-sensor-module'), String(dot));
  await outputs('B-modules-and-block-diagrams');
}

// ═══════ Example C — Text boxes ═══════
{
  await page.evaluate(() => {
    const { T, commit, shapes } = window.__B();
    const PARA = 'A text box wraps its paragraph to the width you draw. Resize the box and the lines reflow; the stored text keeps only the line breaks you typed.';
    const box = (id, x, y, w, h, label, o = {}) =>
      shapes.push({ id, type: 'textbox', x, y, w, h, rotation: 0, stroke: '#64748b', strokeWidth: 1, dash: 'solid', fill: '#f8fafc', fillOpacity: 1, layer: 'front', radius: 4, label: { size: 12, color: '#1f2937', align: 'left', ...label }, ...o });
    box('wrap', 0, 0, 200, 110, { text: PARA, layout: 'wrap', valign: 'top' });
    box('fit', 230, 0, 200, 70, { text: PARA, layout: 'fit', valign: 'middle' });
    box('manual', 460, 0, 200, 110, { text: 'Manual keeps the lines\nexactly as typed,\nlike text boxes from v0.9.3.' });
    box('zh', 0, 140, 200, 90, { text: '中文段落会按字符自动换行，标点不会出现在行首。混合 English 文本也可以。', layout: 'wrap', valign: 'top' });
    box('url', 230, 140, 200, 90, { text: 'Online: https://terback.github.io/EIM-Schematic-Lite/ and a verylongwordwithoutanyspacesatall', layout: 'wrap', valign: 'top', font: 'mono', size: 10 });
    box('align', 460, 140, 200, 90, { text: 'Centred, bottom, 12 px padding', layout: 'wrap', valign: 'bottom', align: 'center', padding: 12, bold: true });
    box('over', 0, 260, 200, 40, { text: PARA, layout: 'wrap', valign: 'top' });
    box('fit2', 230, 260, 200, 40, { text: PARA, layout: 'fit', size: 14 });
    T(0, -40, 'Example C — Text boxes (v0.9.4)', { size: 16, bold: true });
    T(0, -24, 'Auto wrap (top) · Fit to box (shrinks only as needed) · Manual (as typed) · Chinese · URL / long word (monospace) · alignment and padding.');
    T(0, 380, 'Bottom left: Auto wrap text taller than its box continues below it (the editor shows a red marker); bottom middle: the same text with Fit to box.');
    commit();
  });
  const n = await page.locator('[data-testid=textbox-overflow]').count();
  check('C: the overflowing Auto wrap box shows the editor marker (only that one)', n === 1, String(n));
  await outputs('C-text-boxes');
}

// ═══════ Example D — Instruments ═══════
{
  await page.evaluate(() => {
    const { C, T, commit } = window.__B();
    C('eim-mego', 0, 0, { ref: 'PS1', config: { outputVoltage: 3.3 } });
    C('eim-mego', 300, 0, { ref: 'PS2', config: { outputVoltage: 24 } });
    const vego = [
      ['Ω', '2200'],
      ['Ω', '1000000'],
      ['Ω', '999.95'],
      ['mA', '12.34'],
      ['A', '-1.5'],
      ['V', '12.345'],
      ['V', '99999'],
    ];
    vego.forEach(([m, r], i) => C('eim-vego', (i % 4) * 230, 330 + Math.floor(i / 4) * 330, { ref: `M${i + 1}`, config: { measurementMode: m, showReading: true, displayReading: r } }));
    T(-100, -200, 'Example D — MEGO 3–24 V and VEGO four-digit display (v0.9.4)', { size: 16, bold: true });
    T(-100, -182, 'MEGO 3.3 V and 24 V (the range ends). VEGO: 2200 Ω → 2.2 kΩ, 1 MΩ, 999.95 Ω → 1 kΩ (rounding carries), 12.34 mA, −1.5 A, 12.345 V → 12.35, 99999 V → OL.');
    commit();
  });
  await outputs('D-instruments');
}

// ═══════ Example E — Continuous jumper drawing (drawn through the UI, as a user would) ═══════
{
  const holes = await page.evaluate(() => {
    const { C, H, T, J, commit } = window.__B();
    const bb = C('bb-half-400', 0, 0, { ref: 'BB1' });
    const on = { board: bb.id, hole: 'A1' };
    C('bb-resistor', H(bb, 'D12').x, H(bb, 'D12').y, { ref: 'R1', value: '220Ω', mount: on, showRef: true });
    C('bb-led', H(bb, 'E22').x, H(bb, 'E22').y, { ref: 'D1', value: 'Red', color: '#e5322d', mount: on, showRef: true });
    // An existing (Quick connect, orthogonal) jumper that the new wires cross.
    J('#f59e0b', [H(bb, 'F6'), H(bb, 'J6')]);
    J('#f59e0b', [H(bb, 'A16'), H(bb, 'A19')]);
    T(-160, -150, 'Example E — Continuous jumper drawing (v0.9.4)', { size: 16, bold: true });
    T(-160, -132, 'Drawn with Continuous mode: every click over holes, pins and other wires is a bend; double-click or Enter finishes. Each wire is ONE jumper connected only at its two ends.');
    T(-160, -118, 'Green: Free Curve (6 bends). Blue: Angled (3 bends, Enter). Purple: Orthogonal (corners on another jumper split nothing).');
    commit();
    const ids = ['TP3', 'J4', 'G8', 'H14', 'J18', 'J23', 'A24', 'C27', 'A29', 'E28', 'BN26', 'BN5', 'B9', 'A17', 'C21'];
    return Object.fromEntries(ids.map((h) => [h, H(bb, h)]));
  });
  await fit();
  const box = await page.locator('[data-testid=canvas]').boundingBox();
  const scrW = async (p) => {
    const v = await page.evaluate(() => window.__schematic.getState().view);
    return { x: box.x + v.offsetX + p.x * v.zoom, y: box.y + v.offsetY + p.y * v.zoom };
  };
  const clickW = async (p) => {
    const q = await scrW(p);
    await page.mouse.move(q.x, q.y, { steps: 3 });
    await page.mouse.click(q.x, q.y);
  };
  const dblW = async (p) => {
    const q = await scrW(p);
    await page.mouse.move(q.x, q.y, { steps: 3 });
    await page.mouse.dblclick(q.x, q.y);
  };
  const setup = async (route, color) => {
    await page.click('[data-testid=wire-color-btn]');
    await page.click('[data-testid=wire-style-jumper]');
    await page.click(`[data-testid=jumper-route-${route}]`);
    await page.click('[data-testid=jumper-mode-continuous]');
    await page.evaluate((c) => { const s = window.__schematic.getState(); s.setWireColor(c); s.setAngleSnap(false); }, color);
    await page.keyboard.press('Escape');
  };
  const n0 = await page.evaluate(() => window.__schematic.getState().doc.wires.length);
  const h = holes;
  // Free Curve: from the + rail over holes and the crossing jumper to J18 (double-click).
  await setup('curve', '#16a34a');
  // W starts at the cursor (KiCad), so hover the start hole first.
  const startAt = async (p) => {
    const q = await scrW(p);
    await page.mouse.move(q.x, q.y, { steps: 3 });
    await page.keyboard.press('w');
  };
  await startAt(h.TP3);
  for (const p of [h.J4, { x: h.G8.x, y: h.G8.y + 5 }, h.H14, { x: h.J18.x - 15, y: h.J18.y - 35 }, { x: h.J23.x, y: h.J23.y - 40 }, { x: h.J23.x + 10, y: h.J23.y - 15 }]) await clickW(p);
  await page.mouse.move((await scrW(h.J23)).x, (await scrW(h.J23)).y, { steps: 3 });
  await page.screenshot({ path: path.join(OUT, 'E-continuous-drawing.png') });
  await dblW(h.J23);
  // Angled: A24 → bends → E28, finished with Enter.
  await setup('angled', '#2563eb');
  await startAt(h.A24);
  for (const p of [{ x: h.C27.x, y: h.C27.y + 5 }, h.A29, { x: h.E28.x + 15, y: h.E28.y - 10 }]) await clickW(p);
  {
    const q = await scrW(h.E28);
    await page.mouse.move(q.x, q.y, { steps: 3 });
  }
  await page.keyboard.press('Enter');
  // Orthogonal: BN5 → corners (one inside the orange A16–A19 jumper) → C21.
  await setup('orthogonal', '#7c3aed');
  await startAt(h.BN5);
  for (const p of [h.B9, h.A17]) await clickW(p);
  await dblW(h.C21);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const res = await page.evaluate((n0) => {
    const s = window.__schematic.getState();
    return s.doc.wires.slice(n0).map((w) => ({ route: w.route ?? 'orthogonal', via: w.via?.length ?? 0, color: w.color }));
  }, n0);
  check('E: Free Curve drawn as ONE wire with 6 bends', res.filter((w) => w.route === 'curve').length === 1 && res.find((w) => w.route === 'curve').via === 6, JSON.stringify(res));
  check('E: Angled drawn as ONE wire with 3 bends', res.filter((w) => w.route === 'angled').length === 1 && res.find((w) => w.route === 'angled').via === 3, JSON.stringify(res));
  check('E: orange jumpers unchanged (not split at the corners)', (await page.evaluate(() => window.__schematic.getState().doc.wires.filter((w) => w.color === '#f59e0b').length)) === 2);
  check('E: every wire end on a pin or hole', (await endsOnPins()).length === 0, (await endsOnPins()).join(' '));
  await page.evaluate(() => { const s = window.__schematic.getState(); s.setJumperMode('quick'); s.setJumperRoute('curve'); s.setAngleSnap(true); s.setWireColor(undefined); });
  await outputs('E-continuous-jumpers');
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
