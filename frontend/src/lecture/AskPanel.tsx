import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api/client";
import { friendlyError } from "../api/errors";
import type { ChatMessageOut, LectureOut } from "../api/types";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { Spinner } from "../components/Spinner";
import { useI18n } from "../i18n/I18nProvider";
import { announce } from "../lib/a11y";
import { citedLines, isSendKey, starterQuestions } from "./ask";
import { Empty } from "./Empty";
import { useLectureData } from "./LectureData";
import { usePositionUnit } from "./PlayerContext";
import { positionWords } from "./position";
import { ReadAloudButton } from "./ReadAloud";
import { SlideThumb } from "./SlidesPanel";
import Timestamp from "./Timestamp";

const MAX_QUESTION_CHARS = 1000;

/** Ask the lecture: answers only from the lecture, each part linked to where it is said. Saved on the server. */
export default function AskPanel({ lecture }: { lecture: LectureOut }) {
  const { t, locale } = useI18n();
  const unit = usePositionUnit();
  const { segments, topics } = useLectureData();
  const [messages, setMessages] = useState<ChatMessageOut[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const seen = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.chat(lecture.id, locale).then(
      (m) => !cancelled && setMessages(m),
      (e: Error) => !cancelled && setLoadError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, [lecture.id, locale]);

  // Keep the newest turn in view as the conversation grows (not on first load).
  const count = messages?.length ?? 0;
  useEffect(() => {
    if (messages === null) return;
    const grew = seen.current !== null && count > seen.current;
    seen.current = count;
    if (grew || pending) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, count, pending]);

  if (!segments) return <Empty>{t.ask.needsText}</Empty>;

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || pending) return;
    setPending(question);
    setError(null);
    setDraft("");
    try {
      const { question: q, answer } = await api.ask(lecture.id, question, locale);
      setMessages((m) => [...(m ?? []), q, answer]);
      announce(answer.text);
    } catch (e) {
      const f = friendlyError(t, e);
      setError(f.detail && f.detail !== f.message ? `${f.message} ${t.errors.details}: ${f.detail}` : f.message);
      setDraft(question);
    } finally {
      setPending(null);
      inputRef.current?.focus();
    }
  };

  const clear = async () => {
    try {
      await api.clearChat(lecture.id);
      setMessages([]);
      setError(null);
    } catch (e) {
      setError(friendlyError(t, e).message);
    } finally {
      setConfirmClear(false);
    }
  };

  const empty = messages !== null && messages.length === 0 && !pending;

  return (
    <section aria-label={t.tabs.ask} className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-1 text-secondary">{t.ask.intro(positionWords(unit, t).links)}</p>
        {count > 0 && (
          <Button variant="secondary" compact onClick={() => setConfirmClear(true)} disabled={!!pending}>
            {t.ask.clear}
          </Button>
        )}
      </div>

      {loadError && (
        <p role="alert" className="text-error">
          <span aria-hidden="true">✗ </span>
          {t.ask.loadError(loadError)}
        </p>
      )}

      {empty && (
        <div>
          <p className="font-bold">{t.ask.tryAsking}</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {starterQuestions(topics, t).map((q) => (
              <li key={q}>
                <button
                  type="button"
                  onClick={() => void send(q)}
                  className="min-h-[var(--target-min)] rounded-full border-2 border-line-strong bg-surface px-4 text-left font-bold hover:border-blue hover:bg-sky"
                >
                  {q}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ol aria-label={t.ask.conversation} className="space-y-4">
        {messages?.map((m) => (
          <li key={m.id}>{m.role === "user" ? <Question text={m.text} /> : <AnswerCard message={m} />}</li>
        ))}
        {pending && (
          <li>
            <Question text={pending} />
            <p role="status" className="mt-3 flex items-center gap-2 text-secondary">
              <Spinner />
              {t.ask.looking}
            </p>
          </li>
        )}
      </ol>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-tile border-2 border-error bg-error-bg p-3 text-error">
          <span className="min-w-0 flex-1">
            <span aria-hidden="true">✗ </span>
            {error}
          </span>
          <Button compact onClick={() => void send(draft)} disabled={!draft.trim()}>
            {t.common.retry}
          </Button>
        </div>
      )}

      <div ref={endRef} />

      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send(draft);
        }}
        className="flex items-end gap-3"
      >
        <div className="min-w-0 flex-1">
          <label htmlFor="ask-input" className="sr-only">
            {t.ask.inputLabel}
          </label>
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
            placeholder={t.ask.placeholder}
            className="block w-full resize-y rounded-card border-2 border-line-input bg-surface px-4 py-3"
          />
          {draft.length > MAX_QUESTION_CHARS - 200 && (
            <p className="mt-1 text-small text-secondary tabular-nums" aria-live="polite">
              {t.ask.chars(draft.length, MAX_QUESTION_CHARS)}
            </p>
          )}
        </div>
        <Button type="submit" disabled={!draft.trim() || !!pending}>
          {t.ask.send}
        </Button>
      </form>

      <Dialog open={confirmClear} onClose={() => setConfirmClear(false)} title={t.ask.clearTitle} description={t.ask.clearBody}>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setConfirmClear(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="danger" onClick={() => void clear()}>
            {t.ask.clear}
          </Button>
        </div>
      </Dialog>
    </section>
  );
}

function Question({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <div className="ml-auto w-fit max-w-[85%] rounded-card rounded-br-md bg-btn px-4 py-3 break-words whitespace-pre-wrap text-btn-ink">
      <span className="sr-only">{t.ask.youAsked} </span>
      {text}
    </div>
  );
}

function AnswerCard({ message }: { message: ChatMessageOut }) {
  const { t } = useI18n();
  const { segments, slides } = useLectureData();
  const lines = citedLines(message.parts);
  const lineText = (idx: number) => (segments?.[idx]?.idx === idx ? segments[idx] : segments?.find((s) => s.idx === idx))?.text;
  const slidesAt = (line: number) => slides?.filter((s) => s.line === line) ?? [];
  const withSlides = lines.some((l) => slidesAt(l).length > 0);

  return (
    <article aria-label={t.ask.answer} className="rounded-card border-2 border-line bg-surface p-5 shadow-[0_4px_0_var(--border)]">
      {message.covered === false && (
        <p className="mb-3 inline-block rounded-full bg-[color-mix(in_srgb,var(--yellow-400)_30%,var(--bg-surface))] px-3 py-1 text-small font-bold">
          <span aria-hidden="true">ⓘ </span>
          {t.ask.notCovered}
        </p>
      )}
      <div className="space-y-3">
        {message.parts.map((p, i) => (
          <p key={i} className={`max-w-[70ch] ${p.lines.length === 0 && message.covered ? "text-secondary" : ""}`}>
            {p.text}{" "}
            {p.lines.map((line) => (
              <span key={line} className="mr-1 inline-block">
                <Timestamp seg={line} />
              </span>
            ))}
          </p>
        ))}
      </div>
      <ReadAloudButton text={message.parts.map((p) => p.text).join(" ")} className="mt-3" />
      {lines.length > 0 && (
        <details className="mt-3">
          <summary className="min-h-[var(--target-min)] cursor-pointer content-center font-bold text-link">
            {withSlides ? t.ask.showLinesAndSlides(lines.length) : t.ask.showLines(lines.length)}
          </summary>
          <ul className="mt-2 space-y-2 border-l-4 border-line pl-3">
            {lines.map((line) => (
              <li key={line}>
                <div className="flex gap-2">
                  <Timestamp seg={line} />
                  <span>{lineText(line) ?? "…"}</span>
                </div>
                {slidesAt(line).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <span className="sr-only">{t.ask.onScreen}</span>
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
