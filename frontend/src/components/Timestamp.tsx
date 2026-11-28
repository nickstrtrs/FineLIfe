import { formatDuration } from "../format.ts";
import { usePlayerControls } from "../player/PlayerContext.tsx";

function spoken(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h && `${h} hour${h > 1 ? "s" : ""}`, m && `${m} minute${m > 1 ? "s" : ""}`, `${sec} second${sec === 1 ? "" : "s"}`]
    .filter(Boolean)
    .join(" ");
}

/**
 * The one chip used everywhere (notes, glossary, quiz, citations) so seeking
 * behaves the same in every tab. Later phases add a `seg` variant that looks
 * the time up from the transcript.
 */
export default function Timestamp({ seconds, play = true }: { seconds: number; play?: boolean }) {
  const { seek } = usePlayerControls();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation(); // chips sit inside clickable rows
        seek(seconds, { play });
      }}
      aria-label={`Play from ${spoken(seconds)}`}
      title={`Play from ${formatDuration(seconds)}`}
      className="inline-flex shrink-0 items-center rounded-md bg-neutral-100 px-1.5 py-0.5 font-mono text-xs tabular-nums text-neutral-700 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-500"
    >
      ▶&#xFE0E; {formatDuration(seconds)}
    </button>
  );
}
