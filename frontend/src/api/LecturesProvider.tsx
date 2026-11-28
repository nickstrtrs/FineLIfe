// The list of lectures (GET /api/lectures, newest first), shared by every page, so an
// upload or a delete shows up everywhere at once.
// While any lecture is processing, the list is polled every 2 s (paused while the
// browser tab is hidden), and finished or failed lectures are announced.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useT } from "../i18n/I18nProvider";
import { announce } from "../lib/a11y";
import { api, ApiError } from "./client";
import { FINAL_STATUSES, type LectureOut } from "./types";
import { usePolling } from "./usePolling";

interface LecturesValue {
  lectures: LectureOut[] | null; // null while the first load is in flight
  error: ApiError | null;
  refresh: () => Promise<void>;
}

const LecturesContext = createContext<LecturesValue | null>(null);

export function LecturesProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [lectures, setLectures] = useState<LectureOut[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const previous = useRef<Map<string, LectureOut["status"]>>(new Map());

  const refresh = useCallback(async () => {
    try {
      const list = await api.listLectures();
      for (const lec of list) {
        const before = previous.current.get(lec.id);
        if (before && before !== lec.status) {
          if (lec.status === "ready") announce(t.lecture.nowReady(lec.title));
          if (lec.status === "failed") announce(t.lecture.nowFailed(lec.title), "assertive");
        }
      }
      previous.current = new Map(list.map((l) => [l.id, l.status]));
      setLectures(list);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const busy = lectures?.some((l) => !FINAL_STATUSES.includes(l.status)) ?? false;
  usePolling(refresh, busy);

  const value = useMemo(() => ({ lectures, error, refresh }), [lectures, error, refresh]);
  return <LecturesContext.Provider value={value}>{children}</LecturesContext.Provider>;
}

export function useLectures(): LecturesValue {
  const ctx = useContext(LecturesContext);
  if (!ctx) throw new Error("useLectures must be used inside <LecturesProvider>");
  return ctx;
}
