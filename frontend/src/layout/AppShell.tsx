// The app frame: sidebar (logo, profile, "+ New lecture", links) | main content.
// Landmarks: the sidebar is the page <header> and holds the <nav>; then <main>.
// On narrow windows, at 200% zoom, or with large text, the sidebar becomes a drawer
// opened from the ☰ button in each page's heading row.
// With voice commands on, their microphone button sits in the bottom corner (room is left below the page).

import { useCallback, useMemo, useState } from "react";
import { Outlet, useMatch } from "react-router";
import { Drawer } from "../components/Drawer";
import { UploadProvider } from "../components/Upload";
import { VoiceControl } from "../components/VoiceControl";
import { useT } from "../i18n/I18nProvider";
import { LiveRegions, SkipLink } from "../lib/a11y";
import { useA11y } from "../lib/accessibility";
import { speechRecognitionSupported } from "../lib/speech";
import { ShellContext } from "./shell";
import { Sidebar } from "./Sidebar";

export function AppShell() {
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const onLecture = useMatch("/lectures/:id/*") !== null; // the lecture page uses the extra width
  const shell = useMemo(() => ({ openMenu: () => setMenuOpen(true) }), []);
  const voice = useA11y().settings.voiceControl && speechRecognitionSupported();

  return (
    <ShellContext.Provider value={shell}>
      <UploadProvider>
        <div className="relative flex h-dvh overflow-hidden bg-page text-ink">
          <SkipLink />
          <LiveRegions />

          <header className="hidden w-[16.25rem] shrink-0 overflow-y-auto border-r-2 border-line desk:block">
            <Sidebar />
          </header>
          <Drawer open={menuOpen} onClose={closeMenu} side="left" label={t.nav.main}>
            <Sidebar onNavigate={closeMenu} />
          </Drawer>

          <main id="main" tabIndex={-1} className="relative min-w-0 flex-1 overflow-y-auto focus:outline-none">
            <div className={`mx-auto w-full px-4 py-6 sm:px-8 sm:py-8 ${onLecture ? "max-w-7xl" : "max-w-5xl"} ${voice ? "pb-20 sm:pb-20" : ""}`}>
              <Outlet />
            </div>
          </main>
          {voice && <VoiceControl />}
        </div>
      </UploadProvider>
    </ShellContext.Provider>
  );
}
