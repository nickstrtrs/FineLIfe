import { describe, expect, it } from "vitest";
import { changedKeys, defaultSettings, DYSLEXIA_SPACING, fromSuggestion, htmlAttributes, sanitize, withFont } from "./accessibility";

describe("sanitize", () => {
  it("keeps valid values and clamps the rest", () => {
    const s = sanitize({ textScale: 5, lineHeight: 1, theme: "contrast", calm: true, font: "dyslexia", letterSpacing: "x" });
    expect(s.textScale).toBe(2);
    expect(s.lineHeight).toBe(1.5);
    expect(s.theme).toBe("contrast");
    expect(s.calm).toBe(true);
    expect(s.font).toBe("dyslexia");
    expect(s.letterSpacing).toBe(0);
  });
  it("falls back to defaults for junk", () => {
    expect(sanitize(null)).toEqual(defaultSettings());
    expect(sanitize({ theme: "neon" }).theme).toBe("light");
  });
});

describe("htmlAttributes", () => {
  it("defaults to the light theme, and an old \"system\" setting becomes light", () => {
    expect(htmlAttributes(defaultSettings()).data.theme).toBe("light");
    expect(sanitize({ theme: "system" }).theme).toBe("light");
  });
  it("maps settings to data attributes and CSS variables", () => {
    const { data, vars } = htmlAttributes({ ...defaultSettings(), textScale: 1.6, letterSpacing: 0.12, largeTargets: true });
    expect(data["large-targets"]).toBe("true");
    expect(data.layout).toBe("compact");
    expect(vars["--font-scale"]).toBe("1.6");
    expect(vars["--tracking-body"]).toBe("0.12em");
  });
});

describe("AI suggestions", () => {
  const suggestion = {
    text_scale: 1.5, font: "dyslexia" as const, line_height: 1.9, letter_spacing: 0.08, word_spacing: 0.12, paragraph_spacing: 1.75,
    theme: "light" as const, strong_focus: false, calm: false, focus_mode: false, large_targets: false, no_drag: false,
    read_aloud: true, tts_rate: 1, literal: true,
  };
  it("become settings, and the differences are listed", () => {
    const before = { ...defaultSettings(), calm: false };
    const after = fromSuggestion(suggestion);
    expect(after.font).toBe("dyslexia");
    expect(changedKeys(before, after)).toEqual(["textScale", "font", "lineHeight", "letterSpacing", "wordSpacing", "paragraphSpacing", "readAloud"]);
  });
});

describe("dyslexia font", () => {
  it("brings its spacing, keeps anything wider, and gives the defaults back when turned off", () => {
    const on = withFont({ ...defaultSettings(), wordSpacing: 0.3 }, "dyslexia");
    expect(on).toMatchObject({ font: "dyslexia", lineHeight: DYSLEXIA_SPACING.lineHeight, letterSpacing: DYSLEXIA_SPACING.letterSpacing, wordSpacing: 0.3 });
    const off = withFont(on, "default");
    expect(off).toMatchObject({ font: "default", lineHeight: defaultSettings().lineHeight, letterSpacing: 0, wordSpacing: 0.3 });
  });
});
