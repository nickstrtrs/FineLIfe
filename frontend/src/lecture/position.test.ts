import { describe, expect, it } from "vitest";
import { el } from "../i18n/el";
import { en } from "../i18n/en";
import { clock, formatPosition, formatRange, spokenPosition, toVtt, unitOf } from "./position";

describe("positions", () => {
  it("are times for recordings and pages for PDFs", () => {
    expect(unitOf({ kind: "video" })).toBe("time");
    expect(unitOf({ kind: "document" })).toBe("page");
  });
  it("format in the UI language", () => {
    expect(clock(3725)).toBe("1:02:05");
    expect(formatPosition(65, "time", el)).toBe("1:05");
    expect(formatPosition(2, "page", el)).toBe("σ. 3");
    expect(formatPosition(2, "page", en)).toBe("p. 3");
    expect(spokenPosition(65, "time", el)).toBe("1 λεπτό 5 δευτερόλεπτα");
    expect(spokenPosition(0, "page", en)).toBe("page 1");
    expect(formatRange(1, 3, "page", el)).toBe("σσ. 2–4");
    expect(formatRange(21, 50, "time", en)).toBe("0:21–0:50");
  });
  it("makes WebVTT captions", () => {
    expect(toVtt([{ start_s: 1.5, end_s: 1.6, text: "Hi --> there" }])).toBe("WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nHi → there\n");
  });
});
