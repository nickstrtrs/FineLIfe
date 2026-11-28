import { describe, expect, it } from "vitest";
import type { TopicNotes, TopicOut as Topic } from "../api/types";
import { deckCards, deckReducer, glossaryEntries, newDeck, quizItems, quizScore, selectTopics, topicAtTime } from "./notes";

const notes = (over: Partial<TopicNotes> = {}): TopicNotes => ({ summary: "", key_points: [], glossary: [], flashcards: [], quiz: [], ...over });
const topic = (idx: number, start_s: number, n: TopicNotes | null = notes()): Topic => ({
  id: idx + 100, idx, title: `T${idx}`, one_line: "", start_seg: idx * 10, end_seg: idx * 10 + 9, start_s, end_s: start_s + 60, notes: n,
});

describe("topics", () => {
  const topics = [topic(0, 0), topic(1, 60), topic(2, 120)];
  it("finds the topic playing now", () => {
    expect(topicAtTime(topics, 0)).toBe(0);
    expect(topicAtTime(topics, 61)).toBe(1);
    expect(topicAtTime(topics, 500)).toBe(2);
    expect(topicAtTime([topic(0, 5)], 1)).toBe(-1);
  });
  it("selects one topic or all", () => {
    expect(selectTopics(topics, null).map((t) => t.idx)).toEqual([0, 1, 2]);
    expect(selectTopics(topics, 1).map((t) => t.idx)).toEqual([1]);
  });
});

describe("glossary", () => {
  const topics = [
    topic(0, 0, notes({ glossary: [{ term: "router", definition: "Forwards packets.", line: 3 }] })),
    topic(1, 60, notes({ glossary: [{ term: "ACK", definition: "Acknowledgement.", line: 12 }, { term: "Bandwidth", definition: "Data rate.", line: 14 }] })),
    topic(2, 120, null), // notes not written yet
  ];
  it("lists terms alphabetically, ignoring case, with their topic", () => {
    const g = glossaryEntries(topics);
    expect(g.map((e) => e.term)).toEqual(["ACK", "Bandwidth", "router"]);
    expect(g[2].topicTitle).toBe("T0");
  });
  it("filters on term (anywhere) or definition (word start)", () => {
    expect(glossaryEntries(topics, "pack").map((e) => e.term)).toEqual(["router"]); // "packets" in a definition
    expect(glossaryEntries(topics, " ack ").map((e) => e.term)).toEqual(["ACK"]); // not "p-ack-ets"
    expect(glossaryEntries(topics, "rout").map((e) => e.term)).toEqual(["router"]);
    expect(glossaryEntries(topics, "data rate").map((e) => e.term)).toEqual(["Bandwidth"]);
    expect(glossaryEntries(topics, "(").map((e) => e.term)).toEqual([]); // regex characters are safe
    expect(glossaryEntries(topics, "zzz")).toEqual([]);
  });
});

describe("quiz", () => {
  const q = (correct: number) => ({ question: "?", options: ["a", "b", "c", "d"], correct_index: correct, explanation: "", line: 1 });
  const items = quizItems([topic(0, 0, notes({ quiz: [q(0), q(1)] })), topic(1, 60, notes({ quiz: [q(2)] }))]);
  it("gives every question a stable key", () => {
    expect(items.map((i) => i.key)).toEqual(["0-0", "0-1", "1-0"]);
  });
  it("scores answered questions", () => {
    expect(quizScore(items, {})).toEqual({ answered: 0, correct: 0, total: 3 });
    expect(quizScore(items, { "0-0": 0, "0-1": 3 })).toEqual({ answered: 2, correct: 1, total: 3 });
  });
});

describe("flashcard deck", () => {
  const cards = deckCards([topic(0, 0, notes({ flashcards: [{ front: "a", back: "A", line: 1 }, { front: "b", back: "B", line: 2 }] }))]);
  const keys = cards.map((c) => c.key);

  it("flip toggles; answering resets the flip", () => {
    let s = deckReducer(newDeck(keys), { type: "flip" });
    expect(s.flipped).toBe(true);
    s = deckReducer(s, { type: "got-it" });
    expect(s.flipped).toBe(false);
  });
  it("'again' moves the card to the back; 'got it' removes it", () => {
    let s = newDeck(keys);
    s = deckReducer(s, { type: "again" }); // a -> back
    expect(s.queue).toEqual(["0-1", "0-0"]);
    s = deckReducer(s, { type: "got-it" }); // b known
    s = deckReducer(s, { type: "again" }); // a again (counted once)
    s = deckReducer(s, { type: "got-it" }); // a known
    expect(s).toEqual({ queue: [], known: ["0-1", "0-0"], again: ["0-0"], flipped: false });
  });
  it("ignores actions on an empty deck and restarts", () => {
    const empty = newDeck([]);
    expect(deckReducer(empty, { type: "got-it" })).toBe(empty);
    expect(deckReducer(empty, { type: "restart", keys }).queue).toEqual(keys);
  });
});
