// A lecture: header (title, details, ⋯ menu), what's happening while it is processed or why
// it failed, the player (video / audio / PDF pages) and the study tabs.

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { api } from "../api/client";
import { friendlyError } from "../api/errors";
import { useLectures } from "../api/LecturesProvider";
import { FINAL_STATUSES, type JobOut, type LectureOut, type TopicOut } from "../api/types";
import { usePolling } from "../api/usePolling";
import { Button, buttonClass } from "../components/Button";
import { Card } from "../components/Card";
import { LectureActions } from "../components/LectureActions";
import { MascotSays } from "../components/Mascot";
import { mascotFor } from "../components/mascotVariant";
import { ProgressBar } from "../components/ProgressBar";
import { Spinner } from "../components/Spinner";
import { StatusBadge } from "../components/StatusBadge";
import { useI18n } from "../i18n/I18nProvider";
import type { Messages } from "../i18n/types";
import { PageTitle } from "../layout/PageTitle";
import { announce } from "../lib/a11y";
import { useProfile } from "../lib/profile";
import { storage } from "../lib/storage";
import { lectureSummary } from "../pages/lectureSummary";
import AskPanel from "./AskPanel";
import FlashcardsPanel from "./FlashcardsPanel";
import GlossaryPanel from "./GlossaryPanel";
import { LectureDataProvider, textReady, useLoadLectureData } from "./LectureData";
import LectureRating from "./LectureRating";
import LectureVoice from "./LectureVoice";
import NotesPanel from "./NotesPanel";
import { selectTopics } from "./notes";
import Player, { PLAYER_ID } from "./Player";
import { PlayerProvider, usePlayerControls, usePlayerTime, usePositionUnit } from "./PlayerContext";
import { unitOf } from "./position";
import QuizPanel from "./QuizPanel";
import SlidesPanel from "./SlidesPanel";
import Timestamp from "./Timestamp";
import TopicNav from "./TopicNav";
import TranscriptPanel from "./TranscriptPanel";

const TAB_IDS = ["notes", "flashcards", "quiz", "ask", "transcript", "glossary", "slides"] as const;
type TabId = (typeof TAB_IDS)[number];
const BY_TOPIC: readonly TabId[] = ["notes", "flashcards", "quiz"];
const TAB_ICON: Partial<Record<TabId, string>> = { slides: "🖼️" };

const stageLabel = (t: Messages, stage: string) => (t.stages as Record<string, string>)[stage] ?? stage;

export default function LecturePage() {
  const { id = "" } = useParams();
  const { t } = useI18n();
  const [lecture, setLecture] = useState<LectureOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { refresh: refreshList } = useLectures();
  const lastStatus = useRef<string | null>(null);

  const load = async () => {
    try {
      const lec = await api.getLecture(id);
      if (lastStatus.current && lastStatus.current !== lec.status) void refreshList();
      lastStatus.current = lec.status;
      setLecture(lec);
      setError(null);
    } catch (e) {
      setError(friendlyError(t, e).message);
    }
  };

  useEffect(() => {
    setLecture(null);
    lastStatus.current = null;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  usePolling(load, lecture !== null && !FINAL_STATUSES.includes(lecture.status));

  if (error && !lecture) {
    return (
      <div>
        <PageTitle>{t.errors.title}</PageTitle>
        <p role="alert" className="mt-4 text-error">
          <span aria-hidden="true">✗ </span>
          {error}
        </p>
        <Link to="/lectures" className="mt-4 inline-block">
          {t.lp.back}
        </Link>
      </div>
    );
  }
  if (!lecture) return <p className="text-secondary">{t.common.loading}</p>;
  return <LectureView key={lecture.id} lecture={lecture} onChanged={() => void load()} />;
}

function LectureView({ lecture, onChanged }: { lecture: LectureOut; onChanged: () => void }) {
  const { t, formatDate, formatDuration } = useI18n();
  const data = useLoadLectureData(lecture);
  const [params, setParams] = useSearchParams();
  const unit = unitOf(lecture);
  const hasTopics = (data.topics?.length ?? 0) > 0;

  const tabs = TAB_IDS.filter((id) => id !== "slides" || lecture.kind === "video");
  const tabParam = params.get("tab");
  const tab: TabId = (tabs as readonly string[]).includes(tabParam ?? "") ? (tabParam as TabId) : hasTopics ? "notes" : "transcript";
  const topicParam = params.get("topic");
  const selected = topicParam !== null && data.topics?.some((x) => String(x.idx) === topicParam) ? Number(topicParam) : null;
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
  const selectTopic = (idx: number | null) => update({ topic: idx === null ? null : String(idx) });

  // Ask stays mounted once opened (hidden on other tabs), so an answer still coming isn't lost.
  const [askOpened, setAskOpened] = useState(tab === "ask");
  if (tab === "ask" && !askOpened) setAskOpened(true);

  // Announce when processing finishes while the student is on the page.
  const prev = useRef(lecture.status);
  useEffect(() => {
    if (prev.current !== lecture.status) {
      if (lecture.status === "ready") announce(t.lecture.nowReady(lecture.title));
      if (lecture.status === "failed") announce(t.lecture.nowFailed(lecture.title), "assertive");
      prev.current = lecture.status;
    }
  }, [lecture.status, lecture.title, t]);

  return (
    <LectureDataProvider value={data}>
      <PlayerProvider unit={unit} pages={lecture.pages ?? 0}>
        <StartAtParam />
        <SavePosition lectureId={lecture.id} />
        <LectureVoice tabs={tabs} tabLabel={(id) => tabLabel(t, id, unit)} onTab={(id) => update({ tab: id })} />

        <div className="space-y-5">
          {/*
            Top: [← | title, description, details, ⋯] next to the player (stacked on narrow screens).
            Then the processing / failure / translation notices, the tabs (they stay in view), and the
            chosen tab's content across the full width.
          */}
          <div className="flex flex-col gap-5 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] desk:items-start desk:gap-8">
            <header className="flex min-w-0 items-start gap-3">
              <Link
                to="/lectures"
                aria-label={t.lp.backLabel}
                title={t.lp.backLabel}
                className={`${buttonClass({ variant: "secondary", compact: true })} mt-0.5 shrink-0 text-h3 leading-none`}
              >
                <span aria-hidden="true">←</span>
              </Link>
              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <PageTitle>{lecture.title}</PageTitle>
                  </div>
                  <LectureActions lecture={lecture} onChanged={onChanged} />
                </div>
                <Description topics={data.topics} />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-secondary">
                  <span>
                    {lectureSummary(t, lecture, formatDuration)} · {formatDate(lecture.created_at)}
                  </span>
                  {lecture.status !== "ready" && <StatusBadge status={lecture.status} />}
                  <ResumeChip lecture={lecture} />
                </div>
              </div>
            </header>

            <div id={PLAYER_ID} className="min-w-0 scroll-mt-4">
              <Player lecture={lecture} />
            </div>
          </div>

          {lecture.status === "failed" && <FailedCard lecture={lecture} onRetried={onChanged} />}
          {lecture.status !== "ready" && lecture.status !== "failed" && <ProcessingCard lecture={lecture} />}

          {(data.translating || data.translationError) && (
            <p role="status" className="flex items-center gap-2 rounded-tile bg-sky p-3">
              {data.translating ? (
                <>
                  <Spinner />
                  {t.lp.translating}
                </>
              ) : (
                <>
                  <span aria-hidden="true">ⓘ</span>
                  {t.lp.translationFailed}
                </>
              )}
            </p>
          )}

          <section aria-label={t.lp.tabsLabel} className="min-w-0">
            <div className="sticky top-0 z-20 -mx-4 bg-page px-4 pt-2 sm:-mx-8 sm:px-8">
              <TabBar tabs={tabs} tab={tab} unit={unit} onChange={(id) => update({ tab: id })} />
            </div>
            <div
              role="tabpanel"
              id={`panel-${tab}`}
              aria-labelledby={`tab-${tab}`}
              className="mt-4 rounded-card border-2 border-line bg-surface p-4 shadow-[0_4px_0_var(--border)] sm:p-6"
            >
              {BY_TOPIC.includes(tab) && hasTopics && <TopicNav topics={data.topics!} selected={selected} onSelect={selectTopic} />}
              {tab === "ask" ? null : tab === "transcript" ? (
                <TranscriptPanel lecture={lecture} />
              ) : tab === "slides" ? (
                <SlidesPanel lecture={lecture} />
              ) : !hasTopics ? (
                <NoNotesYet lecture={lecture} />
              ) : tab === "notes" ? (
                <NotesPanel topics={shown} allTopics={data.topics!} status={lecture.status} />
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
            {tab === "notes" && hasTopics && lecture.status === "ready" && <LectureRating lectureId={lecture.id} />}
          </section>
        </div>
      </PlayerProvider>
    </LectureDataProvider>
  );
}

const tabLabel = (t: Messages, id: TabId, unit: "time" | "page") => (id === "transcript" ? (unit === "page" ? t.tabs.text : t.tabs.transcript) : t.tabs[id]);

/** Accessible tabs (WAI-ARIA): arrow keys / Home / End move between them. They wrap onto more rows when narrow. */
function TabBar({ tabs, tab, unit, onChange }: { tabs: readonly TabId[]; tab: TabId; unit: "time" | "page"; onChange: (id: TabId) => void }) {
  const { t } = useI18n();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const label = (id: TabId) => tabLabel(t, id, unit);

  const onKeyDown = (e: KeyboardEvent) => {
    const focused = tabs.findIndex((id) => refs.current[id] === e.target);
    const i = focused !== -1 ? focused : tabs.indexOf(tab);
    const next =
      e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (next === -1) return;
    e.preventDefault();
    onChange(tabs[next]);
    refs.current[tabs[next]]?.focus();
  };

  return (
    <div role="tablist" aria-label={t.lp.tabsLabel} onKeyDown={onKeyDown} className="flex flex-wrap gap-2 border-b-2 border-line pb-3">
      {tabs.map((id) => (
        <button
          key={id}
          ref={(el) => {
            refs.current[id] = el;
          }}
          role="tab"
          id={`tab-${id}`}
          aria-selected={tab === id}
          aria-controls={`panel-${id}`}
          tabIndex={tab === id ? 0 : -1}
          onClick={() => onChange(id)}
          className={`inline-flex min-h-[var(--target-min)] shrink-0 items-center gap-2 rounded-tile border-2 px-3 font-bold ${
            tab === id ? "border-btn-ink bg-btn text-btn-ink shadow-[0_4px_0_var(--btn-shadow)]" : "border-line-strong bg-surface text-ink hover:bg-sunken"
          }`}
        >
          {TAB_ICON[id] && <span aria-hidden="true">{TAB_ICON[id]}</span>}
          {label(id)}
        </button>
      ))}
    </div>
  );
}

function ProcessingCard({ lecture }: { lecture: LectureOut }) {
  const { t, formatDuration } = useI18n();
  const { profile } = useProfile();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const ready = textReady(lecture);

  return (
    <Card>
      <MascotSays variant={mascotFor(profile.interests)} size={5}>
        <p className="font-extrabold">{t.lp.processingTitle}</p>
        <p className="mt-1">{t.lp.processingBody}</p>
        {ready && <p className="mt-1 font-bold">{lecture.kind === "document" ? t.lp.pdfTextReady : t.lp.transcriptReady}</p>}
      </MascotSays>
      <ol aria-label={t.lp.stepsLabel} className="mt-4 space-y-3">
        {lecture.jobs.map((job) => (
          <StageRow key={job.stage} job={job} now={now} formatDuration={formatDuration} />
        ))}
      </ol>
    </Card>
  );
}

function StageRow({ job, now, formatDuration }: { job: JobOut; now: number; formatDuration: (s: number) => string }) {
  const { t } = useI18n();
  const name = stageLabel(t, job.stage);
  const pct = Math.round(job.progress * 100);
  const started = job.started_at ? Date.parse(job.started_at) : NaN;
  const icon = job.status === "done" ? "✓" : job.status === "failed" ? "✗" : job.status === "running" ? "" : "·";
  const state = { done: t.lp.stageDone, failed: t.lp.stageFailed, running: t.lp.stageRunning, pending: t.lp.stagePending }[job.status];
  return (
    <li>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex w-6 justify-center font-extrabold">
          {job.status === "running" ? <Spinner /> : icon}
        </span>
        <span className={`flex-1 font-bold ${job.status === "pending" ? "text-secondary" : job.status === "failed" ? "text-error" : ""}`}>
          {name}
          <span className="sr-only">: {state}</span>
        </span>
        {job.status === "running" && (
          <span className="text-small text-secondary tabular-nums">
            {pct}%{Number.isFinite(started) ? ` · ${t.lp.elapsed(formatDuration((now - started) / 1000))}` : ""}
          </span>
        )}
      </div>
      {job.status === "running" && <ProgressBar value={pct} label={name} thick={false} className="mt-2 ml-9 w-auto" />}
      {job.status === "done" && job.error && <p className="mt-1 ml-9 text-small">{job.error}</p>}
    </li>
  );
}

function FailedCard({ lecture, onRetried }: { lecture: LectureOut; onRetried: () => void }) {
  const { t } = useI18n();
  const { refresh } = useLectures();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retry = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.retryLecture(lecture.id);
      announce(t.lecture.retrying(lecture.title));
      onRetried();
      void refresh();
    } catch (e) {
      setError(friendlyError(t, e).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="alert" className="rounded-card border-2 border-error bg-error-bg p-5">
      <p className="text-h3 font-extrabold text-error">
        <span aria-hidden="true">✗ </span>
        {t.lp.failedTitle}
      </p>
      {lecture.stage && <p className="mt-1 font-bold">{t.lp.failedAt(stageLabel(t, lecture.stage))}</p>}
      {lecture.error && (
        <p className="mt-1">
          {t.errors.details}: {lecture.error}
        </p>
      )}
      <p className="mt-2">{t.lp.failedHint}</p>
      <Button className="mt-4" onClick={() => void retry()} disabled={busy}>
        {busy && <Spinner />}
        {t.common.retry}
      </Button>
      {error && <p className="mt-2 text-error">{error}</p>}
    </div>
  );
}

function NoNotesYet({ lecture }: { lecture: LectureOut }) {
  const { t } = useI18n();
  const outline = lecture.jobs.find((j) => j.stage === "outline");
  return (
    <p role="status" className="rounded-card border-2 border-dashed border-line-input p-6 text-center text-secondary">
      {lecture.status === "failed" && outline?.status !== "done" ? t.lp.notesMissing : t.lp.notesWriting}
    </p>
  );
}

/** What the lecture covers, from its topics: "Covers: A, B, C and 4 more." Nothing until the topics are found. */
function Description({ topics }: { topics: TopicOut[] | null | undefined }) {
  const { t } = useI18n();
  if (!topics?.length) return null;
  const SHOWN = 3;
  const names = topics.slice(0, SHOWN).map((x) => x.title);
  return <p className="text-body break-words">{t.lp.covers(names.join(", "), Math.max(0, topics.length - SHOWN))}</p>;
}

// ---------- "Continue where you left off" (per browser) ----------

const positionKey = (id: string) => `position:${id}`;

/** Saves the position: every 5 s of playback, or the page being read. */
function SavePosition({ lectureId }: { lectureId: string }) {
  const { currentTime } = usePlayerTime();
  const step = usePositionUnit() === "page" ? 1 : 5;
  const bucket = Math.floor(currentTime / step);
  useEffect(() => {
    if (bucket > 0) storage.set(positionKey(lectureId), bucket * step);
  }, [bucket, step, lectureId]);
  return null;
}

function ResumeChip({ lecture }: { lecture: LectureOut }) {
  const { t } = useI18n();
  const [saved] = useState(() => storage.get<number | null>(positionKey(lecture.id), null, (v): v is number => typeof v === "number" && v > 0));
  if (saved === null) return null;
  if (lecture.kind === "document" ? saved < 1 : saved < 10 || saved > lecture.duration_s - 10) return null;
  return (
    <span className="inline-flex items-center gap-2">
      {t.lp.continueFrom} <Timestamp seconds={saved} />
    </span>
  );
}

/** `?t=75` opens the lecture at 1:15 (paused); for a PDF, at that page. */
function StartAtParam() {
  const [params] = useSearchParams();
  const { seek } = usePlayerControls();
  const t = Number(params.get("t"));
  useEffect(() => {
    if (Number.isFinite(t) && t > 0) seek(t, { play: false });
  }, [t, seek]);
  return null;
}
