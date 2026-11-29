import { useEffect, useMemo, useReducer, useState, type KeyboardEvent } from "react";
import type { TopicOut } from "../api/types";
import { Button } from "../components/Button";
import { ProgressBar } from "../components/ProgressBar";
import { useT } from "../i18n/I18nProvider";
import { Empty } from "./Empty";
import { deckCards, deckReducer, newDeck, type Card, type DeckAction, type DeckState } from "./notes";
import { usePositionUnit } from "./PlayerContext";
import { positionWords } from "./position";
import { ReadAloudButton } from "./ReadAloud";
import Timestamp from "./Timestamp";

/**
 * The deck plus what the animation needs: `turn` counts moves (so the card remounts and slides
 * in even when the same card comes back), `dir` is where the old card went, `leaving` is that card.
 * Purely visual: the deck itself changes at once, whoever dispatches.
 */
type Dir = "left" | "right" | "up";
interface View {
  deck: DeckState;
  turn: number;
  dir: Dir | null;
  leaving: { key: string; flipped: boolean } | null;
}

const initView = (keys: readonly string[]): View => ({ deck: newDeck(keys), turn: 0, dir: null, leaving: null });

function viewReducer(view: View, action: DeckAction): View {
  const deck = deckReducer(view.deck, action);
  if (deck === view.deck) return view;
  if (action.type === "flip") return { ...view, deck };
  const current = view.deck.queue[0];
  const dir: Dir = action.type === "got-it" ? "right" : action.type === "again" ? "left" : "up";
  const leaving = action.type === "restart" || current === undefined ? null : { key: current, flipped: view.deck.flipped };
  return { deck, turn: view.turn + 1, dir, leaving };
}

/** The new card comes in from the side opposite to where the old one went. */
const ENTER: Record<Dir, string> = { right: "card-enter-from-left", left: "card-enter-from-right", up: "card-enter-up" };
/** Longest animation (0.4s) plus a margin: removes the outgoing card even if animationend never fires. */
const LEAVE_FALLBACK_MS = 700;

function Face({ side, card, hidden, className = "" }: { side: "front" | "back"; card: Card; hidden?: boolean; className?: string }) {
  const t = useT();
  const back = side === "back";
  return (
    <span
      aria-hidden={hidden || undefined}
      className={`flex flex-col items-center justify-center rounded-card border-2 p-6 text-center shadow-[0_4px_0_var(--border-strong)] ${
        back ? "border-green-dark bg-success-bg" : "border-line-strong bg-surface"
      } ${className}`}
    >
      <span className="caps text-small font-extrabold text-secondary">{back ? t.cards.answer : t.cards.question}</span>
      <span className="mt-3 max-w-[50ch] text-h3 font-bold">{back ? card.back : card.front}</span>
      {!back && <span className="mt-4 text-small text-secondary">{t.cards.tapToShow}</span>}
    </span>
  );
}

/**
 * One card at a time. "Again" puts the card at the back so it comes back this session;
 * "Got it" removes it. Keyboard: Space/Enter flips, 1 or ← = again, 2 or → = got it.
 * The card turns over in 3D, and slides out towards the side of the answer (← again, → got it)
 * while the next slides in; instant in calm mode / reduced motion.
 */
export default function FlashcardsPanel({ topics }: { topics: TopicOut[] }) {
  const t = useT();
  const unit = usePositionUnit();
  const cards = useMemo(() => deckCards(topics), [topics]);
  const byKey = useMemo(() => new Map(cards.map((c) => [c.key, c])), [cards]);
  const allKeys = useMemo(() => cards.map((c) => c.key), [cards]);
  const [view, dispatch] = useReducer(viewReducer, allKeys, initView);
  const [settledTurn, setSettledTurn] = useState(0);
  const deck = view.deck;

  useEffect(() => {
    if (!view.leaving) return;
    const id = setTimeout(() => setSettledTurn(view.turn), LEAVE_FALLBACK_MS);
    return () => clearTimeout(id);
  }, [view.turn, view.leaving]);

  if (cards.length === 0) return <Empty>{t.cards.none}</Empty>;

  const card = deck.queue.length ? byKey.get(deck.queue[0]) : undefined;
  const roundSize = deck.known.length + deck.queue.length;
  const leavingCard = view.leaving && settledTurn !== view.turn ? byKey.get(view.leaving.key) : undefined;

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
      <div className="card-enter-up rounded-card border-2 border-line bg-surface p-6 text-center shadow-[0_4px_0_var(--border)]" role="status">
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

      {/* Clips the cards sliding off sideways; the padding keeps the focus ring inside the clip. */}
      <div className="relative -mx-2 mt-4 overflow-x-clip px-2">
        {leavingCard && view.leaving && (
          <div
            aria-hidden="true"
            onAnimationEnd={() => setSettledTurn(view.turn)}
            className={`pointer-events-none absolute inset-y-0 inset-x-2 ${view.dir === "left" ? "card-exit-to-left" : "card-exit-to-right"}`}
          >
            <Face side={view.leaving.flipped ? "back" : "front"} card={leavingCard} className="h-full overflow-hidden" />
          </div>
        )}
        <div key={`${card.key}-${view.turn}`} className={view.turn > 0 && view.dir ? ENTER[view.dir] : undefined}>
          <button
            type="button"
            onClick={() => dispatch({ type: "flip" })}
            aria-label={deck.flipped ? t.cards.answerShown : t.cards.questionShown}
            className="group card-scene block w-full rounded-card"
          >
            <span className={`card-flip min-h-[14rem] ${deck.flipped ? "is-flipped" : ""}`}>
              <Face side="front" card={card} hidden={deck.flipped} className="card-face group-hover:bg-sunken" />
              <Face side="back" card={card} hidden={!deck.flipped} className="card-face card-face-back" />
            </span>
          </button>
        </div>
      </div>
      <span aria-live="polite" className="sr-only">
        {deck.flipped ? card.back : card.front}
      </span>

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
