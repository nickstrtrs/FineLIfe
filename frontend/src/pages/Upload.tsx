import { useEffect, useRef, useState, type DragEvent } from "react";
import { useNavigate } from "react-router";
import { ACCEPTED_EXTENSIONS, getInfo, uploadLecture, type AppInfo } from "../api.ts";
import { formatBytes } from "../format.ts";

type Phase = { name: "idle" } | { name: "uploading"; progress: number } | { name: "error"; message: string };

const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(",");

function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i + 1).toLowerCase();
}

function defaultTitle(name: string): string {
  return name.replace(/\.[^.]+$/, "").replace(/_/g, " ").trim();
}

export default function Upload() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<(() => void) | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [dragging, setDragging] = useState(false);
  const [phase, setPhase] = useState<Phase>({ name: "idle" });

  const uploading = phase.name === "uploading";

  function choose(f: File | undefined) {
    if (!f) return;
    if (!ACCEPTED_EXTENSIONS.includes(extOf(f.name))) {
      setPhase({ name: "error", message: `“${f.name}” isn’t a supported audio or video file.` });
      return;
    }
    setFile(f);
    setTitle(defaultTitle(f.name));
    setPhase({ name: "idle" });
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (!uploading) choose(e.dataTransfer.files[0]);
  }

  async function start() {
    if (!file) return;
    setPhase({ name: "uploading", progress: 0 });
    const { promise, abort } = uploadLecture(file, title, (p) => setPhase({ name: "uploading", progress: p }));
    abortRef.current = abort;
    try {
      await promise;
      navigate("/");
    } catch (e) {
      setPhase({ name: "error", message: (e as Error).message });
    } finally {
      abortRef.current = null;
    }
  }

  return (
    <section className="mx-auto max-w-xl">
      <h1 className="text-2xl font-semibold">Upload a lecture</h1>

      <div
        role="button"
        tabIndex={0}
        aria-label="Choose a lecture file, or drop it here"
        onClick={() => !uploading && inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !uploading && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`mt-4 cursor-pointer rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
          dragging ? "border-neutral-900 bg-neutral-100" : "border-neutral-300 hover:bg-neutral-50"
        } ${uploading ? "cursor-not-allowed opacity-60" : ""}`}
      >
        {file ? (
          <>
            <p className="font-medium break-all">{file.name}</p>
            <p className="mt-1 text-sm text-neutral-600">{formatBytes(file.size)} · click to choose another</p>
          </>
        ) : (
          <>
            <p className="font-medium">Drop a recording here, or click to choose</p>
            <p className="mt-1 text-sm text-neutral-600">Video: mp4, mov, webm, mkv · Audio: mp3, m4a, wav, ogg, flac</p>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_ATTR}
          className="hidden"
          onChange={(e) => choose(e.target.files?.[0])}
        />
      </div>

      {file && (
        <label className="mt-4 block">
          <span className="text-sm font-medium">Title</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            disabled={uploading}
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2"
          />
        </label>
      )}

      {phase.name === "uploading" && (
        <div className="mt-4" aria-live="polite">
          <div className="h-2 overflow-hidden rounded-full bg-neutral-200">
            <div className="h-full bg-neutral-900 transition-[width]" style={{ width: `${phase.progress * 100}%` }} />
          </div>
          <p className="mt-1 text-sm text-neutral-600">
            {phase.progress < 1
              ? `Uploading… ${Math.round(phase.progress * 100)}%`
              : "Checking the file… you’ll see processing progress in your library."}
          </p>
        </div>
      )}

      {phase.name === "error" && (
        <p role="alert" className="mt-4 text-red-700">
          {phase.message}
        </p>
      )}

      <div className="mt-4 flex gap-2">
        <button
          onClick={start}
          disabled={!file || uploading}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-white disabled:opacity-40"
        >
          {uploading ? "Uploading…" : "Upload"}
        </button>
        {uploading && (
          <button onClick={() => abortRef.current?.()} className="rounded-lg border border-neutral-300 px-4 py-2">
            Cancel
          </button>
        )}
      </div>

      <PrivacyNote />
    </section>
  );
}

/** Says where the transcript goes, so students can decide what to upload. */
function PrivacyNote() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    getInfo().then(setInfo, () => setInfo(null));
  }, []);
  const where = info?.llm_provider === "claude" ? "Anthropic’s Claude API" : "Google’s Gemini API";
  return (
    <p className="mt-6 text-sm text-neutral-500">
      Your recording and its transcription stay on this computer. Only the transcript text is sent to {where} to write
      your notes.
      {info?.llm_provider !== "claude" &&
        " On Gemini’s free tier, Google may use what you send to improve its products, so avoid uploading recordings with private or sensitive content."}
    </p>
  );
}
