// Voice commands (accessibility setting). While on, the app keeps listening and does what the
// student says: go to a page, scroll, switch a lecture's tab, play or pause, press a button by
// its name, or by its number after "show numbers". In the corner there is only a microphone
// button (it turns the microphone off and on): it lights up while the student speaks, and a
// bubble beside it shows for a moment what was heard and what happened.
//
// A command must be said on its own (lib/voiceCommands.ts), so talking and the read-aloud voice
// don't press anything. Short commands run as soon as the words stop changing, without waiting
// for the recognizer to finish (it can be slow to, for one short word). Nothing heard is stored
// or sent to FineLife.

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router";
import { useI18n } from "../i18n/I18nProvider";
import type { Messages } from "../i18n/types";
import { announce, FOCUS_UPLOAD } from "../lib/a11y";
import { listenContinuously, speechSynthesisSupported, stopSpeaking, type ContinuousError } from "../lib/speech";
import { commandWords, matchScore, normalize, parseCommands, parseEarly, type Command, type Page } from "../lib/voiceCommands";
import { runPageHandlers, type VoiceOutcome } from "../lib/voiceHandlers";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

const PATHS: Record<Page, string> = { home: "/", lectures: "/lectures", profile: "/profile", accessibility: "/settings/accessibility" };
const pageName = (t: Messages, p: Page) => ({ home: t.nav.home, lectures: t.nav.myLectures, profile: t.nav.profile, accessibility: t.nav.accessibility })[p];

const HELP = [
  ["helpGo", "helpGoSay"],
  ["helpScroll", "helpScrollSay"],
  ["helpTabs", "helpTabsSay"],
  ["helpPlayer", "helpPlayerSay"],
  ["helpPress", "helpPressSay"],
  ["helpNumbers", "helpNumbersSay"],
  ["helpOther", "helpOtherSay"],
] as const;

// ---------- The page's controls, as voice sees them ----------

const TARGETS = [
  "a[href]",
  "button",
  "input:not([type=hidden])",
  "select",
  "textarea",
  "summary",
  "[role=button]",
  "[role=link]",
  "[role=tab]",
  "[role=switch]",
  "[role=checkbox]",
  "[role=radio]",
  "[role=menuitem]",
  "[role=option]",
  "[contenteditable=true]",
  "label:has(> input)", // tiles with a hidden radio inside (ChoiceGroup)
].join(",");

/** Where the student can act now: the open modal dialog (the rest of the page is inert), else the page. */
function scope(): HTMLElement {
  const modal = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]")).filter((d) => {
    try {
      return d.matches(":modal");
    } catch {
      return true;
    }
  });
  return modal.at(-1) ?? document.body;
}

function usable(el: HTMLElement): boolean {
  if (el.matches(":disabled") || el.getAttribute("aria-disabled") === "true") return false;
  if (el.closest("[inert], [hidden], [aria-hidden=true]")) return false;
  if (el instanceof HTMLInputElement && el.parentElement?.tagName === "LABEL") return false; // its label is the target
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  if (r.bottom <= 0 || r.right <= 0 || r.top >= window.innerHeight || r.left >= window.innerWidth) return false;
  if (typeof el.checkVisibility === "function" && !el.checkVisibility({ visibilityProperty: true })) return false;
  const css = getComputedStyle(el);
  if ((css.clip && css.clip !== "auto") || css.clipPath.startsWith("inset(50%")) return false; // screen-reader-only (skip link)
  // Covered by something else (the voice panel, the sticky tabs): what is seen there is what gets pressed.
  const x = Math.min(Math.max(r.left + r.width / 2, 0), window.innerWidth - 1);
  const y = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1);
  const hit = document.elementFromPoint(x, y);
  return hit !== null && (el.contains(hit) || hit.contains(el));
}

/** The buttons, links and fields on screen, in page order. */
function targets(): HTMLElement[] {
  return Array.from(scope().querySelectorAll<HTMLElement>(TARGETS)).filter(usable);
}

/** A control's name, roughly as a screen reader would say it. */
function nameOf(el: HTMLElement): string {
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria) return aria;
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const text = by
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ")
      .trim();
    if (text) return text;
  }
  const labels = (el as HTMLInputElement).labels;
  if (labels?.length) {
    const text = Array.from(labels, (l) => l.textContent ?? "")
      .join(" ")
      .trim();
    if (text) return text;
  }
  if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.placeholder) return el.placeholder;
  return (el.innerText || el.title || el.querySelector("img")?.alt || "").trim();
}

const shorten = (s: string) => {
  const one = s.replace(/\s+/g, " ");
  return one.length > 40 ? `${one.slice(0, 39)}…` : one;
};

/** Press a button or link; for a text field, put the cursor in it. */
function activate(el: HTMLElement) {
  el.scrollIntoView({ block: "nearest" });
  const NOT_TYPING = ["button", "submit", "reset", "checkbox", "radio", "file", "image", "range", "color"];
  if ((el instanceof HTMLInputElement && !NOT_TYPING.includes(el.type)) || el instanceof HTMLTextAreaElement || el.isContentEditable) {
    el.focus();
    return;
  }
  if (el instanceof HTMLSelectElement) {
    el.focus();
    try {
      el.showPicker();
    } catch {
      // some browsers only open it from a real click; it has focus, so the arrow keys work
    }
    return;
  }
  el.focus({ preventScroll: true });
  el.click();
}

/** What scrolls: the open dialog (or the part of it that scrolls), else the page. */
function scrollArea(): HTMLElement | null {
  const s = scope();
  if (!(s instanceof HTMLDialogElement)) return document.getElementById("main");
  const scrolls = (el: HTMLElement) => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY);
  return [s, ...s.querySelectorAll<HTMLElement>("*")].find(scrolls) ?? s;
}

// Where the last scroll is heading. A smooth scroll takes a moment, so "down" said again
// meanwhile goes on from there (from where it is now, it would barely move).
let aim: { area: HTMLElement; top: number; at: number } | null = null;

/** Scroll the page; false when it is as far as it goes already. */
function scrollPage(to: "down" | "up" | "top" | "bottom"): boolean {
  const area = scrollArea();
  if (!area) return false;
  const max = Math.max(0, area.scrollHeight - area.clientHeight);
  const now = performance.now();
  const from = aim && aim.area === area && now - aim.at < 1000 ? aim.top : area.scrollTop;
  const step = 0.75 * area.clientHeight;
  const top = to === "top" ? 0 : to === "bottom" ? max : Math.min(max, Math.max(0, from + (to === "down" ? step : -step)));
  if (Math.abs(top - from) < 1 && Math.abs(top - area.scrollTop) < 1) return false;
  const calm = getComputedStyle(document.documentElement).getPropertyValue("--motion").trim() === "0";
  area.scrollTo({ top, behavior: calm ? "auto" : "smooth" });
  aim = { area, top, at: now };
  return true;
}

/** How long the words heard must stay the same before a short command runs (see parseEarly). */
const SETTLE_MS = 700;

/** Close the dialog or drawer on top; otherwise Esc for whatever has focus (menus). */
function closeTop() {
  const open = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]")).at(-1);
  if (open) return open.close();
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

const newLectureButton = () => Array.from(document.querySelectorAll<HTMLButtonElement>("[data-new-lecture] button[aria-haspopup]")).find(usable);

/** Keep a popover above everything, modal dialogs included, by showing it again when one opens. */
function useTopLayer(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const raise = () => {
      const el = ref.current;
      if (!el || typeof el.showPopover !== "function") return;
      try {
        if (el.matches(":popover-open")) el.hidePopover();
        el.showPopover();
      } catch {
        // not in the document (yet)
      }
    };
    raise();
    const watch = new MutationObserver((records) => {
      if (records.some((r) => r.target instanceof HTMLDialogElement && r.target.open)) raise();
    });
    watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
    return () => watch.disconnect();
  }, [ref]);
}

/** A microphone, struck through when it is off. Sized in rem, so it grows with the text. */
function MicIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="2.5" width="6" height="11.5" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
      {off && <path d="M4 3.5l16 17" />}
    </svg>
  );
}

// ---------- The voice panel ----------

type Mic = "on" | "asleep" | "off";
/** Numbers on screen: on every control, or only on the ones a name matched. Tied to one page. */
type Marks = { path: string; only: HTMLElement[] | null };

export function VoiceControl() {
  const { t, locale, setLocale } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [mic, setMic] = useState<Mic>("on");
  const [error, setError] = useState<ContinuousError | null>(null);
  const [hearing, setHearing] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [last, setLast] = useState<{ said: string; out: VoiceOutcome; during?: string } | null>(null);
  const [marksState, setMarks] = useState<Marks | null>(null);
  const [help, setHelp] = useState(false);
  const numbered = useRef<HTMLElement[]>([]); // what each number stands for right now
  const panel = useRef<HTMLDivElement>(null);
  useTopLayer(panel);

  const marks = marksState?.path === pathname ? marksState : null;
  const inLecture = pathname.startsWith("/lectures/");

  const done = (message: string): VoiceOutcome => ({ ok: true, message });
  const fail = (message: string): VoiceOutcome => ({ ok: false, message });

  const press = (el: HTMLElement): VoiceOutcome => {
    const name = shorten(nameOf(el));
    setMarks(null);
    activate(el);
    return done(t.voice.pressed(name));
  };

  /** Press the control whose name fits best; when several fit as well, number them. */
  const pressMatching = (label: string): VoiceOutcome => {
    const scored = targets()
      .map((el) => ({ el, score: matchScore(nameOf(el), label) }))
      .filter((x) => x.score > 0);
    const best = Math.max(0, ...scored.map((x) => x.score));
    const found = scored.filter((x) => x.score === best).map((x) => x.el);
    if (found.length === 0) return fail(t.voice.noMatch);
    const sameLink = found.every((el) => el instanceof HTMLAnchorElement && el.href === (found[0] as HTMLAnchorElement).href);
    if (found.length === 1 || sameLink) return press(found[0]);
    setMarks({ path: pathname, only: found });
    return done(t.voice.whichOne(found.length));
  };

  const run = (cmd: Command): VoiceOutcome | null => {
    const handled = runPageHandlers(cmd);
    if (handled) return handled;
    switch (cmd.kind) {
      case "go":
        navigate(PATHS[cmd.to]);
        return done(pageName(t, cmd.to));
      case "newLecture": {
        const button = newLectureButton();
        if (button) button.click();
        else navigate("/", { state: FOCUS_UPLOAD });
        return done(t.nav.newLecture);
      }
      case "back":
        navigate(-1);
        return done(t.common.back);
      case "scroll":
        if (!scrollPage(cmd.to)) return fail(cmd.to === "down" || cmd.to === "bottom" ? t.voice.atBottom : t.voice.atTop);
        return done({ down: t.voice.scrollDown, up: t.voice.scrollUp, top: t.voice.scrollTop, bottom: t.voice.scrollBottom }[cmd.to]);
      case "numbers":
        setMarks(cmd.show ? { path: pathname, only: null } : null);
        return done(cmd.show ? t.voice.numbersShown : t.voice.numbersHidden);
      case "pick": {
        if (!marks) return fail(t.voice.noNumbers);
        const el = numbered.current[cmd.n - 1];
        return el?.isConnected ? press(el) : fail(t.voice.noSuchNumber(cmd.n));
      }
      case "click":
        return pressMatching(cmd.label);
      case "step":
      case "pageStep": // not a PDF: the "Next" / "Previous" button on screen instead
        return pressMatching(normalize(cmd.delta > 0 ? t.voice.next : t.voice.previous));
      case "say": {
        if (speechSynthesisSupported() && window.speechSynthesis.speaking) return null; // most likely the read-aloud voice
        const el = targets().find((x) => matchScore(nameOf(x), cmd.text) === 3);
        return el ? press(el) : fail(t.voice.notUnderstood);
      }
      case "close":
        if (marks) {
          setMarks(null);
          return done(t.voice.numbersHidden);
        }
        closeTop();
        return done(t.voice.closed);
      case "help":
        setHelp(true);
        return done(t.voice.helpTitle);
      case "sleep":
        setMic("asleep");
        setMarks(null);
        return done(t.voice.sleeping);
      case "wake":
        return done(t.voice.awake);
      case "language":
        setLocale(cmd.locale);
        return done(cmd.locale === "el" ? t.language.elName : t.language.enName);
      case "pause":
        if (speechSynthesisSupported() && window.speechSynthesis.speaking) {
          stopSpeaking();
          return done(t.voice.stoppedReading);
        }
        return inLecture ? done(t.voice.pausedMedia) : fail(t.voice.onlyInLecture);
      case "tab":
      case "play":
      case "skip":
      case "restart":
      case "page":
        return fail(inLecture ? t.voice.notUnderstood : t.voice.onlyInLecture);
    }
  };

  /** Commands said together, in order, until one fails. */
  const runAll = (cmds: Command[]): VoiceOutcome | null => {
    let out: VoiceOutcome | null = null;
    for (const cmd of cmds) {
      out = run(cmd) ?? out;
      if (out && !out.ok) break;
    }
    return out;
  };

  /** `during`: the words still being heard when it ran early, so the bubble shows the outcome over them. */
  const report = (said: string, out: VoiceOutcome, during?: string) => {
    setLast({ said, out, during });
    if (out.ok) announce(out.message);
  };

  // The words of the phrase being heard that already ran early (onSettled), so the final words don't run them again.
  const ranEarly = useRef<string | null>(null);

  /** A finished phrase, as the recognizer's guesses (most likely first). */
  const onPhrase = (guesses: string[]) => {
    const ctx = { numbers: marks !== null };
    let options = guesses;
    const ran = ranEarly.current;
    ranEarly.current = null;
    if (ran) {
      const words = guesses.map(commandWords);
      if (words.includes(ran)) return; // done already, while it was being said
      const longer = words.find((w) => w.startsWith(`${ran} `));
      if (longer) options = [longer.slice(ran.length + 1)]; // only the words that came after
    }
    // The first guess that is a command: recognizers often rank "to" above "two", or a name above a word.
    const parsed = options.map((said) => ({ said, cmds: parseCommands(said, ctx) }));
    const best = parsed.find((p) => p.cmds.length > 0 && p.cmds[0].kind !== "say") ?? parsed[0];
    if (!best || best.cmds.length === 0) return;
    if (mic === "asleep") {
      if (!parsed.some((p) => p.cmds.some((cmd) => cmd.kind === "wake"))) return;
      setMic("on");
      return report(best.said, done(t.voice.awake));
    }
    const out = runAll(best.cmds);
    if (out) report(best.said, out);
  };

  /** The words being heard stopped changing: if they are a complete short command, run it now. */
  const onSettled = (heard: string) => {
    if (mic !== "on") return;
    if (speechSynthesisSupported() && window.speechSynthesis.speaking) return; // most likely the read-aloud voice
    const words = commandWords(heard);
    const ran = ranEarly.current;
    let rest = words;
    if (ran) {
      if (!words.startsWith(`${ran} `)) return; // nothing new, or the recognizer changed its mind: wait for its final words
      rest = words.slice(ran.length + 1);
    }
    const cmds = parseEarly(rest, { numbers: marks !== null });
    if (cmds.length === 0) return;
    ranEarly.current = words;
    const out = runAll(cmds);
    if (out) report(heard, out, heard);
  };

  // The recognizer calls back long after this render: always use the latest state.
  const onPhraseRef = useRef(onPhrase);
  const onSettledRef = useRef(onSettled);
  useEffect(() => {
    onPhraseRef.current = onPhrase;
    onSettledRef.current = onSettled;
  });
  useEffect(() => {
    if (!hearing) return;
    const timer = window.setTimeout(() => onSettledRef.current(hearing), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [hearing]);

  const lang = locale === "el" ? "el-GR" : "en-US";
  const listening = mic !== "off" && error === null;
  useEffect(() => {
    if (!listening) return;
    const stop = listenContinuously({ lang, onPhrase: (p) => onPhraseRef.current(p), onHearing: setHearing, onSpeech: setSpeaking, onError: setError });
    return () => {
      stop();
      ranEarly.current = null;
      setHearing("");
      setSpeaking(false);
    };
  }, [listening, lang]);

  // What was heard and done shows for a moment, then only the microphone is left.
  useEffect(() => {
    if (!last) return;
    const timer = window.setTimeout(() => setLast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [last]);
  // When it starts: how to see the commands.
  const [hint, setHint] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setHint(false), 5000);
    return () => window.clearTimeout(timer);
  }, []);

  const errorText = error ? { "no-mic": t.voice.errorNoMic, network: t.voice.errorNetwork, failed: t.voice.errorFailed }[error] : null;
  useEffect(() => {
    if (errorText) announce(errorText, "assertive");
  }, [errorText]);

  const talking = listening && (speaking || hearing !== "");
  const bubble =
    errorText ??
    (!listening
      ? null
      : hearing && last?.during !== hearing
        ? t.voice.heard(`${hearing}…`)
        : last
          ? `${t.voice.heard(last.said)} ${last.out.ok ? "✓" : "✗"} ${last.out.message}`
          : hint && mic === "on"
            ? t.voice.sayHelp
            : null);
  const label = error ? t.voice.tryAgain : mic === "off" ? t.voice.micOn : t.voice.micOff;
  const look = error
    ? "border-error bg-surface text-error"
    : mic === "off"
      ? "border-line-input bg-surface text-secondary"
      : talking
        ? "border-error bg-error text-white"
        : mic === "asleep"
          ? "border-yellow bg-surface text-secondary"
          : "border-green-dark bg-surface text-ink";

  return (
    <>
      {/* Only the microphone, in the corner; a bubble beside it while there is something to say. */}
      <div
        ref={panel}
        popover="manual"
        className="pointer-events-none fixed top-auto right-3 bottom-3 left-auto z-[90] m-0 flex items-center gap-2 overflow-visible border-0 bg-transparent p-0"
      >
        {bubble && (
          <p
            aria-hidden={error ? undefined : true}
            className="max-w-[min(20rem,calc(100vw-6rem))] rounded-card border-2 border-line-strong bg-surface px-3 py-2 text-small break-words text-ink shadow-[0_3px_0_var(--border-strong)]"
          >
            {bubble}
          </p>
        )}
        {/* One pill: "?" (the commands) joined to the microphone. */}
        <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-full border-2 border-line-strong bg-surface p-1 shadow-[0_3px_0_var(--border-strong)]">
          <button
            type="button"
            aria-label={t.voice.commands}
            title={t.voice.commands}
            onClick={() => setHelp(true)}
            className="inline-flex h-[var(--target-min)] w-[var(--target-min)] items-center justify-center rounded-full text-h3 font-extrabold text-ink transition-colors duration-200 hover:bg-sunken"
          >
            <span aria-hidden="true">?</span>
          </button>
          <span aria-hidden="true" className="h-6 w-0.5 rounded-full bg-line" />
          <button
            type="button"
            aria-label={label}
            title={mic === "asleep" && !error ? t.voice.asleep : label}
            onClick={() => (error ? setError(null) : setMic(mic === "off" ? "on" : "off"))}
            className={`relative inline-flex h-[var(--target-min)] w-[var(--target-min)] shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-200 ${look}`}
          >
            {talking && <span aria-hidden="true" className="absolute inset-0 animate-ping rounded-full border-2 border-error" />}
            <MicIcon off={mic === "off"} />
            {(error || mic === "asleep") && (
              <span
                aria-hidden="true"
                className={`absolute -top-2 -right-2 flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-surface text-small leading-none font-extrabold ${
                  error ? "bg-error text-white" : "bg-yellow text-yellow-ink"
                }`}
              >
                {error ? "!" : "z"}
              </span>
            )}
          </button>
        </div>
      </div>

      {marks && <NumberMarks only={marks.only} numbered={numbered} />}

      <Dialog open={help} onClose={() => setHelp(false)} title={t.voice.helpTitle} description={t.voice.helpIntro}>
        <dl className="space-y-3">
          {HELP.map(([title, say]) => (
            <div key={title}>
              <dt className="font-bold">{t.voice[title]}</dt>
              <dd>{t.voice[say]}</dd>
            </div>
          ))}
        </dl>
        <Button className="mt-5" onClick={() => setHelp(false)}>
          {t.common.close}
        </Button>
      </Dialog>
    </>
  );
}

/**
 * A number on each control on screen (or on `only`), kept in place while the page scrolls or
 * changes. With all controls, the numbering follows what is on screen now; `numbered` gets it.
 */
function NumberMarks({ only, numbered }: { only: HTMLElement[] | null; numbered: RefObject<HTMLElement[]> }) {
  const layer = useRef<HTMLDivElement>(null);
  const [spots, setSpots] = useState<({ x: number; y: number } | null)[]>([]);
  useTopLayer(layer);

  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      const els = only ?? targets();
      numbered.current = els;
      const next = els.map((el) => {
        if (!el.isConnected) return null;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.bottom <= 0 || r.top >= window.innerHeight) return null;
        return { x: Math.max(2, Math.min(r.left - 8, window.innerWidth - 36)), y: Math.max(2, r.top - 8) };
      });
      setSpots((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", soon, true);
    window.addEventListener("resize", soon);
    const watch = new MutationObserver((records) => {
      if (records.some((r) => !layer.current?.contains(r.target))) soon();
    });
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open", "disabled"] });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", soon, true);
      window.removeEventListener("resize", soon);
      watch.disconnect();
    };
  }, [only, numbered]);

  return (
    <div
      ref={layer}
      popover="manual"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[95] m-0 h-full max-h-none w-full max-w-none overflow-visible border-0 bg-transparent p-0"
    >
      {spots.map(
        (s, i) =>
          s && (
            <span
              key={i}
              style={{ left: s.x, top: s.y }}
              className="absolute min-w-7 rounded-full border-2 border-ink bg-yellow px-1.5 text-center text-small leading-6 font-extrabold text-yellow-ink shadow-[0_2px_0_var(--border-strong)]"
            >
              {i + 1}
            </span>
          ),
      )}
    </div>
  );
}
