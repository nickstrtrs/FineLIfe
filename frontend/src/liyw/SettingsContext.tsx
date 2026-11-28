// Learn It Your Way settings for the whole app: loaded once, changed anywhere, saved
// to the server shortly after each change, and applied to <html> (text size and the
// dyslexia layout) so every page follows them.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getSettings, saveSettings, type UserSettings } from "../api.ts";
import { DEFAULT_SETTINGS, rootFontSize } from "./liyw.ts";

type SaveState = "idle" | "saving" | "saved" | "error";

interface SettingsValue {
  settings: UserSettings;
  loaded: boolean;
  update: (changes: Partial<UserSettings>) => void;
  saveState: SaveState;
  saveError: string | null;
}

const SettingsContext = createContext<SettingsValue>({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  update: () => {},
  saveState: "idle",
  saveError: null,
});

const SAVE_DELAY_MS = 400; // typing an interest saves once, not on every key

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const latest = useRef(settings);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    getSettings().then(
      ({ updated_at: _ignored, ...s }) => {
        latest.current = s;
        setSettings(s);
        setLoaded(true);
      },
      () => setLoaded(true), // backend down: defaults still work; saving will report the problem
    );
  }, []);

  // Apply to the whole page.
  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize = `${rootFontSize(settings)}%`;
    root.classList.toggle("dyslexia", settings.dyslexia);
  }, [settings]);

  const update = useCallback((changes: Partial<UserSettings>) => {
    const next = { ...latest.current, ...changes };
    latest.current = next;
    setSettings(next);
    setSaveState("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      saveSettings(latest.current).then(
        () => {
          setSaveState("saved");
          setSaveError(null);
        },
        (e: Error) => {
          setSaveState("error");
          setSaveError(e.message);
        },
      );
    }, SAVE_DELAY_MS);
  }, []);

  // A change made just before the tab closes would wait for the timer and be lost: send it now.
  useEffect(() => {
    const flush = () => {
      if (timer.current === undefined) return;
      window.clearTimeout(timer.current);
      timer.current = undefined;
      void fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(latest.current),
        keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  const value = useMemo(() => ({ settings, loaded, update, saveState, saveError }), [settings, loaded, update, saveState, saveError]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  return useContext(SettingsContext);
}
