// The application's own control icons for guide text ({run}, {probe} …): the same artwork as the
// toolbar buttons (SimToolbar, Icons.tsx), shown as small inline chips with the button's label.
import type { ReactNode } from 'react';
import { Icon } from '../components/Icons';

const svg = (children: ReactNode, box = 16) => (
  <svg width="13" height="13" viewBox={`0 0 ${box} ${box}`} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);

const ICONS: Record<string, { label: string; icon: ReactNode }> = {
  run: { label: 'Run', icon: <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden><path d="M3.5 2.2v9.6L11.6 7z" fill="currentColor" /></svg> },
  stop: { label: 'Stop', icon: <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden><rect x="2.5" y="2.5" width="9" height="9" rx="1.2" fill="currentColor" /></svg> },
  probe: { label: 'Probe', icon: svg(<><path d="M2.5 13.5 6 10" /><path d="M6 10l1.2 1.2 6.3-6.3a1.7 1.7 0 0 0-2.4-2.4L4.8 8.8z" /></>) },
  setup: {
    label: 'Simulation setup',
    icon: svg(<><path d="M2.5 4h6M11.5 4h2M2.5 8h2M7.5 8h6M2.5 12h7M12.5 12h1" /><circle cx="10" cy="4" r="1.5" /><circle cx="6" cy="8" r="1.5" /><circle cx="11" cy="12" r="1.5" /></>),
  },
  export: { label: 'Export', icon: <span className="inline-block scale-75"><Icon.Export /></span> },
  more: { label: 'More', icon: <span className="inline-block scale-75"><Icon.More /></span> },
  fit: { label: 'Fit to view', icon: <span className="inline-block scale-75"><Icon.Fit /></span> },
};

export const isGuideIcon = (name: string) => name in ICONS;

export function GuideIcon({ name }: { name: string }) {
  const i = ICONS[name];
  if (!i) return null;
  return (
    <span className="mx-0.5 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1 py-px align-[-2px] text-[11px] font-medium leading-none text-slate-700" data-testid={`guide-icon-${name}`}>
      {i.icon}
      {i.label}
    </span>
  );
}
