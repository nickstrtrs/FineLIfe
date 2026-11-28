import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { getTranscript, type Lecture, type Segment } from "../api.ts";
import { formatDuration } from "../format.ts";
import { usePlayerControls, usePlayerTime } from "../player/PlayerContext.tsx";
import { findActiveIndex, findMatches, highlightParts } from "./transcript.ts";

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Full transcript that follows playback: highlights the line being spoken,
 * keeps it in view (until the user scrolls away), searches, and seeks on click.
 */
export default function TranscriptPanel({ lecture }: { lecture: Pick<Lecture, "id" | "status" | "error" | "jobs"> }) {
  const [segments, setSegments] = useState<Segment[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // The transcript exists once transcription is done, even while notes are still
  // being written (or if writing them failed). The Study page polls while processing.
  const transcribed = lecture.jobs.some((j) => j.stage === "transcribe" && j.status === "done");

  useEffect(() => {
    if (!transcribed) return;
    let cancelled = false;
    getTranscript(lecture.id).then(
      (t) => !cancelled && setSegments(t.segments),
      (e: Error) => !cancelled && setLoadError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, [lecture.id, transcribed]);

  let body: React.ReactNode;
  if (!transcribed && lecture.status === "failed") {
    body = <Message tone="error">This lecture couldn’t be transcribed: {lecture.error}</Message>;
  } else if (!transcribed) {
    body = <Message>Transcribing… the transcript will appear here when it’s ready.</Message>;
  } else if (loadError) {
    body = <Message tone="error">Could not load the transcript: {loadError}</Message>;
  } else if (!segments) {
    body = <Message>Loading transcript…</Message>;
  } else {
    body = <TranscriptView segments={segments} />;
  }

  return (
    <section aria-labelledby="transcript-heading" className="flex min-h-0 flex-col rounded-xl border border-neutral-200 bg-white">
      <h2 id="transcript-heading" className="sr-only">
        Transcript
      </h2>
      {body}
    </section>
  );
}

function Message({ children, tone }: { children: React.ReactNode; tone?: "error" }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`p-6 text-sm ${tone === "error" ? "text-red-700" : "text-neutral-600"}`}>
      {children}
    </p>
  );
}

function TranscriptView({ segments }: { segments: Segment[] }) {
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

  const scrollToLine = useCallback((idx: number, smooth = true) => {
    const box = scrollRef.current;
    const el = box?.querySelector<HTMLElement>(`[data-idx="${idx}"]`);
    if (!box || !el) return;
    const top = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2;
    box.scrollTo({ top: Math.max(0, top), behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto" });
  }, []);

  // Follow playback.
  useEffect(() => {
    if (following && active >= 0) scrollToLine(active);
  }, [active, following, scrollToLine]);

  // Jump to the current search match.
  useEffect(() => {
    if (currentMatch >= 0) scrollToLine(currentMatch);
  }, [currentMatch, scrollToLine]);

  // Stop following when the user scrolls the transcript themselves.
  // (Listen for user input, not `scroll`: our own scrollTo fires `scroll` too.)
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const stop = () => setFollowing(false);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) stop();
    };
    const onPointer = (e: PointerEvent) => e.target === box && stop(); // dragging the scrollbar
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
    (seg: Segment) => {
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

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 p-3">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search the transcript</span>
          <input
            type="search"
            value={query}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder="Search transcript"
            className="w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-sm"
          />
        </label>
        {query.trim() && (
          <div className="flex items-center gap-1 text-sm">
            <span aria-live="polite" className="min-w-16 text-center tabular-nums text-neutral-600">
              {matches.length ? `${Math.min(matchPos, matches.length - 1) + 1} / ${matches.length}` : "No matches"}
            </span>
            <button type="button" onClick={() => step(-1)} disabled={!matches.length} aria-label="Previous match" className="rounded-md border border-neutral-300 px-2 py-1 disabled:opacity-40">
              ↑
            </button>
            <button type="button" onClick={() => step(1)} disabled={!matches.length} aria-label="Next match" className="rounded-md border border-neutral-300 px-2 py-1 disabled:opacity-40">
              ↓
            </button>
          </div>
        )}
      </div>

      <div className="relative min-h-0">
        <ol
          ref={scrollRef}
          tabIndex={0}
          aria-label="Transcript lines"
          className="relative h-[50dvh] overflow-y-auto overscroll-contain p-2 focus-visible:outline-2 focus-visible:outline-amber-500 lg:h-[calc(100dvh-14rem)]"
        >
          {segments.map((seg) => (
            <Line
              key={seg.idx}
              seg={seg}
              active={seg.idx === active}
              query={matchSet.has(seg.idx) ? query : ""}
              currentMatch={seg.idx === currentMatch}
              onClick={onLineClick}
            />
          ))}
        </ol>
        {!following && active >= 0 && (
          <button
            type="button"
            onClick={backToNow}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-neutral-900 px-4 py-1.5 text-sm text-white shadow-lg"
          >
            ↓ Back to now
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
  seg: Segment;
  active: boolean;
  query: string;
  currentMatch: boolean;
  onClick: (seg: Segment) => void;
}) {
  return (
    <li data-idx={seg.idx}>
      <button
        type="button"
        onClick={() => onClick(seg)}
        aria-current={active ? "true" : undefined}
        className={`flex w-full gap-3 rounded-lg border-l-4 px-3 py-2 text-left leading-relaxed transition-colors ${
          active ? "border-amber-500 bg-amber-50" : "border-transparent hover:bg-neutral-50"
        } ${currentMatch ? "ring-2 ring-amber-400" : ""}`}
      >
        <span className="w-12 shrink-0 pt-0.5 font-mono text-xs tabular-nums text-neutral-500">{formatDuration(seg.start_s)}</span>
        <span>
          {highlightParts(seg.text, query).map((p, i) =>
            p.match ? (
              <mark key={i} className="rounded bg-yellow-200 px-0.5">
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
