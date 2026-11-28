import type { HTMLAttributes } from "react";

/** A card (§5): white, 2px border, solid bottom shadow, 24px radius. */
export function Card({ className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`rounded-card border-2 border-line bg-surface p-6 shadow-[0_4px_0_var(--border)] ${className}`} {...rest} />;
}
