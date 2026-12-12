import type { TextAlign } from '../../types';
import { ANNOTATION_COLORS, ColorPicker } from '../ColorPicker';

export const TEXT_SIZES = [7, 8, 10, 12, 14, 18, 24, 32, 48];

export interface TextStyleValue {
  size: number;
  color: string | undefined;
  bold: boolean;
  italic: boolean;
  align: TextAlign;
}

const ALIGNS: { id: TextAlign; label: string; icon: string }[] = [
  { id: 'left', label: 'Align left', icon: 'M2 4h12M2 8h8M2 12h11' },
  { id: 'center', label: 'Align centre', icon: 'M2 4h12M4 8h8M3 12h10' },
  { id: 'right', label: 'Align right', icon: 'M2 4h12M6 8h8M3 12h11' },
];

/** Font size, colour, bold / italic and alignment: shared by the text and text box editors. */
export function TextStyleFields({
  value,
  onChange,
  noneLabel = 'Default',
  testId = 'text-style',
}: {
  value: TextStyleValue;
  onChange: (patch: Partial<TextStyleValue>) => void;
  noneLabel?: string;
  testId?: string;
}) {
  const sizes = TEXT_SIZES.includes(value.size) ? TEXT_SIZES : [...TEXT_SIZES, value.size].sort((a, b) => a - b);
  const toggle = (on: boolean) =>
    `flex h-7 w-7 items-center justify-center rounded border text-[13px] ${
      on ? 'border-blue-400 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-600 hover:bg-slate-50'
    }`;
  return (
    <div className="space-y-2.5" data-testid={testId}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-[12px] text-slate-600">
          Size
          <select
            className="input w-20 py-1"
            value={value.size}
            onChange={(e) => onChange({ size: Number(e.target.value) })}
            data-testid={`${testId}-size`}
          >
            {sizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={`${toggle(value.bold)} font-bold`} title="Bold" aria-pressed={value.bold} onClick={() => onChange({ bold: !value.bold })} data-testid={`${testId}-bold`}>
          B
        </button>
        <button type="button" className={`${toggle(value.italic)} italic`} title="Italic" aria-pressed={value.italic} onClick={() => onChange({ italic: !value.italic })} data-testid={`${testId}-italic`}>
          I
        </button>
        <span className="mx-1 h-5 w-px bg-slate-200" />
        {ALIGNS.map((a) => (
          <button
            key={a.id}
            type="button"
            className={toggle(value.align === a.id)}
            title={a.label}
            aria-label={a.label}
            aria-pressed={value.align === a.id}
            onClick={() => onChange({ align: a.id })}
            data-testid={`${testId}-align-${a.id}`}
          >
            <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
              <path d={a.icon} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
            </svg>
          </button>
        ))}
      </div>
      <div>
        <div className="mb-1 text-[12px] text-slate-600">Text colour</div>
        <ColorPicker value={value.color} onChange={(color) => onChange({ color })} presets={ANNOTATION_COLORS} noneLabel={noneLabel} testId={`${testId}-color`} />
      </div>
    </div>
  );
}
