import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adaptTopic, type Adaptation, type AdaptStep, type Topic } from "../api.ts";
import Timestamp from "../components/Timestamp.tsx";
import type { QuizItem } from "../study/notes.ts";
import { Question } from "../study/QuizPanel.tsx";
import { InterestPicker } from "../pages/Settings.tsx";
import AnalogyTable from "./AnalogyTable.tsx";
import { ReadAloudBar, useReadAloud } from "./ReadAloud.tsx";
import { useSettings } from "./SettingsContext.tsx";

/**
 * One topic re-explained through the student's interest: steps that link back to the
 * lecture, what stands for what, where the analogy stops matching, and a themed quiz.
 * Options come from the settings; results are cached on the server per (topic, options).
 */
export default function AdaptPanel({ topic, lang, onClose }: { topic: Topic; lang?: string; onClose: () => void }) {
  const { settings, update } = useSettings();
  const interest = settings.interest.trim();
  const { literal, step_by_step } = settings;
  const [data, setData] = useState<Adaptation | null>(null);
  const [busy, setBusy] = useState<"load" | "regenerate" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const load = useCallback(
    (regenerate: boolean) => {
      if (!interest) return;
      const mine = ++request.current; // only the latest request may update the panel
      setBusy(regenerate ? "regenerate" : "load");
      setError(null);
      adaptTopic(topic.id, { interest, literal, step_by_step, regenerate }).then(
        (d) => mine === request.current && setData(d),
        (e: Error) => mine === request.current && setError(e.message),
      ).finally(() => mine === request.current && setBusy(null));
    },
    [topic.id, interest, literal, step_by_step],
  );

  // Fetch when opened and when the options change (a cached answer comes back at once).
  useEffect(() => {
    const t = window.setTimeout(() => load(false), 300); // wait for the interest to stop changing
    return () => window.clearTimeout(t);
  }, [load]);

  useEffect(() => headingRef.current?.focus(), []);

  const texts = useMemo(() => data?.steps.map((s, i) => `Step ${i + 1}. ${s.text}`) ?? [], [data]);
  const reader = useReadAloud(texts, settings.tts_rate, lang);

  return (
    <section aria-labelledby={`adapt-${topic.idx}`} className="mt-4 rounded-xl border-2 border-amber-300 bg-amber-50/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 id={`adapt-${topic.idx}`} ref={headingRef} tabIndex={-1} className="text-lg font-semibold focus:outline-none">
            {interest || data ? `${topic.title}, explained with ${data?.interest ?? interest}` : `Explain “${topic.title}” your way`}
          </h4>
          <p className="text-sm text-neutral-600">
            {[literal && "Literal language", step_by_step && "Step by step"].filter(Boolean).join(" · ") || "Standard explanation"}
            {" · "}Facts come only from the lecture; ▶ shows where.
          </p>
        </div>
        <div className="flex gap-2">
          {data && (
            <button
              type="button"
              onClick={() => {
                reader.stop();
                load(true);
              }}
              disabled={busy !== null}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:border-neutral-500 disabled:opacity-50"
            >
              {busy === "regenerate" ? "Writing…" : "Regenerate"}
            </button>
          )}
          <button type="button" onClick={onClose} className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:border-neutral-500">
            Close<span className="sr-only"> the explanation</span>
          </button>
        </div>
      </div>

      {!interest && (
        <div className="mt-4">
          <p className="mb-2 text-sm">Pick something you like, and this topic will be explained by comparing it to that.</p>
          <InterestPicker compact />
        </div>
      )}

      {busy === "load" && (
        <p role="status" className="mt-4 text-sm text-neutral-700">
          Writing an explanation with {interest}… this takes a few seconds.
        </p>
      )}
      {error && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={() => load(false)} className="rounded-lg bg-neutral-900 px-3 py-1.5 text-white">
            Try again
          </button>
        </div>
      )}

      {data && (
        <div className={`mt-4 space-y-6 ${busy === "regenerate" ? "opacity-50" : ""}`} aria-busy={busy !== null}>
          <ReadAloudBar reader={reader} rate={settings.tts_rate} onRateChange={(tts_rate) => update({ tts_rate })} />
          {data.step_by_step ? (
            <OneStepAtATime steps={data.steps} reading={reader.index} />
          ) : (
            <ol className="space-y-3">
              {data.steps.map((s, i) => (
                <StepItem key={i} step={s} n={i + 1} current={reader.index === i} />
              ))}
            </ol>
          )}

          <AnalogyTable pairs={data.analogy_map} interest={data.interest} />

          <div className="rounded-lg border-l-4 border-amber-500 bg-white p-3">
            <p className="font-semibold">Where the comparison stops working</p>
            <p className="mt-1 leading-relaxed">{data.analogy_limit}</p>
          </div>

          {data.themed_quiz.length > 0 && <ThemedQuiz key={data.created_at} data={data} />}
        </div>
      )}
    </section>
  );
}

function StepItem({ step, n, current }: { step: AdaptStep; n: number; current: boolean }) {
  return (
    <li className={`flex gap-3 rounded-lg p-2 leading-relaxed ${current ? "bg-amber-100 ring-2 ring-amber-400" : ""}`} aria-current={current ? "step" : undefined}>
      <span aria-hidden className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-sm font-semibold text-white">
        {n}
      </span>
      <p className="min-w-0">
        <span className="sr-only">Step {n}: </span>
        {step.text}{" "}
        {step.lines.map((line) => (
          <span key={line} className="mr-1 inline-block">
            <Timestamp seg={line} />
          </span>
        ))}
      </p>
    </li>
  );
}

/** Step-by-step mode: one step on screen at a time; read-aloud moves it along. */
function OneStepAtATime({ steps, reading }: { steps: AdaptStep[]; reading: number | null }) {
  const [shown, setShown] = useState(0);
  const [all, setAll] = useState(false);
  const current = reading ?? shown;
  if (reading !== null && reading !== shown) setShown(reading); // follow the voice
  const total = steps.length;
  const i = Math.min(current, total - 1);

  if (all) {
    return (
      <div>
        <ol className="space-y-3">
          {steps.map((s, k) => (
            <StepItem key={k} step={s} n={k + 1} current={reading === k} />
          ))}
        </ol>
        <button type="button" onClick={() => setAll(false)} className="mt-3 text-sm underline">
          Show one step at a time
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className="text-sm font-medium text-neutral-700 tabular-nums" aria-live="polite">
        Step {i + 1} of {total}
      </p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-200" aria-hidden>
        <div className="h-full bg-amber-500 transition-[width]" style={{ width: `${((i + 1) / total) * 100}%` }} />
      </div>
      <ol className="mt-3" start={i + 1}>
        <StepItem step={steps[i]} n={i + 1} current={reading === i} />
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShown(i - 1)}
          disabled={i === 0 || reading !== null}
          className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm disabled:opacity-50"
        >
          ← Back
        </button>
        <button
          type="button"
          onClick={() => setShown(i + 1)}
          disabled={i === total - 1 || reading !== null}
          className="rounded-lg bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
        >
          Next step →
        </button>
        <button type="button" onClick={() => setAll(true)} className="ml-auto text-sm underline">
          Show all steps
        </button>
      </div>
    </div>
  );
}

function ThemedQuiz({ data }: { data: Adaptation }) {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const items: QuizItem[] = data.themed_quiz.map((q, i) => ({ ...q, key: `adapt-${data.topic_id}-${i}`, topicTitle: "" }));
  return (
    <div>
      <h5 className="font-semibold">Quiz: the {data.interest} edition</h5>
      <ol className="mt-2 space-y-4">
        {items.map((q, n) => (
          <Question key={q.key} q={q} number={n + 1} answer={answers[q.key]} onAnswer={(a) => setAnswers((s) => ({ ...s, [q.key]: a }))} />
        ))}
      </ol>
    </div>
  );
}
