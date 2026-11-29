import { describe, expect, it } from "vitest";
import { textLang } from "./speech";

describe("textLang", () => {
  it("reads Greek text in Greek, even when the app is in English", () => {
    expect(textLang("Η φωτοσύνθεση γίνεται στα φύλλα.", "en-US")).toBe("el-GR");
  });
  it("reads English text in English, even when the app is in Greek", () => {
    expect(textLang("Photosynthesis happens in the leaves.", "el-GR")).toBe("en-US");
  });
  it("goes by the majority in mixed text", () => {
    expect(textLang("Το DNA βρίσκεται στον πυρήνα του κυττάρου.", "en-US")).toBe("el-GR");
  });
  it("falls back to the app language when there are no letters", () => {
    expect(textLang("1 + 2 = 3", "el-GR")).toBe("el-GR");
  });
});
