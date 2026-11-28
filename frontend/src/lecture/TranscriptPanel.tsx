import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { LectureOut, SegmentOut } from "../api/types";
import { useT } from "../i18n/I18nProvider";
import { useA11y } from "../lib/accessibility";
import { textReady, useLectureData } from "./LectureData";
import { usePlayerControls, usePlayerTime, usePositionUnit } from "./PlayerContext";
import { formatPosition } from "./position";
import { findActiveIndex, findMatches, highlightParts } from "./transcript";

/**
 * The full text, following playback: highlights the line being spoken (or the page shown),
 * keeps it in view until the student scrolls away, searches, and jumps on click.
 */
export default function TranscriptPanel({ lecture }: { lecture: LectureOut }) {
  const t = useT();
  const { segments, error: loadError } = useLectureData();
  const ready = textReady(lecture);
  const isDoc = usePositionUnit() === "page";

  let body: ReactNode;
  if (!ready && lecture.status === "failed") {
    body = <Message tone="error">{isDoc ? t.transcript.couldNotReadPdf(lecture.error ?? "") : t.transcript.couldNotTranscribe(lecture.error ?? "")}</Message>;
  } else if (!ready) {
    body = <Message>{isDoc ? t.transcript.readingPdf : t.transcript.transcribing}</Message>;
  } else if (loadError) {
    body = <Message tone="error">{t.transcript.loadError(loadError)}</Message>;
  } else if (!segments) {
    body = <Message>{t.common.loading}</Message>;
  } else {
    body = <TranscriptView segments={segments} />;
  }

  return (
    <section aria-labelledby="transcript-heading" className="flex min-h-0 flex-col rounded-card border-2 border-line bg-surface shadow-[0_4px_0_var(--border)]">
      <h2 id="transcript-heading" className="sr-only">
        {isDoc ? t.transcript.headingPdf : t.transcript.heading}
      </h2>
      {body}
    </section>
  );
}

function Message({ children, tone }: { children: ReactNode; tone?: "error" }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`p-6 ${tone === "error" ? "text-error" : "text-secondary"}`}>
      {tone === "error" && <span aria-hidden="true">✗ </span>}
      {children}
    </p>
  );
}

function TranscriptView({ segments }: { segments: SegmentOut[] }) {
  const t = useT();
  const { settings } = useA11y();
  const { seek } = usePlayerControls();
  const { currentTime } = usePlayerTime();
  const scrollRef = useRef<HTMLOListElement>(null);
  const [following, setFollowing] = useState(true);
  const [query, setQuery] = useState("");
  const [matchPos, setMatchPos] = useState(0);

  const active = findActiveIndex(segments, currentTime);
  const matches = useMemo(() => findMatches(segments, query), [segments, query]);
  const matchSet = useMemo(() => new Set(matches), [matches]);
  const currentMatch = matches.length ? matches[Math.min(matchPos, matches.length - 1)] : -1;
  const smooth = !settings.calm && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const scrollToLine = useCallback(
    (idx: number, animate = true) => {
      const box = scrollRef.current;
      const el = box?.querySelector<HTMLElement>(`[data-idx="${idx}"]`);
      if (!box || !el) return;
      const top = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2;
      box.scrollTo({ top: Math.max(0, top), behavior: animate && smooth ? "smooth" : "auto" });
    },
    [smooth],
  );

  useEffect(() => {
    if (following && active >= 0) scrollToLine(active);
  }, [active, following, scrollToLine]);

  useEffect(() => {
    if (currentMatch >= 0) scrollToLine(currentMatch);
  }, [currentMatch, scrollToLine]);

  // Stop following when the student scrolls the text themselves (user input, not our own scrollTo).
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const stop = () => setFollowing(false);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) stop();
    };
    const onPointer = (e: PointerEvent) => e.target === box && stop();
    box.addEventListener("wheel", stop, { passive: true });
    box.addEventListener("touchmove", stop, { passive: true });
    box.addEventListener("keydown", onKey);
    box.addEventListener("pointerdown", onPointer);
    return () => {
      box.removeEventListener("wheel", stop);
      box.removeEventListener("touchmove", stop);
      box.removeEventListener("keydown", onKey);
      box.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  const onLineClick = useCallback(
    (seg: SegmentOut) => {
      seek(seg.start_s, { play: true });
      setFollowing(true);
    },
    [seek],
  );

  function onSearchChange(value: string) {
    setQuery(value);
    setMatchPos(0);
    if (value.trim()) setFollowing(false);
  }
  function step(delta: 1 | -1) {
    if (!matches.length) return;
    setMatchPos((p) => (Math.min(p, matches.length - 1) + delta + matches.length) % matches.length);
  }
  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      onSearchChange("");
      setFollowing(true);
    }
  }
  const backToNow = () => {
    setFollowing(true);
    if (active >= 0) scrollToLine(active, false);
  };
  const smallButton =
    "inline-flex min-h-[var(--target-min)] min-w-[var(--target-min)] items-center justify-center rounded-tile border-2 border-line-strong bg-surface font-bold hover:bg-sky disabled:text-disabled";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b-2 border-line p-3">
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t.transcript.search}</span>
          <input
            type="search"
            value={query}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder={t.transcript.searchPlaceholder}
            className="block min-h-[var(--target-min)] w-full rounded-tile border-2 border-line-input bg-surface px-3"
          />
        </label>
        {query.trim() && (
          <div className="flex items-center gap-2">
            <span aria-live="polite" className="min-w-[6ch] text-center text-small font-bold text-secondary tabular-nums">
              {matches.length ? t.transcript.matchOf(Math.min(matchPos, matches.length - 1) + 1, matches.length) : t.transcript.noMatches}
            </span>
            <button type="button" onClick={() => step(-1)} disabled={!matches.length} aria-label={t.transcript.prevMatch} className={smallButton}>
              <span aria-hidden="true">↑</span>
            </button>
            <button type="button" onClick={() => step(1)} disabled={!matches.length} aria-label={t.transcript.nextMatch} className={smallButton}>
              <span aria-hidden="true">↓</span>
            </button>
          </div>
        )}
      </div>

      <div className="relative min-h-0">
        <ol
          ref={scrollRef}
          tabIndex={0}
          aria-label={t.transcript.lines}
          className="relative h-[50dvh] overflow-y-auto overscroll-contain p-2 desk:h-[calc(100dvh-16rem)]"
        >
          {segments.map((seg) => (
            <Line key={seg.idx} seg={seg} active={seg.idx === active} query={matchSet.has(seg.idx) ? query : ""} currentMatch={seg.idx === currentMatch} onClick={onLineClick} />
          ))}
        </ol>
        {!following && active >= 0 && (
          <button
            type="button"
            onClick={backToNow}
            className="absolute bottom-3 left-1/2 inline-flex min-h-[var(--target-min)] -translate-x-1/2 items-center rounded-full bg-ink px-5 font-bold text-page shadow-[0_4px_0_var(--border-strong)]"
          >
            {t.transcript.backToNow}
          </button>
        )}
      </div>
    </>
  );
}

const Line = memo(function Line({
  seg,
  active,
  query,
  currentMatch,
  onClick,
}: {
  seg: SegmentOut;
  active: boolean;
  query: string;
  currentMatch: boolean;
  onClick: (seg: SegmentOut) => void;
}) {
  const t = useT();
  const unit = usePositionUnit();
  return (
    <li data-idx={seg.idx}>
      <button
        type="button"
        onClick={() => onClick(seg)}
        aria-current={active ? "true" : undefined}
        className={`flex w-full gap-3 rounded-tile border-l-4 px-3 py-2 text-left ${active ? "border-blue-dark bg-sky" : "border-transparent hover:bg-sunken"} ${
          currentMatch ? "outline-2 outline-offset-[-2px] outline-blue-dark outline-solid" : ""
        }`}
      >
        <span className="w-14 shrink-0 pt-0.5 text-small font-bold text-secondary tabular-nums">{formatPosition(seg.start_s, unit, t)}</span>
        <span>
          {highlightParts(seg.text, query).map((p, i) =>
            p.match ? (
              <mark key={i} className="rounded bg-yellow px-0.5 text-yellow-ink">
                {p.text}
              </mark>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
        </span>
      </button>
    </li>
  );
});
