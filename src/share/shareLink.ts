// Share Project (V2): the project travels INSIDE the link, in the URL fragment (#share=…), which
// browsers never send to a server. No account, no database, no upload: the link is a snapshot.
//
// Payload: "s1." + base64url(deflate-raw(JSON envelope)), envelope = { eimShare: 1, title, project }
// where `project` is the ordinary project file object (serializeProject with default settings, no
// reference image). It carries only the drawing: never the file name, browser storage, preferences,
// My Library or autosave. Official library definitions the project embeds (EIM instrument artwork
// is large) are left out when they are identical to the sender's library and listed in `lib`
// (id → content hash); the recipient's app puts its own copy back only when the hash matches, so
// a link never silently changes artwork or pin positions (a different library version is refused).
//
// Safety for untrusted links: the encoded length and the DECOMPRESSED size are limited (the
// stream is cancelled as soon as it passes the limit), the text must be valid UTF-8 JSON with the
// expected envelope, and the project goes through `parseProject` (the same sanitising parser as
// opened files: SVG symbol bodies, images and equations are sanitised there). Errors are readable
// messages; nothing is truncated silently.
import type { SchematicDoc, SymbolDef } from '../types';
import { parseProject, portableSymbol, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';

export const SHARE_PREFIX = 's1.';
/** Longest link payload created or accepted (characters after "#share="). */
export const MAX_SHARE_CHARS = 120_000;
/** Above this, some mail and chat apps may shorten or break the link (a warning, not an error). */
export const LONG_LINK_CHARS = 8_000;
/** Largest decompressed envelope accepted (bytes). */
export const MAX_SHARE_JSON = 4_000_000;
const MAX_TITLE = 120;

export class ShareError extends Error {}

export interface SharedProject {
  title: string;
  doc: SchematicDoc;
}

// ───────────── base64url ─────────────

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new ShareError('The link is damaged (it contains characters a shared link never has).');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  let bin: string;
  try {
    bin = atob(b64);
  } catch {
    throw new ShareError('The link is damaged (it could not be decoded).');
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ───────────── compression ─────────────

const streamOf = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes);
      c.close();
    },
  });

async function readAll(stream: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new ShareError(`The shared project is too large to open (more than ${Math.round(max / 1e6)} MB when unpacked).`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function deflate(text: string): Promise<Uint8Array> {
  return readAll(streamOf(new TextEncoder().encode(text)).pipeThrough(new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>), Infinity);
}

async function inflate(bytes: Uint8Array, max: number): Promise<string> {
  let raw: Uint8Array;
  try {
    raw = await readAll(streamOf(bytes).pipeThrough(new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>), max);
  } catch (e) {
    if (e instanceof ShareError) throw e;
    throw new ShareError('The link is damaged or incomplete (it could not be unpacked). Ask for the link again, copied in full.');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    throw new ShareError('The link is damaged (the content is not text).');
  }
}

// ───────────── payload ─────────────

/** The form a symbol definition takes in a project file, as text. */
const canonical = (def: SymbolDef) => JSON.stringify(portableSymbol(def));

/** FNV-1a (32-bit) of a string, as 8 hex digits: identifies a library definition's content. */
export function contentHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const cleanTitle = (t: unknown) => (typeof t === 'string' ? t.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE) : '');

/** The link payload of a drawing (throws a ShareError when it is too large for a link). */
export async function encodeShare(doc: SchematicDoc, title: string, library: Record<string, SymbolDef> = {}): Promise<string> {
  const project = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null, false)) as { symbols: Record<string, unknown> };
  const lib: Record<string, string> = {};
  for (const [id, def] of Object.entries(project.symbols)) {
    const own = library[id];
    if (own && JSON.stringify(def) === canonical(own)) {
      lib[id] = contentHash(canonical(own));
      delete project.symbols[id];
    }
  }
  const env = JSON.stringify({ eimShare: 1, title: cleanTitle(title), project, ...(Object.keys(lib).length ? { lib } : {}) });
  const payload = SHARE_PREFIX + toBase64Url(await deflate(env));
  if (payload.length > MAX_SHARE_CHARS) {
    throw new ShareError(
      `This project is too large to share as a link (${Math.ceil(payload.length / 1000)} k characters, the limit is ${MAX_SHARE_CHARS / 1000} k). ` +
        'Inserted images take the most room: remove or shrink them, or Save the project and send the file instead.',
    );
  }
  return payload;
}

/** Decode an untrusted link payload into a sanitised project. */
export async function decodeShare(payload: string, library: Record<string, SymbolDef> = {}): Promise<SharedProject> {
  if (!payload.startsWith(SHARE_PREFIX)) throw new ShareError('This is not a shared-project link of this application, or it was made by a newer version.');
  if (payload.length > MAX_SHARE_CHARS) throw new ShareError('The link is too long to be a shared project.');
  const text = await inflate(fromBase64Url(payload.slice(SHARE_PREFIX.length)), MAX_SHARE_JSON);
  let env: unknown;
  try {
    env = JSON.parse(text);
  } catch {
    throw new ShareError('The link is damaged (the content is not valid).');
  }
  if (typeof env !== 'object' || env === null || (env as { eimShare?: unknown }).eimShare !== 1 || typeof (env as { project?: unknown }).project !== 'object') {
    throw new ShareError('The link does not contain a shared project.');
  }
  const e = env as { title?: unknown; project: Record<string, unknown>; lib?: unknown };
  // Library definitions left out by the sender: our own copy, only when it is the same content.
  if (e.lib !== undefined) {
    if (typeof e.lib !== 'object' || e.lib === null || Array.isArray(e.lib)) throw new ShareError('The link is damaged (library list).');
    const symbols = (typeof e.project.symbols === 'object' && e.project.symbols !== null ? e.project.symbols : {}) as Record<string, unknown>;
    for (const [id, hash] of Object.entries(e.lib as Record<string, unknown>).slice(0, 500)) {
      const own = library[id];
      if (!own) throw new ShareError(`This link uses “${id}” from the library, which is not available here (yet). Reload the page, or ask for the project file.`.replace(id, id.slice(0, 80)));
      if (contentHash(canonical(own)) !== hash) {
        throw new ShareError(`This link was made with a different version of the library (“${own.name}” has changed). Ask the sender for a new link or the project file.`);
      }
      symbols[id] = JSON.parse(canonical(own)) as unknown;
    }
    e.project.symbols = symbols;
  }
  let doc: SchematicDoc;
  try {
    doc = parseProject(JSON.stringify(e.project)).doc;
  } catch (err) {
    throw new ShareError(`The shared project could not be opened: ${(err as Error).message}`);
  }
  return { title: cleanTitle(e.title) || 'Shared project', doc };
}

// ───────────── URLs ─────────────

/**
 * Absolute URL of the application that links point to: `VITE_PUBLIC_URL` when the build sets it
 * (the one public website), else the address this copy is served from.
 */
export function appUrl(): string {
  const configured = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.trim();
  if (configured) return configured.endsWith('/') ? configured : `${configured}/`;
  return new URL(import.meta.env.BASE_URL, window.location.origin).href;
}

export const shareUrl = (payload: string, base = appUrl()) => `${base}#share=${payload}`;

/** The payload in a location hash ("#share=…"), or null. */
export function payloadFromHash(hash: string): string | null {
  const m = /^#share=(.+)$/.exec(hash);
  return m ? m[1] : null;
}

/** A file name for a shared copy. */
export function sharedFileName(title: string): string {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'shared-project';
  return `${base}.schematic.json`;
}
