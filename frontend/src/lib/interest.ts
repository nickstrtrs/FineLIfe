// The student's interest, always in the UI language. A popular tile is shown with its label in
// the current language; the student's own word (said or typed) is turned into the other language
// once by the AI and remembered in the profile, so every page says it the same way.

import { useEffect, useRef } from "react";
import { api } from "../api/client";
import { el } from "../i18n/el";
import { en } from "../i18n/en";
import { useI18n } from "../i18n/I18nProvider";
import type { Locale } from "../i18n/types";
import { useProfile } from "./profile";

export const POPULAR = [
  { key: "gaming", icon: "🎮" },
  { key: "sports", icon: "⚽" },
  { key: "music", icon: "🎵" },
  { key: "space", icon: "🚀" },
  { key: "dinosaurs", icon: "🦖" },
] as const;
export type PopularKey = (typeof POPULAR)[number]["key"];

/** Which popular tile a stored interest is (saved in either language), or null for the student's own. */
export function popularFor(interest: string | undefined): PopularKey | null {
  if (!interest) return null;
  const s = interest.trim().toLocaleLowerCase();
  return POPULAR.find(({ key }) => [el.profile.interests[key], en.profile.interests[key]].some((l) => l.toLocaleLowerCase() === s))?.key ?? null;
}

const hasGreek = (s: string) => /[Ͱ-Ͽἀ-῿]/.test(s);

/** Whether `word` already reads as `locale` (Greek letters for Greek; none for English). */
export function looksLike(word: string, locale: Locale): boolean {
  return locale === "el" ? hasGreek(word) : !hasGreek(word);
}

/**
 * The interest in `locale`, from what is stored: a popular tile's label, a remembered
 * name in that language, or the word itself if it already reads as that language.
 * null when the student's own word still has to be put into this language.
 */
export function interestIn(interest: string, names: Partial<Record<Locale, string>> | undefined, locale: Locale): string | null {
  const word = interest.trim();
  if (!word) return "";
  const popular = popularFor(word);
  if (popular) return (locale === "el" ? el : en).profile.interests[popular];
  if (names?.[locale]) return names[locale]!;
  return looksLike(word, locale) ? word : null;
}

/** The interest in the UI language ("" if none). Fetches and remembers a translation of the student's own word when needed. */
export function useInterest(): string {
  const { locale } = useI18n();
  const { profile, saveProfile } = useProfile();
  const interest = profile.interests[0] ?? "";
  const shown = interestIn(interest, profile.interestNames, locale);
  const asked = useRef<string | null>(null);

  useEffect(() => {
    if (shown !== null) return;
    const key = `${locale}:${interest}`;
    if (asked.current === key) return;
    asked.current = key;
    api.interestWord(interest, locale).then(
      ({ interest: word }) => {
        if (word) saveProfile({ interestNames: { ...profile.interestNames, [locale]: word.trim().slice(0, 40) } });
      },
      () => {}, // offline or the AI failed: the word stays as the student gave it
    );
  }, [shown, interest, locale, profile.interestNames, saveProfile]);

  return shown ?? interest.trim();
}
