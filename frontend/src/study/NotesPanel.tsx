import type { LectureStatus, Topic } from "../api.ts";
import Timestamp from "../components/Timestamp.tsx";
import { formatDuration } from "../format.ts";
import { usePlayerTime } from "../player/PlayerContext.tsx";
import { topicAtTime } from "./notes.ts";
import { Empty } from "./Empty.tsx";

/** Summary and key points per topic; every point links to where it was said. */
export default function NotesPanel({ topics, allTopics, status }: { topics: Topic[]; allTopics: Topic[]; status: LectureStatus }) {
  const { currentTime } = usePlayerTime();
  const playing = topicAtTime(allTopics, currentTime);

  if (topics.length === 0) return <Empty>No topics yet.</Empty>;

  return (
    <div className="space-y-4">
      {topics.map((t) => (
        <article
          key={t.idx}
          aria-labelledby={`topic-${t.idx}`}
          className={`rounded-xl border bg-white p-4 ${playing === t.idx ? "border-amber-400" : "border-neutral-200"}`}
        >
          <header className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h3 id={`topic-${t.idx}`} className="text-lg font-semibold">
              {t.idx + 1}. {t.title}
            </h3>
            <Timestamp seconds={t.start_s} label="Watch" />
            <span className="text-xs text-neutral-500 tabular-nums">
              {formatDuration(t.start_s)}–{formatDuration(t.end_s)}
            </span>
          </header>
          {t.one_line && <p className="mt-1 text-sm text-neutral-600">{t.one_line}</p>}

          {t.notes ? (
            <>
              <p className="mt-3 leading-relaxed">{t.notes.summary}</p>
              {t.notes.key_points.length > 0 && (
                <>
                  <h4 className="mt-4 text-sm font-semibold tracking-wide text-neutral-700 uppercase">Key points</h4>
                  <ul className="mt-2 space-y-2">
                    {t.notes.key_points.map((kp, i) => (
                      <li key={i} className="flex gap-2 leading-relaxed">
                        <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-400" />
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
            </>
          ) : (
            <p className="mt-3 text-sm text-neutral-500" role="status">
              {status === "failed" ? "Notes for this topic weren’t written. Use Retry above to try again." : "Writing notes for this topic…"}
            </p>
          )}
        </article>
      ))}
    </div>
  );
}
