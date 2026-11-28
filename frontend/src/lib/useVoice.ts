// A two-step microphone button: press once to arm it (it turns red: "Press to speak"),
// press again to start listening; it stops by itself when the student pauses, or on a
// third press. The words heard go to `onDone`.

import { useCallback, useEffect, useRef, useState } from "react";
import { listen, speechRecognitionSupported, type ListenError } from "./speech";

export type VoiceState = "idle" | "armed" | "listening";
export type VoiceError = ListenError | "nothing";

export function useVoice({ lang, onDone, onError }: { lang: string; onDone: (text: string) => void; onError: (e: VoiceError) => void }) {
  const [state, setState] = useState<VoiceState>("idle");
  const heard = useRef("");
  const stopRef = useRef<(() => void) | null>(null);
  const failed = useRef(false);
  const cb = useRef({ onDone, onError });
  useEffect(() => {
    cb.current = { onDone, onError };
  }, [onDone, onError]);
  useEffect(() => () => stopRef.current?.(), []);

  const press = useCallback(() => {
    if (state === "idle") return setState("armed");
    if (state === "listening") return stopRef.current?.();
    heard.current = "";
    failed.current = false;
    setState("listening");
    stopRef.current = listen({
      lang,
      onText: (text) => {
        heard.current = text;
      },
      onError: (e) => {
        failed.current = true;
        cb.current.onError(e);
      },
      onEnd: () => {
        stopRef.current = null;
        setState("idle");
        if (failed.current) return;
        if (heard.current.trim()) cb.current.onDone(heard.current.trim());
        else cb.current.onError("nothing");
      },
    });
  }, [state, lang]);

  const cancel = useCallback(() => {
    stopRef.current?.();
    setState("idle");
  }, []);

  return { state, press, cancel, supported: speechRecognitionSupported() };
}
