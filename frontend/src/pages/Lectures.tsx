import { useEffect, useId, useState } from "react";
import { useSearchParams } from "react-router";
import { friendlyError } from "../api/errors";
import { useLectures } from "../api/LecturesProvider";
import type { LectureOut } from "../api/types";
import { LectureCard } from "../components/LectureCard";
import { useI18n } from "../i18n/I18nProvider";
import { PageTitle } from "../layout/PageTitle";

type Sort = "newest" | "oldest" | "title";

export function sortLectures(list: readonly LectureOut[], sort: Sort, locale: string): LectureOut[] {
  const out = [...list];
  if (sort === "title") out.sort((a, b) => a.title.localeCompare(b.title, locale, { sensitivity: "base" }));
  else out.sort((a, b) => (sort === "newest" ? 1 : -1) * (Date.parse(b.created_at) - Date.parse(a.created_at)));
  return out;
}

export const filterLectures = (list: readonly LectureOut[], query: string, locale: string) => {
  const q = query.trim().toLocaleLowerCase(locale);
  return q ? list.filter((l) => l.title.toLocaleLowerCase(locale).includes(q)) : [...list];
};

/** All lectures as cards (same as on the home page), with search and sorting kept in the URL. */
export default function Lectures() {
  const { t, locale } = useI18n();
  const { lectures, error } = useLectures();
  const [params, setParams] = useSearchParams();
  const id = useId();
  // The box keeps its own text (typing must never lose letters); the address follows it.
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const sort = (["newest", "oldest", "title"] as const).find((s) => s === params.get("sort")) ?? "newest";
  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      { replace: true },
    );

  useEffect(() => {
    if ((params.get("q") ?? "") !== query) set("q", query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const shown = lectures ? sortLectures(filterLectures(lectures, query, locale), sort, locale) : [];

  return (
    <div className="space-y-6">
      <PageTitle>{t.lectures.title}</PageTitle>

      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-[14rem] flex-1">
          <label htmlFor={`${id}-q`} className="block font-bold">
            {t.lectures.searchLabel}
          </label>
          <input
            id={`${id}-q`}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.lectures.searchPlaceholder}
            className="mt-1 block min-h-[var(--target-min)] w-full rounded-tile border-2 border-line-input bg-surface px-3"
          />
        </div>
        <div>
          <label htmlFor={`${id}-sort`} className="block font-bold">
            {t.lectures.sortLabel}
          </label>
          <select
            id={`${id}-sort`}
            value={sort}
            onChange={(e) => set("sort", e.target.value === "newest" ? "" : e.target.value)}
            className="mt-1 block min-h-[var(--target-min)] rounded-tile border-2 border-line-input bg-surface px-3"
          >
            <option value="newest">{t.lectures.sortNewest}</option>
            <option value="oldest">{t.lectures.sortOldest}</option>
            <option value="title">{t.lectures.sortTitle}</option>
          </select>
        </div>
      </div>

      {error && !lectures ? (
        <p role="alert" className="text-error">
          <span aria-hidden="true">✗ </span>
          {friendlyError(t, error).message}
        </p>
      ) : !lectures ? (
        <p className="text-secondary">{t.common.loading}</p>
      ) : (
        <>
          <p role="status" className="text-secondary">
            {lectures.length === 0 ? t.lectures.empty : shown.length === 0 ? t.lectures.noMatch(query) : t.lectures.count(shown.length)}
          </p>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((lec) => (
              <li key={lec.id}>
                <LectureCard lecture={lec} headingLevel={2} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
