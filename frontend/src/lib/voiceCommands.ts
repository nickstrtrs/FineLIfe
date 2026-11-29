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

// Words that change nothing ("πήγαινε ΣΤΙΣ ρυθμίσεις", "go to MY lectures"), dropped anywhere.
const FILLER = new Set(
  "ο η το οι τα τον την τη του τησ των τουσ τισ στο στη στην στον στα στισ στουσ σε μου σου παρακαλω the a an to my me please".split(" "),
);
// "Go to" verbs, dropped from the start ("ΠΗΓΑΙΝΕ στις ρυθμίσεις", "OPEN notes", "ΔΕΙΞΕ αριθμούς").
const LEAD = new Set("πηγαινε παμε παω ανοιξε δειξε θελω γυρνα γυρισε με go open show take navigate switch".split(" "));

/** The words that matter, from normalized text. */
function core(normalized: string): string {
  const words = normalized.split(" ").filter((w) => w && !FILLER.has(w));
  while (words.length > 1 && LEAD.has(words[0])) words.shift();
  return words.join(" ");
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
  [{ kind: "scroll", to: "down" }, ["κάτω", "πιο κάτω", "κατέβα", "κύλισε κάτω", "κύλιση κάτω", "down", "scroll down", "page down"]],
  [{ kind: "scroll", to: "up" }, ["πάνω", "πιο πάνω", "ανέβα", "κύλισε πάνω", "κύλιση πάνω", "up", "scroll up", "page up"]],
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
  [{ kind: "numbers", show: true }, ["αριθμοί", "δείξε αριθμούς", "δείξε νούμερα", "νούμερα", "numbers", "show numbers"]],
  [{ kind: "numbers", show: false }, ["κρύψε αριθμούς", "κρύψε νούμερα", "χωρίς αριθμούς", "hide numbers", "no numbers"]],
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

const NUMBER_WORDS: Record<string, number> = {
  μηδεν: 0, ενα: 1, ενασ: 1, μια: 1, δυο: 2, τρια: 3, τρεισ: 3, τεσσερα: 4, τεσσερισ: 4, πεντε: 5, εξι: 6, επτα: 7, εφτα: 7,
  οκτω: 8, οχτω: 8, εννια: 9, εννεα: 9, δεκα: 10, εντεκα: 11, ενδεκα: 11, δωδεκα: 12, δεκατρια: 13, δεκατεσσερα: 14,
  δεκαπεντε: 15, δεκαεξι: 16, δεκαεπτα: 17, δεκαεφτα: 17, δεκαοκτω: 18, δεκαοχτω: 18, δεκαεννια: 19, δεκαεννεα: 19,
  εικοσι: 20, τριαντα: 30, σαραντα: 40, πενηντα: 50, εξηντα: 60, εβδομηντα: 70, ογδοντα: 80, ενενηντα: 90, εκατο: 100,
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};

/** "12", "δώδεκα", "είκοσι πέντε", "twenty five" -> the number; anything else -> null. Normalized input. */
export function parseNumber(s: string): number | null {
  if (/^\d{1,4}$/.test(s)) return Number(s);
  let total = 0;
  let any = false;
  for (const w of s.split(" ")) {
    if (w === "και" || w === "and") continue;
    const v = NUMBER_WORDS[w];
    if (v === undefined) return null;
    total += v;
    any = true;
  }
  return any ? total : null;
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
const NUMBERED = `${CLICK}|number|νουμερο|αριθμοσ`;
const GENERIC = new Set("κουμπι button link συνδεσμοσ συνδεσμο καρτελα tab".split(" "));

export function parseCommand(said: string): Command | null {
  const c = core(normalize(said));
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

  // "σελίδα 3", "page three"
  m = c.match(/^(?:σελιδα|page) (.+)$/);
  if (m) {
    const n = parseNumber(m[1]);
    if (n !== null && n > 0) return { kind: "page", n };
  }

  // "5", "πάτα 12", "number twenty"
  m = c.match(new RegExp(`^(?:(?:${NUMBERED}) )?(.+)$`));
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
