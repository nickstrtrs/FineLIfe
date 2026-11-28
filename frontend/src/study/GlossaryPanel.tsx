import { useMemo, useState } from "react";
import type { Topic } from "../api.ts";
import Timestamp from "../components/Timestamp.tsx";
import { glossaryEntries } from "./notes.ts";
import { Empty } from "./Empty.tsx";

/** Every key term in the lecture, A–Z, with where it first came up. */
export default function GlossaryPanel({ topics }: { topics: Topic[] }) {
  const [filter, setFilter] = useState("");
  const entries = useMemo(() => glossaryEntries(topics, filter), [topics, filter]);
  const total = useMemo(() => glossaryEntries(topics).length, [topics]);

  if (total === 0) return <Empty>No glossary terms yet.</Empty>;

  return (
    <div>
      <div className="mb-3 flex items-center gap-3">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Filter terms</span>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter terms"
            className="w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-sm"
          />
        </label>
        <span aria-live="polite" className="text-sm whitespace-nowrap text-neutral-600 tabular-nums">
          {entries.length === total ? `${total} terms` : `${entries.length} of ${total}`}
        </span>
      </div>

      {entries.length === 0 ? (
        <Empty>No terms match “{filter.trim()}”.</Empty>
      ) : (
        <dl className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
          {entries.map((g) => (
            <div key={`${g.topicIdx}-${g.term}`} className="p-4">
              <dt className="font-semibold">{g.term}</dt>
              <dd className="mt-1 leading-relaxed">{g.definition}</dd>
              <dd className="mt-2 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                <Timestamp seg={g.line} label="First mentioned" />
                <span>in {g.topicTitle}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
