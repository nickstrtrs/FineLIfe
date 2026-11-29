import { describe, expect, it } from "vitest";
import { el } from "../i18n/el";
import { en } from "../i18n/en";
import { matchScore, normalize, parseCommand, parseCommands, parseEarly, parseNumber, phraseConflicts, quoted } from "./voiceCommands";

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

  it("scrolls, however it is said", () => {
    const down = { kind: "scroll", to: "down" };
    const up = { kind: "scroll", to: "up" };
    for (const s of ["Κάτω.", "πιο κάτω", "κύλισε προς τα κάτω", "λίγο κάτω", "scroll down", "go down", "move down", "scroll"]) expect(parseCommand(s), s).toEqual(down);
    for (const s of ["Πάνω", "προς τα πάνω", "κύλισε πάνω", "scroll up", "Up", "move up"]) expect(parseCommand(s), s).toEqual(up);
  });

  it("picks small numbers in any form", () => {
    for (const [s, n] of [["1", 1], ["Ένα", 1], ["μία", 1], ["Δύο", 2], ["τρία", 3], ["Έξι", 6], ["έξη", 6], ["εννιά", 9], ["Three.", 3]] as const)
      expect(parseCommand(s), s).toEqual({ kind: "pick", n });
    expect(parseCommand("πάτα τον αριθμό 3")).toEqual({ kind: "pick", n: 3 });
    expect(parseCommand("το κουμπί 4")).toEqual({ kind: "pick", n: 4 });
    expect(parseCommand("No. 7")).toEqual({ kind: "pick", n: 7 });
    expect(parseCommand("το τρίτο")).toEqual({ kind: "pick", n: 3 });
    expect(parseCommand("the second one")).toEqual({ kind: "pick", n: 2 });
    expect(parseCommand("show number")).toEqual({ kind: "numbers", show: true });
  });

  it("hears sound-alike words as numbers only while numbers are shown", () => {
    expect(parseCommand("to", { numbers: true })).toEqual({ kind: "pick", n: 2 });
    expect(parseCommand("number for", { numbers: true })).toEqual({ kind: "pick", n: 4 });
    expect(parseCommand("to")).toBeNull();
    expect(parseCommand("for")).toEqual({ kind: "say", text: "for" });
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

describe("parseCommands", () => {
  it("splits commands the recognizer joined together", () => {
    const down = { kind: "scroll", to: "down" };
    expect(parseCommands("κάτω κάτω")).toEqual([down, down]);
    expect(parseCommands("up up")).toEqual([
      { kind: "scroll", to: "up" },
      { kind: "scroll", to: "up" },
    ]);
    expect(parseCommands("σημειώσεις κάτω")).toEqual([{ kind: "tab", tab: "notes" }, down]);
  });

  it("presses a repeated number once", () => {
    expect(parseCommands("5 5")).toEqual([{ kind: "pick", n: 5 }]);
    expect(parseCommands("πέντε πέντε")).toEqual([{ kind: "pick", n: 5 }]);
  });

  it("keeps one command, and leaves sentences that start with a command word alone", () => {
    expect(parseCommands("πίσω 10")).toEqual([{ kind: "skip", seconds: -10 }]);
    expect(parseCommands("είκοσι πέντε")).toEqual([{ kind: "pick", n: 25 }]);
    expect(parseCommands("κάτω από το δέντρο")).toEqual([{ kind: "say", text: "κατω απο δεντρο" }]);
    expect(parseCommands("πίσω η φωτοσύνθεση")).toEqual([{ kind: "say", text: "πισω φωτοσυνθεση" }]);
    expect(parseCommands("  ")).toEqual([]);
  });
});

describe("parseEarly", () => {
  it("runs complete short commands before the words are final", () => {
    expect(parseEarly("κάτω")).toEqual([{ kind: "scroll", to: "down" }]);
    expect(parseEarly("κουίζ")).toEqual([{ kind: "tab", tab: "quiz" }]);
    expect(parseEarly("δείξε αριθμούς")).toEqual([{ kind: "numbers", show: true }]);
    expect(parseEarly("πέντε", { numbers: true })).toEqual([{ kind: "pick", n: 5 }]);
  });

  it("waits while more words could change the meaning", () => {
    expect(parseEarly("πίσω")).toEqual([]); // "πίσω 10"
    expect(parseEarly("σταμάτα")).toEqual([]); // "σταμάτα να ακούς"
    expect(parseEarly("είκοσι", { numbers: true })).toEqual([]); // "είκοσι πέντε"
    expect(parseEarly("πάτα")).toEqual([]);
    expect(parseEarly("πέντε")).toEqual([]); // no numbers shown
    expect(parseEarly("ρυθμίσεις")).toEqual([]); // leaves the page: only when final
  });
});

describe("parseNumber", () => {
  it("reads digits and Greek or English number words", () => {
    expect(parseNumber("7")).toBe(7);
    expect(parseNumber("δεκαεφτα")).toBe(17);
    expect(parseNumber("τριαντα δυο")).toBe(32);
    expect(parseNumber("forty two")).toBe(42);
    expect(parseNumber("δεκα πεντε")).toBe(15);
    expect(parseNumber("εκατο εικοσι")).toBe(120);
    expect(parseNumber("τριτο")).toBe(3);
    expect(parseNumber("κουιζ")).toBeNull();
  });

  it("doesn't add up numbers that don't make one", () => {
    expect(parseNumber("πεντε δυο")).toBeNull();
    expect(parseNumber("five twenty")).toBeNull();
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
