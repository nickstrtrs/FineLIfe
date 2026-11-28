// A menu button (WAI-ARIA menu pattern): Enter/Space/ArrowDown opens it, arrows and
// Home/End move, Esc closes and returns focus to the button, Tab leaves it.
// Disabled items stay focusable and readable (aria-disabled) but do nothing.

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface MenuItem {
  key: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
  badge?: string; // e.g. "Coming soon"
  disabled?: boolean;
  danger?: boolean;
  onSelect?: () => void;
}

export function Menu({
  label,
  trigger,
  items,
  placement = "bottom-end",
  triggerClassName = "",
  className = "relative inline-flex",
}: {
  label: string; // accessible name of the button
  trigger: ReactNode;
  items: MenuItem[];
  placement?: "bottom-end" | "bottom-start" | "bottom-center" | "top-start";
  triggerClassName?: string;
  className?: string; // the wrapper (e.g. "relative flex w-full" for a full-width button)
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const focusItem = (i: number) => itemRefs.current[(i + items.length) % items.length]?.focus();
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    focusItem(0);
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onMenuKey = (e: KeyboardEvent) => {
    const i = itemRefs.current.findIndex((el) => el === document.activeElement);
    if (e.key === "ArrowDown") focusItem(i + 1);
    else if (e.key === "ArrowUp") focusItem(i - 1);
    else if (e.key === "Home") focusItem(0);
    else if (e.key === "End") focusItem(items.length - 1);
    else if (e.key === "Escape") close();
    else if (e.key === "Tab") return setOpen(false);
    else return;
    e.preventDefault();
  };

  const pos =
    placement === "top-start"
      ? "bottom-full left-0 mb-2"
      : placement === "bottom-start"
        ? "top-full left-0 mt-2"
        : placement === "bottom-center"
          ? "top-full left-1/2 mt-2 -translate-x-1/2"
          : "top-full right-0 mt-2";

  return (
    <div ref={rootRef} className={className}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={`${id}-menu`}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className={`absolute z-50 min-w-[16rem] max-w-[min(22rem,calc(100vw-2rem))] rounded-card border-2 border-line bg-surface p-2 shadow-[0_4px_0_var(--border)] ${pos}`}
        >
          {items.map((item, i) => (
            <button
              key={item.key}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={item.disabled || undefined}
              onClick={() => {
                if (item.disabled) return;
                close(); // focus back on the menu button first, so a dialog opened next returns focus there
                item.onSelect?.();
              }}
              className={`flex min-h-[var(--target-min)] w-full items-center gap-3 rounded-tile px-3 py-2 text-left focus:bg-sky focus:outline-none focus-visible:outline-3 focus-visible:outline-offset-0 ${
                item.disabled ? "cursor-not-allowed text-disabled" : item.danger ? "text-error hover:bg-error-bg" : "hover:bg-sunken"
              }`}
            >
              {item.icon && <span aria-hidden="true" className="w-6 shrink-0 text-center text-h3">{item.icon}</span>}
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{item.label}</span>
                {item.hint && <span className="block text-small text-secondary">{item.hint}</span>}
              </span>
              {item.badge && (
                <span className="shrink-0 rounded-full border-2 border-line-strong px-2 text-small font-bold text-secondary">{item.badge}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
