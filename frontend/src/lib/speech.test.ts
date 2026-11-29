import { afterEach, describe, expect, it, vi } from "vitest";
import { listenContinuously, textLang } from "./speech";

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

// A stand-in for the browser's SpeechRecognition: the test says what it hears.
class FakeRecognition {
  static all: FakeRecognition[] = [];
  static endsOnAbort = true;
  lang = "";
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onspeechend: (() => void) | null = null;
  aborted = false;
  constructor() {
    FakeRecognition.all.push(this);
  }
  start() {}
  stop() {
    this.abort();
  }
  abort() {
    this.aborted = true;
    if (FakeRecognition.endsOnAbort) setTimeout(() => this.onend?.(), 0);
  }
  hear(text: string, isFinal: boolean) {
    this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] });
  }
}

describe("listenContinuously", () => {
  const latest = () => FakeRecognition.all[FakeRecognition.all.length - 1];
  const setup = () => {
    FakeRecognition.all = [];
    FakeRecognition.endsOnAbort = true;
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const phrases: string[][] = [];
    const hearing: string[] = [];
    const stop = listenContinuously({ lang: "el-GR", onPhrase: (p) => phrases.push(p), onHearing: (h) => hearing.push(h), onError: () => {} });
    return { phrases, hearing, stop };
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("takes words that never become final as said, and starts over", () => {
    const { phrases, hearing, stop } = setup();
    const first = latest();
    first.hear("κάτω", false);
    vi.advanceTimersByTime(3600);
    expect(phrases).toEqual([["κάτω"]]);
    expect(hearing.at(-1)).toBe("");
    expect(first.aborted).toBe(true);
    vi.advanceTimersByTime(300);
    expect(FakeRecognition.all.length).toBe(2);
    stop();
  });

  it("doesn't repeat a phrase that did become final", () => {
    const { phrases, stop } = setup();
    latest().hear("κάτω", false);
    latest().hear("κάτω", true);
    vi.advanceTimersByTime(4000);
    expect(phrases).toEqual([["κάτω"]]);
    stop();
  });

  it("starts over when it hears speech but no words come", () => {
    const { phrases, stop } = setup();
    const first = latest();
    first.onspeechstart?.();
    vi.advanceTimersByTime(4000);
    expect(first.aborted).toBe(false); // still waiting for the words
    vi.advanceTimersByTime(1600);
    expect(first.aborted).toBe(true);
    vi.advanceTimersByTime(300);
    expect(FakeRecognition.all.length).toBe(2);
    expect(phrases).toEqual([]);
    stop();
  });

  it("starts a fresh session after a long silence, in case this one stopped hearing", () => {
    const { stop } = setup();
    const first = latest();
    vi.advanceTimersByTime(7000);
    expect(first.aborted).toBe(false);
    vi.advanceTimersByTime(1600);
    expect(first.aborted).toBe(true);
    stop();
  });

  it("starts over even when a stuck recognizer doesn't end", () => {
    const { stop } = setup();
    FakeRecognition.endsOnAbort = false;
    latest().hear("πάνω", false);
    vi.advanceTimersByTime(3600 + 1100);
    expect(FakeRecognition.all.length).toBe(2);
    stop();
  });

  it("stays stopped once stopped", () => {
    const { stop } = setup();
    stop();
    vi.advanceTimersByTime(20000);
    expect(FakeRecognition.all.length).toBe(1);
  });
});
