// Accessibility settings (WCAG 2.1 AA user needs), saved in this browser and applied
// on <html> as data-* attributes and CSS variables, so they hold on every page.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { storage } from "./storage";

export type Theme = "light" | "dark" | "contrast";

export interface A11ySettings {
  textScale: number; // 1-2: text size 100-200% (1.4.4)
  font: "default" | "dyslexia";
  lineHeight: number; // 1.5-2.5 (1.4.12)
  letterSpacing: number; // 0-0.2 em, shown as 0-20% of the font size (1.4.12 asks to allow 0.12)
  wordSpacing: number; // 0-0.3 em (1.4.12 asks to allow 0.16)
  paragraphSpacing: number; // 1-2.5 em (1.4.12 asks to allow 2)
  theme: Theme;
  strongFocus: boolean; // thicker focus ring (2.4.7)
  calm: boolean; // no motion, sounds, timers, lives (2.2.1, 2.3)
  focusMode: boolean; // one item at a time, smaller chunks
  largeTargets: boolean; // bigger buttons (2.5.5)
  noDrag: boolean; // no drag and drop (2.5.1-friendly alternative only)
  voiceControl: boolean; // voice commands: the microphone stays on (components/VoiceControl.tsx)
  readAloud: boolean; // show "Read it to me" buttons
  ttsRate: number; // 0.5-2
  literal: boolean; // explanations without idioms (sent with "Explain with ...")
}

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function defaultSettings(): A11ySettings {
  return {
    textScale: 1,
    font: "default",
    lineHeight: 1.6,
    letterSpacing: 0,
    wordSpacing: 0,
    paragraphSpacing: 1,
    theme: "light",
    strongFocus: false,
    calm: Boolean(prefersReducedMotion()),
    focusMode: false,
    largeTargets: false,
    noDrag: false,
    voiceControl: false,
    readAloud: false,
    ttsRate: 1,
    literal: true,
  };
}

export const LIMITS = {
  // [min, max, step]: steps are big enough that one press makes a visible difference
  textScale: [1, 2, 0.25],
  lineHeight: [1.5, 2.5, 0.25],
  letterSpacing: [0, 0.2, 0.05],
  wordSpacing: [0, 0.3, 0.05],
  paragraphSpacing: [1, 2.5, 0.5],
  ttsRate: [0.5, 2, 0.25],
} as const satisfies Record<string, readonly [number, number, number]>;

const clamp = (v: unknown, [lo, hi]: readonly [number, number, number], fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Whatever is stored (maybe from an older version, maybe edited by hand) made safe. */
export function sanitize(raw: unknown): A11ySettings {
  const d = defaultSettings();
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<Record<keyof A11ySettings, unknown>>;
  const bool = (k: keyof A11ySettings) => (typeof r[k] === "boolean" ? (r[k] as boolean) : (d[k] as boolean));
  return {
    textScale: clamp(r.textScale, LIMITS.textScale, d.textScale),
    font: r.font === "dyslexia" ? "dyslexia" : "default",
    lineHeight: clamp(r.lineHeight, LIMITS.lineHeight, d.lineHeight),
    letterSpacing: clamp(r.letterSpacing, LIMITS.letterSpacing, d.letterSpacing),
    wordSpacing: clamp(r.wordSpacing, LIMITS.wordSpacing, d.wordSpacing),
    paragraphSpacing: clamp(r.paragraphSpacing, LIMITS.paragraphSpacing, d.paragraphSpacing),
    theme: (["light", "dark", "contrast"] as const).includes(r.theme as Theme) ? (r.theme as Theme) : d.theme,
    strongFocus: bool("strongFocus"),
    calm: bool("calm"),
    focusMode: bool("focusMode"),
    largeTargets: bool("largeTargets"),
    noDrag: bool("noDrag"),
    voiceControl: bool("voiceControl"),
    readAloud: bool("readAloud"),
    ttsRate: clamp(r.ttsRate, LIMITS.ttsRate, d.ttsRate),
    literal: bool("literal"),
  };
}

/**
 * Text spacing that goes with the dyslexia-friendly font (British Dyslexia Association style
 * guide: line spacing 1.5 or more, slightly wider letters, clearly wider gaps between words,
 * space between paragraphs). Written into the settings, so the steppers show it and the
 * student can still change it.
 */
export const DYSLEXIA_SPACING = { lineHeight: 1.75, letterSpacing: 0.05, wordSpacing: 0.15, paragraphSpacing: 1.5 } as const;

/** `s` with another font. Turning the dyslexia font on raises the spacing to DYSLEXIA_SPACING (never lowers
 *  what the student chose); turning it off puts back the defaults where the spacing is still the dyslexia one. */
export function withFont(s: A11ySettings, font: A11ySettings["font"]): A11ySettings {
  if (font === s.font) return s;
  const keys = Object.keys(DYSLEXIA_SPACING) as (keyof typeof DYSLEXIA_SPACING)[];
  const next = { ...s, font };
  const d = defaultSettings();
  for (const k of keys) {
    next[k] = font === "dyslexia" ? Math.max(s[k], DYSLEXIA_SPACING[k]) : s[k] === DYSLEXIA_SPACING[k] ? d[k] : s[k];
  }
  return next;
}

/**
 * The AI's suggestion (snake_case, from /api/assist/accessibility) as settings. What the AI
 * doesn't decide (turning the microphone on) stays as it is in `current`.
 */
export function fromSuggestion(s: A11ySuggestionLike, current: A11ySettings = defaultSettings()): A11ySettings {
  return sanitize({
    voiceControl: current.voiceControl,
    textScale: s.text_scale,
    font: s.font,
    lineHeight: s.line_height,
    letterSpacing: s.letter_spacing,
    wordSpacing: s.word_spacing,
    paragraphSpacing: s.paragraph_spacing,
    theme: s.theme,
    strongFocus: s.strong_focus,
    calm: s.calm,
    focusMode: s.focus_mode,
    largeTargets: s.large_targets,
    noDrag: s.no_drag,
    readAloud: s.read_aloud,
    ttsRate: s.tts_rate,
    literal: s.literal,
  });
}

export type A11ySuggestionLike = {
  text_scale: number;
  font: "default" | "dyslexia";
  line_height: number;
  letter_spacing: number;
  word_spacing: number;
  paragraph_spacing: number;
  theme: string; // the backend may still say "system"; sanitize() turns anything unknown into light
  strong_focus: boolean;
  calm: boolean;
  focus_mode: boolean;
  large_targets: boolean;
  no_drag: boolean;
  read_aloud: boolean;
  tts_rate: number;
  literal: boolean;
};

/** Which settings differ (in a fixed, readable order). */
export function changedKeys(before: A11ySettings, after: A11ySettings): (keyof A11ySettings)[] {
  return (Object.keys(before) as (keyof A11ySettings)[]).filter((k) => before[k] !== after[k]);
}

/** The attributes and CSS variables to put on <html>. Pure, so it can be tested. */
export function htmlAttributes(s: A11ySettings): { data: Record<string, string>; vars: Record<string, string> } {
  return {
    data: {
      theme: s.theme,
      font: s.font,
      calm: String(s.calm),
      "focus-mode": String(s.focusMode),
      "large-targets": String(s.largeTargets),
      "strong-focus": String(s.strongFocus),
      "no-drag": String(s.noDrag),
      layout: s.textScale >= 1.5 ? "compact" : "wide", // big text: side column becomes a drawer
    },
    vars: {
      "--font-scale": String(s.textScale),
      "--leading-body": String(s.lineHeight),
      "--tracking-body": `${s.letterSpacing}em`,
      "--word-spacing": `${s.wordSpacing}em`,
      "--paragraph-spacing": `${s.paragraphSpacing}em`,
    },
  };
}

interface A11yValue {
  settings: A11ySettings;
  update: (changes: Partial<A11ySettings>) => void;
  reset: () => void;
}

const A11yContext = createContext<A11yValue | null>(null);

export function A11yProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<A11ySettings>(() => sanitize(storage.get<unknown>("a11y", null)));
  useEffect(() => {
    const root = document.documentElement;
    const { data, vars } = htmlAttributes(settings);
    Object.entries(data).forEach(([k, v]) => root.setAttribute(`data-${k}`, v));
    Object.entries(vars).forEach(([k, v]) => root.style.setProperty(k, v));
  }, [settings]);

  const update = useCallback((changes: Partial<A11ySettings>) => {
    setSettings((s) => {
      const next = sanitize({ ...s, ...changes });
      storage.set("a11y", next);
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    storage.remove("a11y");
    setSettings(defaultSettings());
  }, []);

  const value = useMemo(() => ({ settings, update, reset }), [settings, update, reset]);
  return <A11yContext.Provider value={value}>{children}</A11yContext.Provider>;
}

export function useA11y(): A11yValue {
  const ctx = useContext(A11yContext);
  if (!ctx) throw new Error("useA11y must be used inside <A11yProvider>");
  return ctx;
}
