import { USE_MOCKS } from "../api/client";
import { useI18n } from "../i18n/I18nProvider";
import type { Locale } from "../i18n/types";

/** Language toggle (EL | EN) as a segmented control with aria-pressed. */
export function LanguageToggle() {
  const { t, locale, setLocale } = useI18n();
  const options: { value: Locale; short: string; name: string }[] = [
    { value: "el", short: t.language.el, name: t.language.elName },
    { value: "en", short: t.language.en, name: t.language.enName },
  ];
  return (
    <div role="group" aria-label={t.language.label} className="inline-flex rounded-tile border-2 border-line-strong bg-surface p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.value}
          aria-pressed={locale === o.value}
          onClick={() => setLocale(o.value)}
          className={`min-h-[calc(var(--target-min)-0.5rem)] min-w-[var(--target-min)] rounded-[10px] px-3 font-bold ${
            locale === o.value ? "bg-ink text-page" : "text-ink hover:bg-sunken"
          }`}
        >
          {o.short}
          <span className="sr-only"> {o.name}</span>
        </button>
      ))}
    </div>
  );
}

/** "Demo data" badge, shown only when the API client serves mocks. */
export function DemoBadge() {
  const { t } = useI18n();
  if (!USE_MOCKS) return null;
  return (
    <span title={t.app.demoDataHint} className="inline-flex items-center gap-1 rounded-full bg-yellow px-3 py-1 text-small font-bold text-yellow-ink">
      <span aria-hidden="true">★</span>
      {t.app.demoData}
      <span className="sr-only">: {t.app.demoDataHint}</span>
    </span>
  );
}
