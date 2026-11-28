// Typed helpers for the backend API. Mirrors backend/app/routers/lectures.py (LectureOut).

export type MediaKind = "video" | "audio";
export type LectureStatus = "uploaded" | "processing" | "ready" | "failed";
export type JobStatus = "pending" | "running" | "done" | "failed";

export interface Job {
  stage: string;
  label: string;
  status: JobStatus;
  progress: number; // 0..1
  error: string | null;
}

export interface Lecture {
  id: string;
  title: string;
  original_filename: string;
  kind: MediaKind;
  duration_s: number;
  size_bytes: number;
  status: LectureStatus;
  stage: string | null;
  error: string | null;
  language: string | null;
  created_at: string; // ISO 8601, UTC
  media_url: string;
  jobs: Job[];
}

export interface Segment {
  idx: number;
  start_s: number;
  end_s: number;
  text: string;
}

export interface Transcript {
  lecture_id: string;
  language: string | null;
  segments: Segment[];
}

// Notes (mirrors backend/app/llm/schemas.py). Line numbers are transcript Segment.idx values.
export interface KeyPoint {
  text: string;
  lines: number[];
}
export interface GlossaryTerm {
  term: string;
  definition: string;
  line: number;
}
export interface Flashcard {
  front: string;
  back: string;
  line: number;
}
export interface QuizQuestion {
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
  line: number;
}
export interface TopicNotes {
  summary: string;
  key_points: KeyPoint[];
  glossary: GlossaryTerm[];
  flashcards: Flashcard[];
  quiz: QuizQuestion[];
}
export interface Topic {
  idx: number;
  title: string;
  one_line: string;
  start_seg: number;
  end_seg: number;
  start_s: number;
  end_s: number;
  notes: TopicNotes | null;
}
export interface Notes {
  lecture_id: string;
  topics: Topic[];
}

export const ACCEPTED_EXTENSIONS = [
  "mp4", "m4v", "mov", "webm", "mkv",
  "mp3", "m4a", "aac", "wav", "ogg", "oga", "flac", "aiff", "aif",
];

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  let message = `Request failed (${res.status})`;
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") message = body.detail;
  } catch {
    /* non-JSON error body */
  }
  return new ApiError(res.status, message);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) throw await errorFrom(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export interface AppInfo {
  llm_provider: "gemini" | "claude";
  llm_model: string;
}
export const getInfo = () => request<AppInfo>("/api/info");
export const listLectures = () => request<Lecture[]>("/api/lectures");
export const getLecture = (id: string) => request<Lecture>(`/api/lectures/${id}`);
export const deleteLecture = (id: string) => request<void>(`/api/lectures/${id}`, { method: "DELETE" });
export const retryLecture = (id: string) => request<Lecture>(`/api/lectures/${id}/retry`, { method: "POST" });
export const getTranscript = (id: string) => request<Transcript>(`/api/lectures/${id}/transcript`);
export const getNotes = (id: string) => request<Notes>(`/api/lectures/${id}/notes`);

/**
 * Upload with progress. Uses XMLHttpRequest because fetch() has no upload-progress events.
 * `onProgress` receives 0..1. Call the returned `abort()` to cancel.
 */
export function uploadLecture(
  file: File,
  title: string,
  onProgress: (fraction: number) => void,
): { promise: Promise<Lecture>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<Lecture>((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    if (title.trim()) form.append("title", title.trim());

    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body as Lecture);
      const detail = (body as { detail?: unknown } | null)?.detail;
      reject(new ApiError(xhr.status, typeof detail === "string" ? detail : `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new ApiError(0, "Network error: is the backend running?"));
    xhr.onabort = () => reject(new ApiError(0, "Upload cancelled"));

    xhr.open("POST", "/api/lectures");
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}
