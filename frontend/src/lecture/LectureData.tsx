// The lecture's transcript, notes and slides, shared by every tab, in the UI language
// (the backend translates and caches when the lecture is in another language).

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { LectureOut, SegmentOut, SlideOut, TopicOut } from "../api/types";
import { useI18n } from "../i18n/I18nProvider";

export interface LectureData {
  segments: SegmentOut[] | null; // null until transcribed/read and loaded
  topics: TopicOut[] | null; // null until outlined and loaded
  slides: SlideOut[] | null; // null until the slides stage is done
  error: string | null;
  translating: boolean; // a request in another language is in flight
  translationError: string | null; // some texts are shown untranslated
}

const EMPTY: LectureData = { segments: null, topics: null, slides: null, error: null, translating: false, translationError: null };
const Ctx = createContext<LectureData>(EMPTY);

const jobDone = (lecture: Pick<LectureOut, "jobs">, stage: string) => lecture.jobs.some((j) => j.stage === stage && j.status === "done");

/** The lecture's lines exist: transcribed (recording) or read (PDF). */
export const textReady = (lecture: Pick<LectureOut, "jobs">) => jobDone(lecture, "transcribe") || jobDone(lecture, "read_pdf");

export function useLoadLectureData(lecture: LectureOut): LectureData {
  const { locale } = useI18n();
  const [segments, setSegments] = useState<SegmentOut[] | null>(null);
  const [topics, setTopics] = useState<TopicOut[] | null>(null);
  const [slides, setSlides] = useState<SlideOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [translationError, setTranslationError] = useState<{ segments: string | null; notes: string | null }>({ segments: null, notes: null });

  const transcribed = textReady(lecture);
  const outlined = jobDone(lecture, "outline");
  const slidesRead = jobDone(lecture, "slides");
  // Changes as each topic's notes are written, so finished topics appear without waiting for all.
  const notesJob = lecture.jobs.find((j) => j.stage === "notes");
  const notesVersion = notesJob ? `${notesJob.status}:${notesJob.progress}` : "";

  function load<T>(fetcher: () => Promise<T>, onData: (d: T) => void) {
    let cancelled = false;
    setPending((n) => n + 1);
    fetcher()
      .then((d) => !cancelled && onData(d), (e: Error) => !cancelled && setError(e.message))
      .finally(() => setPending((n) => n - 1));
    return () => {
      cancelled = true;
    };
  }

  useEffect(() => {
    if (!transcribed) return;
    return load(() => api.transcript(lecture.id, locale), (d) => {
      setSegments(d.segments);
      setTranslationError((x) => ({ ...x, segments: d.translation_error ?? null }));
    });
  }, [lecture.id, transcribed, locale]);

  useEffect(() => {
    if (!outlined) return;
    return load(() => api.notes(lecture.id, locale), (d) => {
      setTopics(d.topics);
      setTranslationError((x) => ({ ...x, notes: d.translation_error ?? null }));
    });
  }, [lecture.id, outlined, notesVersion, locale]);

  useEffect(() => {
    if (!slidesRead) return;
    return load(() => api.slides(lecture.id, locale), setSlides);
  }, [lecture.id, slidesRead, locale]);

  return { segments, topics, slides, error, translating: pending > 0, translationError: translationError.notes ?? translationError.segments };
}

export function LectureDataProvider({ value, children }: { value: LectureData; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLectureData(): LectureData {
  return useContext(Ctx);
}

/** Start position of transcript line `seg` (a time, or a page for PDFs), or null if unknown. */
export function useSegmentStart(seg: number | undefined): number | null {
  const { segments } = useLectureData();
  if (seg === undefined || !segments) return null;
  const s = segments[seg]?.idx === seg ? segments[seg] : segments.find((x) => x.idx === seg);
  return s ? s.start_s : null;
}
