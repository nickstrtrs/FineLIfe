import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { deleteLecture, listLectures, type Lecture, type LectureStatus } from "../api.ts";
import { formatBytes, formatDate, formatDuration } from "../format.ts";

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

  if (error) {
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
      <div className="rounded-xl border border-dashed border-neutral-300 p-10 text-center">
        <p className="text-lg">No lectures yet.</p>
        <Link to="/upload" className="mt-4 inline-block rounded-lg bg-neutral-900 px-4 py-2 text-white">
          Upload your first lecture
        </Link>
      </div>
    );
  }

  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Your lectures</h1>
        <Link to="/upload" className="rounded-lg bg-neutral-900 px-4 py-2 text-sm text-white">
          Upload
        </Link>
      </div>
      <ul className="space-y-3">
        {lectures.map((lec) => (
          <LectureCard key={lec.id} lecture={lec} onDeleted={load} />
        ))}
      </ul>
    </section>
  );
}

function LectureCard({ lecture, onDeleted }: { lecture: Lecture; onDeleted: () => void }) {
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!window.confirm(`Delete “${lecture.title}”? This removes the recording and everything generated from it.`)) return;
    setBusy(true);
    try {
      await deleteLecture(lecture.id);
      onDeleted();
    } catch (e) {
      window.alert((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-medium" title={lecture.title}>
            {lecture.title}
          </h2>
          <p className="mt-1 text-sm text-neutral-600">
            {lecture.kind === "video" ? "Video" : "Audio"} · {formatDuration(lecture.duration_s)} ·{" "}
            {formatBytes(lecture.size_bytes)} · {formatDate(lecture.created_at)}
          </p>
          {lecture.error && <p className="mt-1 text-sm text-red-700">{lecture.error}</p>}
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[lecture.status]}`}>
          {STATUS_LABEL[lecture.status]}
        </span>
      </div>

      <div className="mt-3 flex gap-2 text-sm">
        <button
          className="rounded-lg border border-neutral-300 px-3 py-1.5 hover:bg-neutral-50"
          onClick={() => setPreview((p) => !p)}
          aria-expanded={preview}
        >
          {preview ? "Hide player" : "Play"}
        </button>
        <button
          className="rounded-lg border border-neutral-300 px-3 py-1.5 text-red-700 hover:bg-red-50 disabled:opacity-50"
          onClick={remove}
          disabled={busy}
        >
          {busy ? "Deleting…" : "Delete"}
        </button>
      </div>

      {/* Temporary quick player; the full synced player arrives in Phase 3. */}
      {preview &&
        (lecture.kind === "video" ? (
          <video className="mt-3 w-full rounded-lg bg-black" src={lecture.media_url} controls preload="metadata" />
        ) : (
          <audio className="mt-3 w-full" src={lecture.media_url} controls preload="metadata" />
        ))}
    </li>
  );
}
