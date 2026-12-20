import { describe, expect, it } from 'vitest';
import {
  activeTime,
  bytesPerMinute,
  checkSurface,
  containerOf,
  DEFAULT_SETTINGS,
  extensionOf,
  fitResolution,
  formatBytes,
  formatDuration,
  formatLabel,
  parseSettings,
  pickFormat,
  projectSlug,
  recordingFileName,
  videoBitrate,
} from './capabilities';
import { parseMeta } from './storage';
import { mp4Duration, patchMp4Duration } from './mp4';

const only = (...ok: string[]) => (t: string) => ok.includes(t);

describe('format choice', () => {
  it('prefers MP4 with in-band H.264 parameter sets (avc3), then avc1', () => {
    expect(pickFormat(only('video/mp4;codecs=avc3.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2'), true)?.mime).toBe('video/mp4;codecs=avc3.42E01F,mp4a.40.2');
    expect(formatLabel('video/mp4;codecs=avc3.42E01F,mp4a.40.2')).toBe('MP4 (H.264 + AAC)');
  });
  it('prefers MP4 (H.264 + AAC) when the browser can record it', () => {
    const f = pickFormat(only('video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp9,opus'), true);
    expect(f).toEqual({ mime: 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', container: 'mp4' });
  });
  it('falls back to WebM, never labelled MP4', () => {
    const f = pickFormat(only('video/webm;codecs=vp8,opus'), true)!;
    expect(f.container).toBe('webm');
    expect(extensionOf(f.container)).toBe('webm');
  });
  it('uses video-only types without audio', () => {
    expect(pickFormat(only('video/mp4;codecs=avc1.42E01F'), false)?.mime).toBe('video/mp4;codecs=avc1.42E01F');
    expect(pickFormat(only('video/mp4;codecs=avc1.42E01F'), true)).toBeNull();
  });
  it('null when nothing is supported or the check throws', () => {
    expect(pickFormat(() => false, true)).toBeNull();
    expect(
      pickFormat(() => {
        throw new Error('x');
      }, false),
    ).toBeNull();
  });
  it('container and label come from the actual MIME type', () => {
    expect(containerOf('video/mp4;codecs=avc1.420032,mp4a.40.2')).toBe('mp4');
    expect(containerOf('video/x-matroska;codecs=avc1')).toBeNull();
    expect(formatLabel('video/mp4;codecs=avc1.420032,mp4a.40.2')).toBe('MP4 (H.264 + AAC)');
    expect(formatLabel('video/webm;codecs=vp9,opus')).toBe('WebM (VP9 + Opus)');
    expect(formatLabel('video/webm')).toBe('WebM');
  });
});

describe('size and bit rate', () => {
  it('fits into the preset box keeping the aspect ratio, never enlarging', () => {
    expect(fitResolution(2400, 1350, '1080p')).toEqual({ w: 1920, h: 1080 });
    expect(fitResolution(2560, 1200, '1080p')).toEqual({ w: 1920, h: 900 });
    expect(fitResolution(1366, 768, '1080p')).toEqual({ w: 1366, h: 768 });
    expect(fitResolution(1366, 768, '720p')).toEqual({ w: 1280, h: 718 });
    expect(fitResolution(1601, 901, 'original')).toEqual({ w: 1600, h: 900 });
  });
  it('bit rate scales with pixels and stays in bounds', () => {
    expect(videoBitrate(1920, 1080, 30)).toBe(4_000_000);
    expect(videoBitrate(1280, 720, 30)).toBeLessThan(4_000_000);
    expect(videoBitrate(2560, 1440, 30)).toBeGreaterThan(4_000_000);
    expect(videoBitrate(100, 100, 30)).toBe(1_500_000);
    expect(videoBitrate(8000, 8000, 60)).toBe(16_000_000);
    expect(bytesPerMinute(4_000_000, true)).toBe(((4_000_000 + 128_000) * 60) / 8);
  });
});

describe('names and time', () => {
  it('file name carries date, time, project and the real extension', () => {
    const d = new Date(2026, 11, 19, 18, 0, 0);
    expect(recordingFileName(d, 'mp4')).toBe('EEDraw-Lesson-2026-12-19-180000.mp4');
    expect(recordingFileName(d, 'webm', 'RC Low-Pass.schematic.json')).toBe('EEDraw-Lesson-2026-12-19-180000-RC-Low-Pass.webm');
    expect(projectSlug('../a/b<>:"|?*.schematic.json')).toBe('ab');
    expect(projectSlug(null)).toBe('');
  });
  it('durations and sizes', () => {
    expect(formatDuration(7_400)).toBe('0:07');
    expect(formatDuration(754_000)).toBe('12:34');
    expect(formatDuration(3_723_000)).toBe('1:02:03');
    expect(formatBytes(1536)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
  it('active time excludes pauses', () => {
    expect(activeTime(0, 10_000, 3_000, null)).toBe(7_000);
    expect(activeTime(0, 10_000, 3_000, 8_000)).toBe(5_000);
  });
});

describe('only this tab', () => {
  it('refuses windows and screens', () => {
    expect(checkSurface('window', ['h'], { handle: 'h' })).toEqual({ ok: false, reason: 'not-tab' });
    expect(checkSurface('monitor', [], undefined)).toEqual({ ok: false, reason: 'not-tab' });
    expect(checkSurface(undefined, [], undefined)).toEqual({ ok: false, reason: 'not-tab' });
  });
  it('refuses another tab when the handle can be checked', () => {
    expect(checkSurface('browser', ['h'], null)).toEqual({ ok: false, reason: 'other-tab' });
    expect(checkSurface('browser', ['h'], { handle: 'other' })).toEqual({ ok: false, reason: 'other-tab' });
    expect(checkSurface('browser', ['old', 'h'], { handle: 'old' })).toEqual({ ok: true });
    // Browser without the Capture Handle API: a tab is accepted (the dialog says so).
    expect(checkSurface('browser', [], undefined)).toEqual({ ok: true });
  });
  it('Region Capture decides first; a known handle still proves this tab', () => {
    expect(checkSurface('browser', ['h'], null, true)).toEqual({ ok: true });
    expect(checkSurface('browser', ['h'], { handle: 'h' }, false)).toEqual({ ok: true });
    expect(checkSurface('browser', ['h'], null, false)).toEqual({ ok: false, reason: 'other-tab' });
    expect(checkSurface('browser', [], undefined, false)).toEqual({ ok: false, reason: 'other-tab' });
    expect(checkSurface('window', ['h'], { handle: 'h' }, true)).toEqual({ ok: false, reason: 'not-tab' });
  });
});

describe('stored data', () => {
  it('settings from untrusted JSON', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ resolution: '4k', fps: 24, countdown: 9, micVolume: 999, mic: 'yes' })).toEqual({ ...DEFAULT_SETTINGS, micVolume: 200 });
    expect(parseSettings({ resolution: '720p', fps: 60, countdown: 0, mic: false, tabAudio: true })).toMatchObject({ resolution: '720p', fps: 60, countdown: 0, mic: false, tabAudio: true });
  });
  it('metadata: only our own file names and matching extensions', () => {
    const ok = { file: 'recording.mp4', mime: 'video/mp4;codecs=avc1', fileName: 'a.mp4', state: 'recording', durationMs: 5000 };
    expect(parseMeta(ok)).toMatchObject({ container: 'mp4', state: 'recording', durationMs: 5000, downloaded: false });
    expect(parseMeta({ ...ok, file: '../x.mp4' })).toBeNull();
    expect(parseMeta({ ...ok, mime: 'video/webm' })).toBeNull();
    expect(parseMeta({ ...ok, fileName: 'a/b:c.mp4' })?.fileName).toBe('a-b-c.mp4');
    expect(parseMeta('x')).toBeNull();
  });
});

describe('MP4 duration fix', () => {
  const box = (type: string, ...parts: Uint8Array[]) => {
    const len = 8 + parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(len);
    new DataView(out.buffer).setUint32(0, len);
    out.set([...type].map((c) => c.charCodeAt(0)), 4);
    let o = 8;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  };
  const u32 = (...v: number[]) => {
    const b = new Uint8Array(v.length * 4);
    v.forEach((x, i) => new DataView(b.buffer).setUint32(i * 4, x));
    return b;
  };
  // version/flags, creation, modification, timescale, duration (+ padding like the real boxes)
  const mvhd = box('mvhd', u32(0, 0, 0, 1000, 0), new Uint8Array(80));
  const tkhd = box('tkhd', u32(0, 0, 0, 1, 0, 0), new Uint8Array(60));
  const mdhd = (ts: number) => box('mdhd', u32(0, 0, 0, ts, 1234), new Uint8Array(4));
  const file = () => {
    const moov = box('moov', mvhd, box('trak', tkhd, box('mdia', mdhd(48000))), box('trak', tkhd, box('mdia', mdhd(30000))), box('mvex', box('mehd', u32(0, 0))));
    const moof = box('moof', new Uint8Array(16));
    const parts = [box('ftyp', new Uint8Array(8)), moov, moof, box('mdat', new Uint8Array(32))];
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      all.set(p, o);
      o += p.length;
    }
    return all;
  };
  it('writes the duration into mvhd, every tkhd / mdhd and mehd; nothing moves', () => {
    const f = file();
    const before = f.length;
    const tail = f.slice(-56);
    expect(patchMp4Duration(f, 12_345)).toBe(6);
    expect(f.length).toBe(before);
    expect(f.slice(-56)).toEqual(tail);
    expect(mp4Duration(f)).toBe(12_345);
    const dv = new DataView(f.buffer);
    const find = (t: string, from = 0) => {
      for (let i = from; i < f.length - 4; i++) if (String.fromCharCode(f[i], f[i + 1], f[i + 2], f[i + 3]) === t) return i - 4;
      return -1;
    };
    const md1 = find('mdhd');
    expect(dv.getUint32(md1 + 8 + 16)).toBe(Math.round(12.345 * 48000));
    const md2 = find('mdhd', md1 + 8);
    expect(dv.getUint32(md2 + 8 + 16)).toBe(Math.round(12.345 * 30000));
    expect(dv.getUint32(find('mehd') + 8 + 4)).toBe(12_345);
  });
  it('leaves anything else alone', () => {
    expect(patchMp4Duration(new Uint8Array(64), 1000)).toBe(0);
    const f = file();
    expect(patchMp4Duration(f.slice(0, 60), 1000)).toBe(0);
    expect(patchMp4Duration(f, 0)).toBe(0);
  });
});
