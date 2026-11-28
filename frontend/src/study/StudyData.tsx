// The lecture's transcript and notes, shared by every Study tab.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getNotes, getSlides, getTranscript, type Lecture, type Segment, type Slide, type Topic } from "../api.ts";

export interface StudyData {
  segments: Segment[] | null; // null until transcribed and loaded
  topics: Topic[] | null; // null until outlined and loaded; a topic's `notes` is null until written
  slides: Slide[] | null; // null until the slides stage is done (always [] for audio)
  error: string | null;
}

const StudyDataContext = createContext<StudyData>({ segments: null, topics: null, slides: null, error: null });

const jobDone = (lecture: Lecture, stage: string) => lecture.jobs.some((j) => j.stage === stage && j.status === "done");

/** Loads transcript and notes as the pipeline produces them (the Study page polls `lecture`). */
export function useLoadStudyData(lecture: Lecture): StudyData {
  const [segments, setSegments] = useState<Segment[] | null>(null);
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slidesRead = jobDone(lecture, "slides");

  const transcribed = jobDone(lecture, "transcribe");
  const outlined = jobDone(lecture, "outline");
  // Changes as each topic's notes are written, so finished topics appear without waiting for all.
  const notesJob = lecture.jobs.find((j) => j.stage === "notes");
  const notesVersion = notesJob ? `${notesJob.status}:${notesJob.progress}` : "";

  useEffect(() => {
    if (!transcribed) return;
    let cancelled = false;
    getTranscript(lecture.id).then(
      (t) => !cancelled && setSegments(t.segments),
      (e: Error) => !cancelled && setError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, [lecture.id, transcribed]);

  useEffect(() => {
    if (!outlined) return;
    let cancelled = false;
    getNotes(lecture.id).then(
      (n) => !cancelled && setTopics(n.topics),
      (e: Error) => !cancelled && setError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, [lecture.id, outlined, notesVersion]);

  useEffect(() => {
    if (!slidesRead) return;
    let cancelled = false;
    getSlides(lecture.id).then(
      (s) => !cancelled && setSlides(s),
      (e: Error) => !cancelled && setError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, [lecture.id, slidesRead]);

  return { segments, topics, slides, error };
}

export function StudyDataProvider({ value, children }: { value: StudyData; children: ReactNode }) {
  return <StudyDataContext.Provider value={value}>{children}</StudyDataContext.Provider>;
}

export function useStudyData(): StudyData {
  return useContext(StudyDataContext);
}

/** Start time of transcript line `seg`, or null if unknown. */
export function useSegmentStart(seg: number | undefined): number | null {
  const { segments } = useStudyData();
  if (seg === undefined || !segments) return null;
  const s = segments[seg]?.idx === seg ? segments[seg] : segments.find((x) => x.idx === seg);
  return s ? s.start_s : null;
}
