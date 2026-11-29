// The browser's Web Speech API: speech-to-text (for describing an interest, and voice
// commands) and text-to-speech ("Read it to me"). Nothing is sent to the FineLife backend; in
// some browsers (e.g. Chrome) recognition itself runs on the browser maker's service.

interface RecognitionResult {
  transcript: string;
}
interface RecognitionEvent {
  resultIndex?: number;
  results: ArrayLike<ArrayLike<RecognitionResult> & { isFinal: boolean }>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const speechRecognitionSupported = () => recognitionCtor() !== null;

export type ListenError = "no-mic" | "failed";

// Dictation (listen) and voice commands (listenContinuously) share the one microphone, and
// browsers run one recognition at a time: dictation pauses the commands until it ends.
let dictating = false;
const dictationListeners = new Set<() => void>();
function setDictating(on: boolean) {
  if (dictating === on) return;
  dictating = on;
  dictationListeners.forEach((l) => l());
}

/**
 * Listen once. `onText` gets the text so far (interim, then final). Returns stop().
 * `lang`: "el-GR" or "en-US".
 */
export function listen({
  lang,
  onText,
  onEnd,
  onError,
}: {
  lang: string;
  onText: (text: string, final: boolean) => void;
  onEnd: () => void;
  onError: (e: ListenError) => void;
}): () => void {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    onError("failed");
    onEnd();
    return () => {};
  }
  const r = new Ctor();
  r.lang = lang;
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  r.onresult = (e) => {
    let text = "";
    let final = false;
    for (let i = 0; i < e.results.length; i++) {
      text += e.results[i][0]?.transcript ?? "";
      final = final || e.results[i].isFinal;
    }
    onText(text.trim(), final);
  };
  r.onerror = (e) => onError(e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture" ? "no-mic" : "failed");
  r.onend = () => {
    setDictating(false);
    onEnd();
  };
  setDictating(true);
  try {
    r.start();
  } catch {
    setDictating(false);
    onError("failed");
    onEnd();
  }
  return () => r.stop();
}

export type ContinuousError = "no-mic" | "network" | "failed";

/**
 * Keep listening (voice commands). `onPhrase` gets each finished phrase as the recognizer's
 * guesses, most likely first ("to", "two", "2"); `onHearing` the words so far, `onSpeech`
 * whether someone is speaking right now. Browsers stop after a silence, so it starts again by
 * itself; words still unfinished when that happens count as a phrase rather than being lost.
 * It steps aside while dictation runs. After repeated failures (e.g. no network) it gives up
 * with `onError`. Returns stop().
 */
export function listenContinuously({
  lang,
  onPhrase,
  onHearing,
  onSpeech,
  onError,
}: {
  lang: string;
  onPhrase: (alternatives: string[]) => void;
  onHearing?: (text: string) => void;
  onSpeech?: (speaking: boolean) => void;
  onError: (e: ContinuousError) => void;
}): () => void {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    onError("failed");
    return () => {};
  }
  let stopped = false;
  let current: Recognition | null = null;
  let failures = 0;
  let timer = 0;
  const giveUp = (e: ContinuousError) => {
    stopped = true;
    onError(e);
  };

  const start = () => {
    window.clearTimeout(timer);
    if (stopped || dictating || current) return;
    const r = new Ctor();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 4;
    let unfinished = ""; // words heard but not yet final
    r.onresult = (e) => {
      failures = 0;
      unfinished = "";
      for (let i = e.resultIndex ?? 0; i < e.results.length; i++) {
        const result = e.results[i];
        const guesses = Array.from({ length: result.length }, (_, k) => (result[k]?.transcript ?? "").trim()).filter(Boolean);
        if (result.isFinal) {
          if (guesses.length) onPhrase(guesses);
        } else if (guesses[0]) unfinished = unfinished ? `${unfinished} ${guesses[0]}` : guesses[0];
      }
      onHearing?.(unfinished);
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return; // silence, or we stopped it
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") return giveUp("no-mic");
      if (++failures >= 3) giveUp(e.error === "network" ? "network" : "failed");
    };
    r.onspeechstart = () => onSpeech?.(true);
    r.onspeechend = () => onSpeech?.(false);
    r.onend = () => {
      onSpeech?.(false);
      // Ended (a silence) before the last words were final: they still count. Not when we stopped it.
      if (unfinished && !stopped && !dictating) onPhrase([unfinished]);
      unfinished = "";
      onHearing?.("");
      if (current === r) current = null;
      if (!stopped && !dictating) timer = window.setTimeout(start, failures ? 1000 * failures : 150);
    };
    current = r;
    try {
      r.start();
    } catch {
      current = null;
      if (++failures >= 3) giveUp("failed");
      else timer = window.setTimeout(start, 1000);
    }
  };

  const onDictation = () => {
    if (dictating) current?.abort();
    else start();
  };
  dictationListeners.add(onDictation);
  start();

  return () => {
    stopped = true;
    window.clearTimeout(timer);
    dictationListeners.delete(onDictation);
    current?.abort();
    current = null;
  };
}

export const speechSynthesisSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;

// Browsers load their voice list asynchronously (Chrome returns [] on the first call),
// so keep a copy that refreshes when it changes.
let voices: SpeechSynthesisVoice[] = [];
if (speechSynthesisSupported()) {
  const load = () => {
    voices = window.speechSynthesis.getVoices();
  };
  load();
  window.speechSynthesis.addEventListener?.("voiceschanged", load);
}

const GREEK = /[Ͱ-Ͽἀ-῿]/g;
const LATIN = /[A-Za-z]/g;

/**
 * The language to read `text` in, judged from its letters: Greek notes get a Greek voice
 * even when the app is in English (and the other way round). `fallback` when it has no letters.
 */
export function textLang(text: string, fallback: string): string {
  const greek = text.match(GREEK)?.length ?? 0;
  const latin = text.match(LATIN)?.length ?? 0;
  if (greek > latin) return "el-GR";
  if (latin > greek) return "en-US";
  return fallback;
}

/** A voice for `lang` ("el-GR"): exact match first, then same language ("el", "el_GR"). */
function voiceFor(lang: string): SpeechSynthesisVoice | undefined {
  const norm = (l: string) => l.toLowerCase().replace("_", "-");
  const want = norm(lang);
  const base = want.split("-")[0];
  const exact = voices.filter((v) => norm(v.lang) === want);
  const same = exact.length ? exact : voices.filter((v) => norm(v.lang).split("-")[0] === base);
  return same.find((v) => v.default) ?? same.find((v) => v.localService) ?? same[0];
}

/**
 * An utterance in the text's own language, with a matching voice picked explicitly:
 * setting only `lang` makes some browsers (e.g. Chrome on Linux) keep their default English voice.
 */
export function utterance(text: string, { rate = 1, lang = "en-US" }: { rate?: number; lang?: string } = {}) {
  const u = new SpeechSynthesisUtterance(text);
  u.rate = rate;
  u.lang = textLang(text, lang);
  const voice = voiceFor(u.lang);
  if (voice) u.voice = voice;
  return u;
}

/** Read `text` aloud (stops anything already being read). `lang` is used when the text has no letters. */
export function speak(text: string, { rate = 1, lang }: { rate?: number; lang?: string } = {}) {
  if (!speechSynthesisSupported()) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance(text, { rate, lang }));
}

export function stopSpeaking() {
  if (speechSynthesisSupported()) window.speechSynthesis.cancel();
}
