import type { Lecture } from "../api.ts";
import { usePlayerControls } from "./PlayerContext.tsx";

/** Native <video>/<audio> with browser controls, wired to PlayerContext. */
export default function MediaPlayer({ lecture }: { lecture: Pick<Lecture, "kind" | "media_url" | "title"> }) {
  const { attach } = usePlayerControls();

  if (lecture.kind === "video") {
    return (
      <video
        ref={attach}
        src={lecture.media_url}
        controls
        playsInline
        preload="metadata"
        aria-label={`Lecture video: ${lecture.title}`}
        className="aspect-video max-h-[32dvh] w-full rounded-xl bg-black lg:max-h-none"
      />
    );
  }
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4">
      <p className="mb-2 text-sm text-neutral-600">Audio lecture</p>
      <audio
        ref={attach}
        src={lecture.media_url}
        controls
        preload="metadata"
        aria-label={`Lecture audio: ${lecture.title}`}
        className="w-full"
      />
    </div>
  );
}
