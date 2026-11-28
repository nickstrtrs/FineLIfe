// A side drawer for narrow screens / large text: a modal <dialog> pinned to one side
// (focus trapped, Esc closes, focus returns to the button that opened it).

import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "../i18n/I18nProvider";
import { IconButton } from "./Button";

export function Drawer({ open, onClose, side, label, children }: { open: boolean; onClose: () => void; side: "left" | "right"; label: string; children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnTo.current = document.activeElement as HTMLElement | null;
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onClosed = () => {
      returnTo.current?.focus?.();
      onClose();
    };
    d.addEventListener("close", onClosed);
    return () => d.removeEventListener("close", onClosed);
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`fixed inset-y-0 m-0 h-dvh max-h-none w-[min(20rem,92vw)] max-w-none overflow-y-auto border-line bg-page p-0 text-ink backdrop:bg-black/50 ${
        side === "left" ? "left-0 border-r-2" : "right-0 left-auto border-l-2"
      }`}
    >
      <div className="flex justify-end p-2">
        <IconButton label={t.common.close} onClick={() => ref.current?.close()}>
          <span aria-hidden="true" className="text-h3">✕</span>
        </IconButton>
      </div>
      {open && children}
    </dialog>
  );
}
