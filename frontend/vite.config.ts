import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The backend runs on :8000. Proxy /api so the browser sees one origin (no CORS setup needed).
// Node's process.env, read without adding @types/node just for this.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      // FINELIFE_API lets a second copy run against another backend (used by browser tests).
      "/api": env.FINELIFE_API ?? "http://127.0.0.1:8000",
    },
  },
});
