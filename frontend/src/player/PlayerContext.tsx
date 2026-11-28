// Shared player state for the Study page.
//
// Two contexts on purpose: controls (stable, never re-render consumers) and
// time (changes ~4x/second while playing). Components that only seek, like
// <Timestamp>, don't re-render on every tick.

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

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

export function PlayerProvider({ children }: { children: ReactNode }) {
  const elRef = useRef<HTMLMediaElement | null>(null);
  const detachRef = useRef<(() => void) | null>(null);
  // A seek requested before the media's metadata loaded (e.g. from a ?t= link).
  const pendingSeek = useRef<{ t: number; play: boolean } | null>(null);
  const [time, setTime] = useState<PlayerTime>({ currentTime: 0, duration: 0, playing: false });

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
      const play = options?.play ?? true;
      const el = elRef.current;
      if (!el || el.readyState < HTMLMediaElement.HAVE_METADATA) {
        pendingSeek.current = { t: seconds, play };
        return;
      }
      applySeek(el, seconds, play);
    },
    [applySeek],
  );

  const togglePlay = useCallback(() => {
    const el = elRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  }, []);

  const controls = useMemo(() => ({ attach, seek, togglePlay }), [attach, seek, togglePlay]);

  return (
    <ControlsContext.Provider value={controls}>
      <TimeContext.Provider value={time}>{children}</TimeContext.Provider>
    </ControlsContext.Provider>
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
