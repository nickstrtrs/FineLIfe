import { useMemo, useState } from "react";
import type { TopicOut } from "../api/types";
import { useT } from "../i18n/I18nProvider";
import { Empty } from "./Empty";
import { glossaryEntries } from "./notes";
import Timestamp from "./Timestamp";

/** Every key term in the lecture, A–Z, with where it first came up. */
export default function GlossaryPanel({ topics }: { topics: TopicOut[] }) {
  const t = useT();
  const [filter, setFilter] = useState("");
  const entries = useMemo(() => glossaryEntries(topics, filter), [topics, filter]);
  const total = useMemo(() => glossaryEntries(topics).length, [topics]);

  if (total === 0) return <Empty>{t.glossary.none}</Empty>;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t.glossary.filter}</span>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t.glossary.filter}
            className="block min-h-[var(--target-min)] w-full rounded-tile border-2 border-line-input bg-surface px-3"
          />
        </label>
        <span aria-live="polite" className="font-bold whitespace-nowrap text-secondary tabular-nums">
          {entries.length === total ? t.glossary.count(total) : t.glossary.countOf(entries.length, total)}
        </span>
      </div>

      {entries.length === 0 ? (
        <Empty>{t.glossary.noMatch(filter.trim())}</Empty>
      ) : (
        <dl className="divide-y-2 divide-line rounded-card border-2 border-line bg-surface shadow-[0_4px_0_var(--border)]">
          {entries.map((g) => (
            <div key={`${g.topicIdx}-${g.term}`} className="p-5">
              <dt className="text-h3 font-extrabold">{g.term}</dt>
              <dd className="mt-1 max-w-[70ch]">{g.definition}</dd>
              <dd className="mt-3 flex flex-wrap items-center gap-2 text-small text-secondary">
                <Timestamp seg={g.line} label={t.glossary.firstMentioned} />
                <span>{t.glossary.inTopic(g.topicTitle)}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
