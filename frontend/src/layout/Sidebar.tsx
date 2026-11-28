import { NavLink } from "react-router";
import { Mascot } from "../components/Mascot";
import { mascotFor } from "../components/mascotVariant";
import { NewLectureButton } from "../components/Upload";
import { useT } from "../i18n/I18nProvider";
import { useProfile } from "../lib/profile";
import { LanguageToggle } from "./LanguageToggle";

const link = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-[var(--target-min)] items-center rounded-tile px-4 font-bold no-underline ${
    isActive ? "bg-sky text-ink" : "text-ink hover:bg-sunken"
  }`;

/** Logo, profile, "+ New lecture" (upload menu), main links and the accessibility statement. */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const t = useT();
  const { profile } = useProfile();

  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <NavLink to="/" onClick={onNavigate} className="flex items-center gap-2 rounded-tile px-2 text-h2 font-extrabold text-green-text no-underline">
        <Mascot size={2.5} className="!animate-none" />
        {t.app.name}
      </NavLink>

      <NavLink
        to="/profile"
        onClick={onNavigate}
        className={({ isActive }) =>
          `flex items-center gap-3 rounded-card border-2 bg-surface p-3 text-ink no-underline shadow-[0_4px_0_var(--border)] hover:bg-sunken ${
            isActive ? "border-blue" : "border-line"
          }`
        }
      >
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sky">
          <Mascot variant={mascotFor(profile.interests)} size={2.75} className="!animate-none" />
        </span>
        <span className="min-w-0">
          <span className="block font-bold break-words">{profile.name || t.nav.guest}</span>
          <span className="block text-small text-secondary">{t.nav.profile}</span>
        </span>
      </NavLink>

      <NewLectureButton onPicked={onNavigate} />

      <nav aria-label={t.nav.main}>
        <ul className="space-y-1">
          <li>
            <NavLink to="/" end onClick={onNavigate} className={link}>
              {t.nav.home}
            </NavLink>
          </li>
          <li>
            <NavLink to="/lectures" end onClick={onNavigate} className={link}>
              {t.nav.myLectures}
            </NavLink>
          </li>
          <li>
            <NavLink to="/settings/accessibility" onClick={onNavigate} className={link}>
              {t.nav.accessibility}
            </NavLink>
          </li>
        </ul>
      </nav>

      <div className="mt-auto space-y-4 px-2">
        <LanguageToggle />
        <p className="text-small">
          <NavLink to="/accessibility-statement" onClick={onNavigate}>
            {t.nav.accessibilityStatement}
          </NavLink>
        </p>
      </div>
    </div>
  );
}
