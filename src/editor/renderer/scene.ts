import type { ComponentInstance, InstrumentConfig, ReferenceImage, SchematicDoc, SymbolDef, TextItem, Theme } from '../../types';
import {
  componentBodyTexts,
  componentLabels,
  JUNCTION_R,
  LABEL_SIZE,
  labelBaselineOffset,
} from '../geometry/bounds';
import { orientTransform } from '../geometry/orientation';
import type { GetSym } from '../tools/docOps';
import { junctionDotsWithWires } from '../geometry/junctions';
import { scopeSvgIds } from '../../library/svgIds';
import { renderShape, type ImageHref } from './shapeRender';
import { shapesInLayer } from '../geometry/shapes';
import { instrumentDisplay } from './instrumentRender';
import { componentConfig, instrumentLayer, validOpacity } from '../instruments';
import { renderNoConnects } from '../tools/noConnect';
import { physicalOverlay } from './physicalRender';
import { leadsMarkup } from '../geometry/leads';
import { isJumper, jumperRuns, renderJumperRun } from './jumperRender';
import { compareKeys, componentKey, dotLayerKey, textKey, wireKey, type LayerKey } from '../geometry/layerOrder';

export const SYMBOL_STROKE = 1.5;
export const WIRE_STROKE = 1.5;

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

export function symbolDomId(symbolId: string): string {
  return 'sym-' + symbolId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

const fmt = (v: number) => String(Math.round(v * 100) / 100);

const HEX = /^#[0-9a-f]{6}$/i;

/** A valid per-instance colour for this symbol, or undefined (monochrome / legacy look). */
export function instanceColor(c: ComponentInstance, sym: SymbolDef): string | undefined {
  return sym.colorBody && c.color && HEX.test(c.color) ? c.color.toLowerCase() : undefined;
}

/** Light colours (e.g. white, yellow) get a dark edge on their arrows so they stay visible. */
export function isLightColor(hex: string): boolean {
  const v = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * v(1) + 0.7152 * v(3) + 0.0722 * v(5) > 0.45;
}

const defId = (sym: SymbolDef, color?: string) => symbolDomId(color ? `${sym.id}__${color.slice(1)}` : sym.id);

/**
 * A reusable symbol definition for <defs>. Colour comes from the `color` of the <use>.
 * Element ids inside the body are scoped to this definition, so two symbols (or two colour
 * variants, previews, the placement ghost …) never collide on gradient / clip-path ids.
 */
export function symbolDef(sym: SymbolDef, color?: string, layers?: string[]): string {
  const raw =
    color && sym.colorBody
      ? sym.colorBody.replace(/\{\{accent\}\}/g, color).replace(/\{\{edge\}\}/g, isLightColor(color) ? 'currentColor' : 'none')
      : sym.body;
  const id = defId(sym, color);
  const body = scopeSvgIds(raw, `${id}-`);
  return (
    `<g id="${id}" fill="none" stroke="currentColor" stroke-width="${SYMBOL_STROKE}" ` +
    `stroke-linecap="round" stroke-linejoin="round">${body}</g>` +
    (color ? '' : instrumentLayerDefs(sym, layers))
  );
}

const layerDefId = (sym: SymbolDef, mode: string) => `${defId(sym)}__${mode.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
/** '--' never occurs in a layer id ('__' + mode), so the two cannot collide. */
const terminalsDefId = (sym: SymbolDef) => `${defId(sym)}--terminals`;

/**
 * Instrument artwork that depends on the instance (e.g. Zoolark's two screens), one reusable
 * definition per mode. `only` limits it to the modes in use (default: all).
 */
function instrumentLayerDefs(sym: SymbolDef, only?: string[]): string {
  const terminals = sym.instrument?.terminals;
  const tid = terminalsDefId(sym);
  const t = terminals ? `<g id="${tid}" fill="none" stroke="none">${scopeSvgIds(terminals, `${tid}-`)}</g>` : '';
  const layers = sym.instrument?.layers;
  if (!layers) return t;
  return t + Object.entries(layers)
    .filter(([mode]) => !only || only.includes(mode))
    .map(([mode, markup]) => {
      const id = layerDefId(sym, mode);
      return `<g id="${id}" fill="none" stroke="none">${scopeSvgIds(markup, `${id}-`)}</g>`;
    })
    .join('');
}

export function textEl(
  x: number,
  y: number,
  text: string,
  size: number,
  anchor: string,
  fill: string,
  font: string,
  angle = 0,
  extra = '',
): string {
  const lines = text.split('\n');
  const rot = angle ? ` transform="rotate(${angle} ${fmt(x)} ${fmt(y)})"` : '';
  const body =
    lines.length === 1
      ? escapeXml(text)
      : lines.map((l, i) => `<tspan x="${fmt(x)}" dy="${i === 0 ? '0.35em' : '1.2em'}">${escapeXml(l)}</tspan>`).join('');
  const dy = lines.length === 1 ? ' dy="0.35em"' : '';
  return (
    `<text x="${fmt(x)}" y="${fmt(y)}"${dy} font-size="${size}" font-family="${escapeXml(font)}" ` +
    `text-anchor="${anchor}" fill="${fill}" stroke="none"${rot}${extra}>${body}</text>`
  );
}

export interface SceneOptions {
  theme: Theme;
  getSym: GetSym;
  /** Editor-only: ids drawn in the highlight colour. */
  highlight?: Set<string>;
  highlightColor?: string;
  /** Add data-id attributes (editor). */
  editor?: boolean;
  /** Editor-only: where PNG images are drawn from (cached object URLs); exports keep data URLs. */
  imageHref?: ImageHref;
  /**
   * Editor-only, while a simulation runs (V2): replacement body markup in symbol-local
   * coordinates for an instance (a closed switch, a pressed button), or null for the definition's
   * body. Exports never pass it.
   */
  simBody?: (c: ComponentInstance, sym: SymbolDef) => string | null;
  /**
   * Editor-only, while a simulation runs (V2): live instrument content. `config` overrides
   * settings for the display and mode artwork (a reading), `display` replaces the display content
   * (symbol-local markup; '' = blank, e.g. a supply switched off), `extra` is drawn after it.
   */
  simLive?: (c: ComponentInstance, sym: SymbolDef) => SimLive | null;
}

/** Live instrument content (see `SceneOptions.simLive`). */
export interface SimLive {
  config?: InstrumentConfig;
  display?: string;
  extra?: string;
}

export function renderComponent(c: ComponentInstance, sym: SymbolDef, o: SceneOptions, hl: boolean): string {
  const t = o.theme;
  const color = hl ? o.highlightColor! : t.symbol;
  const data = o.editor ? ` data-id="${c.id}"` : '';
  let s = `<g${data}>`;
  const alt = o.simBody?.(c, sym) ?? null;
  let art =
    alt !== null
      ? `<g transform="${orientTransform(c)}" color="${color}"><g fill="none" stroke="currentColor" stroke-width="${SYMBOL_STROKE}" stroke-linecap="round" stroke-linejoin="round">${alt}</g></g>`
      : `<use href="#${defId(sym, instanceColor(c, sym))}" transform="${orientTransform(c)}" color="${color}"/>`;
  // Stretchable leads (v0.9.4): per instance, below the body.
  if (sym.physical?.leads) art = `<g transform="${orientTransform(c)}">${leadsMarkup(c, sym)}</g>` + art;
  if (sym.instrument) {
    // Mode artwork and the instance's display content, in symbol-local coordinates.
    const live = o.simLive?.(c, sym) ?? null;
    const ci = live?.config ? { ...c, config: { ...c.config, ...live.config } } : c;
    const layer = instrumentLayer(ci, sym);
    art +=
      `<g transform="${orientTransform(c)}">` +
      (layer ? `<use href="#${layerDefId(sym, layer)}"/>` : '') +
      (live?.display ?? instrumentDisplay(ci, sym)) +
      (live?.extra ?? '') +
      '</g>';
    // Object opacity for the illustration only: terminals, labels and wires stay opaque.
    const op = componentConfig(c).opacity;
    if (validOpacity(op) && op < 100) art = `<g opacity="${Math.round(op * 10) / 1000}">${art}</g>`;
    if (sym.instrument.terminals) art += `<use href="#${terminalsDefId(sym)}" transform="${orientTransform(c)}" color="${color}"/>`;
  }
  if (sym.physical) art += physicalOverlay(c, sym);
  s += art;
  for (const bt of componentBodyTexts(c, sym)) {
    s += textEl(bt.x, bt.y, bt.text, bt.size, bt.anchor, color, t.font, bt.angle);
  }
  for (const l of componentLabels(c, sym)) {
    const fill = hl ? o.highlightColor! : l.kind === 'ref' ? t.refText : t.valueText;
    s += textEl(l.x, l.y, l.text, LABEL_SIZE, l.anchor, fill, t.font);
  }
  return s + '</g>';
}

export function renderTextItem(tx: TextItem, o: SceneOptions, hl: boolean): string {
  const isLabel = tx.kind === 'label';
  // Explicit text colour wins over the theme (labels always use the theme style).
  const own = !isLabel && tx.color && HEX.test(tx.color) ? tx.color.toLowerCase() : undefined;
  const fill = hl ? o.highlightColor! : isLabel ? o.theme.label : (own ?? o.theme.text);
  const off = labelBaselineOffset(tx);
  const x = tx.rotation === 90 ? tx.x + off : tx.x;
  const y = tx.rotation === 90 ? tx.y : tx.y + off;
  const bold = isLabel || tx.bold;
  const extra = (bold ? ' font-weight="bold"' : '') + (!isLabel && tx.italic ? ' font-style="italic"' : '') + (o.editor ? ` data-id="${tx.id}"` : '');
  const anchor = isLabel ? 'start' : tx.align === 'center' ? 'middle' : tx.align === 'right' ? 'end' : 'start';
  return textEl(x, y, tx.text, tx.size, anchor, fill, o.theme.font, tx.rotation === 90 ? -90 : 0, extra);
}

/** Render the whole document (without the reference image) to SVG markup. */
export function renderScene(doc: SchematicDoc, o: SceneOptions): string {
  const hl = o.highlight ?? new Set<string>();
  const t = o.theme;
  const used = new Map<string, SymbolDef>();
  const variants = new Map<string, string>();
  const layers = new Map<string, Set<string>>();
  for (const c of doc.components) {
    if (!used.has(c.symbolId)) used.set(c.symbolId, o.getSym(c.symbolId));
    const sym = used.get(c.symbolId)!;
    const col = instanceColor(c, sym);
    if (col && !variants.has(defId(sym, col))) variants.set(defId(sym, col), symbolDef(sym, col));
    const live = o.simLive?.(c, sym)?.config;
    const layer = instrumentLayer(live ? { ...c, config: { ...c.config, ...live } } : c, sym);
    if (layer) layers.set(c.symbolId, (layers.get(c.symbolId) ?? new Set()).add(layer));
  }

  // Only the instrument screens actually shown are written (keeps exports small).
  let s =
    '<defs>' +
    [...used.entries()].map(([id, d]) => symbolDef(d, undefined, [...(layers.get(id) ?? [])])).join('') +
    [...variants.values()].join('') +
    '</defs>';

  // Annotation shapes sent behind the circuit.
  for (const sh of shapesInLayer(doc, 'back')) s += renderShape(sh, t.font, !!o.editor, doc.images, o.imageHref);

  // Breadboards are the base of a physical assembly: always drawn first, below the layer band.
  const isBoard = (c: ComponentInstance) => used.get(c.symbolId)!.physical?.kind === 'breadboard';
  for (const c of doc.components) if (isBoard(c)) s += renderComponent(c, used.get(c.symbolId)!, o, hl.has(c.id));

  // The layer band (editor/geometry/layerOrder.ts): parts, wires and texts sorted by their layer
  // key. Default: parts, then wires (schematic and jumper), then texts.
  type Item = { key: LayerKey; wire?: string; dot?: boolean; html: string };
  const items: Item[] = [];
  doc.components.forEach((c, i) => {
    if (!isBoard(c)) items.push({ key: componentKey(c, i), html: renderComponent(c, used.get(c.symbolId)!, o, hl.has(c.id)) });
  });
  doc.wires.forEach((w, i) => {
    if (isJumper(w)) return;
    const stroke = hl.has(w.id)
      ? ` stroke="${o.highlightColor}"`
      : w.color && HEX.test(w.color)
        ? ` stroke="${w.color.toLowerCase()}"`
        : '';
    const data = o.editor ? ` data-id="${w.id}"` : '';
    items.push({ key: wireKey(w, i), wire: w.id, html: `<line x1="${fmt(w.a.x)}" y1="${fmt(w.a.y)}" x2="${fmt(w.b.x)}" y2="${fmt(w.b.y)}"${stroke}${data}/>` });
  });
  // Jumper wires: each rounded insulated run with its end connectors is one object, drawn at the
  // key of its topmost segment.
  const wireIdx = new Map(doc.wires.map((w, i) => [w.id, i]));
  for (const run of jumperRuns(doc.wires)) {
    const key = run.wires.map((w) => wireKey(w, wireIdx.get(w.id)!)).reduce((a, b) => (compareKeys(a, b) >= 0 ? a : b));
    items.push({ key, html: renderJumperRun(run, { editor: !!o.editor, highlight: hl, highlightColor: o.highlightColor }) });
  }
  doc.texts.forEach((tx, i) => items.push({ key: textKey(tx, i), html: renderTextItem(tx, o, hl.has(tx.id)) }));
  // Junction dots (explicit J junctions plus automatic dots wherever ≥ 3 branches meet, never
  // doubled) sit in the band at the layer of their highest wire (v0.9.4), so they are occluded
  // like their wires, identically in the editor and every export.
  for (const { dot, wires } of junctionDotsWithWires(doc, o.getSym)) {
    const { p, id, color } = dot;
    const fill =
      id && hl.has(id) ? ` fill="${o.highlightColor}"` : color && HEX.test(color) ? ` fill="${color}"` : '';
    items.push({
      key: dotLayerKey(wires, (w) => wireIdx.get(w.id) ?? 0),
      dot: true,
      html: `<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="${JUNCTION_R}"${fill}/>`,
    });
  }
  // Stable sort: dots sharing a key keep the order junctionDots gives them.
  items.sort((a, b) => compareKeys(a.key, b.key));
  // Consecutive schematic wires share one styled group; consecutive dots another.
  const wireGroup = `<g stroke="${t.wire}" stroke-width="${WIRE_STROKE}" stroke-linecap="round" fill="none">`;
  const dotGroup = `<g fill="${t.junction}" stroke="none">`;
  let group: 'wire' | 'dot' | null = null;
  for (const it of items) {
    const g = it.wire ? 'wire' : it.dot ? 'dot' : null;
    if (g !== group) {
      if (group) s += '</g>';
      if (g) s += g === 'wire' ? wireGroup : dotGroup;
      group = g;
    }
    s += it.html;
  }
  if (group) s += '</g>';

  // No Connect markers on their pins (graphics only).
  s += renderNoConnects(doc, o.getSym, !!o.editor, hl, o.highlightColor);

  // Annotation shapes above the circuit.
  for (const sh of shapesInLayer(doc, 'front')) s += renderShape(sh, t.font, !!o.editor, doc.images, o.imageHref);
  return s;
}

export function renderReferenceImage(img: ReferenceImage): string {
  return (
    `<image href="${escapeXml(img.dataUrl)}" x="${fmt(img.x)}" y="${fmt(img.y)}" ` +
    `width="${fmt(img.naturalWidth * img.scale)}" height="${fmt(img.naturalHeight * img.scale)}" ` +
    `opacity="${img.opacity}" preserveAspectRatio="none"/>`
  );
}
