import type { Theme, ThemeId } from '../../types';

const SANS = 'Arial, Helvetica, sans-serif';

export const THEMES: Record<ThemeId, Theme> = {
  monochrome: {
    id: 'monochrome',
    name: 'Monochrome',
    symbol: '#000000',
    wire: '#000000',
    junction: '#000000',
    text: '#000000',
    refText: '#000000',
    valueText: '#000000',
    label: '#000000',
    background: '#ffffff',
    font: SANS,
  },
  kicad: {
    id: 'kicad',
    name: 'KiCad Inspired',
    symbol: '#840000',
    wire: '#008400',
    junction: '#008400',
    text: '#000084',
    refText: '#006464',
    valueText: '#006464',
    label: '#000000',
    background: '#fffff8',
    font: SANS,
  },
  modern: {
    id: 'modern',
    name: 'Modern',
    symbol: '#1e3a8a',
    wire: '#475569',
    junction: '#334155',
    text: '#0f172a',
    refText: '#1e40af',
    valueText: '#475569',
    label: '#0f172a',
    background: '#ffffff',
    font: '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  },
};

export const SELECTION_COLOR = '#2563eb';
export const HOVER_COLOR = '#0ea5e9';
