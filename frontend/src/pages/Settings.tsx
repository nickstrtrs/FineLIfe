import { useId, type ReactNode } from "react";
import { MAX_INTEREST_CHARS } from "../api.ts";
import { FONT_SIZES, INTEREST_SUGGESTIONS, SPEEDS, speedLabel } from "../liyw/liyw.ts";
import { useSettings } from "../liyw/SettingsContext.tsx";
import { speak } from "../liyw/ReadAloud.tsx";

/** Learn It Your Way preferences. Every change is saved automatically. */
export default function Settings() {
  const { settings, update, saveState, saveError } = useSettings();

  return (
    <div className="max-w-2xl">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">Learn it your way</h1>
        <p role="status" aria-live="polite" className="text-sm text-neutral-600">
          {saveState === "saving" ? "Saving…" : saveState === "saved" ? "✓ Saved" : ""}
        </p>
      </div>
      <p className="mt-1 text-neutral-600">These settings change how explanations are written and how the app looks. They’re saved as you change them.</p>
      {saveState === "error" && (
        <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          Couldn’t save your settings: {saveError}
        </p>
      )}

      <Section title="Your interest" id="interest">
        <InterestPicker />
      </Section>

      <Section title="How explanations are written">
        <Toggle
          checked={settings.literal}
          onChange={(literal) => update({ literal })}
          label="Literal language"
          description="Say exactly what is meant: no idioms or figures of speech such as “a piece of cake”."
        />
        <Toggle
          checked={settings.step_by_step}
          onChange={(step_by_step) => update({ step_by_step })}
          label="Step by step"
          description="Small numbered steps with one idea each, shown one at a time. Nothing is left implied."
        />
      </Section>

      <Section title="Reading">
        <Toggle
          checked={settings.dyslexia}
          onChange={(dyslexia) => update({ dyslexia })}
          label="Dyslexia-friendly layout"
          description="A clearer typeface, larger text, more space between lines, shorter lines and an off-white background, everywhere in the app."
        />
        <fieldset className="mt-5">
          <legend className="font-medium">Text size</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {FONT_SIZES.map((f) => (
              <label
                key={f.value}
                className={`cursor-pointer rounded-lg border px-3 py-2 ${
                  settings.font_size === f.value ? "border-neutral-900 bg-white font-medium" : "border-neutral-300 hover:border-neutral-500"
                }`}
              >
                <input
                  type="radio"
                  name="font_size"
                  value={f.value}
                  checked={settings.font_size === f.value}
                  onChange={() => update({ font_size: f.value })}
                  className="sr-only"
                />
                {f.label}
              </label>
            ))}
          </div>
        </fieldset>
        <SpeedControl />
      </Section>
    </div>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id ? `${id}-title` : undefined} className="mt-6 rounded-xl border border-neutral-200 bg-white p-4 sm:p-5">
      <h2 id={id ? `${id}-title` : undefined} className="text-lg font-semibold">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description: string }) {
  const id = useId();
  return (
    <div className="mt-4 flex items-start gap-3 first:mt-0">
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={checked}
        aria-describedby={`${id}-desc`}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${
          checked ? "bg-neutral-900" : "bg-neutral-400"
        }`}
      >
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : ""}`} />
      </button>
      <div className="min-w-0">
        <label htmlFor={id} className="cursor-pointer font-medium">
          {label}
        </label>
        <p id={`${id}-desc`} className="text-sm text-neutral-600">
          {description}
        </p>
      </div>
    </div>
  );
}

/** Free text (max 40 characters) plus suggestions. Also used inline on the Study page. */
export function InterestPicker({ compact = false }: { compact?: boolean }) {
  const { settings, update } = useSettings();
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={compact ? "text-sm font-medium" : "font-medium"}>
        Something you like or know well
      </label>
      {!compact && (
        <p id={`${id}-hint`} className="text-sm text-neutral-600">
          Topics are explained with comparisons to it. A word or two works best.
        </p>
      )}
      <input
        id={id}
        value={settings.interest}
        onChange={(e) => update({ interest: e.target.value })}
        maxLength={MAX_INTEREST_CHARS}
        placeholder="e.g. trains"
        aria-describedby={compact ? undefined : `${id}-hint`}
        className="mt-2 block w-full max-w-sm rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base focus:border-neutral-500 focus:outline-none"
      />
      <ul aria-label="Suggestions" className="mt-2 flex flex-wrap gap-2">
        {INTEREST_SUGGESTIONS.map((s) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => update({ interest: s })}
              aria-pressed={settings.interest.trim().toLowerCase() === s}
              className={`rounded-full border px-3 py-1 text-sm ${
                settings.interest.trim().toLowerCase() === s ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 bg-white hover:border-neutral-500"
              }`}
            >
              {s}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SpeedControl() {
  const { settings, update } = useSettings();
  const id = useId();
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;
  return (
    <div className="mt-5">
      <label htmlFor={id} className="font-medium">
        Read-aloud speed: <span className="tabular-nums">{speedLabel(settings.tts_rate)}</span>
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <input
          id={id}
          type="range"
          min={SPEEDS[0]}
          max={SPEEDS[SPEEDS.length - 1]}
          step={0.25}
          value={settings.tts_rate}
          onChange={(e) => update({ tts_rate: Number(e.target.value) })}
          className="w-56 max-w-full accent-neutral-900"
        />
        <button
          type="button"
          disabled={!supported}
          onClick={() => speak("This is how fast explanations will be read aloud.", settings.tts_rate)}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm hover:border-neutral-500 disabled:opacity-50"
        >
          Try it
        </button>
      </div>
      {!supported && <p className="mt-1 text-sm text-neutral-600">This browser can’t read text aloud.</p>}
    </div>
  );
}
