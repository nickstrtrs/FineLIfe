import { BrowserRouter, NavLink, Route, Routes } from "react-router";
import { SettingsProvider } from "./liyw/SettingsContext.tsx";
import Library from "./pages/Library.tsx";
import Settings from "./pages/Settings.tsx";
import Study from "./pages/Study.tsx";
import Upload from "./pages/Upload.tsx";

function navClass({ isActive }: { isActive: boolean }) {
  return `rounded-lg px-3 py-1.5 text-sm ${isActive ? "bg-neutral-900 text-white" : "hover:bg-neutral-100"}`;
}

export default function App() {
  return (
    <SettingsProvider>
    <BrowserRouter>
      <header className="border-b border-neutral-200 bg-white">
        <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3">
          <span className="mr-auto text-lg font-semibold">FineLife</span>
          <NavLink to="/" end className={navClass}>
            Library
          </NavLink>
          <NavLink to="/upload" className={navClass}>
            Upload
          </NavLink>
          <NavLink to="/settings" className={navClass}>
            Settings
          </NavLink>
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Routes>
          <Route path="/" element={<Library />} />
          <Route path="/upload" element={<Upload />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/lectures/:id" element={<Study />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </BrowserRouter>
    </SettingsProvider>
  );
}
