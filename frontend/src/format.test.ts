import { describe, expect, it } from "vitest";
import { elapsedSince } from "./format.ts";

describe("elapsedSince", () => {
  const start = "2026-11-28T13:20:08Z";
  it("formats the time since a UTC start", () => {
    expect(elapsedSince(start, Date.parse("2026-11-28T13:21:13Z"))).toBe("1:05");
  });
  it("is null when not started or unparseable", () => {
    expect(elapsedSince(null)).toBeNull();
    expect(elapsedSince("nonsense")).toBeNull();
  });
  it("never goes negative (clock skew)", () => {
    expect(elapsedSince(start, Date.parse("2026-11-28T13:20:00Z"))).toBe("0:00");
  });
});
