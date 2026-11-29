# FineLife

Upload a lecture recording (or a PDF of slides, notes or a reading) and get study notes in
which every item links to the moment it was said, or the page it is on.

For each topic of the lecture FineLife writes a summary, key points, a glossary, flashcards
and a quiz. You can also ask questions about the lecture (answers cite the transcript lines
they come from), have any topic re-explained through your own interest ("Learn It Your Way"),
and study with accessibility aids: a dyslexia layout, literal language, step-by-step
explanations, read-aloud and voice commands. The interface is in Greek and English.

It runs locally for one user on one machine. Media and transcription stay on your computer;
only transcript text is sent to the AI provider.

## Features

- **Upload** video (`mp4 m4v mov webm mkv`), audio (`mp3 m4a aac wav ogg oga flac aiff aif`)
  or `pdf`. Progress is shown for each processing stage.
- **Timestamped transcript** made locally with Whisper. It is searchable, highlights the
  current line and seeks the player when clicked.
- **Notes for each topic** (summary, key points, glossary, flashcards, quiz). Every item links
  back to the lecture.
- **Ask the lecture**: a chat whose answers cite transcript lines, or say so when the lecture
  doesn't cover the question.
- **Learn It Your Way**: a topic re-explained step by step through an interest you pick (for
  example trains or football), with an analogy map, where the analogy stops matching, and a
  themed quiz.
- **Slides**: slide text is read from lecture videos and added to the notes and Ask.
- **Accessibility**: dyslexia layout (OpenDyslexic, larger text and spacing), literal
  language, read-aloud with highlighting, and voice commands in Greek and English.
- **Greek / English UI**: generated texts are translated into the UI language when it differs
  from the lecture's language.

## Stack

| Part | Tech |
|------|------|
| Backend | Python 3.12, FastAPI, SQLite (SQLModel), [`uv`](https://docs.astral.sh/uv/) |
| Media | `ffmpeg` / `ffprobe` |
| Transcription | `whisper-large-v3-turbo`, run locally: [`mlx-whisper`](https://github.com/ml-explore/mlx-examples/tree/main/whisper) on Apple Silicon, [`faster-whisper`](https://github.com/SYSTRAN/faster-whisper) on Windows, Linux and Intel Macs |
| AI | Google Gemini (`google-genai`, free tier) by default, or Anthropic Claude |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router |

## Requirements

Works on macOS, Windows and Linux.

- Python 3.12 and [`uv`](https://docs.astral.sh/uv/getting-started/installation/) (`uv` installs
  Python 3.12 for you if it's missing)
- Node.js and npm
- `ffmpeg` (includes `ffprobe`), on your `PATH`:
  - macOS: `brew install ffmpeg`
  - Windows: `winget install ffmpeg`, then open a new terminal so `PATH` is updated
  - Debian/Ubuntu: `sudo apt install ffmpeg`
- A Gemini API key (free: <https://aistudio.google.com/apikey>). Without it, upload,
  transcription and playback still work, but notes, Ask and Learn It Your Way don't.

### Transcription (Whisper)

Whisper runs on your own computer. `uv sync` installs the right version for the machine, and
the app picks it automatically (`WHISPER_BACKEND=auto`):

| Machine | Backend | Runs on | Speed for a 1-hour lecture |
|---------|---------|---------|-----------------------------|
| Apple Silicon Mac (M1 or later) | `mlx-whisper` | GPU | a few minutes |
| Windows / Linux with an NVIDIA GPU | `faster-whisper` | GPU (CUDA) | a few minutes |
| Windows / Linux / Intel Mac, no NVIDIA GPU | `faster-whisper` | CPU | roughly 15–60 minutes, depending on the CPU |

The first transcription downloads the model (about 1.6 GB) into the Hugging Face cache
(`~/.cache/huggingface`, or `%USERPROFILE%\.cache\huggingface` on Windows). Later runs load it
from disk and work offline.

- **Slow CPU?** Use a smaller model: `WHISPER_MODEL=small` (about 4× faster, a bit less accurate)
  or `WHISPER_MODEL=base` (fastest; fine for clear speech).
- **NVIDIA GPU:** faster-whisper needs CUDA 12 and cuDNN 9. If they aren't installed, the app
  logs a warning and uses the CPU instead, so nothing breaks; see the
  [faster-whisper GPU notes](https://github.com/SYSTRAN/faster-whisper#gpu) to set them up.
  `WHISPER_DEVICE=cpu` skips the GPU completely.

## Setup

```bash
# 1. Settings
cp .env.example .env        # Windows: copy .env.example .env
                            # then paste your GEMINI_API_KEY into .env

# 2. Backend dependencies
cd backend
uv sync

# 3. Frontend dependencies
cd ../frontend
npm install
```

## Running

Start the backend and the frontend in two terminals.

```bash
# Terminal 1: API on http://127.0.0.1:8000
cd backend
uv run python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

```bash
# Terminal 2: app on http://localhost:5173
cd frontend
npm run dev
```

Open <http://localhost:5173>. The Vite dev server forwards `/api` requests to the backend, so
the browser only talks to one address. The API docs are at <http://127.0.0.1:8000/docs>.

> If `uv run uvicorn …` fails with `Failed to spawn: uvicorn`, the `.venv` was copied from
> another folder and its scripts point to the old path. Use `python -m uvicorn` as above, or
> delete `backend/.venv` and run `uv sync` again.

## Configuration

All settings live in `.env` at the repository root (see `.env.example`). `.env` is
gitignored; never commit it.

| Variable | Default | Purpose |
|----------|---------|---------|
| `GEMINI_API_KEY` | (empty) | Needed for notes, Ask and Learn It Your Way |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Gemini model |
| `LLM_PARALLEL_CALLS` | `2` | Notes written at once; lower it if you hit free-tier rate limits |
| `WHISPER_BACKEND` | `auto` | `mlx` (Apple Silicon only), `faster-whisper`, or `auto` to choose by machine |
| `WHISPER_MODEL` | `large-v3-turbo` | Whisper model. mlx: a Hugging Face repo (`mlx-community/whisper-large-v3-turbo`). faster-whisper: a size (`small`, `base`, …) or repo |
| `WHISPER_DEVICE` | `auto` | faster-whisper only: `cuda`, `cpu`, or `auto` (GPU if it works, else CPU) |
| `SLIDES_ENABLED` | `true` | Read slides in lecture videos (one AI call per 6 slides) |
| `MAX_SLIDES` | `60` | Most slides read per video |
| `MAX_PDF_PAGES` | `300` | Most PDF pages read and shown |
| `DATA_DIR` | `./data` | Database and uploaded files |
| `LLM_PROVIDER` | `gemini` | Set to `claude` to use Anthropic instead |
| `ANTHROPIC_API_KEY` | (empty) | Needed when `LLM_PROVIDER=claude` |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Claude model |

On Gemini's free tier, Google may use the text sent to it to improve its products. The upload
page says so.

## How a lecture is processed

Each upload becomes one background job. Its stages run in order, and **Retry** restarts from
the stage that failed:

1. `probe`: read the duration; transcode to H.264/AAC only if the browser can't play the file
2. `extract_audio`: 16 kHz mono WAV
3. `transcribe`: timestamped segments
4. `outline`: split the lecture into topics
5. `notes`: one AI call per topic, run in parallel
6. `slides`: slide text read from the video

A PDF skips the audio stages: its pages are rendered and their text extracted, and links open
the right page instead of seeking the player.

The AI model never writes timestamps. It refers to transcript line numbers, the backend checks
that they exist and maps them to times, so every link lands on the right moment.

## Project layout

```
backend/
  app/
    main.py          FastAPI app, starts the background worker
    config.py        settings from .env
    db.py, models.py SQLite tables
    jobs.py          job worker and retry
    pipeline/        processing stages (prepare, transcribe, outline, notes, slides, document)
    transcribe/      Transcriber interface; mlx-whisper and faster-whisper implementations
    llm/             Gemini / Claude clients, prompts, response schemas
    routers/         API routes: lectures, topics, settings, assist, feedback
    ask.py           Ask the lecture
    adapt.py         Learn It Your Way
    translate.py     Greek / English translation of generated text
  tests/             pytest suite (uses a fake AI client)
frontend/
  src/
    api/             API client and types generated from docs/openapi.json
    pages/           Home, Lectures, Profile, Accessibility settings
    lecture/         study page: player, notes, transcript, quiz, flashcards, Ask, slides
    components/      shared UI pieces
    lib/             accessibility, speech, voice commands
    i18n/            Greek and English texts
data/                database and uploaded lectures (gitignored)
docs/openapi.json    exported API schema
SPEC.md              full product and technical spec
```

## Tests and checks

```bash
cd backend && uv run pytest          # backend tests
cd frontend && npm test              # frontend unit tests (Vitest)
cd frontend && npm run typecheck     # TypeScript check
```

After changing the API, regenerate the frontend types:

```bash
cd frontend
npm run api:export && npm run api:types
```

## API

Main routes (full list at `/docs` while the backend runs):

```
POST   /api/lectures                    upload
GET    /api/lectures                    list
GET    /api/lectures/{id}               one lecture, with status
DELETE /api/lectures/{id}
POST   /api/lectures/{id}/retry
GET    /api/lectures/{id}/media         playback (supports HTTP Range)
GET    /api/lectures/{id}/transcript
GET    /api/lectures/{id}/notes
GET    /api/lectures/{id}/slides
GET    /api/lectures/{id}/usage         AI calls and cost
POST   /api/lectures/{id}/ask
GET    /api/lectures/{id}/chat          (DELETE clears it)
POST   /api/topics/{id}/adapt           Learn It Your Way
GET    /api/settings                    (PUT saves)
POST   /api/feedback                    lecture rating
GET    /api/health
```
