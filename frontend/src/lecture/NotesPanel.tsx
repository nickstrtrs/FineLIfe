import { useState } from "react";
import type { LectureStatus, TopicOut } from "../api/types";
import { useT } from "../i18n/I18nProvider";
import { useProfile } from "../lib/profile";
import AdaptPanel from "./AdaptPanel";
import { Empty } from "./Empty";
import { useLectureData } from "./LectureData";
import { topicAtTime } from "./notes";
import { usePlayerTime, usePositionUnit } from "./PlayerContext";
import { formatRange, positionWords } from "./position";
import { ReadAloudButton } from "./ReadAloud";
import { slidesInTopic } from "./slides";
import { SlideThumbs } from "./SlidesPanel";
import Timestamp from "./Timestamp";

/** Each topic: summary and key points (each links to where it was said), its slides, and "Explain with …". */
export default function NotesPanel({ topics, allTopics, status }: { topics: TopicOut[]; allTopics: TopicOut[]; status: LectureStatus }) {
  const t = useT();
  const unit = usePositionUnit();
  const { currentTime } = usePlayerTime();
  const playing = topicAtTime(allTopics, currentTime);
  const { slides } = useLectureData();
  const { profile } = useProfile();
  const interest = profile.interests[0] ?? "";
  const [explaining, setExplaining] = useState<ReadonlySet<number>>(new Set());
  const toggle = (idx: number) =>
    setExplaining((s) => {
      const next = new Set(s);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });

  if (topics.length === 0) return <Empty>{t.notes.noTopics}</Empty>;

  return (
    <div className="space-y-5">
      {topics.map((topic) => {
        const topicSlides = slides ? slidesInTopic(slides, topic) : [];
        const readText = topic.notes ? [topic.title, topic.notes.summary, ...topic.notes.key_points.map((k) => k.text)].join(". ") : "";
        return (
          <article
            key={topic.idx}
            aria-labelledby={`topic-${topic.idx}`}
            className={`rounded-card border-2 bg-surface p-6 shadow-[0_4px_0_var(--border)] ${playing === topic.idx ? "border-blue" : "border-line"}`}
          >
            <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h3 id={`topic-${topic.idx}`} className="min-w-0 flex-1 text-h3 font-extrabold break-words">
                {topic.idx + 1}. {topic.title}
              </h3>
              <Timestamp seconds={topic.start_s} label={positionWords(unit, t).open} />
              <span className="text-small text-secondary tabular-nums">{formatRange(topic.start_s, topic.end_s, unit, t)}</span>
            </header>
            {topic.one_line && <p className="mt-1 text-secondary">{topic.one_line}</p>}

            {topic.notes ? (
              <>
                <p className="mt-4 max-w-[70ch]">{topic.notes.summary}</p>
                {topic.notes.key_points.length > 0 && (
                  <>
                    <h4 className="caps mt-5 text-small font-extrabold text-secondary">{t.notes.keyPoints}</h4>
                    <ul className="mt-2 space-y-3">
                      {topic.notes.key_points.map((kp, i) => (
                        <li key={i} className="flex max-w-[70ch] gap-3">
                          <span aria-hidden="true" className="mt-2.5 h-2 w-2 shrink-0 rounded-full bg-blue-dark" />
                          <span>
                            {kp.text}{" "}
                            {kp.lines.map((line) => (
                              <span key={line} className="mr-1 inline-block">
                                <Timestamp seg={line} />
                              </span>
                            ))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <ReadAloudButton text={readText} className="mt-4" />
              </>
            ) : (
              <p className="mt-4 text-secondary" role="status">
                {status === "failed" ? t.notes.notWritten : t.notes.writing}
              </p>
            )}

            {topicSlides.length > 0 && (
              <div className="mt-5">
                <SlideThumbs slides={topicSlides} label={t.notes.slides} />
              </div>
            )}

            {explaining.has(topic.idx) ? (
              <AdaptPanel topic={topic} onClose={() => toggle(topic.idx)} />
            ) : (
              <button
                type="button"
                onClick={() => toggle(topic.idx)}
                className="mt-5 inline-flex min-h-[var(--target-min)] items-center gap-2 rounded-tile border-2 border-yellow bg-[color-mix(in_srgb,var(--yellow-400)_25%,var(--bg-surface))] px-4 font-bold text-ink shadow-[0_3px_0_var(--yellow-400)] hover:brightness-105"
              >
                <span aria-hidden="true">✨</span>
                {interest ? t.notes.explainWith(interest) : t.notes.explainMyWay}
                <span className="sr-only">: {topic.title}</span>
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
}
