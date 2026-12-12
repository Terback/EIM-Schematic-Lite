/** A named preset colour: [label, #rrggbb]. */
export type ColorPreset = [string, string];

/** Preset colours for colourable symbols (LEDs). */
export const LED_COLORS: ColorPreset[] = [
  ['Red', '#e53935'],
  ['Green', '#43a047'],
  ['Blue', '#1e88e5'],
  ['Yellow', '#fdd835'],
  ['Orange', '#fb8c00'],
  ['White', '#ffffff'],
  ['Purple', '#8e24aa'],
];

/** Preset wire colours. "Default theme" (no colour) is offered by the picker itself. */
export const WIRE_COLORS: ColorPreset[] = [
  ['Black', '#000000'],
  ['Red', '#e53935'],
  ['Blue', '#1e88e5'],
  ['Green', '#43a047'],
  ['Yellow', '#fdd835'],
  ['Orange', '#fb8c00'],
  ['Purple', '#8e24aa'],
  ['Gray', '#757575'],
];

/** Preset colours for annotation shapes and text. */
export const ANNOTATION_COLORS: ColorPreset[] = [
  ['Black', '#000000'],
  ['Dark gray', '#1f2937'],
  ['Red', '#e53935'],
  ['Blue', '#1e88e5'],
  ['Green', '#43a047'],
  ['Yellow', '#fdd835'],
  ['Orange', '#fb8c00'],
  ['Purple', '#8e24aa'],
  ['Gray', '#757575'],
  ['White', '#ffffff'],
];

/**
 * Swatch row: a "none" swatch (undefined; hidden with `allowNone={false}`), presets and a custom hex colour.
 * Shared by the LED colour field and the wire colour editors.
 */
export function ColorPicker({
  value,
  onChange,
  presets = LED_COLORS,
  noneLabel = 'None',
  testId = 'led-colors',
  allowNone = true,
}: {
  value: string | undefined;
  onChange: (c: string | undefined) => void;
  presets?: ColorPreset[];
  noneLabel?: string;
  testId?: string;
  allowNone?: boolean;
}) {
  const v = value?.toLowerCase();
  const preset = presets.find(([, hex]) => hex === v);
  const isCustom = !!v && !preset;
  const swatch = (active: boolean) =>
    `h-6 w-6 shrink-0 rounded-full border ${active ? 'ring-2 ring-blue-500 ring-offset-1' : ''} border-slate-400`;
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid={testId}>
      {allowNone && (
        <button
          type="button"
          className={`${swatch(!v)} bg-white text-[10px] text-slate-500`}
          onClick={() => onChange(undefined)}
          title={noneLabel}
          aria-label={noneLabel}
          data-testid={`${testId}-none`}
        >
          ∅
        </button>
      )}
      {presets.map(([label, hex]) => (
        <button
          key={hex}
          type="button"
          className={swatch(v === hex)}
          style={{ background: hex }}
          onClick={() => onChange(hex)}
          title={label}
          aria-label={label}
          data-color={hex}
        />
      ))}
      <label
        className={`flex items-center gap-1 rounded px-1 text-[12px] ${isCustom ? 'bg-blue-50 text-blue-800' : 'text-slate-600'}`}
        title="Custom colour"
      >
        <input
          type="color"
          className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0"
          value={v ?? presets[0]?.[1] ?? '#000000'}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          aria-label="Custom colour"
        />
        Custom
      </label>
      <span className="ml-1 text-[11.5px] text-slate-500" data-testid={`${testId}-current`}>
        {v ? (preset ? preset[0] : v) : noneLabel}
      </span>
    </div>
  );
}
