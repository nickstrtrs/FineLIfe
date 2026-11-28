// Shared player state for the Study page.
//
// Two contexts on purpose: controls (stable, never re-render consumers) and
// time (changes ~4x/second while playing). Components that only seek, like
// <Timestamp>, don't re-render on every tick.
//
// For a PDF lecture (unit "page") there is no media element: the "time" is the
// page being shown, seek() turns the page, and nothing plays.

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { PositionUnit } from "./position";

export interface PlayerTime {
  currentTime: number;
  duration: number;
  playing: boolean;
}

export interface SeekOptions {
  /** Start playing after seeking (default true: tapping a timestamp means "play from here"). */
  play?: boolean;
}

export interface PlayerControls {
  /** Callback ref for the <video>/<audio> element. */
  attach: (el: HTMLMediaElement | null) => void;
  seek: (seconds: number, options?: SeekOptions) => void;
  togglePlay: () => void;
}

const ControlsContext = createContext<PlayerControls | null>(null);
const TimeContext = createContext<PlayerTime>({ currentTime: 0, duration: 0, playing: false });
const UnitContext = createContext<PositionUnit>("time");

export function PlayerProvider({ children, unit = "time", pages = 0 }: { children: ReactNode; unit?: PositionUnit; pages?: number }) {
  const isDoc = unit === "page";
  const elRef = useRef<HTMLMediaElement | null>(null);
  const detachRef = useRef<(() => void) | null>(null);
  // A seek requested before the media's metadata loaded (e.g. from a ?t= link).
  const pendingSeek = useRef<{ t: number; play: boolean } | null>(null);
  const [time, setTime] = useState<PlayerTime>({ currentTime: 0, duration: isDoc ? Math.max(0, pages - 1) : 0, playing: false });

  const applySeek = useCallback((el: HTMLMediaElement, t: number, play: boolean) => {
    const max = Number.isFinite(el.duration) ? el.duration : t;
    const target = Math.min(Math.max(0, t), max);
    el.currentTime = target;
    setTime((prev) => ({ ...prev, currentTime: target })); // highlight moves immediately
    if (play) el.play().catch(() => {}); // play() can reject (autoplay policy); the user can press play
  }, []);

  const attach = useCallback(
    (el: HTMLMediaElement | null) => {
      detachRef.current?.();
      detachRef.current = null;
      elRef.current = el;
      if (!el) return;

      const sync = () =>
        setTime({
          currentTime: el.currentTime,
          duration: Number.isFinite(el.duration) ? el.duration : 0,
          playing: !el.paused && !el.ended,
        });
      const onMetadata = () => {
        sync();
        const p = pendingSeek.current;
        if (p) {
          pendingSeek.current = null;
          applySeek(el, p.t, p.play);
        }
      };
      const events = ["timeupdate", "seeked", "play", "pause", "ended", "durationchange"] as const;
      events.forEach((e) => el.addEventListener(e, sync));
      el.addEventListener("loadedmetadata", onMetadata);
      if (el.readyState >= HTMLMediaElement.HAVE_METADATA) onMetadata();

      detachRef.current = () => {
        events.forEach((e) => el.removeEventListener(e, sync));
        el.removeEventListener("loadedmetadata", onMetadata);
      };
    },
    [applySeek],
  );

  const seek = useCallback(
    (seconds: number, options?: SeekOptions) => {
      if (isDoc) {
        const last = Math.max(0, pages - 1);
        const page = Math.min(Math.max(0, Math.floor(seconds)), last);
        setTime({ currentTime: page, duration: last, playing: false });
        return;
      }
      const play = options?.play ?? true;
      const el = elRef.current;
      if (!el || el.readyState < HTMLMediaElement.HAVE_METADATA) {
        pendingSeek.current = { t: seconds, play };
        return;
      }
      applySeek(el, seconds, play);
    },
    [applySeek, isDoc, pages],
  );

  const togglePlay = useCallback(() => {
    const el = elRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  }, []);

  const controls = useMemo(() => ({ attach, seek, togglePlay }), [attach, seek, togglePlay]);

  return (
    <UnitContext.Provider value={unit}>
      <ControlsContext.Provider value={controls}>
        <TimeContext.Provider value={time}>{children}</TimeContext.Provider>
      </ControlsContext.Provider>
    </UnitContext.Provider>
  );
}

export function usePlayerControls(): PlayerControls {
  const ctx = useContext(ControlsContext);
  if (!ctx) throw new Error("usePlayerControls must be used inside <PlayerProvider>");
  return ctx;
}

export function usePlayerTime(): PlayerTime {
  return useContext(TimeContext);
}

/** "time" for recordings, "page" for PDFs: how positions are shown and what seek() means. */
export function usePositionUnit(): PositionUnit {
  return useContext(UnitContext);
}
