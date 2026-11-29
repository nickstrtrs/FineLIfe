// Voice commands: what the student said -> what to do. Pure, so it can be tested.
//
// Greek and English both work, whatever the app language. A phrase counts only as a whole
// command ("κουίζ", "πήγαινε στις ρυθμίσεις", "πίσω 10"), never as a word inside a longer
// sentence, so ordinary talk and the read-aloud voice don't set anything off. Anything else
// comes back as { kind: "say" }: the caller may still press a button with exactly that name.

export type Page = "home" | "lectures" | "profile" | "accessibility";
export type LectureTab = "notes" | "flashcards" | "quiz" | "ask" | "transcript" | "glossary" | "slides";

export type Command =
  | { kind: "go"; to: Page }
  | { kind: "newLecture" }
  | { kind: "back" }
  | { kind: "scroll"; to: "down" | "up" | "top" | "bottom" }
  | { kind: "tab"; tab: LectureTab }
  | { kind: "play" }
  | { kind: "pause" }
  | { kind: "skip"; seconds: number } // negative: back
  | { kind: "restart" }
  | { kind: "pageStep"; delta: 1 | -1 } // PDF: next / previous page
  | { kind: "page"; n: number } // PDF: page n (from 1)
  | { kind: "step"; delta: 1 | -1 } // press the "Next" / "Previous" button that is on screen
  | { kind: "numbers"; show: boolean }
  | { kind: "pick"; n: number } // the button with this number
  | { kind: "click"; label: string } // the button with this name (normalized)
  | { kind: "close" }
  | { kind: "help" }
  | { kind: "sleep" }
  | { kind: "wake" }
  | { kind: "language"; locale: "el" | "en" }
  | { kind: "say"; text: string };

/** Lower case, no accents, final sigma as σ, no punctuation, single spaces: "Πήγαινε ΣΤΙΣ Ρυθμίσεις!" -> "πηγαινε στισ ρυθμισεισ". */
export function normalize(text: string): string {
  return text
    .toLocaleLowerCase("el")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ς/g, "σ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Words that change nothing ("πήγαινε ΣΤΙΣ ρυθμίσεις", "go to MY lectures", "ΠΡΟΣ ΤΑ κάτω"), dropped anywhere.
const FILLER = new Set(
  "ο η το οι τα τον την τη του τησ των τουσ τισ στο στη στην στον στα στισ στουσ σε προσ μου σου λιγο τωρα παρακαλω the a an to my me please now bit little".split(
    " ",
  ),
);
// "Go to" verbs, dropped from the start ("ΠΗΓΑΙΝΕ στις ρυθμίσεις", "OPEN notes", "ΚΥΛΙΣΕ κάτω").
const LEAD = new Set("πηγαινε παμε παω ανοιξε δειξε θελω γυρνα γυρισε με κυλισε κυλιση σκρολ σκρολαρε go open show take navigate switch move scroll".split(" "));

/** The words that matter, from normalized text. */
function core(normalized: string): string {
  const words = normalized.split(" ").filter((w) => w && !FILLER.has(w));
  while (words.length > 1 && LEAD.has(words[0])) words.shift();
  return words.join(" ");
}

/** The words of what was said that count for a command: "Πήγαινε προς τα κάτω!" -> "κατω". */
export const commandWords = (said: string) => core(normalize(said));

/** What is on screen that changes how a word is read. */
export interface ParseContext {
  /** Numbers are shown on the buttons: a word that sounds like a number is one ("to" -> 2). */
  numbers?: boolean;
}

const tab = (t: LectureTab): Command => ({ kind: "tab", tab: t });
const go = (to: Page): Command => ({ kind: "go", to });

/** Fixed phrases. Written normally here; matched by their core words. */
export const PHRASES: readonly [Command, readonly string[]][] = [
  [go("home"), ["αρχική", "αρχική σελίδα", "home", "home page", "homepage"]],
  [go("lectures"), ["διαλέξεις", "οι διαλέξεις μου", "μαθήματα", "lectures", "my lectures"]],
  [go("profile"), ["προφίλ", "το προφίλ μου", "profile", "my profile"]],
  [go("accessibility"), ["ρυθμίσεις", "προσβασιμότητα", "ρυθμίσεις προσβασιμότητας", "settings", "accessibility", "accessibility settings"]],
  [{ kind: "newLecture" }, ["νέα διάλεξη", "καινούργια διάλεξη", "ανέβασμα", "ανέβασε", "ανέβασε διάλεξη", "new lecture", "add lecture", "upload"]],
  [{ kind: "back" }, ["πίσω", "επιστροφή", "back", "go back"]],
  [
    { kind: "scroll", to: "down" },
    ["κάτω", "πιο κάτω", "προς τα κάτω", "κατέβα", "κατέβασε", "κύλισε κάτω", "κύλιση κάτω", "κύλισε", "σκρολ", "πιο χαμηλά", "down", "scroll down", "page down", "go down", "move down", "further down", "lower", "scroll"],
  ],
  [
    { kind: "scroll", to: "up" },
    ["πάνω", "πιο πάνω", "προς τα πάνω", "ανέβα", "κύλισε πάνω", "κύλιση πάνω", "πιο ψηλά", "up", "scroll up", "page up", "go up", "move up", "further up", "higher"],
  ],
  [{ kind: "scroll", to: "top" }, ["κορυφή", "στην κορυφή", "top", "scroll to top", "back to top"]],
  [{ kind: "scroll", to: "bottom" }, ["τέλος", "στο τέλος", "bottom", "scroll to bottom", "end"]],
  [tab("notes"), ["σημειώσεις", "notes"]],
  [tab("flashcards"), ["κάρτες", "κάρτες μελέτης", "flashcards", "flash cards", "cards"]],
  [tab("quiz"), ["κουίζ", "τεστ", "quiz", "test"]],
  [tab("ask"), ["ρώτα", "ερώτηση", "κάνε ερώτηση", "ask", "ask a question", "question"]],
  [tab("transcript"), ["απομαγνητοφώνηση", "κείμενο", "transcript", "text"]],
  [tab("glossary"), ["γλωσσάρι", "λεξιλόγιο", "όροι", "glossary", "terms"]],
  [tab("slides"), ["διαφάνειες", "slides"]],
  [{ kind: "play" }, ["παίξε", "αναπαραγωγή", "ξεκίνα", "συνέχισε", "play", "resume", "start"]],
  [{ kind: "pause" }, ["παύση", "σταμάτα", "στοπ", "pause", "stop"]],
  [{ kind: "restart" }, ["από την αρχή", "ξανά από την αρχή", "restart", "start over", "from the beginning", "from the start"]],
  [{ kind: "pageStep", delta: 1 }, ["επόμενη σελίδα", "next page"]],
  [{ kind: "pageStep", delta: -1 }, ["προηγούμενη σελίδα", "previous page"]],
  [{ kind: "step", delta: 1 }, ["επόμενο", "επόμενη", "επόμενος", "next"]],
  [{ kind: "step", delta: -1 }, ["προηγούμενο", "προηγούμενη", "προηγούμενος", "previous"]],
  [
    { kind: "numbers", show: true },
    ["αριθμοί", "αριθμούς", "αριθμό", "δείξε αριθμούς", "δείξε νούμερα", "νούμερα", "νούμερο", "αρίθμηση", "numbers", "show numbers", "number", "show number", "show labels", "labels"],
  ],
  [{ kind: "numbers", show: false }, ["κρύψε αριθμούς", "κρύψε νούμερα", "κλείσε αριθμούς", "χωρίς αριθμούς", "χωρίς νούμερα", "hide numbers", "no numbers", "hide labels"]],
  [{ kind: "close" }, ["κλείσε", "κλείσιμο", "άκυρο", "ακύρωση", "close", "cancel", "escape"]],
  [{ kind: "help" }, ["βοήθεια", "εντολές", "τι μπορώ να πω", "help", "commands", "what can i say"]],
  [{ kind: "sleep" }, ["κοιμήσου", "σταμάτα να ακούς", "ύπνος", "sleep", "go to sleep", "stop listening"]],
  [{ kind: "wake" }, ["ξύπνα", "ξύπνησε", "wake up", "wake"]],
  [{ kind: "language", locale: "el" }, ["ελληνικά", "στα ελληνικά", "greek", "in greek"]],
  [{ kind: "language", locale: "en" }, ["αγγλικά", "στα αγγλικά", "english", "in english"]],
];

const BY_PHRASE = new Map<string, Command>();
for (const [cmd, phrases] of PHRASES) for (const p of phrases) if (!BY_PHRASE.has(core(normalize(p)))) BY_PHRASE.set(core(normalize(p)), cmd);

/** Phrases that mean two different things (should be none; checked by a test). */
export function phraseConflicts(): string[] {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const [cmd, phrases] of PHRASES) {
    for (const p of phrases) {
      const key = core(normalize(p));
      const prev = seen.get(key);
      if (prev !== undefined && prev !== JSON.stringify(cmd)) out.push(p);
      seen.set(key, JSON.stringify(cmd));
    }
  }
  return out;
}

// Number words, with the spellings recognizers also write ("έξη", "ενιά").
const NUMBER_WORDS: Record<string, number> = {
  μηδεν: 0, ενα: 1, ενασ: 1, μια: 1, δυο: 2, τρια: 3, τρεισ: 3, τεσσερα: 4, τεσσερισ: 4, τεσσερεισ: 4, πεντε: 5, εξι: 6, εξη: 6,
  επτα: 7, εφτα: 7, οκτω: 8, οχτω: 8, οκτο: 8, οχτο: 8, εννια: 9, εννεα: 9, ενια: 9, ενεα: 9, δεκα: 10, εντεκα: 11, ενδεκα: 11,
  δωδεκα: 12, δεκατρια: 13, δεκατρεισ: 13, δεκατεσσερα: 14, δεκατεσσερισ: 14, δεκαπεντε: 15, δεκαεξι: 16, δεκαεπτα: 17,
  δεκαεφτα: 17, δεκαοκτω: 18, δεκαοχτω: 18, δεκαεννια: 19, δεκαεννεα: 19, εικοσι: 20, τριαντα: 30, σαραντα: 40, πενηντα: 50,
  εξηντα: 60, εβδομηντα: 70, ογδοντα: 80, ενενηντα: 90, εκατο: 100, εκατον: 100,
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
// "το τρίτο", "the third one"
const ORDINALS: Record<string, number> = {
  πρωτο: 1, πρωτοσ: 1, πρωτη: 1, δευτερο: 2, δευτεροσ: 2, δευτερη: 2, τριτο: 3, τριτοσ: 3, τριτη: 3, τεταρτο: 4, τεταρτοσ: 4,
  τεταρτη: 4, πεμπτο: 5, πεμπτοσ: 5, πεμπτη: 5, εκτο: 6, εκτοσ: 6, εκτη: 6, εβδομο: 7, εβδομοσ: 7, εβδομη: 7, ογδοο: 8,
  ογδοοσ: 8, ογδοη: 8, ενατο: 9, ενατοσ: 9, ενατη: 9, δεκατο: 10, δεκατοσ: 10, δεκατη: 10,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};
// What an English recognizer often writes for a number said on its own. Only while numbers are shown.
const SOUNDS_LIKE: Record<string, number> = { won: 1, wan: 1, to: 2, too: 2, tu: 2, tree: 3, free: 3, for: 4, fore: 4, sex: 6, ate: 8, nein: 9 };

const wordValue = (w: string): number | undefined => (/^\d{1,3}$/.test(w) ? Number(w) : NUMBER_WORDS[w]);

/**
 * "12", "δώδεκα", "είκοσι πέντε", "δέκα πέντε", "twenty five", "τρίτο" -> the number; anything
 * else -> null. Normalized input. The parts must make one number: "πέντε δύο" is not 7.
 */
export function parseNumber(s: string): number | null {
  if (/^\d{1,4}$/.test(s)) return Number(s);
  const words = s.split(" ").filter((w) => w && w !== "και" && w !== "and");
  if (words.length === 0) return null;
  const ordinal = ORDINALS[words[0]];
  if (ordinal !== undefined) return words.length === 1 || (words.length === 2 && words[1] === "one") ? ordinal : null;
  let total = 0;
  let room = Infinity; // the largest value the next word may add
  for (let i = 0; i < words.length; i++) {
    const v = wordValue(words[i]);
    if (v === undefined) return null;
    if (v === 100) {
      if (i === 0) total = 100; // "εκατό είκοσι"
      else if (i === 1 && total >= 1 && total <= 9) total *= 100; // "two hundred"
      else return null;
      room = 99;
      continue;
    }
    if (v > room || (v === 0 && words.length > 1)) return null;
    total += v;
    room = v % 10 === 0 && v > 0 ? 9 : 0; // after "είκοσι" / "δέκα" only a unit: "είκοσι πέντε"
  }
  return total;
}

/** A number that more words could still make bigger: "είκοσι" (-> "είκοσι πέντε"), "δέκα", "100". */
function roundNumber(word: string): boolean {
  const v = wordValue(word);
  return v !== undefined && v > 0 && v % 10 === 0;
}

const SECONDS = new Set("δευτερολεπτα δευτερολεπτο seconds second secs sec".split(" "));
const MINUTES = new Set("λεπτα λεπτο minutes minute mins min".split(" "));

/** "10", "30 δευτερόλεπτα", "ένα λεπτό", "two minutes" -> seconds; "" -> the default 10. */
function parseAmount(s: string): number | null {
  if (!s) return 10;
  const words = s.split(" ");
  const last = words[words.length - 1];
  const unit = SECONDS.has(last) ? 1 : MINUTES.has(last) ? 60 : 0;
  const rest = unit ? words.slice(0, -1).join(" ") : s;
  const n = rest ? parseNumber(rest) : unit ? 1 : null;
  if (n === null || n <= 0) return null;
  return Math.min(3600, n * (unit || 1));
}

const FORWARD = "μπροστα|προχωρα|fast forward|forward|ahead|skip";
const BACKWARD = "skip back|rewind|πισω|back";
const CLICK = "click on|click|press|tap|select|choose|πατησε|πατα|κλικ|επιλεξε|διαλεξε";
// Words before a button's number: "πάτα τον αριθμό 3", "το κουμπί 5", "number 7", "no. 2".
const NUMBERED = `${CLICK}|number|no|νουμερο|αριθμοσ|αριθμο|νο|κουμπι|button`;
const NUMBERED_WORDS = new Set(NUMBERED.split(/[| ]/));
const GENERIC = new Set("κουμπι button link συνδεσμοσ συνδεσμο καρτελα tab".split(" "));

/** "to", "number for" -> 2, 4 (sound-alikes, see SOUNDS_LIKE); anything else -> null. Normalized input. */
function soundsLikeNumber(normalized: string): number | null {
  const words = normalized.split(" ");
  const n = SOUNDS_LIKE[words[words.length - 1]];
  if (n === undefined) return null;
  return words.slice(0, -1).every((w) => NUMBERED_WORDS.has(w) || FILLER.has(w)) ? n : null;
}

export function parseCommand(said: string, ctx: ParseContext = {}): Command | null {
  const normalized = normalize(said);
  if (ctx.numbers) {
    const n = soundsLikeNumber(normalized); // before the fillers go: "to" is one of them
    if (n !== null) return { kind: "pick", n };
  }
  const c = core(normalized);
  if (!c) return null;

  const fixed = BY_PHRASE.get(c);
  if (fixed) return fixed;

  // "μπροστά", "μπροστά 30", "30 δευτερόλεπτα μπροστά"; "πίσω 10", "rewind", "ένα λεπτό πίσω"
  let m = c.match(new RegExp(`^(${FORWARD})(?: (.+))?$`)) ?? c.match(new RegExp(`^(.+) (${FORWARD})$`));
  if (m) {
    const amount = parseAmount((FORWARD.split("|").includes(m[1]) ? m[2] : m[1]) ?? "");
    if (amount !== null) return { kind: "skip", seconds: amount };
  }
  m = c.match(new RegExp(`^(${BACKWARD})(?: (.+))?$`)) ?? c.match(new RegExp(`^(.+) (${BACKWARD})$`));
  if (m) {
    const amount = parseAmount((BACKWARD.split("|").includes(m[1]) ? m[2] : m[1]) ?? "");
    if (amount !== null) return { kind: "skip", seconds: -amount };
  }

  // "σελίδα 3", "page three", "τρίτη σελίδα"
  m = c.match(/^(?:σελιδα|page) (.+)$/) ?? c.match(/^(.+) (?:σελιδα|page)$/);
  if (m) {
    const n = parseNumber(m[1]);
    if (n !== null && n > 0) return { kind: "page", n };
  }

  // "5", "πάτα 12", "πάτα τον αριθμό 3", "number twenty"
  m = c.match(new RegExp(`^(?:(?:${NUMBERED}) )*(.+)$`));
  if (m) {
    const n = parseNumber(m[1]);
    if (n !== null && n > 0) return { kind: "pick", n };
  }

  // "πάτα Αποθήκευση", "click save"
  m = c.match(new RegExp(`^(?:${CLICK}) (.+)$`));
  if (m) {
    const label = m[1]
      .split(" ")
      .filter((w) => !GENERIC.has(w))
      .join(" ");
    if (label) return { kind: "click", label };
  }

  return { kind: "say", text: c };
}

// After these, the rest of a run is dropped: they leave the page, or press something.
const ENDS_RUN = new Set<Command["kind"]>(["go", "back", "newLecture", "pick", "click", "close", "help", "sleep", "language"]);
const LONGEST = 6; // words in the longest command

/**
 * What was said, as commands in order. Usually one; several when the recognizer joined commands
 * said one after another ("κάτω κάτω", "σημειώσεις κάτω"). Every word must be part of a command,
 * or it is all one { kind: "say" }: ordinary sentences still do nothing. Empty for silence.
 */
export function parseCommands(said: string, ctx: ParseContext = {}): Command[] {
  const one = parseCommand(said, ctx);
  if (!one) return [];
  if (one.kind !== "say") return [one];
  const words = one.text.split(" ");
  const run: Command[] = [];
  for (let i = 0; i < words.length; ) {
    let found: Command | null = null;
    let end = i;
    for (let j = Math.min(words.length, i + LONGEST); j > i && !found; j--) {
      const cmd = parseCommand(words.slice(i, j).join(" "), ctx);
      if (cmd && cmd.kind !== "say" && cmd.kind !== "click") [found, end] = [cmd, j];
    }
    if (!found) return [one];
    run.push(found);
    i = end;
  }
  const stop = run.findIndex((cmd) => ENDS_RUN.has(cmd.kind));
  return stop === -1 ? run : run.slice(0, stop + 1);
}

// Every phrase's first words ("σταμάτα" of "σταμάτα να ακούς", "start" of "start over"), and the
// words that start a longer command ("πίσω 10", "πάτα Αποθήκευση", "σελίδα 3").
const PREFIXES = new Set<string>();
for (const [, phrases] of PHRASES) {
  for (const p of phrases) {
    const words = core(normalize(p)).split(" ");
    for (let k = 1; k < words.length; k++) PREFIXES.add(words.slice(0, k).join(" "));
  }
}
const OPENERS = new Set([...`${FORWARD}|${BACKWARD}|${NUMBERED}`.split(/[| ]/), "σελιδα", "page"]);

/** Could more words still turn this into another command? */
function mayGrow(c: string): boolean {
  if (PREFIXES.has(c)) return true;
  const last = c.slice(c.lastIndexOf(" ") + 1);
  return OPENERS.has(last) || roundNumber(last);
}

// Commands safe to carry out before the recognizer is sure of the words: they change nothing
// that can't be changed back, and the student sees what happened.
const EARLY = new Set<Command["kind"]>(["scroll", "tab", "play", "pause", "restart", "numbers", "pick", "page", "pageStep", "close", "help"]);

/**
 * The commands in words still being heard, when they are complete already: "κάτω" now, rather
 * than when the recognizer finally marks it done (for short words that can take seconds, or
 * never come before the next word). Empty while more words could change what it means
 * ("πίσω" may become "πίσω 10", "είκοσι" "είκοσι πέντε"), or for a number with none shown.
 */
export function parseEarly(said: string, ctx: ParseContext = {}): Command[] {
  const c = core(normalize(said));
  if (!c || mayGrow(c)) return [];
  const run = parseCommands(said, ctx);
  return run.length > 0 && run.every((cmd) => EARLY.has(cmd.kind) && (cmd.kind !== "pick" || ctx.numbers)) ? run : [];
}

/** Longest common start of two words. */
function sharedStart(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** Two words are the same word in another form: "επόμενο" ~ "επόμενη", "αποθήκευση" ~ "αποθήκευσε", "save" ~ "saved". */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const need = Math.min(a.length, b.length, Math.max(4, Math.min(a.length, b.length) - 2));
  return sharedStart(a, b) >= need;
}

/**
 * How well a control's name fits what was said: 3 the same name, 2 the whole words inside it
 * ("διάλεξη" in "Νέα διάλεξη"), 1 every word in some form ("επόμενο" in "Επόμενη ερώτηση"), 0 no.
 * `label` is normalized already; `name` is the control's name as shown.
 */
export function matchScore(name: string, label: string): number {
  const n = normalize(name)
    .split(" ")
    .filter((w) => w && !FILLER.has(w))
    .join(" ");
  if (!n || !label) return 0;
  if (n === label) return 3;
  if (` ${n} `.includes(` ${label} `)) return 2;
  const words = n.split(" ");
  return label.split(" ").every((w) => words.some((x) => sameWord(x, w))) ? 1 : 0;
}

/** The quoted examples in a help line: "«κάτω», «πάνω»" / "“down”, “up”" -> ["κάτω", "πάνω"]. */
export function quoted(text: string): string[] {
  return Array.from(text.matchAll(/[«“]([^»”]+)[»”]/g), (x) => x[1]);
}
