// Read-aloud with the browser's own speech (Web Speech API): no network, no AI call.

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { useA11y } from "../lib/accessibility";
import { speak, speechSynthesisSupported, stopSpeaking } from "../lib/speech";

const voiceLang = (locale: string) => (locale === "el" ? "el-GR" : "en-US");

/** "Read it to me": shown on notes, questions and answers when the student turned it on. */
export function ReadAloudButton({ text, className = "" }: { text: string; className?: string }) {
  const { t, locale } = useI18n();
  const { settings } = useA11y();
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => stopSpeaking(), []);
  if (!settings.readAloud || !speechSynthesisSupported()) return null;
  const toggle = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    speak(text, { rate: settings.ttsRate, lang: voiceLang(locale) });
    setSpeaking(true);
    const poll = window.setInterval(() => {
      if (!window.speechSynthesis.speaking) {
        setSpeaking(false);
        window.clearInterval(poll);
      }
    }, 300);
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={speaking}
      className={`inline-flex min-h-[var(--target-min)] items-center gap-2 rounded-tile border-2 border-line-strong bg-surface px-3 text-small font-bold shadow-[0_3px_0_var(--border-strong)] hover:bg-sky ${className}`}
    >
      <span aria-hidden="true">{speaking ? "■" : "🔊"}</span>
      {speaking ? t.read.stop : t.read.readToMe}
    </button>
  );
}

export type ReadState = "stopped" | "playing" | "paused";

/** Reads a list of texts one at a time and reports which one is being read. */
export function useReadAloud(texts: readonly string[], rate: number) {
  const { locale } = useI18n();
  const [index, setIndex] = useState<number | null>(null);
  const [state, setState] = useState<ReadState>("stopped");
  const run = useRef(0); // bumps on every start/stop, so events from an old run are ignored
  const rateRef = useRef(rate);
  useEffect(() => {
    rateRef.current = rate; // a new speed applies from the next step
  }, [rate]);
  const supported = speechSynthesisSupported();

  const stop = useCallback(() => {
    run.current++;
    if (supported) window.speechSynthesis.cancel();
    setIndex(null);
    setState("stopped");
  }, [supported]);

  const play = useCallback(
    (from = 0) => {
      if (!supported || texts.length === 0) return;
      const myRun = ++run.current;
      window.speechSynthesis.cancel();
      const sayFrom = (i: number) => {
        if (run.current !== myRun) return;
        if (i >= texts.length) {
          setIndex(null);
          setState("stopped");
          return;
        }
        const u = new SpeechSynthesisUtterance(texts[i]);
        u.rate = rateRef.current;
        u.lang = voiceLang(locale);
        u.onend = () => sayFrom(i + 1);
        u.onerror = (e) => {
          if (e.error !== "interrupted" && e.error !== "canceled") sayFrom(i + 1);
        };
        setIndex(i);
        window.speechSynthesis.speak(u);
      };
      setState("playing");
      sayFrom(from);
    },
    [texts, supported, locale],
  );

  const pause = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.pause();
    setState("paused");
  }, [supported]);
  const resume = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.resume();
    setState("playing");
  }, [supported]);

  useEffect(() => stop, [texts, stop]); // stop when the text changes (e.g. after Regenerate) or on close

  return { supported, index, state, play, pause, resume, stop };
}
