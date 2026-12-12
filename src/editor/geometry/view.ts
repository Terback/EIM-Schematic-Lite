import type { Point, Rect, ViewState } from '../../types';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 20;

export function screenToWorld(view: ViewState, p: Point): Point {
  return { x: (p.x - view.offsetX) / view.zoom, y: (p.y - view.offsetY) / view.zoom };
}

export function worldToScreen(view: ViewState, p: Point): Point {
  return { x: p.x * view.zoom + view.offsetX, y: p.y * view.zoom + view.offsetY };
}

export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

/** Zoom by `factor` keeping the world point under `screenPt` fixed. */
export function zoomAt(view: ViewState, screenPt: Point, factor: number): ViewState {
  const zoom = clampZoom(view.zoom * factor);
  const world = screenToWorld(view, screenPt);
  return { zoom, offsetX: screenPt.x - world.x * zoom, offsetY: screenPt.y - world.y * zoom };
}

export function panBy(view: ViewState, dx: number, dy: number): ViewState {
  return { ...view, offsetX: view.offsetX + dx, offsetY: view.offsetY + dy };
}

/** View that fits `rect` (world) inside a viewport of the given size. */
export function fitRect(rect: Rect, width: number, height: number, margin = 40, maxZoom = 3): ViewState {
  const w = Math.max(rect.w, 1);
  const h = Math.max(rect.h, 1);
  const zoom = clampZoom(
    Math.min(maxZoom, Math.min((width - margin * 2) / w, (height - margin * 2) / h)),
  );
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  return { zoom, offsetX: width / 2 - cx * zoom, offsetY: height / 2 - cy * zoom };
}

/** World-space rectangle visible in the viewport. */
export function visibleWorldRect(view: ViewState, width: number, height: number): Rect {
  const tl = screenToWorld(view, { x: 0, y: 0 });
  return { x: tl.x, y: tl.y, w: width / view.zoom, h: height / view.zoom };
}
