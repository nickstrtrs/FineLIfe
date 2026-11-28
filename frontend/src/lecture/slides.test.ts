import { describe, expect, it } from "vitest";
import type { SlideOut as Slide } from "../api/types";
import { en } from "../i18n/en";
import { slideAlt, slideAtTime, slidesInTopic } from "./slides";

const slide = (idx: number, start_s: number, end_s: number, line: number, title = "", text = ""): Slide => ({
  idx, start_s, end_s, line, title, text, image_url: `/img/${idx}`,
});
const slides = [slide(0, 0, 30, 0), slide(1, 30, 60, 5), slide(2, 90, 120, 12)];

describe("slidesInTopic", () => {
  it("uses the line each slide is shown next to", () => {
    expect(slidesInTopic(slides, { start_seg: 0, end_seg: 9 }).map((s) => s.idx)).toEqual([0, 1]);
    expect(slidesInTopic(slides, { start_seg: 10, end_seg: 20 }).map((s) => s.idx)).toEqual([2]);
  });
});

describe("slideAtTime", () => {
  it("finds the slide on screen, and none in a gap without slides", () => {
    expect(slideAtTime(slides, 10)).toBe(0);
    expect(slideAtTime(slides, 45)).toBe(1);
    expect(slideAtTime(slides, 75)).toBe(-1);
    expect(slideAtTime(slides, 100)).toBe(2);
  });
});

describe("slideAlt", () => {
  it("is the title plus the first line of text", () => {
    expect(slideAlt(slide(0, 0, 1, 0, "TCP", "TCP\nReliable delivery"), en)).toBe("TCP");
    expect(slideAlt(slide(0, 0, 1, 0, "TCP", "  \nReliable delivery"), en)).toBe("TCP: Reliable delivery");
    expect(slideAlt(slide(3, 0, 1, 0), en)).toBe("Slide 4");
  });
});
