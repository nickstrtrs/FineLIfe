import type { Lecture, Slide } from "../api.ts";
import Timestamp from "../components/Timestamp.tsx";
import { formatDuration } from "../format.ts";
import { usePlayerTime } from "../player/PlayerContext.tsx";
import { Empty } from "./Empty.tsx";
import { slideAlt, slideAtTime } from "./slides.ts";
import { useStudyData } from "./StudyData.tsx";

/** Every slide found in the video, with its text; the one on screen now is outlined. */
export default function SlidesPanel({ lecture }: { lecture: Lecture }) {
  const { slides } = useStudyData();
  const { currentTime } = usePlayerTime();
  const job = lecture.jobs.find((j) => j.stage === "slides");

  if (!job) return <Empty>This lecture was processed before slide reading existed. Upload it again to find its slides.</Empty>;
  if (job.status !== "done" || !slides) {
    return <Empty>{job.status === "failed" ? "Slides couldn’t be read. Use Retry above." : "Looking for slides in the video…"}</Empty>;
  }

  const current = slideAtTime(slides, currentTime);
  return (
    <div>
      {job.error && (
        <p role="status" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {job.error}
        </p>
      )}
      {slides.length === 0 ? (
        <Empty>No slides were found in this video.</Empty>
      ) : (
        <>
          <p className="mb-3 text-sm text-neutral-600">
            {slides.length} slide{slides.length === 1 ? "" : "s"}. Notes and Ask use the text on them too.
          </p>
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

function SlideCard({ slide, current }: { slide: Slide; current: boolean }) {
  return (
    <li className={`overflow-hidden rounded-xl border bg-white ${current ? "border-amber-400 ring-2 ring-amber-300" : "border-neutral-200"}`}>
      <img src={slide.image_url} alt={slideAlt(slide)} loading="lazy" className="aspect-video w-full bg-neutral-100 object-contain" />
      <div className="p-3">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h3 className="min-w-0 font-semibold break-words">
            <span className="text-neutral-600">{slide.idx + 1}.</span> {slide.title || "Untitled slide"}
          </h3>
          <Timestamp seconds={slide.start_s} label="Show" />
          <span className="text-xs text-neutral-600 tabular-nums">
            {formatDuration(slide.start_s)}–{formatDuration(slide.end_s)}
          </span>
        </div>
        {slide.text ? (
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-neutral-600 hover:text-neutral-900">Text on the slide</summary>
            <p className="mt-1 leading-relaxed whitespace-pre-line">{slide.text}</p>
          </details>
        ) : (
          <p className="mt-2 text-sm text-neutral-600">The text on this slide wasn’t read.</p>
        )}
      </div>
    </li>
  );
}

/** Small clickable thumbnails (used in the notes and in Ask answers). */
export function SlideThumbs({ slides, label }: { slides: Slide[]; label: string }) {
  if (slides.length === 0) return null;
  return (
    <div>
      <p className="text-sm font-semibold tracking-wide text-neutral-700 uppercase">{label}</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {slides.map((s) => (
          <li key={s.idx}>
            <SlideThumb slide={s} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SlideThumb({ slide }: { slide: Slide }) {
  return (
    <figure className="w-40 overflow-hidden rounded-lg border border-neutral-200 bg-white">
      <img src={slide.image_url} alt={slideAlt(slide)} loading="lazy" className="aspect-video w-full bg-neutral-100 object-contain" />
      <figcaption className="flex items-center justify-between gap-1 px-2 py-1 text-xs">
        <span className="min-w-0 truncate" title={slide.title}>
          {slide.title || `Slide ${slide.idx + 1}`}
        </span>
        <Timestamp seconds={slide.start_s} />
      </figcaption>
    </figure>
  );
}
