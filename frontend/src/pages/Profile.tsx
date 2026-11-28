import { useCallback, useId, useState } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import { friendlyError } from "../api/errors";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Dialog } from "../components/Dialog";
import { Mascot } from "../components/Mascot";
import { mascotFor } from "../components/mascotVariant";
import { Spinner } from "../components/Spinner";
import { el } from "../i18n/el";
import { en } from "../i18n/en";
import { browserLocale, useI18n } from "../i18n/I18nProvider";
import type { Messages } from "../i18n/types";
import { PageTitle } from "../layout/PageTitle";
import { announce } from "../lib/a11y";
import { changedKeys, fromSuggestion, useA11y, type A11ySettings } from "../lib/accessibility";
import { useProfile } from "../lib/profile";
import { storage } from "../lib/storage";
import { useVoice, type VoiceError, type VoiceState } from "../lib/useVoice";

const POPULAR = [
  { key: "gaming", icon: "🎮" },
  { key: "sports", icon: "⚽" },
  { key: "music", icon: "🎵" },
  { key: "space", icon: "🚀" },
  { key: "dinosaurs", icon: "🦖" },
] as const;
type PopularKey = (typeof POPULAR)[number]["key"];

/** Which popular tile a stored interest is (saved in either language), or null for the student's own. */
export function popularFor(interest: string | undefined): PopularKey | null {
  if (!interest) return null;
  const s = interest.trim().toLocaleLowerCase();
  return POPULAR.find(({ key }) => [el.profile.interests[key], en.profile.interests[key]].some((l) => l.toLocaleLowerCase() === s))?.key ?? null;
}

const SETTING_LABEL: Record<keyof A11ySettings, (t: Messages) => string> = {
  textScale: (t) => t.a11y.textSize,
  font: (t) => t.a11y.font,
  lineHeight: (t) => t.a11y.lineHeight,
  letterSpacing: (t) => t.a11y.letterSpacing,
  wordSpacing: (t) => t.a11y.wordSpacing,
  paragraphSpacing: (t) => t.a11y.paragraphSpacing,
  theme: (t) => t.a11y.theme,
  strongFocus: (t) => t.a11y.strongFocus,
  calm: (t) => t.a11y.calm,
  focusMode: (t) => t.a11y.focusMode,
  largeTargets: (t) => t.a11y.largeTargets,
  noDrag: (t) => t.a11y.noDrag,
  readAloud: (t) => t.a11y.readAloud,
  ttsRate: (t) => t.a11y.ttsRate,
  literal: (t) => t.a11y.literal,
};

const tileBase =
  "flex min-h-[7rem] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-card border-2 p-4 text-center font-bold shadow-[0_4px_0_var(--border-strong)]";
const tileState = (selected: boolean) => (selected ? "border-blue bg-sky" : "border-line-strong bg-surface hover:bg-sunken");
const micClass = (state: VoiceState) =>
  state === "idle" ? "" : "!border-error !bg-error !text-white shadow-[0_4px_0_#7a1a14]";

export default function Profile() {
  const { t, setLocale } = useI18n();
  const { profile, saveProfile, resetProfile } = useProfile();
  const { settings, update, reset: resetA11y } = useA11y();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const id = useId();

  const deleteAll = () => {
    storage.clearAll();
    resetProfile();
    resetA11y();
    setLocale(browserLocale());
    setConfirmDelete(false);
    announce(t.profile.deletedAll);
  };

  return (
    <div className="space-y-6">
      <PageTitle>{t.profile.title}</PageTitle>

      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <Mascot variant={mascotFor(profile.interests)} size={5} />
          <div className="min-w-[14rem] flex-1">
            <label htmlFor={`${id}-name`} className="block font-bold">
              {t.profile.nameLabel}
            </label>
            <input
              id={`${id}-name`}
              value={profile.name}
              onChange={(e) => saveProfile({ name: e.target.value.slice(0, 60) })}
              autoComplete="given-name"
              aria-describedby={`${id}-name-hint`}
              className="mt-1 block min-h-[var(--target-min)] w-full max-w-sm rounded-tile border-2 border-line-input bg-surface px-3"
            />
            <p id={`${id}-name-hint`} className="mt-1 text-small text-secondary">
              {t.profile.nameHint}
            </p>
          </div>
        </div>
      </Card>

      <NeedsCard settings={settings} update={update} />

      <InterestCard />

      <section aria-labelledby={`${id}-privacy`}>
        <Card>
          <h2 id={`${id}-privacy`} className="text-h2 font-extrabold">
            {t.profile.privacyTitle}
          </h2>
          <p className="mt-1 text-secondary">{t.profile.privacyBody}</p>
          <Button variant="danger" className="mt-4" onClick={() => setConfirmDelete(true)}>
            {t.profile.deleteAll}
          </Button>
        </Card>
      </section>

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title={t.profile.deleteAllTitle} description={t.profile.deleteAllBody}>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="danger" onClick={deleteAll}>
            {t.common.delete}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

/** "What makes studying hard?" -> the AI adjusts the accessibility settings (with consent, undoable). */
function NeedsCard({ settings, update }: { settings: A11ySettings; update: (c: Partial<A11ySettings>) => void }) {
  const { t, locale } = useI18n();
  const id = useId();
  const [text, setText] = useState(""); // never stored
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ summary: string; changed: (keyof A11ySettings)[]; before: A11ySettings } | null>(null);

  const onDone = useCallback((heard: string) => setText((x) => (x.trim() ? `${x.trim()} ${heard}` : heard).slice(0, 2000)), []);
  const onError = useCallback((e: VoiceError) => setError(e === "no-mic" ? t.profile.voiceNoMic : t.profile.voiceError), [t]);
  const voice = useVoice({ lang: locale === "el" ? "el-GR" : "en-US", onDone, onError });

  const apply = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const before = settings;
      const s = await api.accessibilityFromDescription(text.trim(), locale, { ...before });
      const after = fromSuggestion(s);
      update(after);
      const changed = changedKeys(before, after);
      setResult({ summary: s.summary, changed, before });
      announce(`${t.profile.needsDone} ${s.summary}`);
    } catch (e) {
      const f = friendlyError(t, e);
      setError(f.detail ? `${f.message} ${t.errors.details}: ${f.detail}` : f.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={`${id}-needs`}>
      <Card>
        <h2 id={`${id}-needs`} className="text-h2 font-extrabold">
          {t.profile.needsTitle}
        </h2>
        <p className="mt-1 max-w-[70ch] text-secondary">{t.profile.needsIntro}</p>

        <div className="mt-4">
          <label htmlFor={`${id}-text`} className="block font-bold">
            {t.profile.needsLabel}
          </label>
          <textarea
            id={`${id}-text`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={2000}
            rows={3}
            placeholder={t.profile.needsPlaceholder}
            className="mt-1 block w-full rounded-tile border-2 border-line-input bg-surface px-3 py-2"
          />
        </div>

        {voice.supported && (
          <Button variant="secondary" className={`mt-3 ${micClass(voice.state)}`} onClick={voice.press} aria-pressed={voice.state !== "idle"}>
            <span aria-hidden="true">{voice.state === "listening" ? "●" : "🎤"}</span>
            {voice.state === "idle" ? t.profile.needsMic : voice.state === "armed" ? t.profile.voicePressToSpeak : t.profile.voiceListening}
          </Button>
        )}

        <label className="mt-4 flex max-w-[70ch] cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            aria-describedby={`${id}-privacy`}
            className="mt-1 h-6 w-6 shrink-0 accent-[var(--text-link)]"
          />
          <span className="font-bold">{t.profile.needsConsent}</span>
        </label>
        <p id={`${id}-privacy`} className="mt-1 max-w-[70ch] pl-9 text-small text-secondary">
          {t.profile.needsPrivacy}
        </p>

        <Button className="mt-4" onClick={() => void apply()} disabled={!text.trim() || !consent || busy || voice.state === "listening"}>
          {busy && <Spinner />}
          {busy ? t.profile.needsWorking : t.profile.needsApply}
        </Button>

        {error && (
          <p role="alert" className="mt-3 rounded-tile bg-error-bg p-3 text-error">
            <span aria-hidden="true">✗ </span>
            {error}
          </p>
        )}

        {result && (
          <div className="mt-4 rounded-tile border-2 border-success bg-success-bg p-4">
            <p className="font-bold text-success">
              <span aria-hidden="true">✓ </span>
              {t.profile.needsDone}
            </p>
            <p className="mt-1">{result.summary}</p>
            <p className="mt-3 font-bold">{t.profile.needsChanged}</p>
            {result.changed.length ? (
              <ul className="mt-1 list-disc pl-6">
                {result.changed.map((k) => (
                  <li key={k}>{SETTING_LABEL[k](t)}</li>
                ))}
              </ul>
            ) : (
              <p>{t.profile.needsNoChange}</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {result.changed.length > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    update(result.before);
                    setResult(null);
                    announce(t.profile.needsUndone);
                  }}
                >
                  {t.profile.needsUndo}
                </Button>
              )}
              <Link to="/settings/accessibility">{t.profile.needsReview}</Link>
            </div>
          </div>
        )}
      </Card>
    </section>
  );
}

/** Five popular interests (pick one) and a sixth: say it, and the AI turns it into one word. */
function InterestCard() {
  const { t, locale } = useI18n();
  const { profile, saveProfile } = useProfile();
  const id = useId();
  const interest = profile.interests[0];
  const popular = popularFor(interest);
  const own = interest && !popular ? interest : null;
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");

  const save = (value: string) => {
    const v = value.trim().slice(0, 40);
    if (!v) return;
    saveProfile({ interests: [v] });
    announce(t.profile.saved(v));
  };

  const onDone = useCallback(
    async (heard: string) => {
      setThinking(true);
      setError(null);
      try {
        const { interest: word } = await api.interestWord(heard, locale);
        if (word) save(word);
        else setError(t.profile.voiceNothing);
      } catch (e) {
        const f = friendlyError(t, e);
        setError(f.detail ? `${f.message} ${t.errors.details}: ${f.detail}` : f.message);
      } finally {
        setThinking(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, t],
  );
  const onError = useCallback(
    (e: VoiceError) => setError(e === "no-mic" ? t.profile.voiceNoMic : e === "nothing" ? t.profile.voiceNothing : t.profile.voiceError),
    [t],
  );
  const voice = useVoice({ lang: locale === "el" ? "el-GR" : "en-US", onDone: (h) => void onDone(h), onError });

  const micLabel = thinking
    ? t.profile.voiceThinking
    : voice.state === "armed"
      ? t.profile.voicePressToSpeak
      : voice.state === "listening"
        ? t.profile.voiceListening
        : own ?? t.profile.voiceOption;

  return (
    <section aria-labelledby={`${id}-interest`}>
      <Card>
        <h2 id={`${id}-interest`} className="text-h2 font-extrabold">
          {t.profile.interestTitle}
        </h2>
        <p className="mt-1 text-secondary">{t.profile.interestIntro}</p>
        <p className="mt-2 font-bold" aria-live="polite">
          {interest ? t.profile.current(interest) : t.profile.none}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <fieldset className="contents">
            <legend className="sr-only">{t.profile.interestTitle}</legend>
            {POPULAR.map(({ key, icon }) => (
              <label
                key={key}
                className={`${tileBase} ${tileState(popular === key)} has-[:focus-visible]:outline-[length:var(--focus-width)] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid`}
              >
                <input type="radio" name={`${id}-choice`} value={key} checked={popular === key} onChange={() => save(t.profile.interests[key])} className="sr-only" />
                <span aria-hidden="true" className="text-[2.5rem] leading-none">
                  {icon}
                </span>
                <span>{t.profile.interests[key]}</span>
              </label>
            ))}
          </fieldset>

          {voice.supported ? (
            <button
              type="button"
              onClick={voice.press}
              disabled={thinking}
              aria-pressed={voice.state !== "idle"}
              aria-describedby={`${id}-voice-privacy`}
              className={`${tileBase} ${voice.state === "idle" ? tileState(Boolean(own)) : micClass(voice.state)}`}
            >
              <span aria-hidden="true" className={`text-[2.5rem] leading-none ${voice.state === "listening" ? "animate-pulse" : ""}`}>
                {thinking ? "⏳" : "🎤"}
              </span>
              <span aria-live="polite">{micLabel}</span>
            </button>
          ) : (
            <button type="button" onClick={() => setTyping(true)} className={`${tileBase} ${tileState(Boolean(own))}`}>
              <span aria-hidden="true" className="text-[2.5rem] leading-none">
                ✏️
              </span>
              <span>{own ?? t.profile.typeInstead}</span>
            </button>
          )}
        </div>

        {!voice.supported && <p className="mt-3 text-small text-secondary">{t.profile.voiceUnsupported}</p>}
        {voice.supported && (
          <p id={`${id}-voice-privacy`} className="mt-3 text-small text-secondary">
            {t.profile.voicePrivacy}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-error">
            <span aria-hidden="true">✗ </span>
            {error}
          </p>
        )}

        {/* A keyboard path for students who can't or don't want to speak */}
        {voice.supported && !typing && (
          <button type="button" onClick={() => setTyping(true)} className="mt-3 min-h-[var(--target-min)] text-link underline">
            {t.profile.typeInstead}
          </button>
        )}
        {typing && (
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              save(typed);
              setTyped("");
              setTyping(false);
            }}
          >
            <div className="min-w-[14rem] flex-1">
              <label htmlFor={`${id}-own`} className="block font-bold">
                {t.profile.ownLabel}
              </label>
              <input
                id={`${id}-own`}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                maxLength={40}
                placeholder={t.profile.ownPlaceholder}
                autoFocus
                className="mt-1 block min-h-[var(--target-min)] w-full rounded-tile border-2 border-line-input bg-surface px-3"
              />
            </div>
            <Button type="submit" disabled={!typed.trim()}>
              {t.profile.save}
            </Button>
          </form>
        )}
      </Card>
    </section>
  );
}
