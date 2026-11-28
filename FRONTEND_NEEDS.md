# Frontend needs (backend changes the new UI would like)

The frontend redesign does not change the backend (brief §11). Gaps found while building it are
listed here; the UI works around each one.

| # | Need | Why | Workaround now |
|---|------|-----|----------------|
| 1 | A named response model for `GET /api/info` (e.g. `InfoOut { llm_provider, llm_model }`) | The route returns a plain `dict[str, str]`, so `docs/openapi.json` has no field names to generate types from | `InfoOut` is declared by hand in `frontend/src/api/types.ts`, matching `backend/app/main.py` |

Notes
- Types are generated from `docs/openapi.json`: `npm run api:export && npm run api:types` (in `frontend/`).
