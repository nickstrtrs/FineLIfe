import type { ReactNode } from "react";
import { Button, buttonClass } from "../components/Button";
import { Card } from "../components/Card";
import { ChoiceGroup, Stepper, Switch } from "../components/Controls";
import { useI18n } from "../i18n/I18nProvider";
import { PageTitle } from "../layout/PageTitle";
import { announce } from "../lib/a11y";
import { LIMITS, useA11y, type Theme } from "../lib/accessibility";
import { speak, speechSynthesisSupported } from "../lib/speech";

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = title.replace(/\s+/g, "-");
  return (
    <section aria-labelledby={id}>
      <Card className="divide-y-2 divide-line py-3">
        <h2 id={id} className="pb-2 text-h2 font-extrabold">
          {title}
        </h2>
        {children}
      </Card>
    </section>
  );
}

/**
 * Accessibility settings (WCAG 2.1 AA user needs): text size (1.4.4), text spacing (1.4.12),
 * dyslexia-friendly font, themes incl. high contrast (1.4.3/1.4.11), a stronger focus ring
 * (2.4.7), calm mode without motion or timers (2.2.1, 2.3.3), focus mode, larger targets
 * (2.5.5), no drag and drop, and read-aloud. Applied immediately on every page.
 */
export default function AccessibilitySettings() {
  const { t, locale, formatNumber } = useI18n();
  const { settings: s, update, reset } = useA11y();
  const pct = (v: number) => formatNumber(v, { style: "percent", maximumFractionDigits: 0 });
  const em = (v: number) => `${formatNumber(v, { maximumFractionDigits: 2 })} em`;
  const times = (v: number) => t.a11y.times(formatNumber(v, { maximumFractionDigits: 2 }));
  const tts = speechSynthesisSupported();

  return (
    <div className="space-y-6">
      <PageTitle>{t.a11y.title}</PageTitle>
      <p className="max-w-[70ch] text-secondary">{t.a11y.intro}</p>

      <section aria-labelledby="a11y-preview">
        <div className="rounded-card border-2 border-dashed border-line-input bg-sky p-6">
          <h2 id="a11y-preview" className="text-h3 font-extrabold">
            {t.a11y.preview}
          </h2>
          <p className="mt-2 max-w-[70ch]">{t.a11y.previewText}</p>
          <p className="max-w-[70ch]">{t.home.mascotBack}</p>
          {/* A picture of a button (not a control), to preview the look */}
          <span aria-hidden="true" className={`${buttonClass()} mt-4`}>
            {t.a11y.previewButton}
          </span>
        </div>
      </section>

      <Section title={t.a11y.textSection}>
        <Stepper label={t.a11y.textSize} value={s.textScale} min={LIMITS.textScale[0]} max={LIMITS.textScale[1]} step={LIMITS.textScale[2]} format={pct} onChange={(v) => update({ textScale: v })} />
        <ChoiceGroup<"default" | "dyslexia">
          legend={t.a11y.font}
          value={s.font}
          onChange={(font) => update({ font })}
          options={[
            { value: "default", label: t.a11y.fontDefault, icon: "Aa" },
            { value: "dyslexia", label: t.a11y.fontDyslexia, icon: "Aa" },
          ]}
        />
        <Stepper label={t.a11y.lineHeight} value={s.lineHeight} min={LIMITS.lineHeight[0]} max={LIMITS.lineHeight[1]} step={LIMITS.lineHeight[2]} format={times} onChange={(v) => update({ lineHeight: v })} />
        <Stepper label={t.a11y.letterSpacing} value={s.letterSpacing} min={LIMITS.letterSpacing[0]} max={LIMITS.letterSpacing[1]} step={LIMITS.letterSpacing[2]} format={em} onChange={(v) => update({ letterSpacing: v })} />
        <Stepper label={t.a11y.wordSpacing} value={s.wordSpacing} min={LIMITS.wordSpacing[0]} max={LIMITS.wordSpacing[1]} step={LIMITS.wordSpacing[2]} format={em} onChange={(v) => update({ wordSpacing: v })} />
        <Stepper label={t.a11y.paragraphSpacing} value={s.paragraphSpacing} min={LIMITS.paragraphSpacing[0]} max={LIMITS.paragraphSpacing[1]} step={LIMITS.paragraphSpacing[2]} format={times} onChange={(v) => update({ paragraphSpacing: v })} />
      </Section>

      <Section title={t.a11y.lookSection}>
        <ChoiceGroup<Theme>
          legend={t.a11y.theme}
          value={s.theme}
          onChange={(theme) => update({ theme })}
          options={[
            { value: "system", label: t.a11y.themeSystem, icon: "◐" },
            { value: "light", label: t.a11y.themeLight, icon: "☀" },
            { value: "dark", label: t.a11y.themeDark, icon: "☾" },
            { value: "contrast", label: t.a11y.themeContrast, icon: "◼" },
          ]}
        />
        <Switch label={t.a11y.strongFocus} hint={t.a11y.strongFocusHint} checked={s.strongFocus} onChange={(v) => update({ strongFocus: v })} />
      </Section>

      <Section title={t.a11y.paceSection}>
        <Switch label={t.a11y.calm} hint={t.a11y.calmHint} checked={s.calm} onChange={(v) => update({ calm: v })} />
        <Switch label={t.a11y.focusMode} hint={t.a11y.focusModeHint} checked={s.focusMode} onChange={(v) => update({ focusMode: v })} />
        <Switch label={t.a11y.literal} hint={t.a11y.literalHint} checked={s.literal} onChange={(v) => update({ literal: v })} />
      </Section>

      <Section title={t.a11y.controlSection}>
        <Switch label={t.a11y.largeTargets} hint={t.a11y.largeTargetsHint} checked={s.largeTargets} onChange={(v) => update({ largeTargets: v })} />
        <Switch label={t.a11y.noDrag} hint={t.a11y.noDragHint} checked={s.noDrag} onChange={(v) => update({ noDrag: v })} />
      </Section>

      <Section title={t.a11y.readSection}>
        {tts ? (
          <>
            <Switch label={t.a11y.readAloud} hint={t.a11y.readAloudHint} checked={s.readAloud} onChange={(v) => update({ readAloud: v })} />
            <Stepper label={t.a11y.ttsRate} value={s.ttsRate} min={LIMITS.ttsRate[0]} max={LIMITS.ttsRate[1]} step={LIMITS.ttsRate[2]} format={times} onChange={(v) => update({ ttsRate: v })} />
            <div className="py-3">
              <Button variant="secondary" onClick={() => speak(t.a11y.ttsSample, { rate: s.ttsRate, lang: locale === "el" ? "el-GR" : "en-US" })}>
                <span aria-hidden="true">🔊</span>
                {t.a11y.ttsTry}
              </Button>
            </div>
          </>
        ) : (
          <p className="py-3 text-secondary">{t.a11y.ttsUnsupported}</p>
        )}
      </Section>

      <Button
        variant="secondary"
        onClick={() => {
          reset();
          announce(t.a11y.resetDone);
        }}
      >
        {t.a11y.reset}
      </Button>
    </div>
  );
}
