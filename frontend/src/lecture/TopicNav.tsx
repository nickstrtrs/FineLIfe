import { useEffect, useRef } from "react";
import type { TopicOut } from "../api/types";
import { useT } from "../i18n/I18nProvider";
import { topicAtTime } from "./notes";
import { usePlayerTime, usePositionUnit } from "./PlayerContext";
import { formatPosition } from "./position";
import Timestamp from "./Timestamp";

/** Pick one topic or all of them; the one playing (or on the page shown) is marked. */
export default function TopicNav({ topics, selected, onSelect }: { topics: TopicOut[]; selected: number | null; onSelect: (idx: number | null) => void }) {
  const t = useT();
  const unit = usePositionUnit();
  const { currentTime } = usePlayerTime();
  const playing = topicAtTime(topics, currentTime);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  const chip = (active: boolean) =>
    `inline-flex min-h-[var(--target-min)] shrink-0 items-center gap-2 rounded-full border-2 px-4 font-bold whitespace-nowrap ${
      active ? "border-blue bg-sky text-ink" : "border-line-strong bg-surface hover:bg-sunken"
    }`;

  return (
    <div ref={listRef} role="group" aria-label={t.topics.label} className="-mx-1 flex gap-2 overflow-x-auto px-1 pt-1 pb-3">
      <button type="button" aria-pressed={selected === null} onClick={() => onSelect(null)} className={chip(selected === null)}>
        {t.topics.all}
      </button>
      {topics.map((topic) => (
        <button key={topic.idx} type="button" aria-pressed={selected === topic.idx} onClick={() => onSelect(topic.idx)} title={topic.one_line} className={chip(selected === topic.idx)}>
          {topic.idx + 1}. {topic.title}
          <span className="font-normal text-secondary tabular-nums">{formatPosition(topic.start_s, unit, t)}</span>
          {playing === topic.idx && (
            <span role="img" className="inline-block h-2.5 w-2.5 rounded-full bg-blue-dark" aria-label={unit === "page" ? t.topics.onPage : t.topics.playingNow} />
          )}
        </button>
      ))}
    </div>
  );
}

/**
 * The lecture's topics as a vertical list (the wide layout's left column, under the player):
 * pick one to study it alone, or "All topics"; the ▶ chip jumps the player to where it starts.
 */
export function TopicList({ topics, selected, onSelect }: { topics: TopicOut[]; selected: number | null; onSelect: (idx: number | null) => void }) {
  const t = useT();
  const unit = usePositionUnit();
  const { currentTime } = usePlayerTime();
  const playing = topicAtTime(topics, currentTime);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const row = (active: boolean) =>
    `flex min-h-[var(--target-min)] w-full min-w-0 flex-1 items-start gap-3 rounded-tile px-3 py-2 text-left ${
      active ? "bg-sky font-bold text-ink ring-2 ring-blue" : "hover:bg-sunken"
    }`;

  return (
    <nav aria-label={t.topics.label} className="flex min-h-0 flex-col rounded-card border-2 border-line bg-surface shadow-[0_4px_0_var(--border)]">
      <h2 className="px-4 pt-3 pb-2 text-h3 font-extrabold">{t.topics.label}</h2>
      <ul ref={listRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">
        <li>
          <button type="button" aria-pressed={selected === null} onClick={() => onSelect(null)} className={row(selected === null)}>
            <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sunken text-small font-extrabold">
              ☰
            </span>
            <span className="py-0.5 font-bold">{t.topics.all}</span>
          </button>
        </li>
        {topics.map((topic) => (
          <li key={topic.idx} className="flex items-start gap-1">
            <button type="button" aria-pressed={selected === topic.idx} onClick={() => onSelect(topic.idx)} className={row(selected === topic.idx)}>
              <span
                aria-hidden="true"
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-small font-extrabold tabular-nums ${
                  playing === topic.idx ? "bg-blue-dark text-white" : "bg-sunken"
                }`}
              >
                {topic.idx + 1}
              </span>
              <span className="min-w-0 py-0.5">
                <span className="block font-bold break-words">{topic.title}</span>
                {playing === topic.idx && (
                  <span className="block text-small font-normal text-secondary">{unit === "page" ? t.topics.onPage : t.topics.playingNow}</span>
                )}
              </span>
            </button>
            <span className="shrink-0 pt-2">
              <Timestamp seconds={topic.start_s} />
            </span>
          </li>
        ))}
      </ul>
    </nav>
  );
}
