import { describe, expect, it } from "vitest";
import type { TopicOut as Topic } from "../api/types";
import { en } from "../i18n/en";
import { citedLines, isSendKey, starterQuestions } from "./ask";

const topic = (idx: number, title: string): Topic => ({ id: idx + 100, idx, title, one_line: "", start_seg: 0, end_seg: 0, start_s: 0, end_s: 0, notes: null });

describe("citedLines", () => {
  it("merges, de-duplicates and sorts the lines of all parts", () => {
    expect(citedLines([{ text: "a", lines: [12, 3] }, { text: "b", lines: [] }, { text: "c", lines: [3, 40, 12] }])).toEqual([3, 12, 40]);
  });
  it("is empty for an uncited answer", () => {
    expect(citedLines([{ text: "Not covered.", lines: [] }])).toEqual([]);
  });
});

describe("starterQuestions", () => {
  it("asks about the first two topics", () => {
    expect(starterQuestions([topic(0, "IP routing"), topic(1, "TCP handshake"), topic(2, "UDP")], en)).toEqual([
      "What is this lecture mainly about?",
      "Explain “IP routing” in simple words.",
      "Explain “TCP handshake” in simple words.",
    ]);
  });
  it("still offers two questions before there are topics", () => {
    expect(starterQuestions(null, en)).toHaveLength(2);
    expect(starterQuestions([], en)).toHaveLength(2);
  });
});

describe("isSendKey", () => {
  it("sends on Enter only", () => {
    expect(isSendKey({ key: "Enter", shiftKey: false })).toBe(true);
    expect(isSendKey({ key: "Enter", shiftKey: true })).toBe(false);
    expect(isSendKey({ key: "Enter", shiftKey: false, isComposing: true })).toBe(false);
    expect(isSendKey({ key: "a", shiftKey: false })).toBe(false);
  });
});
