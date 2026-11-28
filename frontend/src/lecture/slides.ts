// Pure helpers for slides (tested in slides.test.ts).

import type { SlideOut as Slide, TopicOut as Topic } from "../api/types";
import type { Messages } from "../i18n/types";

/** Slides that belong to a topic: those shown next to one of its transcript lines. */
export function slidesInTopic(slides: readonly Slide[], topic: Pick<Topic, "start_seg" | "end_seg">): Slide[] {
  return slides.filter((s) => s.line >= topic.start_seg && s.line <= topic.end_seg);
}

/** The slide on screen at time `t` (the last one to appear before it, while still shown), or -1. */
export function slideAtTime(slides: readonly Slide[], t: number): number {
  let found = -1;
  for (const s of slides) {
    if (s.start_s <= t) found = t <= s.end_s + 1 ? s.idx : -1;
    else break;
  }
  return found;
}

/** A short accessible description of a slide image. */
export function slideAlt(s: Slide, t: Messages): string {
  const first = s.text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  const title = s.title.trim() || t.slides.slideN(s.idx + 1);
  return first && first !== title ? `${title}: ${first}` : title;
}
