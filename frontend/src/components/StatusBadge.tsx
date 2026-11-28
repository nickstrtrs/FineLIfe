import type { LectureStatus } from "../api/types";
import { useT } from "../i18n/I18nProvider";
import { Spinner } from "./Spinner";

/** A lecture's status as icon + text (never colour alone). */
export function StatusBadge({ status, compact = false }: { status: LectureStatus; compact?: boolean }) {
  const t = useT();
  const text = t.status[status];
  const tone =
    status === "ready" ? "bg-success-bg text-success" : status === "failed" ? "bg-error-bg text-error" : "bg-sky text-ink";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-bold ${tone} ${compact ? "px-2 py-0.5 text-small" : "px-3 py-1 text-small"}`}>
      {status === "ready" ? <span aria-hidden="true">✓</span> : status === "failed" ? <span aria-hidden="true">✗</span> : <Spinner className="h-4 w-4" />}
      {text}
    </span>
  );
}
