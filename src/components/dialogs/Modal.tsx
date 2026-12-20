import { useEffect, type ReactNode } from 'react';
import { Icon } from '../Icons';

/** Lightweight modal. Escape closes; Enter in a form submits (handled by the form). */
export function Modal({
  title,
  onClose,
  children,
  width = 420,
  footer,
  maxHeight = 76,
  testId,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Width in interface units (the dialog never exceeds the window). */
  width?: number;
  footer?: ReactNode;
  /** Maximum height in % of the window height. */
  maxHeight?: number;
  testId?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div
      // V2.0.1: the whole dialog layer is drawn at the Interface Scale. Viewport units are not
      // adjusted by CSS zoom, so window-relative sizes are divided by --ui.
      className="ui-zoom fixed inset-0 z-50 flex items-start justify-center bg-slate-900/20"
      style={{ paddingTop: `calc(${Math.max(3, Math.min(12, 94 - maxHeight))}vh / var(--ui, 1))` }}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl"
        style={{ width, maxWidth: 'calc((100vw - 24px) / var(--ui, 1))', maxHeight: `calc(${maxHeight}vh / var(--ui, 1))` }}
        data-testid={testId}
        role="dialog"
        aria-label={title}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
          <h2 className="text-[15px] font-semibold text-slate-800">{title}</h2>
          <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={onClose} aria-label="Close">
            <Icon.X />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">{footer}</div>}
      </div>
    </div>
  );
}
