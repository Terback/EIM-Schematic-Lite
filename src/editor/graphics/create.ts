// v0.9.4: a new library graphic shape from its template (pure).
import type { Point, Shape } from '../../types';
import { GRAPHIC_BY_ID, markerText, type GraphicTemplate } from './templates';

/** Default text of a new callout. */
export const CALLOUT_TEXT = 'Note';

/** A graphic of template `tpl` centred at `at`; step markers show sequence number `n`. */
export function createGraphic(tpl: GraphicTemplate, at: Point, id: string, n = 1): Shape {
  const s: Shape = {
    id,
    type: 'graphic',
    x: at.x - tpl.w / 2,
    y: at.y - tpl.h / 2,
    w: tpl.w,
    h: tpl.h,
    rotation: 0,
    stroke: tpl.stroke,
    strokeWidth: tpl.strokeWidth ?? 2,
    dash: tpl.dash ?? 'solid',
    fill: tpl.fill,
    fillOpacity: tpl.fillOpacity ?? 1,
    layer: 'front',
    graphic: { template: tpl.id },
  };
  if (tpl.lockAspect) s.lockAspect = true;
  if (tpl.marker) s.graphic = { ...s.graphic!, text: markerText(tpl.marker, n), ...(tpl.textColor ? { textColor: tpl.textColor } : {}) };
  if (tpl.textArea) s.label = { text: CALLOUT_TEXT, size: 12, color: '#1f2937', align: 'center', layout: 'wrap', valign: 'middle', padding: 6 };
  return s;
}

export const graphicTemplate = (id: string): GraphicTemplate | undefined => GRAPHIC_BY_ID[id];
