import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { api } from "../api/client";
import type { LectureOut } from "../api/types";
import { useI18n } from "../i18n/I18nProvider";
import { useLectureData } from "./LectureData";
import { usePlayerControls, usePlayerTime } from "./PlayerContext";
import { toVtt } from "./position";

/** The element around the player, so a page or time chip can bring it into view. */
export const PLAYER_ID = "lecture-player";

/** Scrolls the player into view if any of it is off screen (smoothly, unless calm mode / reduced motion). */
export function showPlayer() {
  const el = document.getElementById(PLAYER_ID);
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.top >= 0 && r.bottom <= window.innerHeight) return;
  const calm = getComputedStyle(document.documentElement).getPropertyValue("--motion").trim() === "0";
  el.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
}

/** The lecture itself: <video>/<audio> with native controls (and captions), or a page viewer for PDFs. */
export default function Player({ lecture }: { lecture: LectureOut }) {
  const { t, locale } = useI18n();
  const { attach } = usePlayerControls();
  const { segments } = useLectureData();

  // Captions from the transcript (in the UI language), for the browser's video player.
  const vtt = useMemo(() => (segments && lecture.kind === "video" ? URL.createObjectURL(new Blob([toVtt(segments)], { type: "text/vtt" })) : null), [segments, lecture.kind]);
  useEffect(() => () => {
    if (vtt) URL.revokeObjectURL(vtt);
  }, [vtt]);

  if (lecture.kind === "document") return <PageViewer lecture={lecture} />;
  if (lecture.kind === "video") {
    return (
      <video
        ref={attach}
        src={api.mediaUrl(lecture.id)}
        controls
        playsInline
        preload="metadata"
        aria-label={t.player.video(lecture.title)}
        className="aspect-video max-h-[32dvh] w-full rounded-card bg-black desk:max-h-none"
      >
        {vtt && <track key={vtt} kind="captions" src={vtt} srcLang={locale} label={t.player.captions} />}
      </video>
    );
  }
  return (
    <div className="rounded-card border-2 border-line bg-surface p-4 shadow-[0_4px_0_var(--border)]">
      <p className="mb-2 font-bold">
        <span aria-hidden="true">🎧 </span>
        {t.player.audioCaption}
      </p>
      <audio ref={attach} src={api.mediaUrl(lecture.id)} controls preload="metadata" aria-label={t.player.audio(lecture.title)} className="w-full" />
    </div>
  );
}

/** A PDF, one page at a time: buttons, arrow keys, or any page link in the notes turn it. */
function PageViewer({ lecture }: { lecture: LectureOut }) {
  const { t } = useI18n();
  const { seek } = usePlayerControls();
  const { currentTime } = usePlayerTime();
  const pages = lecture.pages ?? 0;
  const page = Math.min(Math.floor(currentTime), Math.max(0, pages - 1));
  const ready = lecture.jobs.some((j) => j.stage === "read_pdf" && j.status === "done");
  const [loaded, setLoaded] = useState<number | null>(null);

  useEffect(() => {
    if (ready && page + 1 < pages) new Image().src = api.pageImageUrl(lecture.id, page + 1); // turning feels instant
  }, [ready, page, pages, lecture.id]);

  const go = (p: number) => seek(p, { play: false });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "PageDown") go(page + 1);
    else if (e.key === "ArrowLeft" || e.key === "PageUp") go(page - 1);
    else return;
    e.preventDefault();
  };
  const navButton =
    "inline-flex min-h-[var(--target-min)] min-w-[var(--target-min)] items-center justify-center gap-1 rounded-tile border-2 border-line-strong bg-surface px-3 font-bold shadow-[0_3px_0_var(--border-strong)] hover:bg-sky disabled:text-disabled disabled:shadow-none";

  return (
    <section aria-label={t.player.pdf(lecture.title)} className="overflow-hidden rounded-card border-2 border-line bg-surface shadow-[0_4px_0_var(--border)]">
      <div
        tabIndex={0}
        onKeyDown={onKeyDown}
        aria-label={`${t.player.pageOf(page + 1, pages)}. ${t.player.turnHint}`}
        className="flex max-h-[32dvh] items-center justify-center bg-sunken desk:max-h-[55dvh]"
      >
        {ready ? (
          <img
            key={page}
            src={api.pageImageUrl(lecture.id, page)}
            alt={t.player.pageAlt(page + 1, pages)}
            onLoad={() => setLoaded(page)}
            className={`max-h-[32dvh] w-auto max-w-full object-contain desk:max-h-[55dvh] ${loaded === page ? "" : "opacity-60"}`}
          />
        ) : (
          <p className="p-8 text-secondary">{t.player.preparingPages}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t-2 border-line p-3">
        <button type="button" onClick={() => go(page - 1)} disabled={page <= 0} aria-label={t.player.previousPage} className={navButton}>
          <span aria-hidden="true">←</span>
          <span aria-hidden="true" className="max-sm:hidden">{t.player.previous}</span>
        </button>
        <span className="font-bold tabular-nums" aria-live="polite">
          {t.player.pageOf(page + 1, pages)}
        </span>
        <button type="button" onClick={() => go(page + 1)} disabled={page >= pages - 1} aria-label={t.player.nextPage} className={navButton}>
          <span aria-hidden="true" className="max-sm:hidden">{t.player.next}</span>
          <span aria-hidden="true">→</span>
        </button>
        <a href={api.mediaUrl(lecture.id)} target="_blank" rel="noreferrer" className="ml-auto">
          {t.player.openPdf}
          <span className="sr-only"> {t.player.newTab}</span>
        </a>
      </div>
    </section>
  );
}
