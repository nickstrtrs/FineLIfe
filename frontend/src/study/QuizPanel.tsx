import { useMemo, useState } from "react";
import type { Topic } from "../api.ts";
import Timestamp from "../components/Timestamp.tsx";
import { quizItems, quizScore, type QuizItem } from "./notes.ts";
import { Empty } from "./Empty.tsx";

const LETTERS = ["A", "B", "C", "D"];

/** Multiple choice; answering shows right/wrong, the explanation and where it was said. */
export default function QuizPanel({ topics }: { topics: Topic[] }) {
  const items = useMemo(() => quizItems(topics), [topics]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const score = quizScore(items, answers);

  if (items.length === 0) return <Empty>No quiz questions yet.</Empty>;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-sm text-neutral-700 tabular-nums">
          {score.answered === 0
            ? `${score.total} question${score.total === 1 ? "" : "s"}`
            : `Score: ${score.correct} of ${score.answered} correct · ${score.total - score.answered} left`}
        </p>
        {score.answered > 0 && (
          <button onClick={() => setAnswers({})} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm">
            Reset quiz
          </button>
        )}
      </div>
      <ol className="space-y-4">
        {items.map((q, n) => (
          <Question
            key={q.key}
            q={q}
            number={n + 1}
            answer={answers[q.key]}
            onAnswer={(i) => setAnswers((a) => ({ ...a, [q.key]: i }))}
          />
        ))}
      </ol>
    </div>
  );
}

/** One multiple-choice question. Also used for the themed quiz in Learn It Your Way. */
export function Question({ q, number, answer, onAnswer }: { q: QuizItem; number: number; answer: number | undefined; onAnswer: (i: number) => void }) {
  const answered = answer !== undefined;
  const correct = answer === q.correct_index;

  return (
    <li className="rounded-xl border border-neutral-200 bg-white p-4">
      <fieldset>
        <legend className="font-semibold leading-relaxed">
          <span className="mr-1 text-neutral-500">{number}.</span>
          {q.question}
        </legend>
        {q.topicTitle && <p className="text-xs text-neutral-500">{q.topicTitle}</p>}
        <div className="mt-3 space-y-2">
          {q.options.map((opt, i) => {
            const isRight = answered && i === q.correct_index;
            const isWrongPick = answered && i === answer && !correct;
            return (
              <label
                key={i}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                  isRight ? "border-emerald-400 bg-emerald-50" : isWrongPick ? "border-red-300 bg-red-50" : "border-neutral-200 hover:bg-neutral-50"
                } ${answered ? "cursor-default" : ""}`}
              >
                <input
                  type="radio"
                  name={`q-${q.key}`}
                  value={i}
                  checked={answer === i}
                  disabled={answered}
                  onChange={() => onAnswer(i)}
                  className="mt-1"
                />
                <span className="flex-1">
                  <span className="mr-1 font-mono text-sm text-neutral-500">{LETTERS[i]}</span> {opt}
                </span>
                {isRight && <span className="text-sm font-medium text-emerald-700">✓ Correct answer</span>}
                {isWrongPick && <span className="text-sm font-medium text-red-700">✕ Your answer</span>}
              </label>
            );
          })}
        </div>
      </fieldset>

      {answered && (
        <div role="status" className="mt-3 rounded-lg bg-neutral-50 p-3 text-sm leading-relaxed">
          <p className={`font-semibold ${correct ? "text-emerald-700" : "text-red-700"}`}>
            {correct ? "Correct!" : `Not quite. The answer is ${LETTERS[q.correct_index]}.`}
          </p>
          <p className="mt-1">{q.explanation}</p>
          <p className="mt-2">
            <Timestamp seg={q.line} label="Hear it in the lecture" />
          </p>
        </div>
      )}
    </li>
  );
}
