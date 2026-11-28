// Call `poll` every `intervalMs` while `active`, but not while the browser tab is hidden
// (document.visibilityState); polls once right away when the tab becomes visible again.
// Stops on unmount.

import { useEffect, useRef } from "react";

export function usePolling(poll: () => unknown, active: boolean, intervalMs = 2000): void {
  const pollRef = useRef(poll);
  useEffect(() => {
    pollRef.current = poll;
  }, [poll]);

  useEffect(() => {
    if (!active) return;
    let timer: number | undefined;
    const tick = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") {
        void pollRef.current();
        timer = window.setTimeout(tick, intervalMs);
      }
    };
    const onVisibility = () => document.visibilityState === "visible" && tick();
    timer = window.setTimeout(tick, intervalMs);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active, intervalMs]);
}
