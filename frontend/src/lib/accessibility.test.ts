import { describe, expect, it } from "vitest";
import { changedKeys, defaultSettings, fromSuggestion, htmlAttributes, sanitize } from "./accessibility";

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
    expect(sanitize({ theme: "neon" }).theme).toBe("system");
  });
});

describe("htmlAttributes", () => {
  it("resolves the automatic theme from the system", () => {
    expect(htmlAttributes(defaultSettings(), true).data.theme).toBe("dark");
    expect(htmlAttributes(defaultSettings(), false).data.theme).toBe("light");
  });
  it("maps settings to data attributes and CSS variables", () => {
    const { data, vars } = htmlAttributes({ ...defaultSettings(), textScale: 1.6, letterSpacing: 0.12, largeTargets: true }, false);
    expect(data["large-targets"]).toBe("true");
    expect(data.layout).toBe("compact");
    expect(vars["--font-scale"]).toBe("1.6");
    expect(vars["--tracking-body"]).toBe("0.12em");
  });
});

describe("AI suggestions", () => {
  const suggestion = {
    text_scale: 1.5, font: "dyslexia" as const, line_height: 1.9, letter_spacing: 0.08, word_spacing: 0.12, paragraph_spacing: 1.75,
    theme: "system" as const, strong_focus: false, calm: false, focus_mode: false, large_targets: false, no_drag: false,
    read_aloud: true, tts_rate: 1, literal: true,
  };
  it("become settings, and the differences are listed", () => {
    const before = { ...defaultSettings(), calm: false };
    const after = fromSuggestion(suggestion);
    expect(after.font).toBe("dyslexia");
    expect(changedKeys(before, after)).toEqual(["textScale", "font", "lineHeight", "letterSpacing", "wordSpacing", "paragraphSpacing", "readAloud"]);
  });
});
