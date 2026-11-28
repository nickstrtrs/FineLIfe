import { describe, expect, it } from "vitest";
import { mascotFor } from "./mascotVariant";

describe("mascotFor", () => {
  it("matches Greek and English interests", () => {
    expect(mascotFor(["Δεινόσαυροι"])).toBe("dinosaur");
    expect(mascotFor(["Formula 1"])).toBe("sports");
    expect(mascotFor(["Διάστημα"])).toBe("space");
    expect(mascotFor(["cooking"])).toBe("cooking");
    expect(mascotFor(["Gaming"])).toBe("gaming");
  });
  it("uses the first interest that matches", () => {
    expect(mascotFor(["origami", "Μουσική", "Ζώα"])).toBe("music");
  });
  it("falls back to the plain sprout", () => {
    expect(mascotFor([])).toBe("sprout");
    expect(mascotFor(["origami"])).toBe("sprout");
  });
});
