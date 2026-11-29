// "How was this lecture?": 3 stars under the notes. Hovering (or focusing) a star fills it and the
// ones before it; a click sends the rating, the stars go away and a small "thanks" pops up for a
// moment. Asked once per lecture (this browser).

import { useEffect, useState } from "react";
import { api } from "../api/client";
import { friendlyError } from "../api/errors";
import { useI18n } from "../i18n/I18nProvider";
import { announce } from "../lib/a11y";
import { storage } from "../lib/storage";

const STARS = [1, 2, 3] as const;
const ratedKey = (id: string) => `rated:${id}`;

export default function LectureRating({ lectureId }: { lectureId: string }) {
  const { t } = useI18n();
  const [rated, setRated] = useState(() => storage.get<number | null>(ratedKey(lectureId), null, (v): v is number => typeof v === "number"));
  const [hover, setHover] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thanks, setThanks] = useState(false);
  useEffect(() => {
    if (!thanks) return;
    const timer = window.setTimeout(() => setThanks(false), 2500);
    return () => window.clearTimeout(timer);
  }, [thanks]);

  if (thanks) {
    return (
      <p className="thanks-pop mx-auto mt-6 w-fit rounded-full border-2 border-success bg-success-bg px-5 py-2 font-bold text-success shadow-[0_4px_0_var(--border)]">
        <span aria-hidden="true">🎉 </span>
        {t.lp.rateThanks}
      </p>
    );
  }
  if (rated !== null) return null;

  const rate = async (n: number) => {
    setBusy(true);
    setError(null);
    try {
      await api.feedback(lectureId, n);
      storage.set(ratedKey(lectureId), n);
      announce(t.lp.rateThanks);
      setRated(n);
      setThanks(true);
    } catch (e) {
      setError(friendlyError(t, e).message);
      setBusy(false);
    }
  };

  return (
    <div
      role="group"
      aria-labelledby="rate-question"
      className="mx-auto mt-6 grid w-fit justify-items-center gap-3 rounded-card border-2 border-line bg-surface px-6 py-4 shadow-[0_4px_0_var(--border)]"
    >
      <p id="rate-question" className="font-bold">
        {t.lp.rateQuestion}
      </p>
      <div className="flex gap-2" onMouseLeave={() => setHover(0)}>
        {STARS.map((n) => (
          <button
            key={n}
            type="button"
            aria-label={t.lp.rateStar(n)}
            title={t.lp.rateStar(n)}
            disabled={busy}
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(n)}
            onBlur={() => setHover(0)}
            onClick={() => void rate(n)}
            className="grid min-h-[var(--target-min)] min-w-[var(--target-min)] place-items-center rounded-tile transition-transform duration-150 hover:scale-110 focus-visible:scale-110 disabled:opacity-60"
          >
            <Star filled={n <= hover} />
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-small text-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** Outlined when empty, yellow when filled; the dark outline keeps it visible on the cream (3:1). */
function Star({ filled }: { filled: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`h-10 w-10 transition-colors duration-150 ${filled ? "fill-yellow stroke-yellow-ink" : "fill-transparent stroke-line-input"}`}
      strokeWidth={1.5}
      strokeLinejoin="round"
    >
      <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" />
    </svg>
  );
}
