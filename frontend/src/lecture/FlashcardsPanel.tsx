import { useMemo, useReducer, type KeyboardEvent } from "react";
import type { TopicOut } from "../api/types";
import { Button } from "../components/Button";
import { ProgressBar } from "../components/ProgressBar";
import { useT } from "../i18n/I18nProvider";
import { Empty } from "./Empty";
import { deckCards, deckReducer, newDeck } from "./notes";
import { usePositionUnit } from "./PlayerContext";
import { positionWords } from "./position";
import { ReadAloudButton } from "./ReadAloud";
import Timestamp from "./Timestamp";

/**
 * One card at a time. "Again" puts the card at the back so it comes back this session;
 * "Got it" removes it. Keyboard: Space/Enter flips, 1 or ← = again, 2 or → = got it.
 */
export default function FlashcardsPanel({ topics }: { topics: TopicOut[] }) {
  const t = useT();
  const unit = usePositionUnit();
  const cards = useMemo(() => deckCards(topics), [topics]);
  const byKey = useMemo(() => new Map(cards.map((c) => [c.key, c])), [cards]);
  const allKeys = useMemo(() => cards.map((c) => c.key), [cards]);
  const [deck, dispatch] = useReducer(deckReducer, allKeys, newDeck);

  if (cards.length === 0) return <Empty>{t.cards.none}</Empty>;

  const card = deck.queue.length ? byKey.get(deck.queue[0]) : undefined;
  const roundSize = deck.known.length + deck.queue.length;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button") && (e.key === " " || e.key === "Enter")) return;
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      dispatch({ type: "flip" });
    } else if (deck.flipped && (e.key === "1" || e.key === "ArrowLeft")) dispatch({ type: "again" });
    else if (deck.flipped && (e.key === "2" || e.key === "ArrowRight")) dispatch({ type: "got-it" });
  }

  if (!card) {
    return (
      <div className="rounded-card border-2 border-line bg-surface p-6 text-center shadow-[0_4px_0_var(--border)]" role="status">
        <p className="text-h3 font-extrabold">
          <span aria-hidden="true">🎉 </span>
          {roundSize === cards.length ? t.cards.doneAll(roundSize) : t.cards.done(roundSize)}
        </p>
        <p className="mt-1 text-secondary">{deck.again.length === 0 ? t.cards.allKnown : t.cards.neededAgain(deck.again.length)}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          {deck.again.length > 0 && <Button onClick={() => dispatch({ type: "restart", keys: deck.again })}>{t.cards.practiseAgain(deck.again.length)}</Button>}
          <Button variant="secondary" onClick={() => dispatch({ type: "restart", keys: allKeys })}>
            {t.cards.startOver}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div tabIndex={0} onKeyDown={onKeyDown} aria-label={t.cards.label} className="rounded-card">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-small text-secondary">
        <span className="font-bold tabular-nums">{t.cards.cardOf(deck.known.length + 1, roundSize, deck.known.length)}</span>
        <span className="max-sm:hidden">{t.cards.shortcuts}</span>
      </div>
      <ProgressBar value={deck.known.length} max={roundSize} label={t.cards.progress} />

      <button
        type="button"
        onClick={() => dispatch({ type: "flip" })}
        aria-label={deck.flipped ? t.cards.answerShown : t.cards.questionShown}
        className={`mt-4 flex min-h-[14rem] w-full flex-col items-center justify-center rounded-card border-2 p-6 text-center shadow-[0_4px_0_var(--border-strong)] ${
          deck.flipped ? "border-green-dark bg-success-bg" : "border-line-strong bg-surface hover:bg-sunken"
        }`}
      >
        <span className="caps text-small font-extrabold text-secondary">{deck.flipped ? t.cards.answer : t.cards.question}</span>
        <span aria-live="polite" className="mt-3 max-w-[50ch] text-h3 font-bold">
          {deck.flipped ? card.back : card.front}
        </span>
        {!deck.flipped && <span className="mt-4 text-small text-secondary">{t.cards.tapToShow}</span>}
      </button>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-2 text-small text-secondary">
          <Timestamp seg={card.line} label={positionWords(unit, t).findIt} play />
          <span className="break-words">{card.topicTitle}</span>
          <ReadAloudButton text={deck.flipped ? card.back : card.front} />
        </span>
        {deck.flipped ? (
          <span className="flex gap-3">
            <Button variant="secondary" onClick={() => dispatch({ type: "again" })}>
              {t.cards.again}
            </Button>
            <Button onClick={() => dispatch({ type: "got-it" })}>{t.cards.gotIt}</Button>
          </span>
        ) : (
          <Button onClick={() => dispatch({ type: "flip" })}>{t.cards.showAnswer}</Button>
        )}
      </div>
    </div>
  );
}
