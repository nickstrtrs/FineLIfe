import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { getLecture, retryLecture, type Lecture } from "../api.ts";
import Timestamp from "../components/Timestamp.tsx";
import TopicNav from "../components/TopicNav.tsx";
import { elapsedSince, formatDuration } from "../format.ts";
import MediaPlayer from "../player/MediaPlayer.tsx";
import { PlayerProvider, usePlayerControls, usePlayerTime } from "../player/PlayerContext.tsx";
import AskPanel from "../study/AskPanel.tsx";
import FlashcardsPanel from "../study/FlashcardsPanel.tsx";
import GlossaryPanel from "../study/GlossaryPanel.tsx";
import NotesPanel from "../study/NotesPanel.tsx";
import { selectTopics } from "../study/notes.ts";
import QuizPanel from "../study/QuizPanel.tsx";
import SlidesPanel from "../study/SlidesPanel.tsx";
import { StudyDataProvider, useLoadStudyData } from "../study/StudyData.tsx";
import TranscriptPanel from "../study/TranscriptPanel.tsx";

const POLL_MS = 2000;

export default function Study() {
  const { id = "" } = useParams();
  const [lecture, setLecture] = useState<Lecture | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reloadKey, setReloadKey] = useState(0);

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
  }, [id, reloadKey]);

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

  return <StudyView lecture={lecture} onRetried={() => setReloadKey((k) => k + 1)} />;
}

const TABS = [
  { id: "notes", label: "Notes", byTopic: true },
  { id: "transcript", label: "Transcript", byTopic: false },
  { id: "flashcards", label: "Flashcards", byTopic: true },
  { id: "quiz", label: "Quiz", byTopic: true },
  { id: "glossary", label: "Glossary", byTopic: false },
  { id: "slides", label: "Slides", byTopic: false },
  { id: "ask", label: "Ask", byTopic: false },
] as const;
type TabId = (typeof TABS)[number]["id"];
type Tab = (typeof TABS)[number];

/** Slides only exist for videos. */
const tabsFor = (lecture: Lecture): readonly Tab[] => TABS.filter((t) => t.id !== "slides" || lecture.kind === "video");

function StudyView({ lecture, onRetried }: { lecture: Lecture; onRetried: () => void }) {
  const data = useLoadStudyData(lecture);
  const [params, setParams] = useSearchParams();
  const hasTopics = (data.topics?.length ?? 0) > 0;

  // Tab and topic live in the URL, so reloading or sharing the link keeps the view.
  const tabs = tabsFor(lecture);
  const tabParam = params.get("tab");
  const tab: TabId = tabs.some((t) => t.id === tabParam) ? (tabParam as TabId) : hasTopics ? "notes" : "transcript";
  const topicParam = params.get("topic");
  const selected = topicParam !== null && data.topics?.some((t) => String(t.idx) === topicParam) ? Number(topicParam) : null;

  const update = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );

  const shown = data.topics ? selectTopics(data.topics, selected) : [];
  const tabMeta = TABS.find((t) => t.id === tab)!;

  // Once opened, Ask stays mounted (hidden on other tabs), so an answer that's
  // still coming isn't lost when the student switches tabs to check something.
  const [askOpened, setAskOpened] = useState(tab === "ask");
  if (tab === "ask" && !askOpened) setAskOpened(true);

  return (
    <StudyDataProvider value={data}>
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
        <StatusBar lecture={lecture} onRetried={onRetried} />
      </div>

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-6">
        {/* Sticky on phones too, so tapping a timestamp shows the video while you read. */}
        <div className="sticky top-0 z-20 -mx-4 bg-neutral-50 px-4 py-2 lg:top-4 lg:mx-0 lg:p-0">
          <MediaPlayer lecture={lecture} />
        </div>

        <div className="min-w-0">
          <TabBar tabs={tabs} tab={tab} onChange={(id) => update({ tab: id })} />
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="mt-3">
            {tabMeta.byTopic && hasTopics && (
              <TopicNav topics={data.topics!} selected={selected} onSelect={(idx) => update({ topic: idx === null ? null : String(idx) })} />
            )}
            {tab === "ask" ? null : tab === "transcript" ? (
              <TranscriptPanel lecture={lecture} />
            ) : tab === "slides" ? (
              <SlidesPanel lecture={lecture} />
            ) : !hasTopics ? (
              <NoNotesYet lecture={lecture} />
            ) : tab === "notes" ? (
              <NotesPanel topics={shown} allTopics={data.topics!} status={lecture.status} lang={lecture.language ?? undefined} />
            ) : tab === "flashcards" ? (
              <FlashcardsPanel key={`cards-${selected}`} topics={shown} />
            ) : tab === "quiz" ? (
              <QuizPanel key={`quiz-${selected}`} topics={shown} />
            ) : (
              <GlossaryPanel topics={data.topics!} />
            )}
            {askOpened && (
              <div hidden={tab !== "ask"}>
                <AskPanel lecture={lecture} />
              </div>
            )}
          </div>
        </div>
      </div>
    </PlayerProvider>
    </StudyDataProvider>
  );
}

/** Accessible tabs: arrow keys move between them (WAI-ARIA tabs pattern). */
function TabBar({ tabs, tab, onChange }: { tabs: readonly Tab[]; tab: TabId; onChange: (id: TabId) => void }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const listRef = useRef<HTMLDivElement>(null);
  // On phones the tabs scroll sideways: keep the selected one visible (sideways only, never the page).
  useEffect(() => {
    const list = listRef.current;
    const el = refs.current[tab];
    if (!list || !el) return;
    const l = list.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.left < l.left) list.scrollLeft -= l.left - r.left + 16;
    else if (r.right > l.right) list.scrollLeft += r.right - l.right + 16;
  }, [tab]);
  const onKeyDown = (e: KeyboardEvent) => {
    // Move from the focused tab (not the selected one, which can lag a render behind a click).
    const focused = tabs.findIndex((t) => refs.current[t.id] === e.target);
    const i = focused !== -1 ? focused : tabs.findIndex((t) => t.id === tab);
    const next = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (next === -1) return;
    e.preventDefault();
    onChange(tabs[next].id);
    refs.current[tabs[next].id]?.focus();
  };
  return (
    <div ref={listRef} role="tablist" aria-label="Study views" onKeyDown={onKeyDown} className="flex gap-1 overflow-x-auto border-b border-neutral-200">
      {tabs.map((t) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[t.id] = el;
          }}
          role="tab"
          id={`tab-${t.id}`}
          aria-selected={tab === t.id}
          aria-controls={`panel-${t.id}`}
          tabIndex={tab === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${
            tab === t.id ? "border-neutral-900 text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

function NoNotesYet({ lecture }: { lecture: Lecture }) {
  const outline = lecture.jobs.find((j) => j.stage === "outline");
  const text =
    lecture.status === "failed" && outline?.status !== "done"
      ? "Notes haven’t been written for this lecture yet. Fix the problem above and press Retry. The transcript is ready to use."
      : "Your notes are being written. The transcript is ready to use in the meantime.";
  return (
    <p role="status" className="rounded-xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-600">
      {text}
    </p>
  );
}

/** Shows what's still running (or what failed) while the transcript is already usable. */
function StatusBar({ lecture, onRetried }: { lecture: Lecture; onRetried: () => void }) {
  const [busy, setBusy] = useState(false);
  if (lecture.status === "ready") return null;

  if (lecture.status === "failed") {
    const retry = async () => {
      setBusy(true);
      try {
        await retryLecture(lecture.id);
        onRetried();
      } catch (e) {
        window.alert((e as Error).message);
      } finally {
        setBusy(false);
      }
    };
    return (
      <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
        <span className="min-w-0 flex-1">{lecture.error}</span>
        <button onClick={retry} disabled={busy} className="rounded-lg bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-50">
          Retry
        </button>
      </div>
    );
  }

  const running = lecture.jobs.find((j) => j.status === "running") ?? lecture.jobs.find((j) => j.status === "pending");
  if (!running) return null;
  return (
    <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      {running.label}… {Math.round(running.progress * 100)}%
      {running.status === "running" && elapsedSince(running.started_at) && ` · ${elapsedSince(running.started_at)}`}
      {["outline", "notes"].includes(running.stage) && " · the transcript is ready to use while your notes are written."}
    </p>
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
