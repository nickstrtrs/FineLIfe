import { useEffect, useRef, useState, type FormEvent } from "react";
import { askLecture, clearChat, getChat, MAX_QUESTION_CHARS, type ChatMessage, type Lecture } from "../api.ts";
import Timestamp from "../components/Timestamp.tsx";
import { citedLines, isSendKey, starterQuestions } from "./ask.ts";
import { Empty } from "./Empty.tsx";
import { SlideThumb } from "./SlidesPanel.tsx";
import { useStudyData } from "./StudyData.tsx";

/**
 * Ask the lecture: answers come only from the transcript, and every part links
 * to the moment it was said. The chat is saved on the server.
 */
export default function AskPanel({ lecture }: { lecture: Lecture }) {
  const { segments, topics } = useStudyData();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null); // the question being answered
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    getChat(lecture.id).then(
      (m) => !cancelled && setMessages(m),
      (e: Error) => !cancelled && setLoadError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, [lecture.id]);

  // Keep the newest turn in view as the conversation grows (the question, then its
  // answer). Not on first load: opening the tab shouldn't scroll the page away.
  const count = messages?.length ?? 0;
  const loaded = messages !== null;
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const grew = seen.current !== null && count > seen.current;
    seen.current = count;
    if (grew || pending) endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [loaded, count, pending]);

  if (!segments) {
    return <Empty>You can ask questions once the transcript is ready.</Empty>;
  }

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || pending) return;
    setPending(question);
    setError(null);
    setDraft("");
    try {
      const { question: q, answer } = await askLecture(lecture.id, question);
      setMessages((m) => [...(m ?? []), q, answer]);
    } catch (e) {
      setError((e as Error).message);
      setDraft(question); // keep what they typed, so trying again is one click
    } finally {
      setPending(null);
      inputRef.current?.focus();
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(draft);
  };

  const clear = async () => {
    if (!window.confirm("Clear this conversation? This can’t be undone.")) return;
    try {
      await clearChat(lecture.id);
      setMessages([]);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const empty = messages !== null && messages.length === 0 && !pending;

  return (
    <section aria-label="Ask the lecture" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-sm text-neutral-600">
          Answers come only from this lecture. Each part links (▶&#xFE0E;) to where it’s said, so you can check it.
        </p>
        {count > 0 && (
          <button type="button" onClick={clear} disabled={!!pending} className="text-sm text-neutral-600 underline hover:text-neutral-900 disabled:opacity-50">
            Clear conversation
          </button>
        )}
      </div>

      {loadError && (
        <p role="alert" className="text-sm text-red-700">
          Couldn’t load earlier questions: {loadError}
        </p>
      )}

      {empty && (
        <div>
          <p className="text-sm font-medium text-neutral-700">Try asking:</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {starterQuestions(topics).map((q) => (
              <li key={q}>
                <button
                  type="button"
                  onClick={() => void send(q)}
                  className="rounded-full border border-neutral-300 bg-white px-3 py-1.5 text-left text-sm hover:border-neutral-500"
                >
                  {q}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ol aria-label="Conversation" className="space-y-3">
        {messages?.map((m) => (
          <li key={m.id}>{m.role === "user" ? <Question text={m.text} /> : <AnswerCard message={m} />}</li>
        ))}
        {pending && (
          <li>
            <Question text={pending} />
            <p role="status" className="mt-3 text-sm text-neutral-500">
              Looking through the lecture…
            </p>
          </li>
        )}
      </ol>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={() => void send(draft)} disabled={!draft.trim()} className="rounded-lg bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-50">
            Try again
          </button>
        </div>
      )}

      <div ref={endRef} />

      <form onSubmit={onSubmit} className="flex items-end gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Your question about the lecture
        </label>
        <div className="min-w-0 flex-1">
          <textarea
            id="ask-input"
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (isSendKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing })) {
                e.preventDefault();
                void send(draft);
              }
            }}
            rows={2}
            maxLength={MAX_QUESTION_CHARS}
            placeholder="Ask about this lecture…"
            className="block w-full resize-y rounded-xl border border-neutral-300 bg-white px-3 py-2 text-base focus:border-neutral-500 focus:outline-none"
          />
          {draft.length > MAX_QUESTION_CHARS - 200 && (
            <p className="mt-1 text-xs text-neutral-500 tabular-nums" aria-live="polite">
              {draft.length}/{MAX_QUESTION_CHARS} characters
            </p>
          )}
        </div>
        <button type="submit" disabled={!draft.trim() || !!pending} className="rounded-xl bg-neutral-900 px-4 py-2.5 text-white disabled:opacity-50">
          Ask
        </button>
      </form>
    </section>
  );
}

function Question({ text }: { text: string }) {
  return (
    <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-neutral-900 px-3 py-2 break-words whitespace-pre-wrap text-white">
      <span className="sr-only">You asked: </span>
      {text}
    </div>
  );
}

function AnswerCard({ message }: { message: ChatMessage }) {
  const { segments, slides } = useStudyData();
  const lines = citedLines(message.parts);
  const slidesAt = (line: number) => slides?.filter((s) => s.line === line) ?? [];
  const lineText = (idx: number) => (segments?.[idx]?.idx === idx ? segments[idx] : segments?.find((s) => s.idx === idx))?.text;

  return (
    <article aria-label="Answer" className="rounded-xl border border-neutral-200 bg-white p-4">
      {message.covered === false && (
        <p className="mb-2 inline-block rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">Not covered in this lecture</p>
      )}
      <div className="space-y-2 leading-relaxed">
        {message.parts.map((p, i) => (
          // A part with no lines in a covered answer isn't backed by a specific moment: shown quieter.
          <p key={i} className={p.lines.length === 0 && message.covered ? "text-neutral-600" : undefined}>
            {p.text}{" "}
            {p.lines.map((line) => (
              <span key={line} className="mr-1 inline-block">
                <Timestamp seg={line} />
              </span>
            ))}
          </p>
        ))}
      </div>
      {lines.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-neutral-600 hover:text-neutral-900">
            Show what the lecturer said{lines.some((l) => slidesAt(l).length > 0) ? " and showed" : ""} ({lines.length} {lines.length === 1 ? "line" : "lines"})
          </summary>
          <ul className="mt-2 space-y-1.5 border-l-2 border-neutral-200 pl-3">
            {lines.map((line) => (
              <li key={line}>
                <div className="flex gap-2">
                  <Timestamp seg={line} />
                  <span className="text-neutral-700">{lineText(line) ?? "…"}</span>
                </div>
                {slidesAt(line).length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    <span className="sr-only">On screen at this moment:</span>
                    {slidesAt(line).map((s) => (
                      <SlideThumb key={s.idx} slide={s} />
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
