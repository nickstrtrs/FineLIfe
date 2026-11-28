import { describe, expect, it } from "vitest";
import { explainLabel, rootFontSize, speedLabel } from "./liyw.ts";

describe("rootFontSize", () => {
  it("uses the chosen size, a bit larger in the dyslexia layout", () => {
    expect(rootFontSize({ font_size: 100, dyslexia: false })).toBe(100);
    expect(rootFontSize({ font_size: 100, dyslexia: true })).toBe(113);
    expect(rootFontSize({ font_size: 150, dyslexia: true })).toBe(169);
  });
});

describe("explainLabel", () => {
  it("names the interest", () => {
    expect(explainLabel(" trains ")).toBe("Explain with trains");
    expect(explainLabel("")).toBe("Explain it my way");
  });
});

describe("speedLabel", () => {
  it("drops trailing zeros", () => {
    expect(speedLabel(1)).toBe("1×");
    expect(speedLabel(1.25)).toBe("1.25×");
  });
});
