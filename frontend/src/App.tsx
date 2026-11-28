import { BrowserRouter, Route, Routes } from "react-router";
import { LecturesProvider } from "./api/LecturesProvider";
import { I18nProvider, useT } from "./i18n/I18nProvider";
import { AppShell } from "./layout/AppShell";
import { A11yProvider } from "./lib/accessibility";
import { ProfileProvider } from "./lib/profile";
import AccessibilitySettings from "./pages/AccessibilitySettings";
import Home from "./pages/Home";
import Lectures from "./pages/Lectures";
import Placeholder from "./pages/Placeholder";
import Profile from "./pages/Profile";
import LecturePage from "./lecture/LecturePage";

function AppRoutes() {
  const t = useT();
  return (
    <Routes>
      <Route path="/onboarding" element={<Placeholder title={t.nav.onboarding} step={2} />} />
      <Route element={<AppShell />}>
        <Route index element={<Home />} />
        <Route path="lectures" element={<Lectures />} />
        <Route path="lectures/:id" element={<LecturePage />} />
        <Route path="lectures/:id/learn" element={<Placeholder title={t.nav.newLecture} step={5} />} />
        <Route path="profile" element={<Profile />} />
        <Route path="settings/accessibility" element={<AccessibilitySettings />} />
        <Route path="accessibility-statement" element={<Placeholder title={t.nav.accessibilityStatement} step={6} />} />
        <Route path="*" element={<Placeholder title={t.errors.http404} step={1} />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <A11yProvider>
        <ProfileProvider>
          <LecturesProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </LecturesProvider>
        </ProfileProvider>
      </A11yProvider>
    </I18nProvider>
  );
}
