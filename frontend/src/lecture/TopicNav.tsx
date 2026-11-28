import { useEffect, useRef } from "react";
import type { TopicOut } from "../api/types";
import { useT } from "../i18n/I18nProvider";
import { topicAtTime } from "./notes";
import { usePlayerTime, usePositionUnit } from "./PlayerContext";
import { formatPosition } from "./position";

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

