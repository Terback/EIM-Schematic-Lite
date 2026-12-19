// Explanations (V2): circuit theory and a short software guide that travel with a project
// (`doc.explanation`): examples, shared links and embeds show them in the Explanation panel.
//
// Text only, never markup: `body` is a small Markdown subset (## headings, paragraphs, "- " lists,
// **bold**, $inline$ and $$display$$ TeX) rendered by `Markdown.tsx` into React elements; formulas
// go through MathJax (`renderLatex`, sanitised SVG). Untrusted explanations (files, links) go
// through `parseExplanation` (types, lengths, counts; unknown fields dropped).
import type { Explanation, GuideStep } from '../types';

export const MAX_EXPLANATION_BODY = 20_000;
export const MAX_GUIDE_STEPS = 24;
const MAX_LINE = 600;

/** What a guide step needs from the opened content (steps that do not apply are skipped). */
export type GuideNeed = NonNullable<GuideStep['needs']>[number];
export const GUIDE_NEEDS: GuideNeed[] = ['schematic', 'breadboard', 'circuit'];

/** `data-testid`s a guide step may highlight (controls of the application itself). */
export const GUIDE_TARGETS = new Set([
  'sim-run',
  'sim-analysis',
  'probe-tool',
  'export',
  'more-menu',
  'wave-viewer',
  'wave-cursor-a',
  'sim-panel',
  'compare-panel',
  'share',
  'explanation-panel',
  'content-reset',
]);

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').slice(0, max) : undefined);

function parseStep(v: unknown): GuideStep | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const text = str(o.text, MAX_LINE)?.trim();
  if (!text) return null;
  const target = typeof o.target === 'string' && GUIDE_TARGETS.has(o.target) ? o.target : undefined;
  const needs = Array.isArray(o.needs) ? o.needs.filter((n): n is GuideNeed => GUIDE_NEEDS.includes(n as GuideNeed)) : [];
  return { text, ...(target ? { target } : {}), ...(needs.length ? { needs: [...new Set(needs)] } : {}) };
}

/** Untrusted explanation (file, link): a clean copy, or undefined. */
export function parseExplanation(v: unknown): Explanation | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const title = str(o.title, 200)?.trim() ?? '';
  const body = str(o.body, MAX_EXPLANATION_BODY) ?? '';
  const guide = Array.isArray(o.guide) ? o.guide.slice(0, MAX_GUIDE_STEPS).map(parseStep).filter((s): s is GuideStep => !!s) : [];
  const tryIt = Array.isArray(o.tryIt) ? o.tryIt.slice(0, 12).map((t) => str(t, MAX_LINE)?.trim()).filter((t): t is string => !!t) : [];
  if (!title && !body.trim() && !guide.length && !tryIt.length) return undefined;
  return { title, body, ...(guide.length ? { guide } : {}), ...(tryIt.length ? { tryIt } : {}) };
}

/** Guide steps that apply to what is open (a schematic-only copy never asks for MEGO on a board). */
export function guideFor(e: Explanation, has: Record<GuideNeed, boolean>): GuideStep[] {
  return (e.guide ?? []).filter((s) => (s.needs ?? []).every((n) => has[n]));
}
