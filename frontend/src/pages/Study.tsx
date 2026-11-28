import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { getLecture, type Lecture } from "../api.ts";
import { formatDuration } from "../format.ts";
import MediaPlayer from "../player/MediaPlayer.tsx";
import Timestamp from "../components/Timestamp.tsx";
import { PlayerProvider, usePlayerControls, usePlayerTime } from "../player/PlayerContext.tsx";
import TranscriptPanel from "../study/TranscriptPanel.tsx";

const POLL_MS = 2000;

export default function Study() {
  const { id = "" } = useParams();
  const [lecture, setLecture] = useState<Lecture | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = () =>
      getLecture(id)
        .then((lec) => {
          if (cancelled) return;
          setLecture(lec);
          setError(null);
          if (lec.status === "processing") timer = window.setTimeout(load, POLL_MS);
        })
        .catch((e: Error) => !cancelled && setError(e.message));
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [id]);

  if (error && !lecture) {
    return (
      <div role="alert">
        <p className="text-red-700">{error}</p>
        <Link to="/" className="mt-2 inline-block underline">
          Back to your lectures
        </Link>
      </div>
    );
  }
  if (!lecture) return <p className="text-neutral-500">Loading…</p>;

  return (
    <PlayerProvider>
      <StartAtParam />
      <SavePosition lectureId={lecture.id} />
      <div className="mb-4">
        <Link to="/" className="text-sm text-neutral-600 hover:underline">
          ← Your lectures
        </Link>
        <h1 className="mt-1 text-2xl font-semibold break-words">{lecture.title}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-600">
          <span>
            {lecture.kind === "video" ? "Video" : "Audio"} · {formatDuration(lecture.duration_s)}
          </span>
          <ResumeChip lectureId={lecture.id} duration={lecture.duration_s} />
        </div>
      </div>

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-6">
        <div className="lg:sticky lg:top-4">
          <MediaPlayer lecture={lecture} />
        </div>
        <TranscriptPanel lecture={lecture} />
      </div>
    </PlayerProvider>
  );
}

// ---------- "Continue where you left off" (per-browser convenience, so localStorage) ----------

const positionKey = (id: string) => `finelife:position:${id}`;

function readPosition(id: string): number | null {
  try {
    const v = Number(window.localStorage.getItem(positionKey(id)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null; // storage blocked (private mode etc.): just no resume chip
  }
}

/** Saves the playback position every 5 s of progress. */
function SavePosition({ lectureId }: { lectureId: string }) {
  const { currentTime } = usePlayerTime();
  const bucket = Math.floor(currentTime / 5);
  useEffect(() => {
    if (bucket <= 0) return;
    try {
      window.localStorage.setItem(positionKey(lectureId), String(bucket * 5));
    } catch {
      /* ignore */
    }
  }, [bucket, lectureId]);
  return null;
}

function ResumeChip({ lectureId, duration }: { lectureId: string; duration: number }) {
  // Read once on open; the saved value changes as you watch, the chip shouldn't.
  const [saved] = useState(() => readPosition(lectureId));
  if (saved === null || saved < 10 || saved > duration - 10) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      Continue where you left off <Timestamp seconds={saved} />
    </span>
  );
}

/** `?t=75` opens the lecture at 1:15 (paused), so moments can be linked. */
function StartAtParam() {
  const [params] = useSearchParams();
  const { seek } = usePlayerControls();
  const t = Number(params.get("t"));
  useEffect(() => {
    if (Number.isFinite(t) && t > 0) seek(t, { play: false });
  }, [t, seek]);
  return null;
}
