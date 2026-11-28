// Pure helpers for the Ask tab (tested in ask.test.ts).

import type { AnswerPart, Topic } from "../api.ts";

/** Every transcript line an answer cites, once each, in transcript order. */
export function citedLines(parts: readonly AnswerPart[]): number[] {
  return [...new Set(parts.flatMap((p) => p.lines))].sort((a, b) => a - b);
}

/** A few questions to start with: one about the whole lecture, then two about its first topics. */
export function starterQuestions(topics: readonly Topic[] | null): string[] {
  const general = ["What is this lecture mainly about?"];
  const byTopic = (topics ?? []).slice(0, 2).map((t) => `Explain “${t.title}” in simple words.`);
  return byTopic.length ? [...general, ...byTopic] : [...general, "What are the most important points?"];
}

/** Enter sends; Shift+Enter adds a new line; never while an input method is composing text. */
export function isSendKey(e: { key: string; shiftKey: boolean; isComposing?: boolean }): boolean {
  return e.key === "Enter" && !e.shiftKey && !e.isComposing;
}
