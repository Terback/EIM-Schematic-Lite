// Share links: round trip, size limits (encoded and decompressed), damaged / foreign links, and
// sanitising of untrusted content (the same parser as opened files).
import { describe, expect, it } from 'vitest';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { decodeShare, encodeShare, MAX_SHARE_CHARS, payloadFromHash, SHARE_PREFIX, ShareError, shareUrl, sharedFileName } from './shareLink';
import type { SchematicDoc } from '../types';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
const example = parseProject(fs.readFileSync('examples/v2/library/ne555-astable.schematic.json', 'utf8')).doc;

async function rawPayload(text: string): Promise<string> {
  const s = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(text));
      c.close();
    },
  }).pipeThrough(new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>);
  const buf = new Uint8Array(await new Response(s).arrayBuffer());
  let bin = '';
  for (const b of buf) bin += String.fromCharCode(b);
  return SHARE_PREFIX + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('share links', () => {
  it('round-trips a project exactly as a saved file does', async () => {
    const p = await encodeShare(example, 'My 555 blinker');
    expect(p.startsWith(SHARE_PREFIX)).toBe(true);
    expect(p.length).toBeLessThan(20_000);
    const back = await decodeShare(p);
    expect(back.title).toBe('My 555 blinker');
    expect(back.doc).toEqual(parseProject(serializeProject(example, DEFAULT_SETTINGS, null, false)).doc);
    // Explanation, probes and simulation setup travel with it.
    expect(back.doc.explanation?.title).toBe('NE555 Astable');
    expect(back.doc.probes?.length).toBeGreaterThan(0);
    expect(back.doc.simSetup?.analysis).toBe('tran');
  });

  it('carries only the drawing: no file name, no settings of the sender', async () => {
    const p = await encodeShare(example, 'x');
    const text = new TextDecoder().decode(
      new Uint8Array(
        await new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              const b = atob(p.slice(3).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - ((p.length - 3) % 4)) % 4));
              c.enqueue(Uint8Array.from(b, (ch) => ch.charCodeAt(0)));
              c.close();
            },
          }).pipeThrough(new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>),
        ).arrayBuffer(),
      ),
    );
    const o = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(o).sort()).toEqual(['eimShare', 'project', 'title']);
    expect(JSON.stringify(o)).not.toMatch(/fileName|autosave|refImage/);
    expect((o.project as { settings: unknown }).settings).toEqual(JSON.parse(serializeProject(example, DEFAULT_SETTINGS, null, false)).settings);
  });

  it('cleans the title', async () => {
    const back = await decodeShare(await encodeShare(example, '  a\u0000b\n c  '.repeat(1) + 'x'.repeat(300)));
    expect(back.title.startsWith('a b c')).toBe(true);
    expect(back.title.length).toBe(120);
    expect((await decodeShare(await encodeShare(example, ''))).title).toBe('Shared project');
  });

  it('refuses a project too large for a link, with a readable message', async () => {
    // Random text does not compress.
    const noise = Array.from({ length: 4 }, () => Array.from(crypto.getRandomValues(new Uint8Array(35_000)), (b) => String.fromCharCode(48 + (b % 75))).join('')).join('');
    // Texts hold at most 5000 characters: many of them.
    const extra = Array.from({ length: 28 }, (_, i) => ({ id: `big${i}`, kind: 'text' as const, x: 0, y: i * 20, text: noise.slice(i * 5000, (i + 1) * 5000), size: 10, rotation: 0 as const }));
    const big: SchematicDoc = { ...example, texts: [...example.texts, ...extra] };
    await expect(encodeShare(big, 'big')).rejects.toThrow(/too large to share as a link/);
  });

  it('stops unpacking a decompression bomb at the limit', async () => {
    const bomb = await rawPayload(`{"eimShare":1,"title":"b","project":{"x":"${'0'.repeat(6_000_000)}"}}`);
    expect(bomb.length).toBeLessThan(MAX_SHARE_CHARS);
    await expect(decodeShare(bomb)).rejects.toThrow(/too large to open/);
  });

  it('reports damaged, truncated and foreign links', async () => {
    const good = await encodeShare(example, 'x');
    await expect(decodeShare(good.slice(0, Math.floor(good.length / 2)))).rejects.toBeInstanceOf(ShareError);
    await expect(decodeShare('s1.@@@')).rejects.toThrow(/damaged/);
    await expect(decodeShare('s9.abc')).rejects.toThrow(/not a shared-project link/);
    await expect(decodeShare(SHARE_PREFIX + 'A'.repeat(MAX_SHARE_CHARS))).rejects.toThrow(/too long/);
    await expect(decodeShare(await rawPayload('not json'))).rejects.toThrow(/not valid/);
    await expect(decodeShare(await rawPayload('{"eimShare":1,"title":"t"}'))).rejects.toThrow(/does not contain/);
    await expect(decodeShare(await rawPayload('{"eimShare":1,"project":{"format":"other"}}'))).rejects.toThrow(/could not be opened/);
  });

  it('sanitises untrusted content like an opened file', async () => {
    const project = JSON.parse(serializeProject(example, DEFAULT_SETTINGS, null, false)) as Record<string, unknown>;
    project.symbols = {
      evil: { id: 'evil', name: 'Evil', category: 'Custom', refPrefix: 'U', body: '<g onload="alert(1)"><script>alert(1)</script><path d="M0 0L10 0"/></g>', pins: [], bounds: { x: 0, y: 0, w: 10, h: 10 } },
    };
    const back = await decodeShare(await rawPayload(JSON.stringify({ eimShare: 1, title: 't', project })));
    const body = back.doc.symbols.evil.body;
    expect(body).not.toMatch(/script|onload|alert/i);
    expect(body).toMatch(/path/);
  });

  it('builds and reads URLs', () => {
    expect(shareUrl('s1.abc', 'https://example.org/app/')).toBe('https://example.org/app/#share=s1.abc');
    expect(payloadFromHash('#share=s1.abc')).toBe('s1.abc');
    expect(payloadFromHash('#other')).toBeNull();
    expect(sharedFileName('RC Low-Pass Filter!')).toBe('rc-low-pass-filter.schematic.json');
    expect(sharedFileName('###')).toBe('shared-project.schematic.json');
  });
});

describe('library definitions in links', () => {
  // NE555: MEGO is embedded (an official definition); RC low-pass: Zoolark (too large for a link alone).
  const mego = Object.values(example.symbols)[0];
  const megoLib = { [mego.id]: { ...mego, official: true } };
  const lowPass = parseProject(fs.readFileSync('examples/v2/library/rc-low-pass.schematic.json', 'utf8')).doc;
  const zoolark = Object.values(lowPass.symbols)[0];

  it('leaves out definitions identical to the library and restores them exactly', async () => {
    const full = await encodeShare(example, 'x');
    const short = await encodeShare(example, 'x', megoLib);
    expect(short.length).toBeLessThan(full.length);
    expect((await decodeShare(short, megoLib)).doc).toEqual((await decodeShare(full)).doc);
    // Zoolark's artwork alone is too large for a link: with the library it shares easily.
    const lp = await encodeShare(lowPass, 'x', { [zoolark.id]: zoolark });
    expect(lp.length).toBeLessThan(20_000);
    expect((await decodeShare(lp, { [zoolark.id]: zoolark })).doc).toEqual(parseProject(serializeProject(lowPass, DEFAULT_SETTINGS, null, false)).doc);
  });

  it('refuses a link whose library definition differs or is missing', async () => {
    const short = await encodeShare(example, 'x', megoLib);
    await expect(decodeShare(short, { [mego.id]: { ...mego, body: mego.body + '<path d="M0 0L1 1"/>' } })).rejects.toThrow(/different version of the library/);
    await expect(decodeShare(short, {})).rejects.toThrow(/not available here/);
  });

  it('keeps a definition that differs from the library (an older project)', async () => {
    const p = await encodeShare(example, 'x', { [mego.id]: { ...mego, name: 'Newer MEGO' } });
    expect((await decodeShare(p, {})).doc.symbols[mego.id]).toEqual(parseProject(serializeProject(example, DEFAULT_SETTINGS, null, false)).doc.symbols[mego.id]);
  });
});
