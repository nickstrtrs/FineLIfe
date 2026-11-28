import { describe, expect, it } from "vitest";
import type { LectureOut } from "../api/types";
import { filterLectures, sortLectures } from "./Lectures";

const lec = (title: string, created_at: string) => ({ id: title, title, created_at }) as LectureOut;
const list = [lec("Βιολογία", "2026-11-02T10:00:00Z"), lec("Algorithms", "2026-11-05T10:00:00Z"), lec("δίκτυα υπολογιστών", "2026-11-01T10:00:00Z")];

describe("lectures page", () => {
  it("sorts newest, oldest and by title", () => {
    expect(sortLectures(list, "newest", "el").map((l) => l.title)[0]).toBe("Algorithms");
    expect(sortLectures(list, "oldest", "el").map((l) => l.title)[0]).toBe("δίκτυα υπολογιστών");
    expect(sortLectures(list, "title", "en").map((l) => l.title)).toEqual(["Algorithms", "Βιολογία", "δίκτυα υπολογιστών"]);
  });
  it("filters by title, ignoring case (Greek too)", () => {
    expect(filterLectures(list, "ΔΊΚΤΥΑ", "el").map((l) => l.title)).toEqual(["δίκτυα υπολογιστών"]);
    expect(filterLectures(list, "  ", "el")).toHaveLength(3);
  });
});

import { el } from "../i18n/el";
import { en } from "../i18n/en";
import { lectureSummary } from "./lectureSummary";

describe("lectureSummary", () => {
  const dur = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  it("says the kind and length, or the pages for a PDF, in the UI language", () => {
    expect(lectureSummary(el, { kind: "video", duration_s: 86, pages: null }, dur)).toBe("Βίντεο · 1:26");
    expect(lectureSummary(en, { kind: "document", duration_s: 0, pages: 24 }, dur)).toBe("PDF · 24 pages");
    expect(lectureSummary(el, { kind: "document", duration_s: 0, pages: 1 }, dur)).toBe("PDF · 1 σελίδα");
  });
});
