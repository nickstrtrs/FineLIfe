import { describe, expect, it } from "vitest";
import { el } from "../i18n/el";
import { en } from "../i18n/en";
import { matchScore, normalize, parseCommand, parseNumber, phraseConflicts, quoted } from "./voiceCommands";

describe("normalize", () => {
  it("drops accents, case, punctuation and final sigma", () => {
    expect(normalize("Πήγαινε ΣΤΙΣ Ρυθμίσεις!")).toBe("πηγαινε στισ ρυθμισεισ");
    expect(normalize("  Κουίζ. ")).toBe("κουιζ");
  });
});

describe("parseCommand", () => {
  it("goes to pages, with or without 'go to' words", () => {
    expect(parseCommand("Ρυθμίσεις")).toEqual({ kind: "go", to: "accessibility" });
    expect(parseCommand("πήγαινέ με στις ρυθμίσεις")).toEqual({ kind: "go", to: "accessibility" });
    expect(parseCommand("Οι διαλέξεις μου")).toEqual({ kind: "go", to: "lectures" });
    expect(parseCommand("Go to my lectures")).toEqual({ kind: "go", to: "lectures" });
    expect(parseCommand("πίσω")).toEqual({ kind: "back" });
    expect(parseCommand("go back")).toEqual({ kind: "back" });
  });

  it("switches lecture tabs", () => {
    expect(parseCommand("Κουίζ.")).toEqual({ kind: "tab", tab: "quiz" });
    expect(parseCommand("δείξε μου τις σημειώσεις")).toEqual({ kind: "tab", tab: "notes" });
    expect(parseCommand("open flashcards")).toEqual({ kind: "tab", tab: "flashcards" });
  });

  it("skips in the recording by an amount, 10 seconds by default", () => {
    expect(parseCommand("μπροστά")).toEqual({ kind: "skip", seconds: 10 });
    expect(parseCommand("πίσω 10")).toEqual({ kind: "skip", seconds: -10 });
    expect(parseCommand("γύρνα 30 δευτερόλεπτα πίσω")).toEqual({ kind: "skip", seconds: -30 });
    expect(parseCommand("ένα λεπτό μπροστά")).toEqual({ kind: "skip", seconds: 60 });
    expect(parseCommand("rewind")).toEqual({ kind: "skip", seconds: -10 });
    expect(parseCommand("skip back 20 seconds")).toEqual({ kind: "skip", seconds: -20 });
    expect(parseCommand("forward twenty")).toEqual({ kind: "skip", seconds: 20 });
  });

  it("turns PDF pages", () => {
    expect(parseCommand("σελίδα 3")).toEqual({ kind: "page", n: 3 });
    expect(parseCommand("page twelve")).toEqual({ kind: "page", n: 12 });
    expect(parseCommand("επόμενη σελίδα")).toEqual({ kind: "pageStep", delta: 1 });
    expect(parseCommand("επόμενο")).toEqual({ kind: "step", delta: 1 });
  });

  it("picks numbered buttons, in digits or words", () => {
    expect(parseCommand("δείξε αριθμούς")).toEqual({ kind: "numbers", show: true });
    expect(parseCommand("5")).toEqual({ kind: "pick", n: 5 });
    expect(parseCommand("πέντε")).toEqual({ kind: "pick", n: 5 });
    expect(parseCommand("πάτα 12")).toEqual({ kind: "pick", n: 12 });
    expect(parseCommand("είκοσι πέντε")).toEqual({ kind: "pick", n: 25 });
    expect(parseCommand("click twenty one")).toEqual({ kind: "pick", n: 21 });
  });

  it("presses buttons by name", () => {
    expect(parseCommand("πάτα Αποθήκευση")).toEqual({ kind: "click", label: "αποθηκευση" });
    expect(parseCommand("πάτα το κουμπί νέα διάλεξη")).toEqual({ kind: "click", label: "νεα διαλεξη" });
    expect(parseCommand("click the save button")).toEqual({ kind: "click", label: "save" });
  });

  it("leaves ordinary sentences alone", () => {
    expect(parseCommand("Η φωτοσύνθεση γίνεται στα φύλλα")).toEqual({ kind: "say", text: "φωτοσυνθεση γινεται φυλλα" });
    expect(parseCommand("  ")).toBeNull();
  });

  it("has no phrase that means two things", () => {
    expect(phraseConflicts()).toEqual([]);
  });

  it("understands every example the help shows, in both languages", () => {
    for (const messages of [el, en]) {
      const lines = Object.entries(messages.voice)
        .filter(([k]) => k.startsWith("help") && k.endsWith("Say"))
        .map(([, v]) => v as string);
      expect(lines.length).toBeGreaterThan(5);
      for (const phrase of lines.flatMap(quoted)) {
        expect(parseCommand(phrase)?.kind, phrase).not.toBe("say");
      }
    }
  });
});

describe("parseNumber", () => {
  it("reads digits and Greek or English number words", () => {
    expect(parseNumber("7")).toBe(7);
    expect(parseNumber("δεκαεφτα")).toBe(17);
    expect(parseNumber("τριαντα δυο")).toBe(32);
    expect(parseNumber("forty two")).toBe(42);
    expect(parseNumber("κουιζ")).toBeNull();
  });
});

describe("matchScore", () => {
  it("ranks the same name over words inside it over other word forms", () => {
    expect(matchScore("Αποθήκευση", "αποθηκευση")).toBe(3);
    expect(matchScore("Ρώτα το FineLife", "ρωτα finelife")).toBe(3);
    expect(matchScore("+ Νέα διάλεξη", "διαλεξη")).toBe(2);
    expect(matchScore("Επόμενη ερώτηση", "επομενο")).toBe(1);
    expect(matchScore("Next question", "next")).toBe(2);
    expect(matchScore("Ρυθμίσεις", "κουιζ")).toBe(0);
  });
});
