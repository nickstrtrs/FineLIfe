import { useState } from "react";
import { useMatch, useNavigate } from "react-router";
import { api } from "../api/client";
import { friendlyError } from "../api/errors";
import { useLectures } from "../api/LecturesProvider";
import type { LectureOut } from "../api/types";
import { useI18n } from "../i18n/I18nProvider";
import { announce } from "../lib/a11y";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Menu } from "./Menu";

/** The ⋯ menu of a lecture: Retry (if it failed) and Delete (with a confirmation dialog). */
export function LectureActions({ lecture, onChanged, className = "" }: { lecture: LectureOut; onChanged?: () => void; className?: string }) {
  const { t } = useI18n();
  const { refresh } = useLectures();
  const navigate = useNavigate();
  const viewing = useMatch("/lectures/:id/*")?.params.id;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const message = (e: unknown) => {
    const f = friendlyError(t, e);
    return f.detail ? `${f.message} ${t.errors.details}: ${f.detail}` : f.message;
  };

  const retry = async () => {
    setError(null);
    try {
      await api.retryLecture(lecture.id);
      announce(t.lecture.retrying(lecture.title));
      onChanged?.();
      await refresh();
    } catch (e) {
      setError(message(e));
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteLecture(lecture.id);
      setConfirming(false);
      announce(t.lecture.deleted(lecture.title));
      if (viewing === lecture.id) navigate("/");
      await refresh();
    } catch (e) {
      setConfirming(false);
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Menu
        label={t.recent.actions(lecture.title)}
        trigger={<span aria-hidden="true" className="text-h3 leading-none">⋯</span>}
        triggerClassName={`inline-flex min-h-[var(--target-min)] min-w-[var(--target-min)] shrink-0 items-center justify-center rounded-tile hover:bg-sunken ${className}`}
        items={[
          ...(lecture.status === "failed" ? [{ key: "retry", label: t.common.retry, icon: "↻", onSelect: () => void retry() }] : []),
          { key: "delete", label: t.common.delete, icon: "🗑", danger: true, onSelect: () => setConfirming(true) },
        ]}
      />
      {error && (
        <p role="alert" className="basis-full rounded-tile bg-error-bg p-2 text-small text-error">
          <span aria-hidden="true">✗ </span>
          {error}
        </p>
      )}
      <Dialog open={confirming} onClose={() => setConfirming(false)} title={t.lecture.deleteTitle} description={t.lecture.deleteBody(lecture.title)}>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>
            {t.common.cancel}
          </Button>
          <Button variant="danger" onClick={() => void remove()} disabled={busy}>
            {t.common.delete}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
