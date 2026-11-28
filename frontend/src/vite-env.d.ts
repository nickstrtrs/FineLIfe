/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" = the API client serves demo data (mock.ts) instead of calling the backend for AI features. */
  readonly VITE_USE_MOCKS?: string;
}
