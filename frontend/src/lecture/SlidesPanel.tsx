import type { LectureOut, SlideOut } from "../api/types";
import { useI18n } from "../i18n/I18nProvider";
import { Empty } from "./Empty";
import { useLectureData } from "./LectureData";
import { usePlayerTime } from "./PlayerContext";
import { formatRange } from "./position";
import { slideAlt, slideAtTime } from "./slides";
import Timestamp from "./Timestamp";

/** Every slide found in the video, with its text; the one on screen now is outlined. */
export default function SlidesPanel({ lecture }: { lecture: LectureOut }) {
  const { t } = useI18n();
  const { slides } = useLectureData();
  const { currentTime } = usePlayerTime();
  const job = lecture.jobs.find((j) => j.stage === "slides");

  if (!job) return <Empty>{t.slides.processedBefore}</Empty>;
  if (job.status !== "done" || !slides) return <Empty>{job.status === "failed" ? t.slides.failed : t.slides.looking}</Empty>;

  const current = slideAtTime(slides, currentTime);
  return (
    <div>
      {job.error && (
        <p role="status" className="mb-4 rounded-tile border-2 border-yellow bg-[color-mix(in_srgb,var(--yellow-400)_20%,var(--bg-surface))] p-3">
          <span aria-hidden="true">⚠ </span>
          {job.error}
        </p>
      )}
      {slides.length === 0 ? (
        <Empty>{t.slides.none}</Empty>
      ) : (
        <>
          <p className="mb-4 text-secondary">{t.slides.count(slides.length)}</p>
          <ol className="grid gap-4 sm:grid-cols-2">
            {slides.map((s) => (
              <SlideCard key={s.idx} slide={s} current={current === s.idx} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

function SlideCard({ slide, current }: { slide: SlideOut; current: boolean }) {
  const { t } = useI18n();
  return (
    <li className={`overflow-hidden rounded-card border-2 bg-surface shadow-[0_4px_0_var(--border)] ${current ? "border-blue ring-2 ring-blue" : "border-line"}`}>
      <img src={slide.image_url} alt={slideAlt(slide, t)} loading="lazy" className="aspect-video w-full bg-sunken object-contain" />
      <div className="p-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
          <h3 className="min-w-0 font-extrabold break-words">
            <span className="text-secondary">{slide.idx + 1}.</span> {slide.title || t.slides.untitled}
          </h3>
          <Timestamp seconds={slide.start_s} label={t.slides.show} />
          <span className="text-small text-secondary tabular-nums">{formatRange(slide.start_s, slide.end_s, "time", t)}</span>
        </div>
        {slide.text ? (
          <details className="mt-3">
            <summary className="min-h-[var(--target-min)] cursor-pointer content-center font-bold text-link">{t.slides.text}</summary>
            <p className="mt-1 whitespace-pre-line">{slide.text}</p>
          </details>
        ) : (
          <p className="mt-3 text-secondary">{t.slides.notRead}</p>
        )}
      </div>
    </li>
  );
}

/** Small clickable thumbnails (in the notes and in Ask answers). */
export function SlideThumbs({ slides, label }: { slides: SlideOut[]; label: string }) {
  if (slides.length === 0) return null;
  return (
    <div>
      <p className="caps text-small font-extrabold text-secondary">{label}</p>
      <ul className="mt-2 flex flex-wrap gap-3">
        {slides.map((s) => (
          <li key={s.idx}>
            <SlideThumb slide={s} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SlideThumb({ slide }: { slide: SlideOut }) {
  const { t } = useI18n();
  return (
    <figure className="w-44 overflow-hidden rounded-tile border-2 border-line bg-surface">
      <img src={slide.image_url} alt={slideAlt(slide, t)} loading="lazy" className="aspect-video w-full bg-sunken object-contain" />
      <figcaption className="flex items-center justify-between gap-1 p-2 text-small">
        <span className="min-w-0 truncate font-bold" title={slide.title}>
          {slide.title || t.slides.slideN(slide.idx + 1)}
        </span>
        <Timestamp seconds={slide.start_s} />
      </figcaption>
    </figure>
  );
}
