// The heading row of every page: [☰ on narrow screens] <h1> ... [Demo badge].
// The <h1> sets the browser tab title and receives focus after each navigation.

import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router";
import { IconButton } from "../components/Button";
import { useT } from "../i18n/I18nProvider";
import { requestComposerFocus } from "../lib/a11y";
import { DemoBadge } from "./LanguageToggle";
import { useShell } from "./shell";

// The page that last took focus; null until the first page has loaded (so the first load
// doesn't steal focus). Only a change of page moves focus: changing the address's query
// (typing in a search box, switching a tab) must never pull focus away.
let lastPath: string | null = null;

export function PageTitle({ children, title, className = "" }: { children: ReactNode; title?: string; className?: string }) {
  const t = useT();
  const ref = useRef<HTMLHeadingElement>(null);
  const location = useLocation();
  const { openMenu } = useShell();
  const text = title ?? (typeof children === "string" ? children : "");

  useEffect(() => {
    if (text) document.title = t.app.pageTitle(text);
  }, [text, t]);

  useEffect(() => {
    if (lastPath === null) {
      lastPath = location.pathname;
      return;
    }
    if (lastPath === location.pathname) return;
    lastPath = location.pathname;
    if ((location.state as { focus?: string } | null)?.focus === "upload") requestComposerFocus();
    else ref.current?.focus();
  }, [location.pathname, location.state]);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <IconButton label={t.nav.openMenu} onClick={openMenu} className="desk:hidden" aria-haspopup="dialog">
        <span aria-hidden="true" className="text-h3 leading-none">☰</span>
      </IconButton>
      <h1 ref={ref} tabIndex={-1} className={`min-w-0 flex-1 text-h1 font-extrabold break-words ${className}`}>
        {children}
      </h1>
      <DemoBadge />
    </div>
  );
}
