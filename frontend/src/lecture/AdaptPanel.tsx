import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/client";
import { friendlyError } from "../api/errors";
import type { AdaptOut, AdaptStep, AnalogyPair, TopicOut } from "../api/types";
import { Button, ButtonLink } from "../components/Button";
import { Spinner } from "../components/Spinner";
import { useI18n } from "../i18n/I18nProvider";
import { useA11y } from "../lib/accessibility";
import { useInterest } from "../lib/interest";
import type { QuizItem } from "./notes";
import { Question } from "./QuizPanel";
import { useReadAloud } from "./ReadAloud";
import Timestamp from "./Timestamp";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/**
 * One topic re-explained through the student's interest (from the profile): steps that link
 * back to the lecture, what stands for what, where the comparison stops working, and a themed
 * quiz. Literal language and step-by-step come from the accessibility settings. Cached per
 * (topic, interest, options, language) on the server.
 */
export default function AdaptPanel({ topic, onClose }: { topic: TopicOut; onClose: () => void }) {
  const { t, locale, formatNumber } = useI18n();
  const { settings, update } = useA11y();
  const interest = useInterest(); // in the UI language, so the explanation and every label match it
  const literal = settings.literal;
  const stepByStep = settings.focusMode;
  const [data, setData] = useState<AdaptOut | null>(null);
  const [busy, setBusy] = useState<"load" | "regenerate" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const load = useCallback(
    (regenerate: boolean) => {
      if (!interest) return;
      const mine = ++request.current;
      setBusy(regenerate ? "regenerate" : "load");
      setError(null);
      api
        .adapt(topic.id, { interest, literal, step_by_step: stepByStep, regenerate, lang: locale })
        .then(
          (d) => mine === request.current && setData(d),
          (e) => {
            if (mine !== request.current) return;
            const f = friendlyError(t, e);
            setError(f.detail && f.detail !== f.message ? `${f.message} ${t.errors.details}: ${f.detail}` : f.message);
          },
        )
        .finally(() => mine === request.current && setBusy(null));
    },
    [topic.id, interest, literal, stepByStep, locale, t],
  );

  useEffect(() => {
    load(false);
  }, [load]);
  useEffect(() => headingRef.current?.focus(), []);

  const texts = useMemo(() => data?.steps.map((s, i) => t.adapt.stepSpoken(i + 1, s.text)) ?? [], [data, t]);
  const reader = useReadAloud(texts, settings.ttsRate);

  return (
    <section aria-labelledby={`adapt-${topic.idx}`} className="mt-5 rounded-card border-2 border-yellow bg-[color-mix(in_srgb,var(--yellow-400)_10%,var(--bg-surface))] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 id={`adapt-${topic.idx}`} ref={headingRef} tabIndex={-1} className="text-h3 font-extrabold focus:outline-none">
            {interest ? t.adapt.title(topic.title, interest) : t.adapt.titleNoInterest(topic.title)}
          </h4>
          <p className="text-small text-secondary">
            {[literal && t.adapt.literal, stepByStep && t.adapt.steps].filter(Boolean).join(" · ") || t.adapt.standard}
            {" · "}
            {t.adapt.factsNote}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {data && (
            <Button
              variant="secondary"
              compact
              onClick={() => {
                reader.stop();
                load(true);
              }}
              disabled={busy !== null}
            >
              {busy === "regenerate" ? t.adapt.writingShort : t.adapt.regenerate}
            </Button>
          )}
          <Button variant="secondary" compact onClick={onClose}>
            {t.adapt.close}
            <span className="sr-only"> {t.adapt.closeSr}</span>
          </Button>
        </div>
      </div>

      {!interest && (
        <div className="mt-4">
          <p>{t.adapt.pickInterest}</p>
          <ButtonLink to="/profile" className="mt-3">
            {t.adapt.toProfile}
          </ButtonLink>
        </div>
      )}

      {busy === "load" && (
        <p role="status" className="mt-4 flex items-center gap-2">
          <Spinner />
          {t.adapt.writing(interest)}
        </p>
      )}
      {error && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-tile border-2 border-error bg-error-bg p-3 text-error">
          <span className="min-w-0 flex-1">
            <span aria-hidden="true">✗ </span>
            {error}
          </span>
          <Button compact onClick={() => load(false)}>
            {t.common.retry}
          </Button>
        </div>
      )}

      {data && (
        <div className={`mt-5 space-y-6 ${busy === "regenerate" ? "opacity-50" : ""}`} aria-busy={busy !== null}>
          {reader.supported && (
            <div role="group" aria-label={t.adapt.readAloudGroup} className="flex flex-wrap items-center gap-2">
              {reader.state === "stopped" ? (
                <Button compact onClick={() => reader.play(0)}>
                  <span aria-hidden="true">🔊</span>
                  {t.adapt.readAloud}
                </Button>
              ) : (
                <>
                  <Button compact onClick={reader.state === "playing" ? reader.pause : reader.resume}>
                    {reader.state === "playing" ? t.adapt.pause : t.adapt.resume}
                  </Button>
                  <Button variant="secondary" compact onClick={reader.stop}>
                    {t.adapt.stop}
                  </Button>
                </>
              )}
              <label className="flex items-center gap-2 font-bold">
                {t.adapt.speed}
                <select
                  value={settings.ttsRate}
                  onChange={(e) => update({ ttsRate: Number(e.target.value) })}
                  className="min-h-[var(--target-min)] rounded-tile border-2 border-line-input bg-surface px-2"
                >
                  {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      ×{formatNumber(s)}
                    </option>
                  ))}
                </select>
              </label>
              {reader.index !== null && (
                <span aria-live="polite" className="text-secondary">
                  {t.adapt.readingStep(reader.index + 1)}
                </span>
              )}
            </div>
          )}

          {data.step_by_step ? (
            <OneStepAtATime steps={data.steps} reading={reader.index} />
          ) : (
            <ol className="space-y-3">
              {data.steps.map((s, i) => (
                <StepItem key={i} step={s} n={i + 1} current={reader.index === i} />
              ))}
            </ol>
          )}

          <AnalogyTable pairs={data.analogy_map} interest={interest} />

          <div className="rounded-tile border-l-8 border-yellow bg-surface p-4">
            <p className="font-extrabold">{t.adapt.limit}</p>
            <p className="mt-1">{data.analogy_limit}</p>
          </div>

          {data.themed_quiz.length > 0 && <ThemedQuiz key={data.created_at} data={data} interest={interest} />}
        </div>
      )}
    </section>
  );
}

function StepItem({ step, n, current }: { step: AdaptStep; n: number; current: boolean }) {
  const { t } = useI18n();
  return (
    <li className={`flex gap-3 rounded-tile p-2 ${current ? "bg-sky outline-2 outline-blue-dark outline-solid" : ""}`} aria-current={current ? "step" : undefined}>
      <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink font-extrabold text-page">
        {n}
      </span>
      <p className="min-w-0">
        <span className="sr-only">{t.adapt.stepN(n)} </span>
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
  const { t } = useI18n();
  const [shown, setShown] = useState(0);
  const [all, setAll] = useState(false);
  if (reading !== null && reading !== shown) setShown(reading); // follow the voice
  const total = steps.length;
  const i = Math.min(reading ?? shown, total - 1);

  if (all) {
    return (
      <div>
        <ol className="space-y-3">
          {steps.map((s, k) => (
            <StepItem key={k} step={s} n={k + 1} current={reading === k} />
          ))}
        </ol>
        <Button variant="secondary" compact className="mt-3" onClick={() => setAll(false)}>
          {t.adapt.oneAtATime}
        </Button>
      </div>
    );
  }

  return (
    <div>
      <p className="font-bold tabular-nums" aria-live="polite">
        {t.adapt.stepOf(i + 1, total)}
      </p>
      <div className="mt-2 h-3 overflow-hidden rounded-full bg-[var(--progress-track)]" aria-hidden="true">
        <div className="h-full rounded-full bg-[var(--progress-fill)]" style={{ width: `${((i + 1) / total) * 100}%` }} />
      </div>
      <ol className="mt-3" start={i + 1}>
        <StepItem step={steps[i]} n={i + 1} current={reading === i} />
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="secondary" compact onClick={() => setShown(i - 1)} disabled={i === 0 || reading !== null}>
          {t.adapt.prevStep}
        </Button>
        <Button compact onClick={() => setShown(i + 1)} disabled={i === total - 1 || reading !== null}>
          {t.adapt.nextStep}
        </Button>
        <Button variant="ghost" compact className="ml-auto underline" onClick={() => setAll(true)}>
          {t.adapt.showAll}
        </Button>
      </div>
    </div>
  );
}

function AnalogyTable({ pairs, interest }: { pairs: AnalogyPair[]; interest: string }) {
  const { t } = useI18n();
  if (pairs.length === 0) return null;
  return (
    <table className="w-full border-collapse text-left">
      <caption className="mb-2 text-left text-h3 font-extrabold">{t.adapt.whatStands}</caption>
      <thead>
        <tr className="border-b-2 border-line-strong">
          <th scope="col" className="py-2 pr-3 font-bold text-secondary">
            {t.adapt.inInterest(interest)}
          </th>
          <th scope="col" className="py-2 font-bold text-secondary">
            {t.adapt.inLecture}
          </th>
        </tr>
      </thead>
      <tbody>
        {pairs.map((p) => (
          <tr key={p.analogy} className="border-b-2 border-line last:border-0">
            <td className="py-2 pr-3 align-top break-words">{p.analogy}</td>
            <td className="py-2 align-top font-bold break-words">{p.concept}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ThemedQuiz({ data, interest }: { data: AdaptOut; interest: string }) {
  const { t } = useI18n();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const items: QuizItem[] = data.themed_quiz.map((q, i) => ({ ...q, key: `adapt-${data.topic_id}-${i}`, topicTitle: "" }));
  return (
    <div>
      <h5 className="text-h3 font-extrabold">{t.adapt.quizEdition(interest)}</h5>
      <ol className="mt-3 space-y-4">
        {items.map((q, n) => (
          <Question key={q.key} q={q} number={n + 1} answer={answers[q.key]} onAnswer={(a) => setAnswers((s) => ({ ...s, [q.key]: a }))} />
        ))}
      </ol>
    </div>
  );
}
