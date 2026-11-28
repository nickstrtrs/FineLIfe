import { useEffect, useRef } from "react";
import type { Topic } from "../api.ts";
import { formatDuration } from "../format.ts";
import { usePlayerTime } from "../player/PlayerContext.tsx";
import { topicAtTime } from "../study/notes.ts";

/** "All topics" + one button per topic; marks the topic playing now. */
export default function TopicNav({
  topics,
  selected,
  onSelect,
}: {
  topics: Topic[];
  selected: number | null;
  onSelect: (idx: number | null) => void;
}) {
  const { currentTime } = usePlayerTime();
  const playing = topicAtTime(topics, currentTime);
  const listRef = useRef<HTMLDivElement>(null);

  // Keep the selected chip visible in the horizontal strip.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  const chip = (active: boolean) =>
    `shrink-0 rounded-full border px-3 py-1 text-sm whitespace-nowrap ${
      active ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 bg-white hover:bg-neutral-50"
    }`;

  return (
    <div ref={listRef} role="group" aria-label="Choose a topic" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
      <button type="button" aria-pressed={selected === null} onClick={() => onSelect(null)} className={chip(selected === null)}>
        All topics
      </button>
      {topics.map((t) => (
        <button
          key={t.idx}
          type="button"
          aria-pressed={selected === t.idx}
          onClick={() => onSelect(t.idx)}
          title={t.one_line}
          className={chip(selected === t.idx)}
        >
          {t.idx + 1}. {t.title}
          <span className="ml-1.5 tabular-nums opacity-70">{formatDuration(t.start_s)}</span>
          {playing === t.idx && (
            <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-amber-500 align-middle" aria-label="playing now" />
          )}
        </button>
      ))}
    </div>
  );
}
