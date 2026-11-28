// Form controls for settings pages. All native elements, labelled, keyboard-usable,
// and never relying on colour alone.

import { useId, type ReactNode } from "react";
import { useT } from "../i18n/I18nProvider";

/** On/off switch: a button with role="switch"; the state is also written out ("On"/"Off"). */
export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const t = useT();
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer font-bold">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-small text-secondary">
            {hint}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onClick={() => onChange(!checked)}
        className={`inline-flex min-h-[var(--target-min)] shrink-0 items-center gap-2 rounded-full border-2 px-2 font-bold ${
          checked ? "border-btn-ink bg-btn text-btn-ink" : "border-line-input bg-surface text-ink"
        }`}
      >
        <span aria-hidden="true" className={`relative h-7 w-12 rounded-full ${checked ? "bg-btn-ink/25" : "bg-sunken"}`}>
          <span
            className={`absolute top-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 text-[0.75rem] transition-[left] duration-150 ${
              checked ? "left-[1.4rem] border-btn-ink bg-surface text-ink" : "left-0.5 border-line-input bg-surface text-ink"
            }`}
          >
            {checked ? "✓" : "✕"}
          </span>
        </span>
        <span className="min-w-[4.5ch] text-small">{checked ? t.a11y.on : t.a11y.off}</span>
      </button>
    </div>
  );
}

/** A number setting changed with − and + buttons (no slider to drag). The value is shown and announced. */
export function Stepper({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const t = useT();
  const id = useId();
  const set = (v: number) => onChange(Number(Math.min(max, Math.max(min, min + Math.round((v - min) / step) * step)).toFixed(3)));
  const stepButton =
    "inline-flex min-h-[var(--target-min)] min-w-[var(--target-min)] items-center justify-center rounded-tile border-2 border-line-strong bg-surface text-h2 font-bold leading-none shadow-[0_4px_0_var(--border-strong)] active:translate-y-1 active:shadow-none disabled:text-disabled disabled:shadow-none";
  return (
    <div role="group" aria-labelledby={`${id}-label`} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <span id={`${id}-label`} className="font-bold">
        {label}
      </span>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={t.a11y.decrease(label)} className={stepButton} onClick={() => set(value - step)} disabled={value <= min + 1e-9}>
          <span aria-hidden="true">−</span>
        </button>
        <output aria-live="polite" className="min-w-[5ch] text-center text-h3 font-extrabold tabular-nums">
          {format(value)}
        </output>
        <button type="button" aria-label={t.a11y.increase(label)} className={stepButton} onClick={() => set(value + step)} disabled={value >= max - 1e-9}>
          <span aria-hidden="true">+</span>
        </button>
      </div>
    </div>
  );
}

/** One choice out of several, as native radio buttons styled as tiles. */
export function ChoiceGroup<T extends string>({
  legend,
  value,
  options,
  onChange,
  columns = "sm:grid-cols-2",
}: {
  legend: string;
  value: T;
  options: { value: T; label: string; icon?: ReactNode; hint?: string }[];
  onChange: (v: T) => void;
  columns?: string;
}) {
  const name = useId();
  return (
    <fieldset className="py-3">
      <legend className="font-bold">{legend}</legend>
      <div className={`mt-2 grid gap-3 ${columns}`}>
        {options.map((o) => {
          const checked = o.value === value;
          return (
            <label
              key={o.value}
              className={`relative flex min-h-[var(--target-min)] cursor-pointer items-center gap-3 rounded-tile border-2 px-4 py-3 font-bold shadow-[0_4px_0_var(--border-strong)] has-[:focus-visible]:outline-[length:var(--focus-width)] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid ${
                checked ? "border-blue bg-sky" : "border-line-strong bg-surface hover:bg-sunken"
              }`}
            >
              <input type="radio" name={name} value={o.value} checked={checked} onChange={() => onChange(o.value)} className="sr-only" />
              <span
                aria-hidden="true"
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-small ${checked ? "border-ink bg-ink text-page" : "border-line-input"}`}
              >
                {checked ? "✓" : ""}
              </span>
              {o.icon && <span aria-hidden="true">{o.icon}</span>}
              <span className="min-w-0">
                <span className="block">{o.label}</span>
                {o.hint && <span className="block text-small font-normal text-secondary">{o.hint}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
