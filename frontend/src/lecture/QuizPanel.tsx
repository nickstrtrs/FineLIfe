import { useMemo, useState, type KeyboardEvent } from "react";
import type { TopicOut } from "../api/types";
import { Button } from "../components/Button";
import { useT } from "../i18n/I18nProvider";
import { useA11y } from "../lib/accessibility";
import { Empty } from "./Empty";
import { quizItems, quizScore, type QuizItem } from "./notes";
import { usePositionUnit } from "./PlayerContext";
import { positionWords } from "./position";
import { ReadAloudButton } from "./ReadAloud";
import Timestamp from "./Timestamp";

const LETTERS = ["A", "B", "C", "D"];

/** Multiple choice. Answering shows right/wrong (icon + text), why, and where it was said. Focus mode: one at a time. */
export default function QuizPanel({ topics }: { topics: TopicOut[] }) {
  const t = useT();
  const { settings } = useA11y();
  const items = useMemo(() => quizItems(topics), [topics]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [current, setCurrent] = useState(0);
  const score = quizScore(items, answers);

  if (items.length === 0) return <Empty>{t.quiz.none}</Empty>;
  const shown = settings.focusMode ? [items[Math.min(current, items.length - 1)]] : items;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p aria-live="polite" className="font-bold tabular-nums">
          {score.answered === 0 ? t.quiz.count(score.total) : t.quiz.score(score.correct, score.answered, score.total - score.answered)}
        </p>
        {score.answered > 0 && (
          <Button
            variant="secondary"
            compact
            onClick={() => {
              setAnswers({});
              setCurrent(0);
            }}
          >
            {t.quiz.reset}
          </Button>
        )}
      </div>
      <p className="mb-3 text-small text-secondary">{t.quiz.keysHint}</p>
      <ol className="space-y-5">
        {shown.map((q) => {
          const n = items.indexOf(q) + 1;
          return <Question key={q.key} q={q} number={n} answer={answers[q.key]} onAnswer={(i) => setAnswers((a) => ({ ...a, [q.key]: i }))} />;
        })}
      </ol>
      {settings.focusMode && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <Button variant="secondary" onClick={() => setCurrent((c) => c - 1)} disabled={current === 0}>
            {t.quiz.previous}
          </Button>
          <span className="font-bold tabular-nums">{t.quiz.questionOf(current + 1, items.length)}</span>
          <Button onClick={() => setCurrent((c) => c + 1)} disabled={current >= items.length - 1}>
            {t.quiz.next}
          </Button>
        </div>
      )}
    </div>
  );
}

/** One question: native radios as big tiles (arrows move, keys 1–4 answer). Also used by the themed quiz. */
export function Question({ q, number, answer, onAnswer }: { q: QuizItem; number: number; answer: number | undefined; onAnswer: (i: number) => void }) {
  const t = useT();
  const unit = usePositionUnit();
  const answered = answer !== undefined;
  const correct = answer === q.correct_index;
  const onKeyDown = (e: KeyboardEvent) => {
    const i = ["1", "2", "3", "4"].indexOf(e.key);
    if (i >= 0 && i < q.options.length && !answered) {
      e.preventDefault();
      onAnswer(i);
    }
  };

  return (
    <li className="rounded-card border-2 border-line bg-surface p-5 shadow-[0_4px_0_var(--border)]" onKeyDown={onKeyDown}>
      <fieldset>
        <legend className="text-h3 font-extrabold">
          <span className="mr-1 text-secondary">{number}.</span>
          {q.question}
        </legend>
        {q.topicTitle && <p className="text-small text-secondary">{q.topicTitle}</p>}
        <ReadAloudButton text={`${q.question} ${q.options.map((o, i) => `${LETTERS[i]}. ${o}`).join(". ")}`} className="mt-2" />
        <div className="mt-4 space-y-3">
          {q.options.map((opt, i) => {
            const isRight = answered && i === q.correct_index;
            const isWrongPick = answered && i === answer && !correct;
            return (
              <label
                key={i}
                className={`flex min-h-[var(--target-min)] items-center gap-3 rounded-tile border-2 p-3 shadow-[0_4px_0_var(--border-strong)] has-[:focus-visible]:outline-[length:var(--focus-width)] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid ${
                  isRight ? "border-success bg-success-bg" : isWrongPick ? "border-error bg-error-bg" : "border-line-strong bg-surface hover:bg-sky"
                } ${answered ? "cursor-default" : "cursor-pointer"}`}
              >
                <input type="radio" name={`q-${q.key}`} value={i} checked={answer === i} disabled={answered} onChange={() => onAnswer(i)} className="sr-only" />
                <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-tile border-2 border-line-strong font-extrabold text-secondary">
                  {i + 1}
                </span>
                <span className="flex-1">
                  <span className="sr-only">{LETTERS[i]}. </span>
                  {opt}
                </span>
                {isRight && (
                  <span className="shrink-0 font-bold text-success">
                    <span aria-hidden="true">✓ </span>
                    {t.quiz.correctAnswer}
                  </span>
                )}
                {isWrongPick && (
                  <span className="shrink-0 font-bold text-error">
                    <span aria-hidden="true">✗ </span>
                    {t.quiz.yourAnswer}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>

      {answered && (
        <div role="status" className={`mt-4 rounded-tile border-2 p-4 ${correct ? "border-success bg-success-bg" : "border-error bg-error-bg"}`}>
          <p className={`font-extrabold ${correct ? "text-success" : "text-error"}`}>
            <span aria-hidden="true">{correct ? "✓ " : "✗ "}</span>
            {correct ? t.quiz.correct : t.quiz.notQuite(String(q.correct_index + 1))}
          </p>
          <p className="mt-1">
            {!correct && <span className="font-bold">{t.quiz.why} </span>}
            {q.explanation}
          </p>
          <p className="mt-3">
            <Timestamp seg={q.line} label={positionWords(unit, t).findItInLecture} />
          </p>
        </div>
      )}
    </li>
  );
}
