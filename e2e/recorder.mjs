// EEDraw V2.1 Lesson Recorder: REAL recordings in Microsoft Edge (headed; playwright-core).
// usage: node recorder.mjs <baseUrl> <outputDir> [narration.wav] [suite]
//   suite: basic (default: everything below except long), long:<minutes>
//
// The browser runs with Chromium's test switches: --auto-accept-this-tab-capture (the share
// picker answers "this tab"), --use-fake-ui-for-media-stream (permission prompts accepted) and
// --use-fake-device-for-media-stream with --use-file-for-fake-audio-capture=<wav> (the microphone
// plays the given speech recording). Everything else is the real pipeline: getDisplayMedia,
// Web Audio mixing, MediaRecorder, OPFS storage, download. Each downloaded file is decoded again in
// the browser (duration, size, frames, audio levels). Checks marked [mock] replace getDisplayMedia
// to simulate a window / another tab being chosen (the test switches can only pick this tab).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { mp4Duration } from '../src/recorder/mp4.ts';

const BASE = process.argv[2] ?? 'http://localhost:4320/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'output/recorder';
const WAV = process.argv[4] ?? '';
const SUITE = process.argv[5] ?? 'basic';
fs.mkdirSync(OUT, { recursive: true });
const EXAMPLES = new URL('../examples/v2/', import.meta.url);

// 'sync' runs without the fake devices: only then is the tab sound the real tab sound (the fake UI
// replaces it with a synthetic source). Its microphone stays off.
const SYNC = SUITE.startsWith('sync');
const OTHER = SUITE === 'othertab';
const args = OTHER ? ['--auto-select-tab-capture-source-by-title=EEDraw Other Tab Test', '--autoplay-policy=no-user-gesture-required'] : SYNC ? ['--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required'] : ['--auto-accept-this-tab-capture', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
if (WAV && !SYNC) args.push(`--use-file-for-fake-audio-capture=${WAV}`);
// REC_BROWSER=chrome runs the same checks in Google Chrome.
const browser = await chromium.launch({ channel: process.env.REC_BROWSER ?? 'msedge', headless: false, args });
console.log('browser:', browser.version(), process.env.REC_BROWSER ?? 'msedge');
// No viewport emulation: the captured surface must be the real tab (emulated viewports in a
// headed browser do not match what tab capture sees).
const ctx = await browser.newContext({ viewport: null, acceptDownloads: true });
const page = await ctx.newPage();
const cdp0 = await ctx.newCDPSession(page);
const { windowId } = await cdp0.send('Browser.getWindowForTarget');
const setWin = async (w, h) => {
  await cdp0.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
  await cdp0.send('Browser.setWindowBounds', { windowId, bounds: { left: 40, top: 20, width: w, height: h } });
  await page.waitForTimeout(600);
};
await setWin(1440, 920);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('   page error:', m.text(), JSON.stringify(m.location())); } if (m.type() === 'warning' && m.text().includes('Lesson Recorder')) console.log('   page:', m.text()); });
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const wait = (ms) => page.waitForTimeout(ms);
const rec = () => page.evaluate(() => {
  const s = window.__recorder.getState();
  return { phase: s.phase, muted: s.micMuted, hasMic: s.hasMic, error: s.error, warning: s.warning, saved: s.saved, storage: s.storage, pipeline: s.pipeline, result: s.result && { ...s.result, blob: undefined } };
});
const elapsedMs = () => page.evaluate(() => {
  const s = window.__recorder.getState();
  return performance.now() - s.startedAt - s.pausedTotal - (s.pausedSince === null ? 0 : performance.now() - s.pausedSince);
});

await page.goto(BASE);
await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await wait(600);

async function load(name) {
  const file = JSON.parse(fs.readFileSync(new URL(`${name}.schematic.json`, EXAMPLES), 'utf8'));
  await page.evaluate(([f, name]) => {
    const { components, wires, junctions, texts, shapes, symbols, probes, simSetup, explanation } = f;
    window.__schematic.getState().loadDocument({ components, wires, junctions, texts, shapes: shapes ?? [], symbols: symbols ?? {}, ...(probes ? { probes } : {}), ...(simSetup ? { simSetup } : {}), ...(explanation ? { explanation } : {}) }, { fileName: `${name}.schematic.json` });
  }, [file, name]);
  await wait(200);
  await page.keyboard.press('Home');
  await wait(300);
}

/** Opens the dialog with the given settings and starts; resolves when recording runs. */
async function startRec(settings) {
  await page.click('[data-testid=record]');
  await page.waitForSelector('[data-testid=recorder-dialog]');
  if (settings.resolution) await page.selectOption('[data-testid=rec-resolution]', settings.resolution);
  if (settings.countdown !== undefined) await page.click(`[data-testid=rec-countdown-${settings.countdown}]`);
  if (settings.fps) await page.click(`[data-testid=rec-fps-${settings.fps}]`);
  const micOn = await page.isChecked('[data-testid=rec-mic]');
  if (settings.mic !== undefined && settings.mic !== micOn) await page.click('[data-testid=rec-mic]');
  const tabOn = await page.isChecked('[data-testid=rec-tab-audio]');
  if (settings.tabAudio !== undefined && settings.tabAudio !== tabOn) await page.click('[data-testid=rec-tab-audio]');
  if (settings.mic) await page.waitForFunction(() => Number(document.querySelector('[data-testid=mic-level]')?.dataset.level ?? 0) > 0, null, { timeout: 8000 }).catch(() => undefined);
  const before = Date.now();
  await page.click('[data-testid=rec-start]');
  await page.waitForFunction(() => window.__recorder.getState().phase === 'recording' || window.__recorder.getState().error, null, { timeout: 30000 });
  return Date.now() - before;
}

async function stopRec() {
  await page.click('[data-testid=rec-stop]');
  await page.waitForSelector('[data-testid=recording-dialog]', { timeout: 120000 });
  await page.waitForFunction(() => !document.querySelector('[data-testid=rec-info-resolution]')?.textContent?.includes('…'), null, { timeout: 30000 });
}

async function download(name) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=rec-download]')]);
  const file = path.join(OUT, dl.suggestedFilename());
  await dl.saveAs(file);
  return { file, suggested: dl.suggestedFilename(), name };
}

/** Decodes the CURRENT result blob in the page: duration, size, frames, audio levels. */
async function analyze(opts = {}) {
  return page.evaluate(async (o) => {
    const blob = window.__recorder.getState().result.blob;
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = url;
    await new Promise((res, rej) => {
      v.onloadedmetadata = res;
      v.onerror = () => rej(new Error('video error'));
    });
    let duration = v.duration;
    if (!Number.isFinite(duration)) {
      v.currentTime = 1e7;
      await new Promise((res) => (v.ontimeupdate = res));
      duration = v.duration;
      v.currentTime = 0;
    }
    // After 'seeked', wait until the new frame is actually presented (or 250 ms) before drawing it.
    const seek = (t) =>
      new Promise((res) => {
        v.onseeked = () => {
          let done = false;
          const fin = () => {
            if (!done) {
              done = true;
              res();
            }
          };
          v.requestVideoFrameCallback?.(() => fin());
          setTimeout(fin, 250);
        };
        v.currentTime = t;
      });
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const g = c.getContext('2d', { willReadFrequently: true });
    const frames = [];
    for (const t of o.frames ?? []) {
      await seek(Math.min(t, duration - 0.05));
      g.drawImage(v, 0, 0);
      frames.push({ t, png: o.png ? c.toDataURL('image/png') : null });
    }
    // Magenta flashes (A/V sync): exact video times where the frame turns magenta.
    // Magenta marker boxes: pixel count and bounding box (a corrupted frame smears them).
    const markers = [];
    for (const t of o.markerScan ?? []) {
      await seek(Math.min(t, duration - 0.05));
      g.drawImage(v, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] > 200) {
          n++;
          const p = i / 4, x = p % c.width, y = (p / c.width) | 0;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      const box = n ? (x1 - x0 + 1) * (y1 - y0 + 1) : 0;
      markers.push({ t, n, fill: box ? n / box : 0, bw: x1 - x0 + 1, bh: y1 - y0 + 1 });
      if (o.png) frames.push({ t, png: c.toDataURL('image/png') });
    }
    const flashes = [];
    for (const t0 of o.flashScan ?? []) {
      let found = null;
      for (let t = Math.max(0, t0 - 0.6); t < Math.min(duration, t0 + 0.8); t += 1 / 60) {
        await seek(t);
        g.drawImage(v, 0, 0);
        const d = g.getImageData(Math.floor(c.width / 2) - 8, Math.floor(c.height / 2) - 8, 16, 16).data;
        let m = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] > 200) m++;
        if (m > 200) {
          found = t;
          break;
        }
      }
      flashes.push(found);
    }
    // Audio: RMS per window and beep onsets.
    let audio = null;
    if (o.audio !== false) try {
      const ac = new OfflineAudioContext(1, 48000, 48000);
      const buf = await ac.decodeAudioData(await blob.arrayBuffer());
      const ch = buf.getChannelData(0);
      const win = Math.round(buf.sampleRate * 0.25);
      const rms = [];
      for (let i = 0; i + win <= ch.length; i += win) {
        let s = 0;
        for (let j = i; j < i + win; j++) s += ch[j] * ch[j];
        rms.push(Math.sqrt(s / win));
      }
      // Beep onsets (0.9 amplitude tone, far above speech): the first 5 ms window above 0.3 after
      // 300 ms below it, confirmed by reaching 0.45 within 20 ms. (A beep starting inside a window
      // gives one window between the two levels: it must not reset the quiet count and hide it.)
      const step = Math.round(buf.sampleRate * 0.005);
      const onsets = [];
      let quiet = 0;
      let cand = null;
      for (let i = 0; i + step <= ch.length; i += step) {
        let s = 0;
        for (let j = i; j < i + step; j++) s += ch[j] * ch[j];
        const r = Math.sqrt(s / step);
        if (r > 0.3) {
          if (quiet >= 60) cand = i;
          quiet = 0;
        } else quiet++;
        if (cand !== null && r > 0.45) {
          onsets.push(cand / buf.sampleRate);
          cand = null;
        } else if (cand !== null && i - cand >= 4 * step) cand = null;
      }
      audio = { duration: buf.duration, sampleRate: buf.sampleRate, channels: buf.numberOfChannels, rms, onsets };
    } catch (e) {
      audio = { error: String(e) };
    }
    URL.revokeObjectURL(url);
    return { duration, w: v.videoWidth, h: v.videoHeight, size: blob.size, type: blob.type, frames, flashes, markers, audio };
  }, opts);
}

function savePng(dataUrl, file) {
  fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
}
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
async function blobHash() {
  const b64 = await page.evaluate(async () => {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await window.__recorder.getState().result.blob.arrayBuffer()));
    return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
  });
  return b64;
}
const closeDialog = async () => {
  await page.click('[data-testid=rec-close]');
  await wait(200);
};
const tracksLive = () =>
  page.evaluate(() => (window.__liveTracks ?? []).filter((t) => t.readyState === 'live').map((t) => `${t.kind}:${t.label}`));

// Track every media track the page opens (to prove they are all stopped afterwards).
await page.evaluate(() => {
  window.__liveTracks = [];
  const md = navigator.mediaDevices;
  for (const k of ['getUserMedia', 'getDisplayMedia']) {
    const orig = md[k].bind(md);
    md[k] = async (...a) => {
      const s = await orig(...a);
      window.__liveTracks.push(...s.getTracks());
      if (k === 'getUserMedia') (window.__micTracks ??= []).push(...s.getAudioTracks());
      return s;
    };
  }
});

const summary = {};

/** Window resized while recording: one size, every frame intact (letterboxed), video keeps moving. */
async function resizeTest() {
  // ----- Window resized while recording: one size, every frame intact (letterboxed) -----
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = '__marker';
    d.style.cssText = 'position:fixed;left:300px;bottom:60px;width:80px;height:80px;background:#ff00ff;z-index:99999;pointer-events:none';
    document.body.appendChild(d);
  });
  await startRec({ mic: !!WAV, tabAudio: false, countdown: 0, resolution: '1080p' });
  const pipe = (await rec()).pipeline;
  check('fixed-size video pipeline in use', pipe === 'fixed', pipe);
  await wait(3000);
  await setWin(1100, 760);
  await wait(3000);
  await setWin(1600, 860);
  await wait(3000);
  await setWin(1440, 920);
  await wait(1500);
  await stopRec();
  const a5 = await analyze({ markerScan: [1.5, 4.5, 7.5, 9.8], png: true });
  const distinct = new Set(a5.frames.map((f) => f.png)).size;
  check('resized tab: the video keeps moving (frames differ)', distinct === a5.frames.length, `${distinct}/${a5.frames.length} distinct`);
  a5.frames.forEach((f, i) => savePng(f.png, path.join(OUT, `resize-${i}.png`)));
  summary.resize = { w: a5.w, h: a5.h, markers: a5.markers };
  console.log('   resize:', JSON.stringify(summary.resize));
  check('resized tab: every frame intact (marker box sharp)', a5.markers.every((m) => m.n > 1000 && m.fill > 0.9), a5.markers.map((m) => `${m.n}/${m.fill.toFixed(2)}`).join(' '));
  check('resized tab: one video size', a5.w > 0 && a5.h > 0, `${a5.w}×${a5.h}`);
  await page.evaluate(() => document.getElementById('__marker')?.remove());
  await closeDialog();

}

if (SUITE === 'resize') await resizeTest();


if (SUITE === 'basic') {
  // ----- Entry point and dialog -----
  check('Record button in the toolbar', await page.isVisible('[data-testid=record]'));
  const rb = await page.locator('[data-testid=record]').boundingBox();
  const sb = await page.locator('[data-testid=share]').boundingBox();
  check('Record sits next to Share', rb && sb && Math.abs(rb.y - sb.y) < 4 && sb.x > rb.x && sb.x - (rb.x + rb.width) < 20);
  await page.click('[data-testid=record]');
  await page.waitForSelector('[data-testid=recorder-dialog]');
  check('settings dialog opens', true);
  const fmtText = await page.textContent('[data-testid=rec-format]');
  check('MP4 (H.264 + AAC) offered', /MP4 \(H\.264 \+ AAC\), \.mp4/.test(fmtText ?? ''), fmtText);
  check('1080p is the default', (await page.inputValue('[data-testid=rec-resolution]')) === '1080p');
  check('3 s countdown is the default', (await page.getAttribute('[data-testid=rec-countdown-3]', 'class'))?.includes('bg-white'));
  if (WAV) {
    await page.waitForFunction(() => Number(document.querySelector('[data-testid=mic-level]')?.dataset.level ?? 0) > 5, null, { timeout: 8000 }).catch(() => undefined);
    const lvl = await page.getAttribute('[data-testid=mic-level]', 'data-level');
    check('microphone level meter moves', Number(lvl) > 5, `level ${lvl}`);
  }
  check('room estimate shown', await page.isVisible('[data-testid=rec-room]'));
  await page.screenshot({ path: path.join(OUT, 'settings-dialog.png') });
  await page.click('text=Cancel');
  await wait(400);
  check('cancel releases the microphone', (await tracksLive()).length === 0, (await tracksLive()).join(','));

  // ----- [mock] window / other tab refused -----
  for (const [surface, handle, label] of [
    ['monitor', undefined, 'whole screen'],
    ['window', undefined, 'window'],
    ['browser', { handle: 'someone-else' }, 'another tab'],
  ]) {
    await page.evaluate(
      ([surface, handle]) => {
        const md = navigator.mediaDevices;
        window.__realGdm = window.__realGdm ?? md.getDisplayMedia;
        md.getDisplayMedia = async () => {
          const c = document.createElement('canvas');
          c.width = 64;
          c.height = 64;
          const s = c.captureStream(5);
          const t = s.getVideoTracks()[0];
          const gs = t.getSettings.bind(t);
          t.getSettings = () => ({ ...gs(), displaySurface: surface });
          t.getCaptureHandle = () => handle ?? null;
          window.__mockTrack = t;
          return s;
        };
      },
      [surface, handle],
    );
    await page.click('[data-testid=record]');
    await page.click('[data-testid=rec-mic]').catch(() => undefined);
    if (await page.isChecked('[data-testid=rec-mic]')) await page.click('[data-testid=rec-mic]');
    await page.click('[data-testid=rec-start]');
    await page.waitForSelector('[data-testid=rec-error]', { timeout: 10000 }).catch(() => undefined);
    const msg = (await page.textContent('[data-testid=rec-error]').catch(() => '')) ?? '';
    const stopped = await page.evaluate(() => window.__mockTrack.readyState === 'ended');
    check(`[mock] ${label} refused with an explanation`, /EEDraw tab|this tab/i.test(msg) && stopped, msg.slice(0, 80));
    await page.click('text=Cancel');
    await wait(200);
  }
  await page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = window.__realGdm;
  });
  if (await page.evaluate(() => window.__recorder.getState().error)) await page.evaluate(() => window.__recorder.setState({ error: null }));

  // ----- Recording 1: Voltage divider, mic narration, editing, pause / mute -----
  await load('01-voltage-divider');
  const docBefore = await page.evaluate(() => JSON.stringify(window.__schematic.getState().doc));
  await startRec({ mic: !!WAV, tabAudio: false, countdown: 3, resolution: '1080p' });
  let st = await rec();
  check('recording runs', st.phase === 'recording', st.error ?? '');
  check('chunks go to private storage (OPFS)', st.storage === 'opfs', st.storage);
  check('fixed-size video pipeline in use (rec 1)', st.pipeline === 'fixed', st.pipeline);
  check('compact controls replace the button', await page.isVisible('[data-testid=rec-bar]'));
  check('countdown overlay gone before recording', !(await page.isVisible('[data-testid=rec-countdown]')));
  // Editing continues while recording: place parts, draw a wire, run the simulation.
  const box = await page.locator('[data-testid=canvas]').boundingBox();
  const t0 = Date.now();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3);
  await page.keyboard.press('a');
  await wait(400);
  const addOpen = await page.isVisible('[role=dialog]');
  if (addOpen) {
    await page.keyboard.type('resistor');
    await wait(300);
    await page.keyboard.press('Enter');
    await wait(300);
    await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.3);
    await wait(300);
    await page.keyboard.press('Escape');
  }
  const placed = (await page.evaluate(() => window.__schematic.getState().doc.components.length)) > JSON.parse(docBefore).components.length;
  check('editing works while recording (part placed)', placed);
  await page.evaluate(() => window.__schematic.getState().undo());
  await wait(200);
  await page.click('[data-testid=sim-run]');
  await page.waitForSelector('[data-testid=sim-panel]', { timeout: 20000 });
  await wait(1500);
  check('simulation runs while recording', await page.isVisible('[data-testid=sim-panel]'));
  await page.click('[data-testid=sim-run]');
  await wait(300);
  await wait(Math.max(0, 4000 - (Date.now() - t0)));
  // Pause 2.5 s.
  const pauseAt = await elapsedMs();
  await page.click('[data-testid=rec-pause]');
  await wait(2500);
  check('paused state shown', (await page.getAttribute('[data-testid=rec-bar]', 'data-phase')) === 'paused');
  await page.click('[data-testid=rec-resume]');
  await wait(2000);
  let muteFrom = null;
  let muteTo = null;
  if (WAV) {
    muteFrom = await elapsedMs();
    await page.click('[data-testid=rec-mute]');
    await wait(3000);
    muteTo = await elapsedMs();
    await page.click('[data-testid=rec-mute]');
  }
  await wait(3000);
  await page.screenshot({ path: path.join(OUT, 'recording-toolbar.png') });
  const activeBefore = await elapsedMs();
  await stopRec();
  st = await rec();
  check('stopped: microphone and capture released', (await tracksLive()).length === 0, (await tracksLive()).join(','));
  check('document unchanged by recording', (await page.evaluate(() => JSON.stringify(window.__schematic.getState().doc))) === docBefore);
  const info = Object.fromEntries(
    await Promise.all(['duration', 'resolution', 'fps', 'format', 'size', 'audio'].map(async (k) => [k, await page.textContent(`[data-testid=rec-info-${k}]`)])),
  );
  console.log('   completion:', JSON.stringify(info));
  check('completion dialog shows format MP4', /MP4 \(H\.264 \+ AAC\)/.test(info.format), info.format);
  check('completion dialog shows audio', WAV ? /microphone/.test(info.audio) : /none/.test(info.audio), info.audio);
  await page.screenshot({ path: path.join(OUT, 'completion-dialog.png') });
  const a1 = await analyze({ frames: [1, 6], png: true });
  savePng(a1.frames[0].png, path.join(OUT, 'rec1-frame-1s.png'));
  savePng(a1.frames[1].png, path.join(OUT, 'rec1-frame-6s.png'));
  console.log('   decoded:', JSON.stringify({ ...a1, frames: undefined, audio: a1.audio && { ...a1.audio, rms: undefined, onsets: undefined } }));
  check('decoded MP4 plays (duration, size)', a1.duration > 5 && a1.w > 0 && a1.h > 0, `${a1.duration.toFixed(2)} s ${a1.w}×${a1.h}`);
  check('video duration = active time (pause excluded)', Math.abs(a1.duration - activeBefore / 1000) < 1.0, `${a1.duration.toFixed(2)} vs ${(activeBefore / 1000).toFixed(2)}`);
  const tabAspect = await page.evaluate(() => innerWidth / innerHeight);
  check('aspect ratio of the tab kept', Math.abs(a1.w / a1.h - tabAspect) < 0.02, `${a1.w}×${a1.h} vs ${tabAspect.toFixed(3)}`);
  check('resolution within 1080p box', a1.w <= 1920 && a1.h <= 1080);
  check('completion dialog resolution = decoded', info.resolution.replace(/\s/g, '') === `${a1.w}×${a1.h}`, info.resolution);
  if (WAV) {
    const rms = a1.audio.rms ?? [];
    const win = (from, to) => rms.slice(Math.floor(from / 250), Math.floor(to / 250));
    const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    const speech = mean(win(500, Math.max(1000, (muteFrom ?? pauseAt) - 300)));
    const muted = mean(win(muteFrom + 400, muteTo - 400));
    const after = mean(win(muteTo + 500, activeBefore - 500));
    summary.rec1 = { speech, muted, after };
    check('narration audible (speech level)', speech > 0.01, `rms ${speech.toFixed(4)}`);
    check('mic mute silences narration', muted < speech / 20, `rms ${muted.toFixed(5)}`);
    check('unmute restores narration', after > 0.01, `rms ${after.toFixed(4)}`);
    check('audio track as long as the video', Math.abs(a1.audio.duration - a1.duration) < 1.0, `${a1.audio.duration?.toFixed(2)}`);
  }
  const h1 = await blobHash();
  const d1 = await download('rec1');
  const bytes1 = fs.readFileSync(d1.file);
  check('download name EEDraw-Lesson-…-project.mp4', /^EEDraw-Lesson-\d{4}-\d{2}-\d{2}-\d{6}-01-voltage-divider\.mp4$/.test(d1.suggested), d1.suggested);
  check('downloaded file = recorded bytes', sha(bytes1) === h1, `${bytes1.length} bytes`);
  check('file is an MP4 container (ftyp)', bytes1.subarray(4, 8).toString('latin1') === 'ftyp', bytes1.subarray(4, 12).toString('latin1'));
  const hdr1 = mp4Duration(new Uint8Array(bytes1.subarray(0, 262144))) ?? 0;
  check('MP4 header carries the real duration (players show the length)', Math.abs(hdr1 / 1000 - a1.duration) < 0.6, `header ${(hdr1 / 1000).toFixed(2)} s, decoded ${a1.duration.toFixed(2)} s`);
  summary.rec1File = d1.file;
  await closeDialog();

  // ----- Recording 2: microphone + tab sound mixed into one track -----
  await startRec({ mic: !!WAV, tabAudio: true, countdown: 0, resolution: '1080p' });
  st = await rec();
  check('recording with mic + tab sound', st.phase === 'recording' && (st.hasMic || !WAV), st.error ?? '');
  await wait(3000);
  if (WAV) {
    // The microphone is unplugged: the browser ends its track.
    await page.evaluate(() => (window.__micTracks ?? []).filter((t) => t.readyState === 'live').forEach((t) => { t.stop(); t.dispatchEvent(new Event('ended')); }));
    await page.waitForSelector('[data-testid=rec-warning]', { timeout: 5000 }).catch(() => undefined);
    const w = await page.getAttribute('[data-testid=rec-warning]', 'aria-label').catch(() => null);
    check('microphone disconnected: warning, recording continues', /microphone was disconnected/i.test(w ?? '') && (await rec()).phase === 'recording', w ?? 'no warning');
  }
  await wait(2000);
  await stopRec();
  const audio2 = (await page.textContent('[data-testid=rec-info-audio]')) ?? '';
  check('completion: microphone + tab sound', WAV ? /microphone \+ tab sound/.test(audio2) : /tab sound/.test(audio2), audio2);
  const a2m = await analyze({});
  if (WAV) {
    const r = a2m.audio.rms ?? [];
    const m = r.slice(2, -2).reduce((x, y) => x + y, 0) / Math.max(1, r.length - 4);
    check('mixed track carries the narration', m > 0.01, `rms ${m.toFixed(4)}`);
  }
  check('mixed recording: one audio track decodes', !a2m.audio.error && a2m.audio.duration > 4, a2m.audio.error ?? `${a2m.audio.duration?.toFixed(2)} s`);
  await closeDialog();


  // ----- Recording 3: 720p, video only, WebM never mislabelled; Stop sharing from the browser -----
  await startRec({ mic: false, tabAudio: false, countdown: 0, resolution: '720p' });
  await wait(3000);
  // The browser's own "Stop sharing" ends the track: the recording is finished and kept.
  await page.evaluate(() => window.__liveTracks.filter((t) => t.kind === 'video' && t.readyState === 'live').forEach((t) => { t.stop(); t.dispatchEvent(new Event('ended')); }));
  await page.waitForSelector('[data-testid=recording-dialog]', { timeout: 30000 }).catch(async () => console.log('   stop-share state:', JSON.stringify(await rec())));
  await page.waitForFunction(() => !document.querySelector('[data-testid=rec-info-resolution]')?.textContent?.includes('…'), null, { timeout: 30000 });
  const note3 = await page.textContent('[data-testid=rec-note]').catch(() => '');
  check('"Stop sharing" ends and keeps the recording', /Sharing was stopped/.test(note3 ?? ''), note3);
  const a3 = await analyze({});
  const tabAspect3 = await page.evaluate(() => innerWidth / innerHeight);
  check('720p preset: fitted, aspect kept, not enlarged', a3.h <= 720 && a3.w <= 1280 && (a3.w === 1280 || a3.h === 720 || a3.h === 718) && Math.abs(a3.w / a3.h - tabAspect3) < 0.02, `${a3.w}×${a3.h}`);
  check('video-only recording has no audio', /none/.test((await page.textContent('[data-testid=rec-info-audio]')) ?? ''));
  check('video-only stopped: nothing live', (await tracksLive()).length === 0);
  await closeDialog();

  await resizeTest();

  // ----- Interface Scale: the recording controls stay complete in the toolbar -----
  for (const sc of [1.5, 2]) {
    await page.evaluate((v) => window.__ui.scale.getState().setUser(v), sc);
    await wait(400);
    await startRec({ mic: false, tabAudio: false, countdown: 0, resolution: '1080p' });
    const bb = await page.locator('[data-testid=rec-bar]').boundingBox();
    const vw = await page.evaluate(() => innerWidth);
    const stopBox = await page.locator('[data-testid=rec-stop]').boundingBox();
    await page.screenshot({ path: path.join(OUT, `rec-bar-scale-${sc * 100}.png`) });
    check(`Interface Scale ${sc * 100} %: recording controls fully visible`, bb && stopBox && bb.x >= 0 && bb.x + bb.width <= vw && stopBox.width > 20, bb ? `${Math.round(bb.x)}+${Math.round(bb.width)} of ${vw}` : 'none');
    await wait(1500);
    await stopRec();
    await closeDialog();
  }
  await page.evaluate(() => window.__ui.scale.getState().setUser(1));
  await wait(300);

  // ----- Stop at once: either a playable file or "nothing was saved", never an empty file -----
  {
    await startRec({ mic: false, tabAudio: false, countdown: 0, resolution: '1080p' });
    await page.click('[data-testid=rec-stop]');
    await page.waitForSelector('[data-testid=recording-dialog], [data-testid=rec-error]', { timeout: 30000 });
    const empty = await page.isVisible('[data-testid=rec-error]');
    if (empty) {
      const msg = await page.textContent('[data-testid=rec-error]');
      const left = await page.evaluate(async () => {
        const names = [];
        try {
          for await (const [n] of (await (await navigator.storage.getDirectory()).getDirectoryHandle('schematic-lite-recordings')).entries()) names.push(n);
        } catch {
          /* no folder */
        }
        return names.filter((n) => n.startsWith('recording.'));
      });
      check('instant stop: "nothing was saved" message, empty file removed', /nothing was saved/.test(msg ?? '') && left.length === 0 && (await tracksLive()).length === 0, `${msg} [${left.join(',')}]`);
      await page.keyboard.press('Escape');
      await wait(200);
    } else {
      await page.waitForFunction(() => !document.querySelector('[data-testid=rec-info-resolution]')?.textContent?.includes('…'), null, { timeout: 30000 });
      const size = await page.evaluate(() => window.__recorder.getState().result.size);
      check('instant stop: the short file is not empty and readable', size > 0 && /×/.test((await page.textContent('[data-testid=rec-info-resolution]')) ?? ''), `${size} bytes`);
      await closeDialog();
    }
  }

  // ----- Countdown cancel: nothing recorded, tracks released -----
  await page.click('[data-testid=record]');
  await page.click('[data-testid=rec-countdown-3]');
  await page.click('[data-testid=rec-start]');
  await page.waitForSelector('[data-testid=rec-countdown]', { timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, 'countdown.png') });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__recorder.getState().phase === 'idle', null, { timeout: 10000 });
  check('Esc cancels the countdown; capture released', (await tracksLive()).length === 0);


  // ----- Not offered in embeds or inside another page's frame -----
  const ep = await ctx.newPage();
  await ep.goto(BASE + '?embed=1&mode=editor');
  await ep.waitForTimeout(2500);
  check('embed (editor mode): no Record button', (await ep.locator('[data-testid=record]').count()) === 0 && (await ep.locator('[data-testid=toolbar]').count()) === 1);
  await ep.setContent(`<iframe src="${BASE}" style="width:1200px;height:800px"></iframe>`);
  await ep.waitForTimeout(3000);
  const fr = ep.frames().find((x) => x !== ep.mainFrame() && x.url().startsWith(BASE));
  check('inside another page\'s frame: no Record button', !!fr && (await fr.locator('[data-testid=toolbar]').count()) === 1 && (await fr.locator('[data-testid=record]').count()) === 0);
  await ep.close();

  // ----- Refresh during recording: the saved part is recovered and plays -----
  await startRec({ mic: !!WAV, tabAudio: false, countdown: 0, resolution: '1080p' });
  await wait(7000);
  page.once('dialog', (d) => d.accept());
  await page.reload();
  await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).length > 0);
  await page.waitForSelector('[data-testid=recording-dialog]', { timeout: 15000 }).catch(() => undefined);
  const recovered = await page.isVisible('[data-testid=recording-dialog]');
  check('interrupted recording offered after reload', recovered);
  if (recovered) {
    await page.waitForFunction(() => !document.querySelector('[data-testid=rec-info-resolution]')?.textContent?.includes('…'), null, { timeout: 15000 }).catch(() => undefined);
    const a4 = await analyze({ frames: [2], png: true });
    savePng(a4.frames[0].png, path.join(OUT, 'recovered-frame.png'));
    summary.recovered = { duration: a4.duration, size: a4.size };
    check('recovered video plays (≥ 4 s of 7 s)', a4.duration >= 4 && a4.w > 0, `${a4.duration.toFixed(2)} s, ${a4.size} bytes`);
    await page.screenshot({ path: path.join(OUT, 'recovered-dialog.png') });
    await page.click('[data-testid=rec-discard]');
    await page.click('[data-testid=rec-discard-confirm]');
    await wait(500);
    const left = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const names = [];
      for await (const [n] of (await root.getDirectoryHandle('schematic-lite-recordings')).entries()) names.push(n);
      return names;
    });
    check('discard deletes the stored recording', left.length === 0, left.join(','));
  }
}

// ----- Acceptance lessons: real recordings of the four teaching scenarios -----
async function openExample(id) {
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=more-examples]');
  await page.waitForSelector('[data-testid=examples-dialog]');
  const row = `[data-testid=example][data-id="${id}"]`;
  for (const k of ['schematic', 'breadboard', 'explanation']) {
    const box = page.locator(`${row} [data-testid=example-${k}]`);
    if ((await box.isEnabled()) && !(await box.isChecked())) await box.click();
  }
  await page.click(`${row} [data-testid=example-open]`);
  // The previous lesson changed its document: answer the unsaved-changes prompt.
  const prompt = await page.waitForSelector('[data-testid=unsaved-prompt]', { timeout: 1500 }).catch(() => null);
  if (prompt) await page.click('[data-testid=unsaved-discard]');
  await page.waitForSelector('[data-testid=examples-dialog]', { state: 'detached' });
  await wait(800);
}
const simOn = () => page.evaluate(() => !!document.querySelector('[data-testid=sim-panel], [data-testid=wave-viewer]'));
async function runSim(tran) {
  if (!(await simOn())) await page.click('[data-testid=sim-run]');
  if (tran) await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
  else await page.waitForSelector('[data-testid=sim-panel]', { timeout: 30000 });
  await wait(900);
}
async function stopSim() {
  if (await simOn()) await page.click('[data-testid=sim-run]');
  await wait(300);
}
const readings = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=probe-tag]')].map((e) => [e.getAttribute('data-probe'), e.getAttribute('data-value')])));

async function lesson(id, title, tran, steps) {
  await openExample(id);
  await runSim(tran);
  const base = await readings();
  await stopSim();
  await openExample(id);
  await startRec({ mic: !!WAV, tabAudio: false, countdown: 3, resolution: '1080p' });
  const st = await rec();
  check(`${title}: recording`, st.phase === 'recording' && st.pipeline === 'fixed', st.error ?? st.pipeline);
  await runSim(tran);
  const during = await readings();
  check(`${title}: simulation readings identical while recording`, Object.keys(base).length > 0 && JSON.stringify(base) === JSON.stringify(during), `${Object.keys(base).length} readings`);
  await steps();
  await wait(1500);
  await stopSim();
  const active = await elapsedMs();
  await stopRec();
  const a = await analyze({ frames: [2.5, active / 2000, active / 1000 - 1.5], png: true });
  a.frames.forEach((fr, i) => savePng(fr.png, path.join(OUT, `${id}-${i}.png`)));
  check(`${title}: video decodes, duration = recorded time`, Math.abs(a.duration - active / 1000) < 1, `${a.duration.toFixed(1)} s, ${a.w}×${a.h}`);
  if (WAV) {
    const r = a.audio.rms ?? [];
    const m = r.slice(4, -4).reduce((x, y) => x + y, 0) / Math.max(1, r.length - 8);
    check(`${title}: narration audible throughout`, m > 0.01 && r.slice(4, -4).filter((x) => x < 0.002).length < r.length * 0.25, `rms ${m.toFixed(4)}`);
  }
  const d = await download(id);
  const bytes = fs.readFileSync(d.file);
  check(`${title}: MP4 file with header duration`, d.suggested.endsWith('.mp4') && Math.abs((mp4Duration(new Uint8Array(bytes.subarray(0, 262144))) ?? 0) / 1000 - a.duration) < 0.6, d.suggested);
  summary[id] = { file: d.file, duration: a.duration, w: a.w, h: a.h, size: bytes.length, readings: Object.keys(base).length };
  await closeDialog();
}

if (SUITE === 'lessons') {
  await lesson('voltage-divider', 'Voltage Divider', false, async () => {
    // place a part and draw a wire, then change MEGO
    const box = await page.locator('[data-testid=canvas]').boundingBox();
    const n0 = await page.evaluate(() => window.__schematic.getState().doc.components.length);
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.75);
    await page.keyboard.press('a');
    await wait(400);
    await page.keyboard.type('resistor');
    await wait(300);
    await page.keyboard.press('Enter');
    await wait(300);
    await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.75);
    await wait(200);
    await page.keyboard.press('Escape');
    await page.mouse.move(box.x + box.width * 0.45 + 40, box.y + box.height * 0.75);
    await page.keyboard.press('w');
    await page.mouse.click(box.x + box.width * 0.45 + 120, box.y + box.height * 0.75);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    const n1 = await page.evaluate(() => window.__schematic.getState().doc.components.length);
    check('Voltage Divider: part placed while recording', n1 === n0 + 1);
    const v0 = await readings();
    for (let i = 0; i < 10; i++) await page.click('[data-testid=mego-up]');
    await wait(1200);
    const v1 = await readings();
    check('Voltage Divider: MEGO change updates the readings while recording', JSON.stringify(v0) !== JSON.stringify(v1), JSON.stringify(v1).slice(0, 80));
  });
  await lesson('rc-low-pass', 'RC Low-Pass', true, async () => {
    await page.click('[data-testid=explanation-tab-theory]').catch(() => undefined);
    await wait(1200);
    const amp = page.locator('[data-testid=zoolark-amplitude]').first();
    await amp.fill('2');
    await amp.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
    await wait(1500);
    check('RC Low-Pass: Zoolark amplitude changed while recording (re-simulated)', (await page.evaluate(() => window.__schematic.getState().doc.components.some((c) => c.config?.amplitude === '2' || c.config?.amplitude === 2))));
  });
  await lesson('ne555-astable', 'NE555', true, async () => {
    await page.click('[data-testid=playback-play]');
    await wait(500);
    check('NE555: Playback runs while recording', (await page.getAttribute('[data-testid=playback-bar]', 'data-mode')) === 'playing');
    await wait(5000);
    const glow = await page.evaluate(() => document.querySelectorAll('[data-testid=led-glow]').length);
    check('NE555: LED drawn during playback', glow > 0, `${glow}`);
    // The run may already have played to its end (Stop is then disabled).
    if (await page.isEnabled('[data-testid=playback-stop]')) await page.click('[data-testid=playback-stop]');
  });
  await lesson('op-amp-inverting-amplifier', 'TL072', true, async () => {
    await page.click('[data-testid=explanation-tab-theory]').catch(() => undefined);
    await wait(1500);
    const before = await page.textContent('[data-testid=dual-value-pos]');
    await page.click('[data-testid=dual-down-pos]');
    await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
    await wait(1200);
    const after = await page.textContent('[data-testid=dual-value-pos]');
    check('TL072: MEGO Dual adjusted while recording', before !== after, `${before} → ${after}`);
    const scope = await page.evaluate(() => document.querySelectorAll('[data-testid=scope-screen], [data-testid=zoolark-screen]').length);
    void scope;
  });
}

if (OTHER) {
  // REAL: the browser's picker is answered with ANOTHER tab (selected by its title).
  const other = await ctx.newPage();
  await other.goto('data:text/html,<title>EEDraw Other Tab Test</title><h1>Another tab</h1>');
  await page.bringToFront();
  await page.evaluate(() => localStorage.setItem('schematic-lite:recorder', JSON.stringify({ mic: false, tabAudio: false, countdown: 0 })));
  await page.reload();
  await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).length > 0);
  await wait(600);
  await page.evaluate(() => {
    window.__liveTracks = [];
    const md = navigator.mediaDevices;
    const orig = md.getDisplayMedia.bind(md);
    md.getDisplayMedia = async (...a) => {
      // The "this tab" prompt of preferCurrentTab cannot be answered with another tab by the test
      // switch: ask with the general picker instead (the app's checks are unchanged).
      const req = { ...a[0] };
      delete req.preferCurrentTab;
      const s = await orig(req);
      window.__liveTracks.push(...s.getTracks());
      window.__otherLabel = s.getVideoTracks()[0]?.label;
      return s;
    };
  });
  await page.click('[data-testid=record]');
  await page.click('[data-testid=rec-start]');
  await page.waitForSelector('[data-testid=rec-error]', { timeout: 20000 }).catch(() => undefined);
  const msg = (await page.textContent('[data-testid=rec-error]').catch(() => '')) ?? '';
  const live = await page.evaluate(() => window.__liveTracks.filter((t) => t.readyState === 'live').length);
  const phase = await page.evaluate(() => window.__recorder.getState().phase);
  console.log('   captured:', await page.evaluate(() => window.__otherLabel));
  check('another tab chosen in the picker: refused (real capture)', /different browser tab/i.test(msg) && phase === 'idle', msg.slice(0, 90));
  check('another tab: its capture is stopped at once', live === 0, `${live} live`);
  await page.screenshot({ path: path.join(OUT, 'other-tab-refused.png') });
  await other.close();
}

if (SYNC) {
  let st;
  // sync: tab sound alone (recorded directly). sync-mix: the computer's real microphone too, so
  // both go through the Web Audio mix (its ambient sound is far below the beeps).
  const MIX = SUITE === 'sync-mix';
  if (MIX) await ctx.grantPermissions(['microphone']);
  await page.evaluate((mix) => localStorage.setItem('schematic-lite:recorder', JSON.stringify({ mic: mix, tabAudio: true, countdown: 0 })), MIX);
  await page.reload();
  await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).length > 0);
  await wait(600);
  await page.evaluate(() => {
    window.__liveTracks = [];
  });
  // ----- A/V sync: REAL tab sound beeps + magenta flashes at the same instant -----
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = '__flash';
    d.style.cssText = 'position:fixed;inset:0;background:#ff00ff;z-index:99999;display:none;pointer-events:none';
    document.body.appendChild(d);
  });
  // The beep's audio output is opened BEFORE recording: an output that opens in the tab during a
  // recording can shift the captured tab sound (see LESSON_RECORDER.md, Sync).
  await page.evaluate(async () => {
    const ac = (window.__beepCtx ??= new AudioContext());
    await ac.resume();
  });
  await wait(500);
  await startRec({ mic: MIX, tabAudio: true, countdown: 0, resolution: '1080p' });
  st = await rec();
  check('recording with real tab sound', st.phase === 'recording', st.error ?? '');
  const marks = [];
  for (let i = 0; i < 5; i++) {
    await wait(1500);
    marks.push(
      await page.evaluate(() => {
        const ac = (window.__beepCtx ??= new AudioContext());
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.frequency.value = 1000;
        g.gain.value = 0.9;
        o.connect(g).connect(ac.destination);
        const lat = (ac.outputLatency || 0) + (ac.baseLatency || 0);
        const el = document.getElementById('__flash');
        const s = window.__recorder.getState();
        const t = performance.now() - s.startedAt - s.pausedTotal;
        o.start();
        o.stop(ac.currentTime + 0.25);
        el.style.display = 'block';
        setTimeout(() => (el.style.display = 'none'), 250);
        return { t, lat };
      }),
    );
  }
  await wait(1500);
  await stopRec();
  const a2 = await analyze({ flashScan: marks.map((m) => m.t / 1000) });
  const offs = [];
  for (const [i, f] of a2.flashes.entries()) {
    if (f === null) continue;
    const on = (a2.audio.onsets ?? []).reduce((best, x) => (Math.abs(x - f) < Math.abs(best - f) ? x : best), Infinity);
    if (Number.isFinite(on) && Math.abs(on - f) < 0.5) offs.push(Math.round((on - f) * 1000));
    void i;
  }
  summary.sync = { flashes: a2.flashes, onsets: a2.audio.onsets, offsetsMs: offs, outputLatency: marks[0]?.lat };
  console.log('   A/V sync:', JSON.stringify(summary.sync), 'audio', a2.audio?.duration, a2.audio?.error ?? '', 'video', a2.duration);
  check('tab sound recorded (beeps found)', (a2.audio.onsets ?? []).length >= (MIX ? 3 : 4), `${(a2.audio.onsets ?? []).length} onsets`);
  check('flashes found in video', a2.flashes.filter((x) => x !== null).length >= 4);
  // ITU-R BT.1359: audio later than the picture becomes detectable at about 125 ms. The offsets
  // include the browser's own playback delay of the test beep before the tab sound is captured.
  // Judged on the median: a single seek in a variable-frame-rate file can land one frame off.
  const med = [...offs].sort((x, y) => x - y)[Math.floor(offs.length / 2)];
  summary.sync.medianMs = med;
  check('A/V offset ≤ 125 ms (ITU-R BT.1359 detectability, audio late; median)', offs.length >= (MIX ? 3 : 4) && med <= 125 && med >= -45, `median ${med} ms; all ${offs.join(', ')}`);
  const d2 = await download('rec2');
  summary.rec2File = d2.file;
  await closeDialog();
  await page.evaluate(() => document.getElementById('__flash')?.remove());
}

if (SUITE.startsWith('long')) {
  const minutes = Number(SUITE.split(':')[1] ?? 30);
  await load('11-rc-low-pass');
  await startRec({ mic: !!WAV, tabAudio: false, countdown: 0, resolution: '1080p' });
  const samples = [];
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  const tEnd = Date.now() + minutes * 60_000;
  let k = 0;
  while (Date.now() < tEnd) {
    // Keep the page busy like a lesson: pan, zoom, run / stop the simulation.
    k++;
    const box = await page.locator('[data-testid=canvas]').boundingBox();
    await page.mouse.move(box.x + 200 + (k % 7) * 40, box.y + 200 + (k % 5) * 30);
    if (k % 3 === 0) await page.click('[data-testid=sim-run]').catch(() => undefined);
    await page.mouse.wheel(0, k % 2 ? -100 : 100);
    const t = Date.now();
    const lag = await page.evaluate(() => new Promise((r) => { const s = performance.now(); setTimeout(() => r(performance.now() - s), 0); }));
    const m = await cdp.send('Performance.getMetrics');
    const heap = m.metrics.find((x) => x.name === 'JSHeapUsedSize')?.value ?? 0;
    const st = await rec();
    samples.push({ min: +((minutes * 60_000 - (tEnd - t)) / 60_000).toFixed(2), heapMB: +(heap / 1048576).toFixed(1), savedMB: +(st.saved / 1048576).toFixed(1), lagMs: +lag.toFixed(1), phase: st.phase });
    if (samples.length % 10 === 0) console.log('   long:', JSON.stringify(samples.at(-1)));
    if (st.phase !== 'recording') break;
    await wait(15_000);
  }
  const active = await elapsedMs();
  await stopRec();
  const a = await analyze({ frames: [5, active / 2000, active / 1000 - 5], png: true, audio: false });
  // Narration at the end: the init segment (ftyp + moov) plus the last fragments form a small,
  // valid MP4 that is decoded on its own (decoding a whole hour would need gigabytes).
  const tail = await page.evaluate(async () => {
    const blob = window.__recorder.getState().result.blob;
    const u32 = async (o) => new DataView(await blob.slice(o, o + 8).arrayBuffer());
    let off = 0;
    let init = 0;
    const moofs = [];
    while (off + 8 <= blob.size) {
      const dv = await u32(off);
      const size = dv.getUint32(0);
      const type = String.fromCharCode(dv.getUint8(4), dv.getUint8(5), dv.getUint8(6), dv.getUint8(7));
      if (type === 'moof') {
        if (!init) init = off;
        moofs.push(off);
      }
      if (size < 8) break;
      off += size;
    }
    const from = moofs[Math.max(0, moofs.length - 4)];
    const mini = new Blob([blob.slice(0, init), blob.slice(from)], { type: blob.type });
    const ac = new OfflineAudioContext(1, 48000, 48000);
    const buf = await ac.decodeAudioData(await mini.arrayBuffer());
    const ch = buf.getChannelData(0);
    let s = 0;
    for (const x of ch) s += x * x;
    return { fragments: moofs.length, tailSeconds: buf.duration, rms: Math.sqrt(s / ch.length) };
  });
  summary.longTail = tail;
  console.log('   tail audio:', JSON.stringify(tail));
  savePng(a.frames[0].png, path.join(OUT, 'long-start.png'));
  savePng(a.frames[1].png, path.join(OUT, 'long-middle.png'));
  savePng(a.frames[2].png, path.join(OUT, 'long-end.png'));
  const heaps = samples.map((s) => s.heapMB);
  summary.long = { minutes, active: active / 1000, duration: a.duration, size: a.size, w: a.w, h: a.h, heapFirst: heaps[0], heapMax: Math.max(...heaps), heapLast: heaps.at(-1), maxLag: Math.max(...samples.map((s) => s.lagMs)), samples };
  console.log('   long result:', JSON.stringify({ ...summary.long, samples: undefined }));
  check(`long recording (${minutes} min) completes`, a.duration > minutes * 60 - 30, `${a.duration.toFixed(1)} s`);
  check('long: video duration = active time', Math.abs(a.duration - active / 1000) < 2, `${a.duration.toFixed(1)} vs ${(active / 1000).toFixed(1)}`);
  check('long: JS heap stays flat (< +60 MB)', Math.max(...heaps) - heaps[0] < 60, `${heaps[0]} → max ${Math.max(...heaps)} MB`);
  check('long: editor responsive (event-loop lag < 250 ms)', summary.long.maxLag < 250, `${summary.long.maxLag} ms`);
  if (WAV) {
    check('long: narration still present at the end (last fragments decoded)', tail.rms > 0.01 && tail.tailSeconds > 5, `rms ${tail.rms.toFixed(4)} over ${tail.tailSeconds.toFixed(1)} s, ${tail.fragments} fragments`);
  }
  const d = await download('long');
  summary.longFile = d.file;
  summary.longBytes = fs.statSync(d.file).size;
  check('long: download complete', summary.longBytes === a.size, `${summary.longBytes} bytes`);
  const hdrL = mp4Duration(new Uint8Array(fs.readFileSync(d.file).subarray(0, 262144))) ?? 0;
  check('long: MP4 header duration = recorded time', Math.abs(hdrL / 1000 - active / 1000) < 2, `${(hdrL / 1000).toFixed(1)} s`);
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(path.join(OUT, `summary-${SUITE.replace(':', '-')}.json`), JSON.stringify({ results, summary }, null, 1));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
