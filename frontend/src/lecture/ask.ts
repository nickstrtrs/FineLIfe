// Pure helpers for the Ask tab (tested in ask.test.ts).

import type { AnswerPart, TopicOut as Topic } from "../api/types";
import type { Messages } from "../i18n/types";

/** Every transcript line an answer cites, once each, in transcript order. */
export function citedLines(parts: readonly AnswerPart[]): number[] {
  return [...new Set(parts.flatMap((p) => p.lines))].sort((a, b) => a - b);
}

/** A few questions to start with: one about the whole lecture, then two about its first topics. */
export function starterQuestions(topics: readonly Topic[] | null, t: Messages): string[] {
  const general = [t.ask.starterGeneral];
  const byTopic = (topics ?? []).slice(0, 2).map((topic) => t.ask.starterTopic(topic.title));
  return byTopic.length ? [...general, ...byTopic] : [...general, t.ask.starterPoints];
}

/** Enter sends; Shift+Enter adds a new line; never while an input method is composing text. */
export function isSendKey(e: { key: string; shiftKey: boolean; isComposing?: boolean }): boolean {
  return e.key === "Enter" && !e.shiftKey && !e.isComposing;
}
