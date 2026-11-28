import type { LectureOut } from "../api/types";
import type { Messages } from "../i18n/types";

/** "Video · 1:26", "Audio · 12:03" or "PDF · 24 pages", in the UI language. */
export function lectureSummary(t: Messages, lec: Pick<LectureOut, "kind" | "duration_s" | "pages">, formatDuration: (s: number) => string): string {
  if (lec.kind === "document") return `${t.lecture.kindPdf} · ${t.lecture.pages(lec.pages ?? 0)}`;
  return `${lec.kind === "video" ? t.lecture.kindVideo : t.lecture.kindAudio} · ${formatDuration(lec.duration_s)}`;
}
