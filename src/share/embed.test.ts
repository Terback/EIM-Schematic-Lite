// Embed parameters, the HTML snippet, and the read-only commit rules of embed modes.
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_EMBED, EMBED_SHOW, embedAllows, embedQuery, embedUrl, iframeHtml, parseEmbed, readOnly, controlsEnabled, useEmbed } from './embed';
import { parseProject } from '../persistence/serialize';
import { setCommitGuard, useEditor } from '../store/editorStore';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
const doc = parseProject(fs.readFileSync('examples/v2/library/led-switch.schematic.json', 'utf8')).doc;

afterEach(() => {
  useEmbed.setState({ cfg: null });
  setCommitGuard(null);
});

describe('embed parameters', () => {
  it('is an embed only with embed=1', () => {
    expect(parseEmbed('')).toBeNull();
    expect(parseEmbed('?embed=0')).toBeNull();
    expect(parseEmbed('?embed=1')).toEqual({ mode: 'viewer', show: new Set(EMBED_SHOW) });
  });

  it('reads mode and show, ignoring unknown values', () => {
    const c = parseEmbed('?embed=1&mode=interactive&show=schematic,sim,evil,waves')!;
    expect(c.mode).toBe('interactive');
    expect([...c.show]).toEqual(['schematic', 'sim', 'waves']);
    expect(parseEmbed('?embed=1&mode=admin')!.mode).toBe('viewer');
    expect(parseEmbed('?embed=1&show=')!.show.size).toBe(0);
  });

  it('round-trips through the URL', () => {
    const cfg = { mode: 'editor' as const, show: new Set(['breadboard', 'explanation'] as const) };
    const url = embedUrl('s1.abc', cfg, 'https://example.org/app/');
    expect(url).toBe('https://example.org/app/?embed=1&mode=editor&show=breadboard,explanation#share=s1.abc');
    expect(parseEmbed(embedQuery(cfg))).toEqual(cfg);
    expect(parseEmbed(embedQuery(DEFAULT_EMBED))).toEqual(DEFAULT_EMBED);
  });

  it('escapes the iframe snippet', () => {
    const h = iframeHtml('https://x.org/?a=1&b="2"', { width: 800, height: 500, responsive: true, title: '<b>"RC"</b>' });
    expect(h).toContain('src="https://x.org/?a=1&amp;b=&quot;2&quot;"');
    expect(h).toContain('title="&lt;b>&quot;RC&quot;&lt;/b>"');
    expect(h).toContain('width="100%" height="500"');
    expect(h).not.toMatch(/allow-same-origin|sandbox/);
    expect(iframeHtml('u', { width: 800, height: 500, responsive: false, title: '' })).toContain('width="800" height="500"');
  });
});

describe('read-only embed modes', () => {
  const sw = doc.components.find((c) => c.ref === 'SW1' && c.id.startsWith('s:'))!;
  const toggled = { ...doc, components: doc.components.map((c) => (c === sw ? { ...c, config: { ...c.config, switchClosed: !c.config?.switchClosed } } : c)) };
  const moved = { ...doc, components: doc.components.map((c) => (c === sw ? { ...c, x: c.x + 10 } : c)) };
  const deleted = { ...doc, components: doc.components.filter((c) => c !== sw) };
  const rewired = { ...doc, wires: doc.wires.slice(1) };

  it('the full application accepts everything', () => {
    expect(readOnly()).toBe(false);
    expect(controlsEnabled()).toBe(true);
    for (const d of [toggled, moved, deleted, rewired]) expect(embedAllows(d, doc)).toBe(true);
  });

  it('viewer accepts nothing, interactive only control settings, editor everything', () => {
    useEmbed.setState({ cfg: { mode: 'viewer', show: new Set(EMBED_SHOW) } });
    expect(readOnly()).toBe(true);
    expect(controlsEnabled()).toBe(false);
    for (const d of [toggled, moved, deleted, rewired]) expect(embedAllows(d, doc)).toBe(false);
    useEmbed.setState({ cfg: { mode: 'interactive', show: new Set(EMBED_SHOW) } });
    expect(controlsEnabled()).toBe(true);
    expect(embedAllows(toggled, doc)).toBe(true);
    for (const d of [moved, deleted, rewired]) expect(embedAllows(d, doc)).toBe(false);
    useEmbed.setState({ cfg: { mode: 'editor', show: new Set(EMBED_SHOW) } });
    expect(readOnly()).toBe(false);
    for (const d of [toggled, moved, deleted, rewired]) expect(embedAllows(d, doc)).toBe(true);
  });

  it('the store refuses a guarded commit and drops its live preview', () => {
    useEditor.getState().loadDocument(doc);
    useEmbed.setState({ cfg: { mode: 'interactive', show: new Set(EMBED_SHOW) } });
    setCommitGuard(embedAllows);
    useEditor.getState().setDocTransient(moved);
    useEditor.getState().commit(moved, doc);
    expect(useEditor.getState().doc).toBe(doc);
    expect(useEditor.getState().past.length).toBe(0);
    useEditor.getState().commit(toggled);
    expect(useEditor.getState().doc.components.find((c) => c.id === sw.id)!.config?.switchClosed).toBe(!sw.config?.switchClosed);
    expect(useEditor.getState().past.length).toBe(1);
  });
});

describe('Simulation Playback and the embed guards', () => {
  it('playback makes every mode read-only and locks the controls; stopping restores them', async () => {
    const { usePlayback } = await import('../sim/playback/lock');
    useEmbed.setState({ cfg: null });
    usePlayback.setState({ mode: 'paused' });
    expect(readOnly()).toBe(true);
    expect(controlsEnabled()).toBe(false);
    useEmbed.setState({ cfg: { mode: 'interactive', show: new Set(EMBED_SHOW) } });
    expect(controlsEnabled()).toBe(false);
    usePlayback.setState({ mode: 'idle' });
    expect(controlsEnabled()).toBe(true);
    useEmbed.setState({ cfg: null });
    expect(readOnly()).toBe(false);
  });

  it('old embed links without "playback" in show= do not show it; links without show= do', () => {
    expect(parseEmbed('?embed=1&mode=viewer&show=schematic,sim,waves')!.show.has('playback')).toBe(false);
    expect(parseEmbed('?embed=1&mode=viewer')!.show.has('playback')).toBe(true);
  });
});
