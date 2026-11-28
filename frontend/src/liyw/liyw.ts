// Pure helpers for Learn It Your Way (tested in liyw.test.ts).

import type { UserSettings } from "../api.ts";

export const DEFAULT_SETTINGS: UserSettings = {
  interest: "",
  literal: true,
  step_by_step: true,
  dyslexia: false,
  font_size: 100,
  tts_rate: 1,
};

export const INTEREST_SUGGESTIONS = ["trains", "football", "cooking", "music", "space", "animals", "video games", "gardening"];

export const FONT_SIZES = [
  { value: 100, label: "Normal" },
  { value: 115, label: "Large" },
  { value: 130, label: "Larger" },
  { value: 150, label: "Largest" },
] as const;

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/** The root font size in percent. The dyslexia layout makes all text a little larger on top of the chosen size. */
export function rootFontSize(s: Pick<UserSettings, "font_size" | "dyslexia">): number {
  return Math.round(s.font_size * (s.dyslexia ? 1.125 : 1));
}

/** "trains" -> "Explain with trains"; no interest yet -> "Explain it my way". */
export function explainLabel(interest: string): string {
  const i = interest.trim();
  return i ? `Explain with ${i}` : "Explain it my way";
}

/** Speed as shown to people: 1 -> "1×", 1.25 -> "1.25×". */
export function speedLabel(rate: number): string {
  return `${Number(rate.toFixed(2))}×`;
}
