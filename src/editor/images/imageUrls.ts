// Editor-only object URLs for PNG assets (browser only). The editor re-renders the whole scene
// markup on every change; with inline data URLs the browser would parse and decode each PNG
// again every time (tens of ms per frame with a few photos). A blob URL per asset is short and
// its decoded image is reused. Exports never use these: they keep self-contained data URLs.

import type { ImageAsset } from '../../types';

const urls = new Map<string, { data: string; url: string }>();

function blobOf(base64: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
}

/** The cached object URL of a PNG asset; a new one when the key now holds different data. */
export function pngObjectUrl(key: string, asset: ImageAsset): string {
  const hit = urls.get(key);
  if (hit && hit.data === asset.data) return hit.url;
  if (hit) URL.revokeObjectURL(hit.url);
  const url = URL.createObjectURL(blobOf(asset.data));
  urls.set(key, { data: asset.data, url });
  return url;
}

/** Release the URLs of assets no longer in the document (undo simply creates them again). */
export function releaseImageUrls(images: Record<string, ImageAsset> | undefined): void {
  for (const [key, hit] of urls) {
    if (images?.[key]?.data === hit.data) continue;
    URL.revokeObjectURL(hit.url);
    urls.delete(key);
  }
}
