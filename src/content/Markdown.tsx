// A small, safe Markdown subset for explanations: "## " / "### " headings, paragraphs, "- " lists,
// "1. " lists, **bold**, *italic*, `code`, $inline$ and $$display$$ TeX, and guide icon tokens
// ({run}, {probe} …). Text becomes React elements (never HTML); formulas are rendered by MathJax
// (loaded on demand, the same lazy chunk as equations) into sanitised SVG.
import { useEffect, useState, type ReactNode } from 'react';
import { GuideIcon, isGuideIcon } from './guideIcons';

type LatexResult = { ok: true; vb: { x: number; y: number; w: number; h: number }; svg: string } | { ok: false; error: string };
let render: ((src: string) => LatexResult) | null = null;
let loading: Promise<void> | null = null;
const cache = new Map<string, LatexResult>();

function useLatex(src: string): LatexResult | null {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (render) return;
    loading ??= import('../editor/math/mathjaxRender').then((m) => {
      render = m.renderLatex;
    });
    let live = true;
    void loading.then(() => live && setTick((t) => t + 1));
    return () => {
      live = false;
    };
  }, []);
  if (!render) return null;
  let r = cache.get(src);
  if (!r) {
    r = render(src);
    cache.set(src, r);
  }
  return r;
}

function Formula({ src, display }: { src: string; display: boolean }) {
  const r = useLatex(src);
  if (!r) return <span className="font-mono text-[11px] text-slate-400">{src}</span>;
  if (!r.ok) return <span className="font-mono text-[11px] text-red-600" title={r.error}>{src}</span>;
  // 1 em = 1000 units: scale the geometry to the text size; MathJax's sanitised SVG uses currentColor.
  const svg = (
    <svg
      viewBox={`${r.vb.x} ${r.vb.y} ${r.vb.w} ${r.vb.h}`}
      style={
        display
          ? { display: 'block', margin: '0 auto', width: `${r.vb.w / 1000}em`, maxWidth: '100%', height: 'auto', aspectRatio: `${r.vb.w} / ${r.vb.h}`, overflow: 'visible' }
          : { display: 'inline-block', width: `${r.vb.w / 1000}em`, height: `${r.vb.h / 1000}em`, verticalAlign: `${-(r.vb.h + r.vb.y) / 1000}em`, overflow: 'visible' }
      }
      fill="currentColor"
      role="img"
      aria-label={src}
      dangerouslySetInnerHTML={{ __html: r.svg }}
    />
  );
  return display ? (
    <div className="my-2 overflow-x-auto text-center text-[15px] text-slate-800" data-testid="math-display">
      {svg}
    </div>
  ) : (
    <span className="text-[14px] text-slate-800" data-testid="math-inline">
      {svg}
    </span>
  );
}

/** Inline text: $math$, **bold**, *italic*, `code`, {icon}. */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\$([^$\n]+)\$|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|`([^`\n]+)`|\{([a-z-]+)\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m[5] && !isGuideIcon(m[5])) continue;
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1]) out.push(<Formula key={k} src={m[1]} display={false} />);
    else if (m[2]) out.push(<strong key={k}>{m[2]}</strong>);
    else if (m[3]) out.push(<em key={k}>{m[3]}</em>);
    else if (m[4]) out.push(<code key={k} className="rounded bg-slate-100 px-1 text-[11.5px]">{m[4]}</code>);
    else if (m[5]) out.push(<GuideIcon key={k} name={m[5]} />);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Inline({ text }: { text: string }) {
  return <>{inline(text, 'i')}</>;
}

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (para.length) {
      const k = `p${blocks.length}`;
      blocks.push(<p key={k} className="my-1.5 leading-relaxed">{inline(para.join(' '), k)}</p>);
      para = [];
    }
    if (list) {
      const k = `l${blocks.length}`;
      const items = list.items.map((t, i) => <li key={i}>{inline(t, `${k}-${i}`)}</li>);
      blocks.push(list.ordered ? <ol key={k} className="my-1.5 list-decimal space-y-0.5 pl-5">{items}</ol> : <ul key={k} className="my-1.5 list-disc space-y-0.5 pl-5">{items}</ul>);
      list = null;
    }
  };
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const t = line.trim();
    if (!t) {
      flush();
      continue;
    }
    if (t.startsWith('$$')) {
      flush();
      // $$ … $$ on one line, or spanning lines.
      let body = t.slice(2);
      while (!body.trimEnd().endsWith('$$') && n + 1 < lines.length) body += ' ' + lines[++n].trim();
      body = body.trimEnd().replace(/\$\$$/, '').trim();
      if (body) blocks.push(<Formula key={`m${blocks.length}`} src={body} display />);
      continue;
    }
    const h = /^(#{2,3})\s+(.*)$/.exec(t);
    if (h) {
      flush();
      const k = `h${blocks.length}`;
      blocks.push(
        h[1].length === 2 ? (
          <h3 key={k} className="mb-1 mt-3 text-[13px] font-semibold text-slate-800">{inline(h[2], k)}</h3>
        ) : (
          <h4 key={k} className="mb-0.5 mt-2 text-[12.5px] font-semibold text-slate-700">{inline(h[2], k)}</h4>
        ),
      );
      continue;
    }
    const li = /^(-|\d+\.)\s+(.*)$/.exec(t);
    if (li) {
      if (para.length) flush();
      const ordered = li[1] !== '-';
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push(li[2]);
      continue;
    }
    if (list) flush();
    para.push(t);
  }
  flush();
  return <div className="text-[12.5px] text-slate-700">{blocks}</div>;
}
