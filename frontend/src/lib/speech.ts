// The browser's Web Speech API: speech-to-text (for describing an interest) and
// text-to-speech ("Read it to me"). Nothing is sent to the FineLife backend; in some
// browsers (e.g. Chrome) recognition itself runs on the browser maker's service.

interface RecognitionResult {
  transcript: string;
}
interface RecognitionEvent {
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
  r.onend = onEnd;
  try {
    r.start();
  } catch {
    onError("failed");
    onEnd();
  }
  return () => r.stop();
}

export const speechSynthesisSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;

/** Read `text` aloud (stops anything already being read). */
export function speak(text: string, { rate = 1, lang }: { rate?: number; lang?: string } = {}) {
  if (!speechSynthesisSupported()) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = rate;
  if (lang) u.lang = lang;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (speechSynthesisSupported()) window.speechSynthesis.cancel();
}
