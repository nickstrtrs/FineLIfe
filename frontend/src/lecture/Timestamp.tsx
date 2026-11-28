import { useT } from "../i18n/I18nProvider";
import { useSegmentStart } from "./LectureData";
import { showPlayer } from "./Player";
import { usePlayerControls, usePositionUnit } from "./PlayerContext";
import { formatPosition, positionWords, spokenPosition } from "./position";

type Props = { play?: boolean; label?: string } & ({ seconds: number; seg?: never } | { seg: number; seconds?: never });

/**
 * The one chip used everywhere (notes, glossary, quiz, flashcards, citations), so jumping
 * to the lecture behaves the same in every tab. `seconds` is a position (a time, or a page
 * for PDFs); `seg` is a transcript line, looked up in the transcript.
 */
export default function Timestamp({ seconds, seg, play = true, label }: Props) {
  const t = useT();
  const { seek } = usePlayerControls();
  const unit = usePositionUnit();
  const segStart = useSegmentStart(seg);
  const pos = seconds ?? segStart;
  if (pos === null || pos === undefined) return null;
  const goTo = positionWords(unit, t).goTo;
  const shown = formatPosition(pos, unit, t);
  // The accessible name starts with exactly what is visible (WCAG 2.5.3), then says it in words.
  const name = `${label ? `${label} ` : ""}${shown}, ${goTo.toLocaleLowerCase()} ${spokenPosition(pos, unit, t)}`;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation(); // chips sit inside clickable rows
        seek(pos, { play });
        showPlayer(); // the page (or video) is at the top: bring it into view to see it right away
      }}
      aria-label={name}
      title={`${goTo} ${shown}`}
      className="inline-flex min-h-[2rem] shrink-0 items-center gap-1 rounded-full border-2 border-line-strong bg-surface px-2.5 align-baseline text-small font-bold text-ink tabular-nums hover:border-blue hover:bg-sky"
    >
      {unit === "time" && <span aria-hidden="true">▶&#xFE0E;</span>}
      {label && <span>{label} </span>}
      {shown}
    </button>
  );
}
