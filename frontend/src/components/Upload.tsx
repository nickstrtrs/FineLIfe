// Uploading a lecture: the "+ New lecture" menu button, the upload dialog (file, title,
// progress, errors) and dropping a file anywhere on the page. One provider, so the
// button can live in the sidebar, the drawer and the home page at the same time.

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { api, ApiError } from "../api/client";
import { friendlyError } from "../api/errors";
import { useLectures } from "../api/LecturesProvider";
import { DOCUMENT_EXTENSIONS, RECORDING_EXTENSIONS } from "../api/types";
import { useI18n } from "../i18n/I18nProvider";
import { announce } from "../lib/a11y";
import { useA11y } from "../lib/accessibility";
import { Button, buttonClass } from "./Button";
import { Dialog } from "./Dialog";
import { Menu } from "./Menu";
import { ProgressBar } from "./ProgressBar";

const extOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
const ACCEPTED: readonly string[] = [...RECORDING_EXTENSIONS, ...DOCUMENT_EXTENSIONS];
export const isAcceptedFile = (name: string) => ACCEPTED.includes(extOf(name));
export const defaultTitle = (name: string) => name.replace(/\.[^.]+$/, "").replace(/_+/g, " ").trim();

type Kind = "recording" | "pdf" | "any";
type Phase = { name: "idle" } | { name: "uploading"; progress: number } | { name: "error"; message: string; detail: string | null };

interface UploadValue {
  pick: (kind: Kind) => void;
  accept: (file: File) => void;
}
const UploadContext = createContext<UploadValue | null>(null);

export function UploadProvider({ children }: { children: ReactNode }) {
  const { t, formatBytes } = useI18n();
  const { settings } = useA11y();
  const { refresh } = useLectures();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [phase, setPhase] = useState<Phase>({ name: "idle" });
  const [dragging, setDragging] = useState(false);
  const inputs = { recording: useRef<HTMLInputElement>(null), pdf: useRef<HTMLInputElement>(null), any: useRef<HTMLInputElement>(null) };
  const abortRef = useRef<(() => void) | null>(null);
  const id = useId();

  const accept = useCallback(
    (f: File) => {
      setOpen(true);
      if (!isAcceptedFile(f.name)) {
        setFile(null);
        setPhase({ name: "error", message: t.errors.unsupportedFile(f.name), detail: null });
        announce(t.errors.unsupportedFile(f.name), "assertive");
        return;
      }
      setFile(f);
      setTitle(defaultTitle(f.name));
      setPhase({ name: "idle" });
    },
    [t],
  );

  const pick = useCallback((kind: Kind) => inputs[kind].current?.click(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    abortRef.current?.();
    setOpen(false);
    setFile(null);
    setPhase({ name: "idle" });
  };

  const upload = async () => {
    if (!file) return;
    setPhase({ name: "uploading", progress: 0 });
    const { promise, abort } = api.upload(file, title, (p) => setPhase({ name: "uploading", progress: p }));
    abortRef.current = abort;
    try {
      const lecture = await promise;
      abortRef.current = null;
      announce(t.composer.uploaded(lecture.title));
      setOpen(false);
      setFile(null);
      setPhase({ name: "idle" });
      void refresh();
      navigate(`/lectures/${lecture.id}`);
    } catch (e) {
      abortRef.current = null;
      if (e instanceof ApiError && e.status === -1) return setPhase({ name: "idle" }); // cancelled
      const f = friendlyError(t, e);
      setPhase({ name: "error", ...f });
      announce(f.message, "assertive");
    }
  };

  // Drop a file anywhere (unless the student turned drag and drop off).
  useEffect(() => {
    if (settings.noDrag) return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onOver = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const f = e.dataTransfer?.files?.[0];
      if (f) accept(f);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [accept, settings.noDrag]);

  const value = useMemo(() => ({ pick, accept }), [pick, accept]);
  const uploading = phase.name === "uploading";
  const pct = uploading ? Math.round(phase.progress * 100) : 0;

  return (
    <UploadContext.Provider value={value}>
      {children}

      {dragging && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-sky/90 p-8">
          <div className="rounded-card border-4 border-dashed border-blue-dark bg-surface px-10 py-8 text-center">
            <p className="text-h2 font-extrabold">{t.upload.dropHere}</p>
            <p className="mt-1 text-secondary">{t.upload.dropHint}</p>
          </div>
        </div>
      )}

      <Dialog open={open} onClose={close} title={t.upload.dialogTitle}>
        {file && (
          <div className="flex items-start gap-3 rounded-tile border-2 border-line bg-page p-3">
            <span aria-hidden="true" className="text-h2">{extOf(file.name) === "pdf" ? "📄" : "🎬"}</span>
            <div className="min-w-0">
              <p className="font-bold break-all">{file.name}</p>
              <p className="text-small text-secondary">{formatBytes(file.size)}</p>
            </div>
          </div>
        )}

        {file && !uploading && (
          <div className="mt-4">
            <label htmlFor={`${id}-title`} className="block font-bold">
              {t.composer.titleLabel}
            </label>
            <input
              id={`${id}-title`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              className="mt-1 block min-h-[var(--target-min)] w-full rounded-tile border-2 border-line-input bg-surface px-3"
            />
          </div>
        )}

        {uploading && (
          <div className="mt-4">
            <ProgressBar value={pct} label={t.composer.uploading(pct)} />
            <p className="mt-2 text-secondary" aria-live="polite">
              {phase.progress < 1 ? t.composer.uploading(pct) : t.composer.checking}
            </p>
          </div>
        )}

        {phase.name === "error" && (
          <div role="alert" className="mt-4 rounded-tile border-2 border-error bg-error-bg p-3 text-error">
            <p className="font-bold">
              <span aria-hidden="true">✗ </span>
              {phase.message}
            </p>
            {phase.detail && (
              <p className="mt-1 text-small">
                {t.errors.details}: {phase.detail}
              </p>
            )}
          </div>
        )}

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={close}>
            {uploading ? t.composer.cancel : t.common.close}
          </Button>
          {file && !uploading && <Button onClick={() => void upload()}>{t.composer.upload}</Button>}
          {!file && phase.name === "error" && <Button onClick={() => pick("any")}>{t.composer.recording} / {t.composer.pdf}</Button>}
        </div>
      </Dialog>

      {(["recording", "pdf", "any"] as const).map((kind) => (
        <input
          key={kind}
          ref={inputs[kind]}
          type="file"
          hidden
          accept={(kind === "recording" ? RECORDING_EXTENSIONS : kind === "pdf" ? DOCUMENT_EXTENSIONS : ACCEPTED).map((e) => `.${e}`).join(",")}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) accept(f);
          }}
        />
      ))}
    </UploadContext.Provider>
  );
}

export function useUpload(): UploadValue {
  const ctx = useContext(UploadContext);
  if (!ctx) throw new Error("useUpload must be used inside <UploadProvider>");
  return ctx;
}

/** "+ New lecture": a menu of what to upload (photos of notes: coming soon). */
export function NewLectureButton({ onPicked, block = true }: { onPicked?: () => void; block?: boolean }) {
  const { t } = useI18n();
  const { pick } = useUpload();
  const choose = (kind: Kind) => {
    onPicked?.();
    pick(kind);
  };
  return (
    <div data-new-lecture className={block ? "w-full" : "inline-flex"}>
    <Menu
      label={t.upload.menuLabel}
      placement="bottom-center"
      className={block ? "relative flex w-full" : "relative inline-flex"}
      triggerClassName={buttonClass({ block })}
      trigger={
        <>
          <span aria-hidden="true" className="text-h3 leading-none">+</span>
          {t.upload.newLecture}
        </>
      }
      items={[
        { key: "rec", label: t.composer.recording, hint: t.composer.recordingHint, icon: "🎬", onSelect: () => choose("recording") },
        { key: "pdf", label: t.composer.pdf, hint: t.composer.pdfHint, icon: "📄", onSelect: () => choose("pdf") },
        { key: "img", label: t.composer.images, icon: "🖼", badge: t.composer.soon, disabled: true },
      ]}
    />
    </div>
  );
}
