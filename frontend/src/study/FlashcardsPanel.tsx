import { useMemo, useReducer, type KeyboardEvent } from "react";
import type { Topic } from "../api.ts";
import Timestamp from "../components/Timestamp.tsx";
import { deckCards, deckReducer, newDeck } from "./notes.ts";
import { Empty } from "./Empty.tsx";

/**
 * One card at a time. "Again" puts the card at the back of the pile so it comes
 * back this session; "Got it" removes it. Keyboard: Space/Enter flips,
 * 1 or ← = Again, 2 or → = Got it.
 */
export default function FlashcardsPanel({ topics }: { topics: Topic[] }) {
  const cards = useMemo(() => deckCards(topics), [topics]);
  const byKey = useMemo(() => new Map(cards.map((c) => [c.key, c])), [cards]);
  const allKeys = useMemo(() => cards.map((c) => c.key), [cards]);
  const [deck, dispatch] = useReducer(deckReducer, allKeys, newDeck);

  if (cards.length === 0) return <Empty>No flashcards yet.</Empty>;

  const card = deck.queue.length ? byKey.get(deck.queue[0]) : undefined;
  // This round's size: the whole deck, or just the cards being practised again.
  const roundSize = deck.known.length + deck.queue.length;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button") && (e.key === " " || e.key === "Enter")) return; // let buttons work
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      dispatch({ type: "flip" });
    } else if (deck.flipped && (e.key === "1" || e.key === "ArrowLeft")) {
      dispatch({ type: "again" });
    } else if (deck.flipped && (e.key === "2" || e.key === "ArrowRight")) {
      dispatch({ type: "got-it" });
    }
  }

  if (!card) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-6 text-center" role="status">
        <p className="text-lg font-semibold">
          Done: you went through {roundSize === cards.length ? "all " : ""}
          {roundSize} card{roundSize === 1 ? "" : "s"}.
        </p>
        <p className="mt-1 text-neutral-600">
          {deck.again.length === 0
            ? "You knew every card the first time."
            : `${deck.again.length} card${deck.again.length === 1 ? "" : "s"} needed another go.`}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {deck.again.length > 0 && (
            <button onClick={() => dispatch({ type: "restart", keys: deck.again })} className="rounded-lg bg-neutral-900 px-4 py-2 text-white">
              Practise those {deck.again.length} again
            </button>
          )}
          <button onClick={() => dispatch({ type: "restart", keys: allKeys })} className="rounded-lg border border-neutral-300 px-4 py-2">
            Start over
          </button>
        </div>
      </div>
    );
  }

  return (
    // Focusable container so the keyboard shortcuts work after clicking anywhere on the card area.
    <div tabIndex={0} onKeyDown={onKeyDown} aria-label="Flashcards" className="rounded-xl focus-visible:outline-2 focus-visible:outline-amber-500">
      <div className="mb-2 flex items-center justify-between text-sm text-neutral-600">
        <span className="tabular-nums">
          Card {deck.known.length + 1} of {roundSize} · {deck.known.length} known
        </span>
        <span className="hidden sm:inline">Space: flip · 1: again · 2: got it</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-200">
        <div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${(deck.known.length / roundSize) * 100}%` }} />
      </div>

      <button
        type="button"
        onClick={() => dispatch({ type: "flip" })}
        aria-label={deck.flipped ? "Answer shown. Activate to show the question" : "Question shown. Activate to show the answer"}
        className={`mt-3 flex min-h-48 w-full flex-col items-center justify-center rounded-xl border-2 p-6 text-center transition-colors ${
          deck.flipped ? "border-emerald-300 bg-emerald-50" : "border-neutral-200 bg-white hover:bg-neutral-50"
        }`}
      >
        <span className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">{deck.flipped ? "Answer" : "Question"}</span>
        <span aria-live="polite" className="mt-2 text-xl leading-relaxed">
          {deck.flipped ? card.back : card.front}
        </span>
        {!deck.flipped && <span className="mt-4 text-sm text-neutral-500">Tap to show the answer</span>}
      </button>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs text-neutral-500">
          <Timestamp seg={card.line} label="Hear it" play />
          <span className="truncate">{card.topicTitle}</span>
        </span>
        {deck.flipped ? (
          <span className="flex gap-2">
            <button onClick={() => dispatch({ type: "again" })} className="rounded-lg border border-neutral-300 px-4 py-2">
              Again
            </button>
            <button onClick={() => dispatch({ type: "got-it" })} className="rounded-lg bg-emerald-600 px-4 py-2 text-white">
              Got it
            </button>
          </span>
        ) : (
          <button onClick={() => dispatch({ type: "flip" })} className="rounded-lg bg-neutral-900 px-4 py-2 text-white">
            Show answer
          </button>
        )}
      </div>
    </div>
  );
}
