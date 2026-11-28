import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import {
  deleteLecture,
  listLectures,
  retryLecture,
  type Job,
  type Lecture,
  type LectureStatus,
} from "../api.ts";
import { elapsedSince, formatBytes, formatDate, formatDuration } from "../format.ts";

const POLL_MS = 2000;

const STATUS_LABEL: Record<LectureStatus, string> = {
  uploaded: "Uploaded",
  processing: "Processing",
  ready: "Ready",
  failed: "Failed",
};

const STATUS_STYLE: Record<LectureStatus, string> = {
  uploaded: "bg-neutral-100 text-neutral-700",
  processing: "bg-amber-100 text-amber-800",
  ready: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-800",
};

export default function Library() {
  const [lectures, setLectures] = useState<Lecture[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    listLectures()
      .then((rows) => {
        setLectures(rows);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(load, [load]);

  // Poll while anything is processing, so stage progress updates live.
  const busy = lectures?.some((l) => l.status === "processing") ?? false;
  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(load, POLL_MS);
    return () => window.clearInterval(id);
  }, [busy, load]);

  if (error && lectures === null) {
    return (
      <p role="alert" className="text-red-700">
        Could not load lectures: {error}{" "}
        <button className="underline" onClick={load}>
          Try again
        </button>
      </p>
    );
  }
  if (lectures === null) return <p className="text-neutral-500">Loading…</p>;

  if (lectures.length === 0) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-dashed border-neutral-300 p-10 text-center">
        <p className="text-lg">No lectures yet.</p>
        <Link to="/upload" className="mt-4 inline-block rounded-lg bg-neutral-900 px-4 py-2 text-white">
          Upload your first lecture
        </Link>
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Your lectures</h1>
        <Link to="/upload" className="rounded-lg bg-neutral-900 px-4 py-2 text-sm text-white">
          Upload
        </Link>
      </div>
      <ul className="space-y-3">
        {lectures.map((lec) => (
          <LectureCard key={lec.id} lecture={lec} onChanged={load} />
        ))}
      </ul>
    </section>
  );
}

function LectureCard({ lecture, onChanged }: { lecture: Lecture; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!window.confirm(`Delete “${lecture.title}”? This removes the recording and everything generated from it.`)) return;
    setBusy(true);
    try {
      await deleteLecture(lecture.id);
      onChanged();
    } catch (e) {
      window.alert((e as Error).message);
      setBusy(false);
    }
  }

  async function retry() {
    setBusy(true);
    try {
      await retryLecture(lecture.id);
      onChanged();
    } catch (e) {
      window.alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-medium break-words">
            <Link to={`/lectures/${lecture.id}`} className="hover:underline">
              {lecture.title}
            </Link>
          </h2>
          <p className="mt-1 text-sm text-neutral-600">
            {lecture.kind === "video" ? "Video" : "Audio"} · {formatDuration(lecture.duration_s)} ·{" "}
            {formatBytes(lecture.size_bytes)} · {formatDate(lecture.created_at)}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[lecture.status]}`}>
          {STATUS_LABEL[lecture.status]}
        </span>
      </div>

      {(lecture.status === "processing" || lecture.status === "failed") && <StageList jobs={lecture.jobs} />}

      {lecture.status === "failed" && lecture.error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {lecture.error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        <Link
          to={`/lectures/${lecture.id}`}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 hover:bg-neutral-50"
        >
          Open
        </Link>
        {lecture.status === "failed" && (
          <button
            className="rounded-lg bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-50"
            onClick={retry}
            disabled={busy}
          >
            Retry
          </button>
        )}
        <button
          className="rounded-lg border border-neutral-300 px-3 py-1.5 text-red-700 hover:bg-red-50 disabled:opacity-50"
          onClick={remove}
          disabled={busy}
        >
          Delete
        </button>
      </div>

    </li>
  );
}

function StageList({ jobs }: { jobs: Job[] }) {
  return (
    <ol className="mt-3 space-y-1.5" aria-label="Processing steps">
      {jobs.map((job) => {
        const pct = Math.round(job.progress * 100);
        const firstWhisperRun = job.stage === "transcribe" && job.status === "running" && job.progress === 0;
        return (
          <li key={job.stage} className="text-sm">
            <div className="flex items-center gap-2">
              <span aria-hidden className="w-4 text-center">
                {job.status === "done" ? "✓" : job.status === "failed" ? "✕" : job.status === "running" ? "›" : "·"}
              </span>
              <span className={job.status === "pending" ? "text-neutral-400" : job.status === "failed" ? "text-red-700" : ""}>
                {job.label}
              </span>
              {job.status === "running" && (
                <span className="ml-auto tabular-nums text-neutral-500">
                  {pct}%{elapsedSince(job.started_at) && ` · ${elapsedSince(job.started_at)}`}
                </span>
              )}
            </div>
            {job.status === "running" && (
              <div className="ml-6 mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-200">
                <div className="h-full bg-amber-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
              </div>
            )}
            {job.status === "done" && job.error && <p className="ml-6 mt-1 text-xs text-amber-900">{job.error}</p>}
            {firstWhisperRun && (
              <p className="ml-6 mt-1 text-xs text-neutral-500">
                Starting… the first lecture also downloads the speech model (about 1.6 GB).
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
