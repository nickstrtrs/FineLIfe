// Named types for the backend API, taken from the OpenAPI schema (never written by hand).
// Regenerate after a backend change:  npm run api:export && npm run api:types

import type { components } from "./schema";

type S = components["schemas"];

export type LectureOut = S["LectureOut"];
export type JobOut = S["JobOut"];
export type LectureStatus = S["LectureStatus"]; // "uploaded" | "processing" | "ready" | "failed"
export type JobStatus = S["JobStatus"];
export type MediaKind = S["MediaKind"]; // "video" | "audio" | "document" (PDF)
export type TranscriptOut = S["TranscriptOut"];
export type SegmentOut = S["SegmentOut"];
export type NotesOut = S["NotesOut"];
export type TopicOut = S["TopicOut"];
export type TopicNotes = S["TopicNotes"];
export type KeyPoint = S["KeyPoint"];
export type GlossaryTerm = S["GlossaryTerm"];
export type Flashcard = S["Flashcard"];
export type QuizQuestion = S["QuizQuestion"];
export type SlideOut = S["SlideOut"];
export type AskIn = S["AskIn"];
export type AskOut = S["AskOut"];
export type ChatMessageOut = S["ChatMessageOut"];
export type AnswerPart = S["AnswerPart"];
export type AdaptIn = S["AdaptIn"];
export type AdaptOut = S["AdaptOut"];
export type AdaptStep = S["AdaptStep"];
export type AnalogyPair = S["AnalogyPair"];
export type InterestOut = S["InterestOut"];
export type A11ySuggestion = S["A11ySuggestion"];
export type FeedbackOut = S["FeedbackOut"];
export type UiLang = "el" | "en";

/** GET /api/info (the route returns a plain dict, so the schema has no named model for it). */
export interface InfoOut {
  llm_provider: "gemini" | "claude";
  llm_model: string;
}

/** Statuses after which polling stops. */
export const FINAL_STATUSES: readonly LectureStatus[] = ["ready", "failed"];

/** File types the backend accepts (backend/app/storage.py ALLOWED_EXTENSIONS). */
export const RECORDING_EXTENSIONS = ["mp4", "m4v", "mov", "webm", "mkv", "mp3", "m4a", "aac", "wav", "ogg", "oga", "flac", "aiff", "aif"] as const;
export const DOCUMENT_EXTENSIONS = ["pdf"] as const;
