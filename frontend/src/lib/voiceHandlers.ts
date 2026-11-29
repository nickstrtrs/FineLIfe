// Voice commands that only a page can carry out (a lecture's tabs and player). The page
// registers a handler; <VoiceControl> asks the newest handlers first, then does the rest itself.

import { useEffect, useRef } from "react";
import type { Command } from "./voiceCommands";

/** What a command did: shown under the microphone, and announced when it worked. */
export interface VoiceOutcome {
  ok: boolean;
  message: string;
}

/** Returns an outcome when it handled the command, undefined to let others try. */
export type VoiceHandler = (cmd: Command) => VoiceOutcome | undefined;

const handlers: VoiceHandler[] = [];

/** Handle voice commands while this component is mounted (always with its latest props). */
export function useVoiceHandler(handler: VoiceHandler) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const h: VoiceHandler = (cmd) => ref.current(cmd);
    handlers.push(h);
    return () => {
      handlers.splice(handlers.indexOf(h), 1);
    };
  }, []);
}

export function runPageHandlers(cmd: Command): VoiceOutcome | undefined {
  for (let i = handlers.length - 1; i >= 0; i--) {
    const out = handlers[i](cmd);
    if (out) return out;
  }
  return undefined;
}
