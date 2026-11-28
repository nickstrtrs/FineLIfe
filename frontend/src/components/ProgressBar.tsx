/** A thick, rounded progress bar (§6) with the full progressbar ARIA contract. */
export function ProgressBar({ value, max = 100, label, thick = true, className = "" }: { value: number; max?: number; label: string; thick?: boolean; className?: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      className={`w-full overflow-hidden rounded-full bg-[var(--progress-track)] ${thick ? "h-4" : "h-3"} ${className}`}
    >
      <div className="h-full rounded-full bg-[var(--progress-fill)] transition-[width] duration-200 ease-out" style={{ width: `${pct}%` }} />
    </div>
  );
}
