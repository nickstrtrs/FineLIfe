// Read-aloud with the browser's built-in speech (Web Speech API): no network, no AI call.
// Reads a list of texts one at a time and reports which one is being read, so the
// panel can highlight (and, in step-by-step mode, show) the current step.

import { useCallback, useEffect, useRef, useState } from "react";
import { SPEEDS, speedLabel } from "./liyw.ts";

const supported = () => typeof window !== "undefined" && "speechSynthesis" in window;

/** Say one thing now (stops anything already being read). */
export function speak(text: string, rate: number, lang?: string) {
  if (!supported()) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = rate;
  if (lang) u.lang = lang;
  window.speechSynthesis.speak(u);
}

export type ReadState = "stopped" | "playing" | "paused";

export function useReadAloud(texts: readonly string[], rate: number, lang?: string) {
  const [index, setIndex] = useState<number | null>(null);
  const [state, setState] = useState<ReadState>("stopped");
  const run = useRef(0); // bumps on every start/stop, so events from an old run are ignored
  const rateRef = useRef(rate);
  useEffect(() => {
    rateRef.current = rate; // a new speed applies from the next step
  }, [rate]);

  const stop = useCallback(() => {
    run.current++;
    if (supported()) window.speechSynthesis.cancel();
    setIndex(null);
    setState("stopped");
  }, []);

  const play = useCallback(
    (from = 0) => {
      if (!supported() || texts.length === 0) return;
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
        if (lang) u.lang = lang;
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
    [texts, lang],
  );

  const pause = useCallback(() => {
    if (!supported()) return;
    window.speechSynthesis.pause();
    setState("paused");
  }, []);

  const resume = useCallback(() => {
    if (!supported()) return;
    window.speechSynthesis.resume();
    setState("playing");
  }, []);

  // Stop when the panel closes or the text changes (e.g. after Regenerate).
  useEffect(() => stop, [texts, stop]);

  return { supported: supported(), index, state, play, pause, resume, stop };
}

export function ReadAloudBar({
  reader,
  rate,
  onRateChange,
}: {
  reader: ReturnType<typeof useReadAloud>;
  rate: number;
  onRateChange: (rate: number) => void;
}) {
  if (!reader.supported) return null;
  const { state, index } = reader;
  return (
    <div role="group" aria-label="Read aloud" className="flex flex-wrap items-center gap-2 text-sm">
      {state === "stopped" ? (
        <button type="button" onClick={() => reader.play(0)} className="rounded-lg bg-neutral-900 px-3 py-1.5 text-white">
          <span aria-hidden>🔊 </span>Read aloud
        </button>
      ) : (
        <>
          {state === "playing" ? (
            <button type="button" onClick={reader.pause} className="rounded-lg bg-neutral-900 px-3 py-1.5 text-white">
              Pause
            </button>
          ) : (
            <button type="button" onClick={reader.resume} className="rounded-lg bg-neutral-900 px-3 py-1.5 text-white">
              Resume
            </button>
          )}
          <button type="button" onClick={reader.stop} className="rounded-lg border border-neutral-300 px-3 py-1.5">
            Stop
          </button>
        </>
      )}
      <label className="flex items-center gap-1.5">
        <span>Speed</span>
        <select
          value={rate}
          onChange={(e) => onRateChange(Number(e.target.value))}
          className="rounded-lg border border-neutral-300 bg-white px-2 py-1"
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {speedLabel(s)}
            </option>
          ))}
        </select>
      </label>
      {index !== null && (
        <span aria-live="polite" className="text-neutral-600">
          Reading step {index + 1}
        </span>
      )}
    </div>
  );
}
