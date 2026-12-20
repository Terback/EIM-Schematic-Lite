// Share Project (V2): a link that carries the project, and the HTML to embed it in a page.
import { useEffect, useMemo, useState } from 'react';
import { useEditor } from '../store/editorStore';
import { Modal } from '../components/dialogs/Modal';
import { encodeShare, LONG_LINK_CHARS, shareUrl, ShareError } from './shareLink';
import { PRODUCT_NAME } from '../brand';
import { DEFAULT_EMBED, EMBED_MODES, EMBED_SHOW, SHOW_LABELS, embedUrl, iframeHtml, type EmbedConfig, type EmbedMode, type EmbedShow } from './embed';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API unavailable (e.g. an insecure origin): select-and-copy fallback.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

const MODE_TEXT: Record<EmbedMode, string> = {
  viewer: 'Viewer: look, zoom and run the simulation. Nothing can be changed.',
  interactive: 'Interactive: also operate switches, potentiometers and instruments while simulating.',
  editor: `Editor: full editing tools. Nothing is saved; “Open in ${PRODUCT_NAME}” keeps a copy.`,
};

export function ShareDialog() {
  const doc = useEditor((s) => s.doc);
  const fileName = useEditor((s) => s.fileName);
  const setDialog = useEditor((s) => s.setDialog);
  const showToast = useEditor((s) => s.showToast);
  const [tab, setTab] = useState<'link' | 'embed'>('link');
  const [title, setTitle] = useState(() => doc.explanation?.title || (fileName ?? '').replace(/\.schematic\.json$|\.json$/i, '').replace(/[-_]+/g, ' ').trim() || 'My circuit');
  const [payload, setPayload] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cfg, setCfg] = useState<EmbedConfig>(() => ({ mode: DEFAULT_EMBED.mode, show: new Set(DEFAULT_EMBED.show) }));
  const [width, setWidth] = useState(960);
  const [height, setHeight] = useState(600);
  const [responsive, setResponsive] = useState(true);
  const [previewKey, setPreviewKey] = useState(0);
  const empty = doc.components.length === 0 && doc.wires.length === 0 && doc.texts.length === 0 && doc.shapes.length === 0 && !doc.explanation;

  useEffect(() => {
    let live = true;
    setPayload(null);
    setError(null);
    const t = setTimeout(() => {
      encodeShare(doc, title, useEditor.getState().officialLibrary)
        .then((p) => live && setPayload(p))
        .catch((e: unknown) => live && setError(e instanceof ShareError ? e.message : `The link could not be made: ${(e as Error).message}`));
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [doc, title]);

  const url = payload ? shareUrl(payload) : '';
  const eUrl = payload ? embedUrl(payload, cfg) : '';
  const html = useMemo(() => (eUrl ? iframeHtml(eUrl, { width, height, responsive, title }) : ''), [eUrl, width, height, responsive, title]);
  const copy = async (text: string, what: string) => showToast((await copyText(text)) ? `${what} copied` : `Could not copy: select the text and press Ctrl+C`);
  const toggleShow = (k: EmbedShow, on: boolean) =>
    setCfg((c) => {
      const show = new Set(c.show);
      if (on) show.add(k);
      else show.delete(k);
      return { ...c, show };
    });
  const field = 'rounded border border-slate-300 px-2 py-1 text-[12.5px]';

  return (
    <Modal title="Share Project" onClose={() => setDialog(null)} width={tab === 'embed' ? 900 : 560}>
      <div className="-m-4 text-[12.5px] text-slate-700" data-testid="share-dialog">
        <div className="flex gap-1 border-b border-slate-200 px-4 pt-2">
          {(['link', 'embed'] as const).map((t) => (
            <button
              key={t}
              className={`-mb-px border-b-2 px-2 pb-1.5 ${tab === t ? 'border-blue-600 font-medium text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
              onClick={() => setTab(t)}
              data-testid={`share-tab-${t}`}
            >
              {t === 'link' ? 'Link' : 'Embed'}
            </button>
          ))}
        </div>
        <div className="space-y-3 px-4 py-3">
          <label className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-slate-500">Title</span>
            <input className={`${field} min-w-0 flex-1`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} data-testid="share-title" />
          </label>
          {empty && <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-900">The drawing is empty: the link will open an empty project.</p>}
          {error && (
            <p className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-red-800" data-testid="share-error">
              {error}
            </p>
          )}

          {tab === 'link' ? (
            <>
              <div className="flex gap-2">
                <input className={`${field} min-w-0 flex-1 font-mono text-[11.5px]`} readOnly value={payload ? url : error ? '' : 'Preparing the link…'} onFocus={(e) => e.target.select()} data-testid="share-url" data-length={url.length} />
                <button className="btn-primary shrink-0 px-3 py-1" disabled={!payload} onClick={() => void copy(url, 'Link')} data-testid="share-copy">
                  Copy Link
                </button>
              </div>
              {payload && url.length > LONG_LINK_CHARS && (
                <p className="text-[11.5px] text-amber-700" data-testid="share-long">
                  This link is long ({Math.round(url.length / 1000)} k characters): some mail and chat apps may shorten it. If it does not open, send the saved project file instead.
                </p>
              )}
              <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-600" data-testid="share-visibility">
                <div className="mb-0.5 font-medium text-slate-700">Who can see it</div>
                Anyone who has the link can open the project. The project travels inside the link itself: nothing is uploaded and no account is needed. Recipients
                get their own editable copy: they can run the simulation, operate the instruments, edit and save a copy, and Reset to this version. Your project
                never changes. The link is a snapshot: later changes need a new link.
              </div>
            </>
          ) : (
            <div className="grid grid-cols-[260px_1fr] gap-4">
              <div className="space-y-3">
                <div>
                  <div className="mb-1 font-medium text-slate-700">Mode</div>
                  {EMBED_MODES.map((m) => (
                    <label key={m} className="mb-1 flex items-start gap-1.5 text-[12px]">
                      <input type="radio" name="embed-mode" className="mt-0.5" checked={cfg.mode === m} onChange={() => setCfg((c) => ({ ...c, mode: m }))} data-testid={`embed-mode-${m}`} />
                      <span>{MODE_TEXT[m]}</span>
                    </label>
                  ))}
                </div>
                <div>
                  <div className="mb-1 font-medium text-slate-700">Show</div>
                  <div className="grid grid-cols-1 gap-0.5">
                    {EMBED_SHOW.map((k) => (
                      <label key={k} className="flex items-center gap-1.5 text-[12px]">
                        <input type="checkbox" checked={cfg.show.has(k)} onChange={(e) => toggleShow(k, e.target.checked)} data-testid={`embed-show-${k}`} />
                        {SHOW_LABELS[k]}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1">
                    W <input type="number" className={`${field} w-20`} min={240} max={3000} value={width} onChange={(e) => setWidth(Math.max(240, Math.min(3000, Number(e.target.value) || 960)))} data-testid="embed-width" />
                  </label>
                  <label className="flex items-center gap-1">
                    H <input type="number" className={`${field} w-20`} min={200} max={2000} value={height} onChange={(e) => setHeight(Math.max(200, Math.min(2000, Number(e.target.value) || 600)))} data-testid="embed-height" />
                  </label>
                  <label className="flex items-center gap-1 text-[12px]">
                    <input type="checkbox" checked={responsive} onChange={(e) => setResponsive(e.target.checked)} data-testid="embed-responsive" />
                    Responsive width
                  </label>
                </div>
              </div>
              <div className="min-w-0 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-700">Live preview</span>
                  <button className="text-[11.5px] text-blue-700 hover:underline" onClick={() => setPreviewKey((k) => k + 1)} data-testid="embed-reload">
                    Reload preview
                  </button>
                </div>
                <div className="h-[300px] overflow-hidden rounded border border-slate-200 bg-slate-50">
                  {eUrl ? <iframe key={`${previewKey}-${eUrl}`} src={eUrl} title="Embed preview" className="h-full w-full" data-testid="embed-preview" /> : <div className="p-3 text-slate-400">Preparing…</div>}
                </div>
                <textarea className={`${field} h-[84px] w-full resize-none font-mono text-[11px]`} readOnly value={html} onFocus={(e) => e.target.select()} data-testid="embed-html" />
                <div className="flex justify-end gap-2">
                  <button className="rounded border border-slate-300 px-2.5 py-1 text-[12px] hover:bg-slate-50 disabled:opacity-40" disabled={!eUrl} onClick={() => void copy(eUrl, 'Direct link')} data-testid="embed-copy-link">
                    Copy Direct Link
                  </button>
                  <button className="btn-primary px-3 py-1" disabled={!html} onClick={() => void copy(html, 'HTML')} data-testid="embed-copy-html">
                    Copy HTML
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">The page that embeds it needs nothing else. The embedded project is a snapshot; visitors' changes are never saved.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
