// A modal dialog on the native <dialog>: the browser traps focus, makes the rest
// of the page inert and closes it on Esc. We return focus to where it was.

import { useEffect, useId, useRef, type ReactNode } from "react";

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const id = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnTo.current = document.activeElement as HTMLElement | null;
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  // Restore focus whenever it closes (buttons, Esc, or the parent).
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onClosed = () => {
      returnTo.current?.focus?.();
      if (open) onClose();
    };
    d.addEventListener("close", onClosed);
    return () => d.removeEventListener("close", onClosed);
  }, [open, onClose]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-desc` : undefined}
      className={`m-auto w-[min(32rem,calc(100vw-2rem))] rounded-card border-2 border-line bg-surface p-6 text-ink shadow-[0_6px_0_var(--border)] backdrop:bg-black/50 ${className}`}
    >
      <h2 id={`${id}-title`} className="text-h2 font-extrabold">
        {title}
      </h2>
      {description && (
        <p id={`${id}-desc`} className="mt-2 text-secondary">
          {description}
        </p>
      )}
      <div className="mt-5">{children}</div>
    </dialog>
  );
}
