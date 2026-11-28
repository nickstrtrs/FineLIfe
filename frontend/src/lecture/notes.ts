// Pure helpers for the notes, glossary, flashcards and quiz views (tested in notes.test.ts).

import type { Flashcard, GlossaryTerm, QuizQuestion, TopicOut as Topic } from "../api/types";

/** The topic being played at `t` (last topic that has started), or -1. */
export function topicAtTime(topics: readonly Topic[], t: number): number {
  let found = -1;
  for (const topic of topics) {
    if (topic.start_s <= t) found = topic.idx;
    else break;
  }
  return found;
}

/** Topics to show for a selection: one topic, or all when `selected` is null. */
export function selectTopics(topics: readonly Topic[], selected: number | null): Topic[] {
  return selected === null ? [...topics] : topics.filter((t) => t.idx === selected);
}

// ---------- glossary ----------

export interface GlossaryEntry extends GlossaryTerm {
  topicIdx: number;
  topicTitle: string;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * All terms in the lecture, alphabetical. The filter matches anywhere in a term,
 * but only at the start of a word in a definition ("ack" finds "ACK", not "packets").
 */
export function glossaryEntries(topics: readonly Topic[], filter = ""): GlossaryEntry[] {
  const q = filter.trim().toLocaleLowerCase();
  const wordStart = q ? new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(q)}`, "iu") : null;
  const all = topics.flatMap((t) => (t.notes?.glossary ?? []).map((g) => ({ ...g, topicIdx: t.idx, topicTitle: t.title })));
  return all
    .filter((g) => !wordStart || g.term.toLocaleLowerCase().includes(q) || wordStart.test(g.definition))
    .sort((a, b) => a.term.localeCompare(b.term, undefined, { sensitivity: "base" }));
}

// ---------- quiz ----------

export interface QuizItem extends QuizQuestion {
  key: string; // stable id: "<topic>-<n>"
  topicTitle: string;
}

export function quizItems(topics: readonly Topic[]): QuizItem[] {
  return topics.flatMap((t) => (t.notes?.quiz ?? []).map((q, i) => ({ ...q, key: `${t.idx}-${i}`, topicTitle: t.title })));
}

export function quizScore(items: readonly QuizItem[], answers: Readonly<Record<string, number>>) {
  const answered = items.filter((q) => q.key in answers);
  return { answered: answered.length, correct: answered.filter((q) => answers[q.key] === q.correct_index).length, total: items.length };
}

// ---------- flashcards ----------

export interface Card extends Flashcard {
  key: string;
  topicTitle: string;
}

export function deckCards(topics: readonly Topic[]): Card[] {
  return topics.flatMap((t) => (t.notes?.flashcards ?? []).map((c, i) => ({ ...c, key: `${t.idx}-${i}`, topicTitle: t.title })));
}

/**
 * A study session: cards still to see (in order), and the ones you got.
 * "Again" sends the card to the back of the queue, so it comes back this session.
 */
export interface DeckState {
  queue: string[];
  known: string[];
  again: string[]; // every card marked "again" at least once (for the end summary)
  flipped: boolean;
}

export type DeckAction = { type: "flip" } | { type: "got-it" } | { type: "again" } | { type: "restart"; keys: string[] };

export function newDeck(keys: readonly string[]): DeckState {
  return { queue: [...keys], known: [], again: [], flipped: false };
}

export function deckReducer(state: DeckState, action: DeckAction): DeckState {
  const [current, ...rest] = state.queue;
  switch (action.type) {
    case "flip":
      return current === undefined ? state : { ...state, flipped: !state.flipped };
    case "got-it":
      if (current === undefined) return state;
      return { ...state, queue: rest, known: [...state.known, current], flipped: false };
    case "again":
      if (current === undefined) return state;
      return {
        ...state,
        queue: [...rest, current],
        again: state.again.includes(current) ? state.again : [...state.again, current],
        flipped: false,
      };
    case "restart":
      return newDeck(action.keys);
  }
}
