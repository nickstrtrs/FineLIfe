// Voice commands on a lecture: switch tabs, and work the player (play, pause, skip,
// start over; for a PDF, turn pages). Renders nothing; lives inside <PlayerProvider>.

import { useI18n } from "../i18n/I18nProvider";
import type { LectureTab } from "../lib/voiceCommands";
import { useVoiceHandler } from "../lib/voiceHandlers";
import { showPlayer } from "./Player";
import { usePlayerControls, usePlayerTime, usePositionUnit } from "./PlayerContext";

export default function LectureVoice<T extends LectureTab>({
  tabs,
  tabLabel,
  onTab,
}: {
  tabs: readonly T[];
  tabLabel: (id: T) => string;
  onTab: (id: T) => void;
}) {
  const { t, formatDuration } = useI18n();
  const { seek, togglePlay } = usePlayerControls();
  const { currentTime, duration, playing } = usePlayerTime();
  const isDoc = usePositionUnit() === "page";
  const page = Math.floor(currentTime); // PDF: the page shown, from 0

  useVoiceHandler((cmd) => {
    switch (cmd.kind) {
      case "tab": {
        const id = tabs.find((x) => x === cmd.tab);
        if (!id) return { ok: false, message: t.voice.noTab };
        onTab(id);
        return { ok: true, message: tabLabel(id) };
      }
      case "play":
        if (isDoc) return undefined;
        if (!playing) togglePlay();
        showPlayer();
        return { ok: true, message: t.voice.playing };
      case "pause":
        if (isDoc || !playing) return undefined; // maybe the read-aloud voice is what should stop
        togglePlay();
        return { ok: true, message: t.voice.pausedMedia };
      case "skip": {
        if (isDoc) return turnPage(page + Math.sign(cmd.seconds)); // "forward" / "back" on a PDF: one page
        seek(currentTime + cmd.seconds, { play: playing });
        showPlayer();
        const d = formatDuration(Math.abs(cmd.seconds));
        return { ok: true, message: cmd.seconds > 0 ? t.voice.forward(d) : t.voice.backward(d) };
      }
      case "restart":
        seek(0, { play: !isDoc });
        showPlayer();
        return { ok: true, message: t.voice.restarted };
      case "pageStep":
        return isDoc ? turnPage(page + cmd.delta) : undefined;
      case "page":
        return isDoc ? turnPage(cmd.n - 1) : undefined;
      default:
        return undefined;
    }
  });

  function turnPage(target: number) {
    const last = Math.round(duration); // for a PDF, duration is the last page's index
    if (target < 0 || target > last) return { ok: false, message: t.voice.noPage(target + 1) };
    seek(target, { play: false });
    showPlayer();
    return { ok: true, message: t.player.pageOf(target + 1, last + 1) };
  }

  return null;
}
