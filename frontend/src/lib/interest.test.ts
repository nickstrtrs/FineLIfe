import { describe, expect, it } from "vitest";
import { el } from "../i18n/el";
import { en } from "../i18n/en";
import { interestIn } from "./interest";

describe("interest in the UI language", () => {
  it("shows a popular tile with the current language's label, whichever language it was saved in", () => {
    expect(interestIn(el.profile.interests.music, undefined, "en")).toBe(en.profile.interests.music);
    expect(interestIn(en.profile.interests.space, undefined, "el")).toBe(el.profile.interests.space);
  });
  it("uses the remembered name of the student's own word, or asks for one (null)", () => {
    expect(interestIn("Μπάσκετ", { el: "Μπάσκετ", en: "Basketball" }, "en")).toBe("Basketball");
    expect(interestIn("Μπάσκετ", { el: "Μπάσκετ" }, "en")).toBeNull();
    expect(interestIn("Μπάσκετ", undefined, "el")).toBe("Μπάσκετ");
    expect(interestIn("", undefined, "el")).toBe("");
  });
});
