// Light i18n: the messages object for the chosen language, plus Intl formatters.
// The language is saved locally and mirrored to <html lang> (screen readers and
// Greek uppercase rules depend on it).

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { storage } from "../lib/storage";
import { el } from "./el";
import { en } from "./en";
import type { Locale, Messages } from "./types";

const MESSAGES: Record<Locale, Messages> = { el, en };

export function browserLocale(): Locale {
  const langs = typeof navigator === "undefined" ? [] : (navigator.languages ?? [navigator.language]);
  return langs.some((l) => l?.toLowerCase().startsWith("el")) ? "el" : "en";
}

const isLocale = (v: unknown): v is Locale => v === "el" || v === "en";

interface I18n {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: Messages;
  formatDate: (iso: string) => string;
  formatNumber: (n: number, options?: Intl.NumberFormatOptions) => string;
  formatBytes: (bytes: number) => string;
  formatDuration: (seconds: number) => string;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => storage.get("locale", browserLocale(), isLocale));

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    storage.set("locale", l);
  }, []);

  const value = useMemo<I18n>(() => {
    const tag = locale === "el" ? "el-GR" : "en-GB";
    const dateFmt = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "numeric" });
    return {
      locale,
      setLocale,
      t: MESSAGES[locale],
      formatDate: (iso: string) => {
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? "" : dateFmt.format(d);
      },
      formatNumber: (n: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(tag, options).format(n),
      formatBytes: (bytes: number) => {
        const [unit, value] = bytes >= 1024 ** 3 ? ["gigabyte", bytes / 1024 ** 3] : bytes >= 1024 ** 2 ? ["megabyte", bytes / 1024 ** 2] : ["kilobyte", bytes / 1024];
        return new Intl.NumberFormat(tag, { style: "unit", unit, maximumFractionDigits: 1 }).format(value as number);
      },
      formatDuration: (seconds: number) => {
        const s = Math.max(0, Math.floor(seconds));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const ss = String(s % 60).padStart(2, "0");
        return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
      },
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}

/** The messages for the current language: `const t = useT(); t.nav.home`. */
export function useT(): Messages {
  return useI18n().t;
}
