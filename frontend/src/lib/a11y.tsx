// Accessibility plumbing shared by every page:
// - one polite and one assertive live region; `announce()` speaks status changes
//   (upload finished, lecture ready, errors) wherever the user is;
// - "focus the upload button" requests (the heading itself lives in layout/PageTitle.tsx).

import { useEffect, useState } from "react";
import { useT } from "../i18n/I18nProvider";

type Politeness = "polite" | "assertive";
type Listener = (message: string, politeness: Politeness) => void;
const listeners = new Set<Listener>();

/** Announce a status change to screen readers (shown nowhere on screen). */
export function announce(message: string, politeness: Politeness = "polite"): void {
  listeners.forEach((l) => l(message, politeness));
}

/** Render once, in the app shell. */
export function LiveRegions() {
  const [polite, setPolite] = useState("");
  const [assertive, setAssertive] = useState("");
  useEffect(() => {
    const listener: Listener = (message, politeness) => {
      const set = politeness === "assertive" ? setAssertive : setPolite;
      set(""); // clear first, so repeating the same message is announced again
      window.setTimeout(() => set(message), 50);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {polite}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only">
        {assertive}
      </div>
    </>
  );
}

/** Focus the first visible "+ New lecture" button (sidebar on desktop, home page otherwise). */
export function requestComposerFocus() {
  window.setTimeout(() => {
    const buttons = document.querySelectorAll<HTMLButtonElement>("[data-new-lecture] button[aria-haspopup]");
    Array.from(buttons).find((b) => b.getClientRects().length > 0)?.focus();
  }, 0);
}

/** Navigation state that sends focus to "+ New lecture" instead of the page heading. */
export const FOCUS_UPLOAD = { focus: "upload" } as const;

/** Skip link: the first focusable element on every page. */
export function SkipLink() {
  const t = useT();
  return (
    <a
      href="#main"
      className="sr-only-focusable fixed top-2 left-2 z-[100] rounded-tile bg-surface px-4 py-3 font-bold text-link shadow-[0_4px_0_var(--border-strong)]"
    >
      {t.app.skipToContent}
    </a>
  );
}
