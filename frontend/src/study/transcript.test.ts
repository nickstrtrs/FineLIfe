import { describe, expect, it } from "vitest";
import { findActiveIndex, findMatches, highlightParts, type TimedLine } from "./transcript.ts";

const lines: TimedLine[] = [
  { start_s: 1.9, end_s: 6.9, text: "TCP splits data into packets." },
  { start_s: 8.7, end_s: 12.2, text: "The three-way handshake starts with a SYN." },
  { start_s: 14.2, end_s: 18.4, text: "If a packet is lost, TCP sends it again." },
];

describe("findActiveIndex", () => {
  it("is -1 before the first line", () => {
    expect(findActiveIndex(lines, 0)).toBe(-1);
    expect(findActiveIndex(lines, 1.89)).toBe(-1);
  });
  it("picks the line that has started", () => {
    expect(findActiveIndex(lines, 1.9)).toBe(0);
    expect(findActiveIndex(lines, 10)).toBe(1);
    expect(findActiveIndex(lines, 14.2)).toBe(2);
    expect(findActiveIndex(lines, 999)).toBe(2);
  });
  it("keeps the previous line through a pause between lines", () => {
    expect(findActiveIndex(lines, 7.5)).toBe(0);
  });
  it("handles an empty transcript", () => {
    expect(findActiveIndex([], 5)).toBe(-1);
  });
  it("works on a long transcript", () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({ start_s: i * 3, end_s: i * 3 + 2.5, text: "x" }));
    expect(findActiveIndex(many, 3000.1)).toBe(1000);
  });
});

describe("findMatches", () => {
  it("is case-insensitive", () => {
    expect(findMatches(lines, "tcp")).toEqual([0, 2]);
    expect(findMatches(lines, "PACKET")).toEqual([0, 2]);
  });
  it("ignores surrounding spaces and empty queries", () => {
    expect(findMatches(lines, "  syn ")).toEqual([1]);
    expect(findMatches(lines, "   ")).toEqual([]);
  });
  it("returns [] when nothing matches", () => {
    expect(findMatches(lines, "dns")).toEqual([]);
  });
});

describe("highlightParts", () => {
  it("marks every occurrence, preserving original case", () => {
    expect(highlightParts("TCP and tcp", "tcp")).toEqual([
      { text: "TCP", match: true },
      { text: " and ", match: false },
      { text: "tcp", match: true },
    ]);
  });
  it("returns the whole text unmarked for no query or no match", () => {
    expect(highlightParts("hello", "")).toEqual([{ text: "hello", match: false }]);
    expect(highlightParts("hello", "zzz")).toEqual([{ text: "hello", match: false }]);
  });
  it("handles matches at the start and end", () => {
    expect(highlightParts("ack syn ack", "ack").map((p) => p.match)).toEqual([true, false, true]);
  });
});
