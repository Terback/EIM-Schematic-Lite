import { useMemo } from 'react';
import type { ComponentInstance, SymbolDef } from '../types';
import { renderComponent, symbolDef } from '../editor/renderer/scene';
import { THEMES } from '../editor/renderer/themes';
import { inflate } from '../editor/geometry/bounds';

let uid = 0;

/** Small standalone preview of a symbol (body only, no labels). */
export function SymbolPreview({ sym, size = 40, className = '' }: { sym: SymbolDef; size?: number; className?: string }) {
  const { html, vb } = useMemo(() => {
    // Unique def id per preview instance so <use> never resolves to another preview's def.
    const local = { ...sym, id: `pv${++uid}_${sym.id}` };
    const c: ComponentInstance = {
      id: 'pv',
      symbolId: local.id,
      name: sym.name,
      ref: '',
      value: '',
      x: 0,
      y: 0,
      rotation: 0,
      mirror: false,
      showRef: false,
      showValue: false,
    };
    const theme = THEMES.monochrome;
    const html =
      `<defs>${symbolDef(local)}</defs>` + renderComponent(c, local, { theme: { ...theme, symbol: '#1f2937' }, getSym: () => local }, false);
    const b = inflate(sym.bounds, 4);
    const s = Math.max(b.w, b.h);
    return { html, vb: `${b.x + b.w / 2 - s / 2} ${b.y + b.h / 2 - s / 2} ${s} ${s}` };
  }, [sym]);
  return (
    <svg width={size} height={size} viewBox={vb} className={className} dangerouslySetInnerHTML={{ __html: html }} />
  );
}
