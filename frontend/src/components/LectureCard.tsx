import { Link } from "react-router";
import type { LectureOut } from "../api/types";
import { useI18n } from "../i18n/I18nProvider";
import { lectureSummary } from "../pages/lectureSummary";
import { Card } from "./Card";
import { LectureActions } from "./LectureActions";
import { StatusBadge } from "./StatusBadge";

/** A lecture as a card: title (link), kind and length, date, status, and a ⋯ menu (retry, delete).
 *  The title link is stretched over the whole card, so a click anywhere opens the lecture; the ⋯ menu sits above it. */
export function LectureCard({ lecture, headingLevel = 3 }: { lecture: LectureOut; headingLevel?: 2 | 3 }) {
  const { t, formatDate, formatDuration } = useI18n();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <Card className="relative flex h-full flex-col gap-3 hover:border-line-strong hover:bg-sunken">
      <div className="flex flex-wrap items-start gap-2">
        <Heading className="min-w-0 flex-1 text-h3 font-extrabold break-words">
          <Link to={`/lectures/${lecture.id}`} className="text-ink after:absolute after:inset-0 after:rounded-card after:content-['']">
            {lecture.title}
          </Link>
        </Heading>
        <LectureActions lecture={lecture} className="relative z-10 -mt-2 -mr-2" />
      </div>
      <p className="text-small text-secondary">
        {lectureSummary(t, lecture, formatDuration)} · {formatDate(lecture.created_at)}
      </p>
      <div className="mt-auto">
        <StatusBadge status={lecture.status} />
      </div>
    </Card>
  );
}
