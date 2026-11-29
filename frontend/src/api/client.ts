// The one interface the UI uses to talk to the backend. Components never call fetch
// themselves, so whether data comes from the real API or the demo mocks
// (VITE_USE_MOCKS=true, see mock.ts) is decided here and nowhere else.

import type {
  A11ySuggestion,
  AdaptIn,
  AdaptOut,
  AskOut,
  ChatMessageOut,
  FeedbackOut,
  InfoOut,
  InterestOut,
  LectureOut,
  NotesOut,
  SlideOut,
  TranscriptOut,
  UiLang,
} from "./types";

export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === "true";

/** An API error: HTTP status (0 = network) and the backend's `detail` message. */
export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

function detailOf(body: unknown, status: number): string {
  const d = (body as { detail?: unknown } | null)?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((e) => (e as { msg?: string }).msg ?? "").filter(Boolean).join("; ") || `HTTP ${status}`;
  return `HTTP ${status}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Network error");
  }
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, detailOf(body, res.status));
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// ---------- lectures ----------

export const api = {
  health: () => request<{ ok: boolean }>("/api/health"),
  info: () => request<InfoOut>("/api/info"),
  listLectures: () => request<LectureOut[]>("/api/lectures"),
  getLecture: (id: string) => request<LectureOut>(`/api/lectures/${id}`),
  deleteLecture: (id: string) => request<void>(`/api/lectures/${id}`, { method: "DELETE" }),
  retryLecture: (id: string) => request<LectureOut>(`/api/lectures/${id}/retry`, { method: "POST" }),
  // `lang`: get the text in the UI language (the backend translates and caches it)
  transcript: (id: string, lang?: UiLang) => request<TranscriptOut>(`/api/lectures/${id}/transcript${lang ? `?lang=${lang}` : ""}`),
  notes: (id: string, lang?: UiLang) => request<NotesOut>(`/api/lectures/${id}/notes${lang ? `?lang=${lang}` : ""}`),
  slides: (id: string, lang?: UiLang) => request<SlideOut[]>(`/api/lectures/${id}/slides${lang ? `?lang=${lang}` : ""}`),
  mediaUrl: (id: string) => `/api/lectures/${id}/media`,
  pageImageUrl: (id: string, page: number) => `/api/lectures/${id}/pages/${page}/image`,

  // ---------- Ask the lecture ----------
  chat: (id: string, lang?: UiLang) => request<ChatMessageOut[]>(`/api/lectures/${id}/chat${lang ? `?lang=${lang}` : ""}`),
  ask: (id: string, question: string, lang?: UiLang) => request<AskOut>(`/api/lectures/${id}/ask`, json({ question, lang })),
  clearChat: (id: string) => request<void>(`/api/lectures/${id}/chat`, { method: "DELETE" }),

  // ---------- feedback ----------
  /** 1-3 stars for a lecture (the backend appends it to data/feedback.json). */
  feedback: (lectureId: string, rating: number) => request<FeedbackOut>("/api/feedback", json({ lecture_id: lectureId, rating })),

  // ---------- profile helpers (AI) ----------
  /** What the student said about an interest -> one word, in `lang`. */
  interestWord: (said: string, lang: "el" | "en") => request<InterestOut>("/api/assist/interest", json({ said, lang })),
  /** The student's own description -> suggested accessibility settings. Sensitive: never stored. */
  accessibilityFromDescription: (said: string, lang: "el" | "en", current: Record<string, number | boolean | string>) =>
    request<A11ySuggestion>("/api/assist/accessibility", json({ said, lang, current })),

  // ---------- Learn It Your Way ----------
  adapt: (topicId: number, body: AdaptIn) => request<AdaptOut>(`/api/topics/${topicId}/adapt`, json(body)),

  /**
   * Upload with progress (fetch has no upload-progress events, so XMLHttpRequest).
   * `onProgress` gets 0..1. Call `abort()` to cancel.
   */
  upload(file: File, title: string, onProgress: (fraction: number) => void): { promise: Promise<LectureOut>; abort: () => void } {
    const xhr = new XMLHttpRequest();
    const promise = new Promise<LectureOut>((resolve, reject) => {
      const form = new FormData();
      form.append("file", file);
      if (title.trim()) form.append("title", title.trim());
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* not JSON */
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body as LectureOut);
        else reject(new ApiError(xhr.status, detailOf(body, xhr.status)));
      };
      xhr.onerror = () => reject(new ApiError(0, "Network error"));
      xhr.onabort = () => reject(new ApiError(-1, "Upload cancelled"));
      xhr.open("POST", "/api/lectures");
      xhr.send(form);
    });
    return { promise, abort: () => xhr.abort() };
  },
};
