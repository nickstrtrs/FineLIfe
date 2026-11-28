import { formatDuration } from "../format.ts";
import { usePlayerControls } from "../player/PlayerContext.tsx";
import { useSegmentStart } from "../study/StudyData.tsx";

function spoken(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h && `${h} hour${h > 1 ? "s" : ""}`, m && `${m} minute${m > 1 ? "s" : ""}`, `${sec} second${sec === 1 ? "" : "s"}`]
    .filter(Boolean)
    .join(" ");
}

type Props = { play?: boolean; label?: string } & ({ seconds: number; seg?: never } | { seg: number; seconds?: never });

/**
 * The one chip used everywhere (notes, glossary, quiz, flashcards, citations),
 * so seeking behaves the same in every tab. Give it `seconds`, or `seg` (a
 * transcript line number) to look the time up from the transcript.
 */
export default function Timestamp({ seconds, seg, play = true, label }: Props) {
  const { seek } = usePlayerControls();
  const segStart = useSegmentStart(seg);
  const t = seconds ?? segStart;
  if (t === null || t === undefined) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation(); // chips sit inside clickable rows
        seek(t, { play });
      }}
      aria-label={label ? `${label}: play from ${spoken(t)}` : `Play from ${spoken(t)}`}
      title={`Play from ${formatDuration(t)}`}
      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-neutral-100 px-1.5 py-0.5 align-baseline font-mono text-xs tabular-nums text-neutral-700 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-500"
    >
      <span aria-hidden>▶&#xFE0E;</span>
      {label && <span className="font-sans">{label}</span>}
      {formatDuration(t)}
    </button>
  );
}
