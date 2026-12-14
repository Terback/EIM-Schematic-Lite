// Builds the v0.9.3 visual acceptance examples A–D in the running app (Microsoft Edge via
// playwright-core), checks them, saves each as an editable .schematic.json and exports PNG + SVG
// through the normal UI (Example B also a Selected Region export), plus an editor screenshot.
//   node review-v093.mjs <app url> <output folder>
// A  Flexible breadboard wiring: STEPico Board View, Rotary Encoder and R2R DAC seated on a
//    half-size breadboard, curved and diagonal jumpers, Dupont connectors at 30° and 45°.
// B  Mixed image illustration: a schematic, an inserted SVG and PNG (one cropped), an arrow, text.
// C  XIAO ESP32S3 with SSD1306 (I2C) and ST7789 (SPI): Board Views with jumpers, Block Diagrams
//    with net labels.
// D  Arduino Uno R3 and ESP32-S3-DevKitC-1: Board Views, Block Diagrams, breadboard attachment.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'review-v093';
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
await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).includes('xiao-esp32s3-board'));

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

// ═══════ Example A — Flexible breadboard wiring ═══════
{
  const res = await page.evaluate(() => {
    const { C, P, J, T, H, seat, commit } = window.__B();
    const bb = C('bb-half-400', 0, 0, { ref: 'BB1' });
    const pico = C('eim-stepico-board', -300, 0, { ref: 'U1' });
    // Modules seated on row J (their bodies stand above the board).
    const dac = seat('eim-r2r-dac', 'd9', H(bb, 'J3'), { ref: 'U2', mount: { board: bb.id, hole: 'A1' } });
    const enc = seat('eim-rotary-encoder', 'a', H(bb, 'J20'), { ref: 'U3', mount: { board: bb.id, hole: 'A1' } });
    const gp = (n) => P(pico, `pin-${n}`);
    // DAC D0–D3 ← GP16–GP19: curved jumpers into row H of the DAC columns (12, 11, 10, 9).
    const curve = [
      [21, 'H12', '#2563eb', 30],
      [22, 'H11', '#f59e0b', 45],
      [24, 'H10', '#16a34a', 30],
      [25, 'H9', '#9333ea', 45],
    ];
    for (const [pin, hole, color, ang] of curve) {
      const a = gp(pin);
      const b = H(bb, hole);
      J(color, [a, { x: (a.x + b.x) / 2 - 20, y: Math.max(a.y, b.y) + 60 }, b], { route: 'curve', capA: 'female', capB: 'male', angleB: ang });
    }
    // DAC GND (column 13) → − rail; STEPico GND → − rail (diagonal). The rails skip every sixth
    // column (no BN1, BN7, BN13 …).
    J('#111111', [H(bb, 'F13'), { x: H(bb, 'F13').x, y: 75 }, H(bb, 'BN12')], { route: 'angled' });
    J('#111111', [gp(23), H(bb, 'BN2')], { route: 'angled', capA: 'female', capB: 'male', angleB: 45 });
    // Encoder A / B → GP20 / GP21: diagonal (angled) jumpers.
    J('#0891b2', [gp(26), H(bb, 'H20')], { route: 'angled', capA: 'female', capB: 'male', angleB: 30 });
    J('#db2777', [gp(27), { x: -40, y: 30 }, H(bb, 'H21')], { route: 'angled', capA: 'female', capB: 'male', angleB: 45 });
    // Encoder power connector (off-pitch, not in the breadboard): 3V3 and GND with female Dupont ends.
    J('#dc2626', [gp(36), { x: -120, y: -170 }, P(enc, '3v3')], { route: 'curve', capA: 'female', capB: 'female', angleB: 30 });
    J('#111111', [gp(38), { x: -110, y: -190 }, P(enc, 'gnd')], { route: 'curve', capA: 'female', capB: 'female', angleB: 45 });
    T(-360, -270, 'Example A — Flexible breadboard wiring', { size: 16, bold: true });
    T(-360, -250, 'STEPico GP16–GP19 → R2R DAC D0–D3 (curved jumpers), GP20 / GP21 → encoder A / B (diagonal jumpers).', { mount: bb.id });
    T(-360, -236, 'The encoder power connector is off the 2.54 mm pitch: female Dupont ends at 30° and 45°. Illustration only.', { mount: bb.id });
    commit();
    const doc = window.__schematic.getState().doc;
    return {
      mounted: [dac.id, enc.id].map((id) => doc.components.find((c) => c.id === id).mount?.hole ?? null),
      routes: doc.wires.filter((w) => w.route).map((w) => w.route),
      angles: doc.wires.filter((w) => w.angleB !== undefined).map((w) => w.angleB),
    };
  });
  check('A: DAC and encoder seated on their insertion footprints', res.mounted.every(Boolean), JSON.stringify(res.mounted));
  check('A: curved and diagonal jumpers present', res.routes.includes('curve') && res.routes.includes('angled'), res.routes.join(','));
  check('A: Dupont connector angles 30° and 45°', res.angles.includes(30) && res.angles.includes(45), res.angles.join(','));
  check('A: every jumper end on a pin or hole', (await endsOnPins()).length === 0, (await endsOnPins()).join(' '));
  const { svg } = await outputs('A-flexible-breadboard-wiring');
  const text = fs.readFileSync(svg, 'utf8');
  check('A: SVG export keeps curves as vector paths', /d="M[^"]*C/.test(text));
}

// ═══════ Example B — Mixed image illustration ═══════
{
  // An original SVG illustration (a lamp) and a PNG made here (a waveform with a transparent background).
  const svgFile = path.join(OUT, 'B-lamp-illustration.svg');
  fs.writeFileSync(
    svgFile,
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160">' +
      '<defs><radialGradient id="glow" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#fff7c2"/><stop offset="1" stop-color="#f59e0b"/></radialGradient></defs>' +
      '<circle cx="60" cy="58" r="44" fill="url(#glow)" stroke="#92400e" stroke-width="3"/>' +
      '<path d="M44 96 L76 96 L72 120 L48 120 Z" fill="#9ca3af" stroke="#4b5563" stroke-width="2"/>' +
      '<path d="M48 108 H72 M48 114 H72" stroke="#4b5563" stroke-width="2"/>' +
      '<path d="M52 70 Q60 40 68 70" fill="none" stroke="#b45309" stroke-width="2"/>' +
      '<text x="60" y="148" font-family="Arial" font-size="14" text-anchor="middle" fill="#374151">lamp</text></svg>',
  );
  const pngB64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 160;
    const g = c.getContext('2d');
    g.strokeStyle = '#94a3b8';
    g.lineWidth = 1;
    for (let x = 0; x <= 320; x += 40) g.strokeRect(x, 0, 0.01, 160);
    for (let y = 0; y <= 160; y += 40) g.strokeRect(0, y, 320, 0.01);
    g.strokeStyle = '#2563eb';
    g.lineWidth = 3;
    g.beginPath();
    for (let x = 0; x <= 320; x++) {
      const y = 80 - 55 * Math.sin((x / 320) * Math.PI * 4);
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    return c.toDataURL('image/png').split(',')[1];
  });
  const pngFile = path.join(OUT, 'B-waveform.png');
  fs.writeFileSync(pngFile, Buffer.from(pngB64, 'base64'));
  await page.evaluate(() => {
    const { C, P, W, T, A, commit } = window.__B();
    const bat = C('battery', -260, 0, { ref: 'B1', value: '9V', showValue: true, rotation: 270 }); // + at the top
    const r = C('resistor_us', -160, -80, { ref: 'R1', value: '470', showValue: true });
    const d = C('led', -60, -80, { ref: 'D1', value: 'Red', showValue: true });
    const bt = P(bat, '+');
    const bb = P(bat, '-');
    W([bt, { x: bt.x, y: -80 }, P(r, '1')]);
    W([P(r, '2'), P(d, 'A')]);
    const k = P(d, 'K');
    W([k, { x: k.x + 20, y: k.y }, { x: k.x + 20, y: bb.y + 40 }, { x: bt.x, y: bb.y + 40 }, bb]);
    T(-300, -200, 'Example B — Mixed image illustration', { size: 16, bold: true });
    T(-300, -180, 'A schematic next to an inserted SVG (vector)');
    T(-300, -166, 'and a cropped PNG with a transparent background.');
    A(-20, -100, 70, -130);
    T(80, 86, 'Cropped PNG: the left half of the waveform (one of two periods).', { size: 9 });
    commit();
  });
  const insert = async (file) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid=insert-image]')]);
    await fc.setFiles(file);
    await page.waitForTimeout(300);
  };
  await insert(svgFile);
  await insert(pngFile);
  const res = await page.evaluate(() => {
    const s = window.__schematic.getState();
    const imgs = s.doc.shapes.filter((x) => x.type === 'image');
    const svg = imgs.find((x) => x.image.asset.startsWith('img-svg'));
    const png = imgs.find((x) => x.image.asset.startsWith('img-png'));
    // Place them: the lamp right of the LED, the waveform below it, cropped to its left half.
    const place = (sh, x, y, w) => ({ ...sh, x, y, w, h: (w * sh.h) / sh.w });
    const lamp = place(svg, 80, -200, 90);
    const wave = { ...place(png, 80, -50, 240), image: { ...png.image, crop: { x: 0, y: 0, w: 160, h: 160 } }, w: 120, h: 120 };
    s.commit({ ...s.doc, shapes: s.doc.shapes.map((x) => (x.id === svg.id ? lamp : x.id === png.id ? wave : x)) });
    return { n: imgs.length, cropped: !!window.__schematic.getState().doc.shapes.find((x) => x.id === png.id).image.crop };
  });
  check('B: SVG and PNG images inserted, PNG cropped', res.n === 2 && res.cropped, JSON.stringify(res));
  check('B: every wire end on a pin', (await endsOnPins()).length === 0, (await endsOnPins()).join(' '));
  await outputs('B-mixed-image-illustration');
  const rsvg = fs.readFileSync(await exportAs('B-mixed-image-illustration-region', 'SVG', { a: { x: -300, y: -215 }, b: { x: 380, y: 100 } }), 'utf8');
  await exportAs('B-mixed-image-illustration-region', 'PNG', { a: { x: -300, y: -215 }, b: { x: 380, y: 100 } });
  check('B: Selected Region SVG export clipped, with both images', rsvg.includes('id="eim-export-region"') && rsvg.includes('data:image/png;base64,') && rsvg.includes('url(#img-'));
}

// ═══════ Example C — XIAO and displays ═══════
{
  const res = await page.evaluate(() => {
    const { C, P, J, W, T, L, commit } = window.__B();
    const cfg = { config: { showPinNames: true } };
    const x = C('xiao-esp32s3-board', -280, -120, { ref: 'U1', ...cfg });
    const oled = C('ssd1306-oled-board', 30, -210, { ref: 'DS1', ...cfg });
    const lcd = C('st7789-lcd-board', 260, -180, { ref: 'DS2', ...cfg });
    const curve = (color, a, b, dy, capB = 'female') => J(color, [a, { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - dy * 0.55 }, b], { route: 'curve', capA: 'male', capB });
    // SSD1306 (I2C): D4 = SDA, D5 = SCL, 3V3, GND.
    curve('#16a34a', P(x, 'd4'), P(oled, 'sda'), 70);
    curve('#0ea5e9', P(x, 'd5'), P(oled, 'scl'), 90);
    curve('#dc2626', P(x, '3v3'), P(oled, 'vcc'), 140);
    curve('#111111', P(x, 'gnd'), P(oled, 'gnd'), 160);
    // ST7789 (SPI): D8 = SCK → SCL, D10 = MOSI → SDA; CS / DC / RES / BLK on D0–D3 (any GPIO).
    curve('#f59e0b', P(x, 'd8'), P(lcd, 'scl'), 60);
    curve('#a855f7', P(x, 'd10'), P(lcd, 'sda'), 80);
    curve('#64748b', P(x, 'd0'), P(lcd, 'cs'), 200);
    curve('#14b8a6', P(x, 'd1'), P(lcd, 'dc'), 215);
    curve('#ec4899', P(x, 'd2'), P(lcd, 'res'), 230);
    curve('#84cc16', P(x, 'd3'), P(lcd, 'blk'), 245);
    curve('#dc2626', P(x, '3v3'), P(lcd, 'vcc'), 180);
    curve('#111111', P(x, 'gnd'), P(lcd, 'gnd'), 190);
    // Block Diagrams with net labels on short stubs.
    const xb = C('xiao-esp32s3-block', -230, 160, { ref: 'U1' });
    const ob = C('ssd1306-oled-block', 60, 140, { ref: 'DS1' });
    const lb = C('st7789-lcd-block', 300, 190, { ref: 'DS2' });
    const stub = (c, pin, name) => {
      const p = P(c, pin);
      const left = p.x < c.x;
      const e = { x: p.x + (left ? -30 : 30), y: p.y };
      W([p, e]);
      L(e.x, e.y, name);
    };
    for (const [pin, n] of [['d4', 'SDA'], ['d5', 'SCL'], ['d8', 'SCK'], ['d10', 'MOSI'], ['d0', 'LCD_CS'], ['d1', 'LCD_DC'], ['d2', 'LCD_RES'], ['d3', 'LCD_BLK'], ['3v3', '3V3'], ['gnd', 'GND']]) stub(xb, pin, n);
    for (const [pin, n] of [['sda', 'SDA'], ['scl', 'SCL'], ['vcc', '3V3'], ['gnd', 'GND']]) stub(ob, pin, n);
    for (const [pin, n] of [['scl', 'SCK'], ['sda', 'MOSI'], ['cs', 'LCD_CS'], ['dc', 'LCD_DC'], ['res', 'LCD_RES'], ['blk', 'LCD_BLK'], ['vcc', '3V3'], ['gnd', 'GND']]) stub(lb, pin, n);
    T(-420, -480, 'Example C — XIAO ESP32S3 with SSD1306 (I2C) and ST7789 (SPI)', { size: 16, bold: true });
    T(-420, -460, 'XIAO ESP32S3 (Seeed pin list): D4 = GPIO5 = SDA, D5 = GPIO6 = SCL, D8 = GPIO7 = SCK, D10 = GPIO9 = MOSI.');
    T(-420, -446, 'D0–D3 = GPIO1–GPIO4 drive CS / DC / RES / BLK here (any free GPIO works). Not the ESP32-C6 pin map.');
    T(-420, -432, 'ST7789 is an SPI display: its SCL / SDA pins are the SPI clock and data input.');
    commit();
    return true;
  });
  check('C: built', res);
  check('C: every wire end on a pin or a net label', (await endsOnPins()).length === 0, (await endsOnPins()).join(' '));
  await outputs('C-xiao-and-displays');
}

// ═══════ Example D — Third-party development boards ═══════
{
  const res = await page.evaluate(() => {
    const { C, P, J, W, T, H, commit } = window.__B();
    const uno = C('arduino-uno-board', -320, -80, { ref: 'A1', config: { showPinNames: true } });
    const bb = C('bb-half-400', 120, 40, { ref: 'BB1' });
    // Uno D13 → 330 Ω → LED → GND on the breadboard (physical parts seated).
    const r = C('bb-resistor', H(bb, 'F7').x + 20, H(bb, 'F7').y, { ref: 'R1', value: '330', mount: { board: bb.id, hole: 'A1' } });
    const led = C('bb-led', H(bb, 'G11').x, H(bb, 'G11').y, { ref: 'D1', value: 'Red', color: '#e5322d', mount: { board: bb.id, hole: 'A1' } });
    J('#16a34a', [P(uno, 'd13'), { x: P(uno, 'd13').x + 120, y: -230 }, H(bb, 'J7')], { route: 'curve', capA: 'male', capB: 'male', angleA: 270 });
    J('#111111', [H(bb, 'J12'), H(bb, 'TN12')]);
    J('#111111', [P(uno, 'gnd-3'), { x: P(uno, 'gnd-3').x + 40, y: -260 }, H(bb, 'TN3')], { route: 'curve', capA: 'male', capB: 'male', angleA: 270 });
    // ESP32-S3 Board View attached to the breadboard (explicit attachment, not seated).
    const esp = C('esp32-s3-devkitc-1-board', 260, 270, { ref: 'U2', mount: { board: bb.id } });
    // Block Diagrams.
    const ub = C('arduino-uno-block', -330, 330, { ref: 'A1' });
    const rs = C('resistor_us', -180, 330, { ref: 'R1', value: '330', showValue: true });
    const ld = C('led', -80, 330, { ref: 'D1', value: 'Red', showValue: true });
    const g = C('gnd', -30, 380, {});
    const d13 = P(ub, 'd13');
    W([d13, { x: P(rs, '1').x, y: d13.y }]);
    if (d13.y !== P(rs, '1').y) W([{ x: P(rs, '1').x, y: d13.y }, P(rs, '1')]);
    W([P(rs, '2'), P(ld, 'A')]);
    W([P(ld, 'K'), { x: -30, y: P(ld, 'K').y }, P(g, '1')]);
    const eb = C('esp32-s3-devkitc-1-block', 520, -150, { ref: 'U2' });
    T(-520, -420, 'Example D — Arduino Uno R3 and ESP32-S3-DevKitC-1', { size: 16, bold: true });
    T(-520, -400, 'Uno D13 → R1 330 Ω → LED → GND, as a breadboard illustration (top) and as a schematic with the Block Diagram (bottom).');
    T(-520, -386, 'Uno pins as in the A000066 datasheet (JDIGITAL / JANALOG). The ESP32-S3-DevKitC-1 is attached to the breadboard (moves with it).');
    commit();
    const doc = window.__schematic.getState().doc;
    const mount = (id) => doc.components.find((c) => c.id === id).mount;
    return { r: mount(r.id)?.hole, led: mount(led.id)?.hole, esp: mount(esp.id), eb: !!eb };
  });
  check('D: resistor and LED seated, ESP32-S3 attached explicitly', res.r && res.led && res.esp?.board && res.esp.hole === undefined, JSON.stringify(res));
  check('D: every wire end on a pin or hole', (await endsOnPins()).length === 0, (await endsOnPins()).join(' '));
  await outputs('D-third-party-boards');
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
