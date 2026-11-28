// A "position" in a lecture: seconds in a recording, or a 0-based page in a PDF.
// Everything that links back to the lecture formats positions through here.

import type { LectureOut } from "../api/types";
import type { Messages } from "../i18n/types";

export type PositionUnit = "time" | "page";

export const unitOf = (lecture: Pick<LectureOut, "kind">): PositionUnit => (lecture.kind === "document" ? "page" : "time");

/** 65 -> "1:05", 3725 -> "1:02:05". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "1:05" for a recording; "σ. 3" / "p. 3" for page index 2 of a PDF. */
export function formatPosition(position: number, unit: PositionUnit, t: Messages): string {
  return unit === "page" ? t.pos.pageShort(Math.floor(position) + 1) : clock(position);
}

/** For screen readers: "1 λεπτό 5 δευτερόλεπτα", "σελίδα 3". */
export function spokenPosition(position: number, unit: PositionUnit, t: Messages): string {
  if (unit === "page") return t.pos.page(Math.floor(position) + 1);
  const s = Math.floor(position);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return [h && t.pos.hours(h), m && t.pos.minutes(m), t.pos.seconds(s % 60)].filter(Boolean).join(" ");
}

/** "0:21–0:50", or a page / page range for a PDF. */
export function formatRange(start: number, end: number, unit: PositionUnit, t: Messages): string {
  if (unit === "page") {
    const a = Math.floor(start) + 1;
    const b = Math.floor(end) + 1;
    return a === b ? t.pos.pageShort(a) : t.pos.pagesShort(a, b);
  }
  return `${clock(start)}–${clock(end)}`;
}

/** The words that differ between a recording and a PDF. */
export function positionWords(unit: PositionUnit, t: Messages) {
  return unit === "page"
    ? { goTo: t.pos.goToPage, open: t.pos.read, findIt: t.pos.seeIt, findItInLecture: t.pos.seeItInPdf, links: t.pos.linksPage, transcript: t.tabs.text }
    : { goTo: t.pos.playFrom, open: t.pos.watch, findIt: t.pos.hearIt, findItInLecture: t.pos.hearItInLecture, links: t.pos.linksTime, transcript: t.tabs.transcript };
}

/** WebVTT captions from transcript lines (shown by the browser's video player). */
export function toVtt(lines: readonly { start_s: number; end_s: number; text: string }[]): string {
  const ts = (s: number) => {
    const ms = Math.round(Math.max(0, s) * 1000);
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    const sec = Math.floor((ms % 60_000) / 1000);
    const r = ms % 1000;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(r).padStart(3, "0")}`;
  };
  const cues = lines.map((l, i) => `${i + 1}\n${ts(l.start_s)} --> ${ts(Math.max(l.end_s, l.start_s + 0.5))}\n${l.text.replace(/-->/g, "→")}`);
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}
