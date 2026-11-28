// The student's profile: stored only in this browser (lib/storage), never sent to the
// backend as a whole. Interests are sent only as the theme of an explanation the
// student asks for; study needs are never sent anywhere.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { storage } from "./storage";

export type Need = "focus" | "reading" | "lowVision" | "motor" | "anxiety" | "other" | "preferNot";
export type LearningFormat = "story" | "quiz" | "flashcards" | "listening";

export interface Profile {
  name: string;
  interests: string[];
  /** The student's own interest word in each UI language (popular tiles need none). */
  interestNames?: Partial<Record<"el" | "en", string>>;
  needs: Need[];
  otherNeed: string;
  formats: LearningFormat[];
  onboarded: boolean; // finished (or skipped through) onboarding
}

export const EMPTY_PROFILE: Profile = { name: "", interests: [], needs: [], otherNeed: "", formats: [], onboarded: false };

const isProfile = (v: unknown): v is Profile =>
  typeof v === "object" && v !== null && Array.isArray((v as Profile).interests) && typeof (v as Profile).name === "string";

interface ProfileValue {
  profile: Profile;
  saveProfile: (changes: Partial<Profile>) => void;
  resetProfile: () => void;
}

const ProfileContext = createContext<ProfileValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile>(() => ({ ...EMPTY_PROFILE, ...storage.get("profile", EMPTY_PROFILE, isProfile) }));

  const saveProfile = useCallback((changes: Partial<Profile>) => {
    setProfile((p) => {
      const next = { ...p, ...changes };
      storage.set("profile", next);
      return next;
    });
  }, []);

  const resetProfile = useCallback(() => {
    storage.remove("profile");
    setProfile(EMPTY_PROFILE);
  }, []);

  const value = useMemo(() => ({ profile, saveProfile, resetProfile }), [profile, saveProfile, resetProfile]);
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile must be used inside <ProfileProvider>");
  return ctx;
}
