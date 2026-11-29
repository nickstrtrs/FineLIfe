# Lecture to Interactive Notes: Spec

Upload a lecture recording (or a PDF of slides, notes or a reading) and get study notes in which every item links to the moment it was said (or the page it is on).
We build it step by step: one file at a time, and each step's check passes before the next step starts (§8).

## 1. Scope
**v1:** upload, timestamped transcript, notes for each topic (summary, key points, glossary, flashcards, quiz), synced player, Ask the lecture, Learn It Your Way. Slide capture comes last.
**Not in v1:** accounts or hosting (one user, one machine), live lectures, telling speakers apart.

## 2. Stack
- **Backend:** Python 3.12, FastAPI, `uv`, SQLite through SQLModel, files in `data/lectures/{id}/`
- **Media:** `ffmpeg` / `ffprobe`
- **Transcription:** local Whisper (`whisper-large-v3-turbo`, word timestamps), behind a `Transcriber` interface: `mlx-whisper` on Apple Silicon, `faster-whisper` (CPU or CUDA) on Windows, Linux and Intel Macs, picked automatically
- **Jobs:** an in-process worker thread plus a `jobs` table
- **LLM:** Google Gemini via the `google-genai` SDK, `gemini-3.8-flash` (free tier). Claude (`anthropic` SDK) remains as an option: `LLM_PROVIDER=claude`
- **Frontend:** React, TypeScript, Vite, Tailwind. HTML5 media element. Web Speech API for read-aloud

Privacy: media and transcription stay on the machine. Only transcript text goes to the AI provider. On Gemini's free tier, Google may use it to improve its products; the upload page says so.

## 3. Pipeline
One job per lecture. Stages run in order, each one can be re-run safely, and Retry restarts from the stage that failed.

1. `probe`: get the duration. Transcode to H.264/AAC only if the browser can't play the original
2. `extract_audio`: 16 kHz mono WAV
3. `transcribe`: segments
4. `outline`: topics
5. `notes`: one call per topic, run in parallel
6. `slides` (bonus): slide text via vision

Status: `processing → ready | failed`, with the failing stage and error saved.

## 4. Data (SQLite)
```
lectures       id, title, media_path, kind, duration_s, status, stage, error, created_at
jobs           id, lecture_id, stage, status, progress, error
segments       id, lecture_id, idx, start_s, end_s, text
topics         id, lecture_id, idx, title, start_seg, end_seg, notes_json
chat_messages  id, lecture_id, role, text, citations_json
adaptations    id, topic_id, cache_key, payload_json
settings       one row: interest, literal, step_by_step, dyslexia, font_size, tts_rate
```
**Core rule:** every generated item stores a segment index, and the backend maps it to a time. The model never outputs raw timestamps.
**PDFs:** a PDF lecture skips the audio stages (`read_pdf` renders pages and extracts text; pages without text are read with vision). Its segments are lines of text and their position is the page number, so every link opens the right page in a page viewer instead of seeking a player.

## 5. AI
**Defaults:**
- One interface (`LLM.structured(prompt, schema)` in `llm/client.py`); `get_llm()` picks Gemini (`llm/gemini.py`) or Claude.
- Structured output from Pydantic schemas, validated again with Pydantic.
- Effort `medium` (Gemini `thinking_level`), or `low` for Ask.
- Check finish/block reasons before using a response; retry 429 and 5xx with back-off (the free tier has low per-minute limits, so notes run 2 calls at a time).
- Log usage for every call (`LlmCall`; `GET /api/lectures/{id}/usage`).

**Transcript format:** one line per segment, `L42 [12:34] text…`. System prompt + transcript are the same prefix in every call, so the provider can cache them (Gemini caches implicitly from about 4k tokens).

**Outline:** returns `topics[{title, start_seg, end_seg}]`. Topics must be contiguous and cover the whole lecture. Code repairs small gaps and overlaps.

**Notes, for each topic:**
```
summary (3–5 sentences)
key_points[{text, seg_idxs}]                                   3–6
glossary[{term, definition, seg_idx}]                          0–5
flashcards[{front, back, seg_idx}]                             3–5
quiz[{question, options[4], correct_index, explanation, seg_idx}]  3
```
Content comes only from the lecture. Validation in code: indexes must fall inside the topic (clamp them, or drop the item), each quiz has 4 distinct options, and glossary terms are de-duplicated across the lecture.

**Ask:**
- Structured answer: `covered` (bool) plus `parts[{text, lines}]`; every part cites the transcript lines it comes from, and code checks the line numbers exist. (Gemini has no citations feature, so citations are part of the schema, like the notes.)
- If the lecture doesn't cover the question, `covered` is false and the answer says so.
- Chat history is kept. Answers arrive whole (no streaming), which is fine with a Flash model.

**Cost:** free on Gemini's free tier, within its rate limits. `/usage` also shows the paid-tier equivalent.

## 6. Learn It Your Way
- The student picks an interest (free text, max 40 characters, treated as data, with suggestions offered). Any topic can then be re-explained through it.
- **Options:**
  - Literal language (on by default: no idioms or figures of speech)
  - Step-by-step
  - Dyslexia layout, applied to the whole app: Atkinson Hyperlegible or OpenDyslexic, larger text, 1.5–2× line spacing, about 65-character lines, off-white background, no italics or justified text
  - Read-aloud step by step, with highlighting and a speed control
- **Output:**
  ```
  steps[{text, seg_idxs}]               numbered, one idea each, nothing implied
  analogy_map[{analogy, concept}]       e.g. carriage = data packet
  analogy_limit                         one line: where it stops matching
  themed_quiz[{question, options[4], correct_index, explanation, seg_idx}]  3
  ```
- **Rules:**
  - Add no facts beyond the topic's segments.
  - Every step links back to the lecture.
  - Explanations name the real concept.
  - In literal mode, a check against a list of idioms retries the call once.
- **Cache:** results are cached by (topic, interest, options), and a Regenerate button skips the cache.

## 7. API and UI
```
POST /api/lectures (upload)   GET /api/lectures   GET|DELETE /api/lectures/{id}
POST /api/lectures/{id}/retry   GET /api/lectures/{id}/media (HTTP Range)
GET /api/lectures/{id}/transcript   GET /api/lectures/{id}/notes
POST /api/lectures/{id}/ask   GET|DELETE /api/lectures/{id}/chat
POST /api/topics/{id}/adapt   GET|PUT /api/settings
```
**Pages:**
- **Library**
- **Upload:** shows progress for each stage and polls every 2 s
- **Study:** the player stays sticky. Tabs: Notes, Transcript, Flashcards, Quiz, Glossary, Ask. A topic switcher. An "Explain with [interest]" button on each topic.
- **Settings**

**Shared pieces:**
- `PlayerContext` provides `currentTime` and `seek()`.
- One `<Timestamp seg>` chip is used everywhere.
- The transcript highlights the current line, auto-scrolls and is searchable.

## 8. Build steps (one file or small group, then its check)
Tests use a fake LLM client. Live API calls happen only where marked. Test audio: `say -o sample.aiff "<known text>"` plus one real 15-min clip.

**Phase 0: Scaffold**
1. `git init`, `.gitignore`
2. `backend/` with `/api/health`. Check: curl works
3. `frontend/` with a proxy to the backend. Check: the page shows the health response
4. `config.py`. Check: a missing API key errors only when an LLM call is made

**Phase 1: Upload and playback**
5. `db.py` and `models.py`. Check: pytest round-trip
6. `media.py` (probe). Check: correct durations for an mp4 and an mp3
7. Upload, list and media routes. Check: the browser plays the file and seeking to 30:00 is instant
8. Library and Upload pages. Check: upload from the UI

**Phase 2: Transcription**
9. `jobs.py` (worker, retry). Check: a dummy stage runs, fails, and retries
10. `extract_audio` and the transcriber. Check: the `say` sample matches its text, and timestamps are within about 1 s

**Phase 3: Player and transcript**
11. `PlayerContext`, `MediaPlayer` and `Timestamp`. Check: a chip seeks correctly
12. `TranscriptPanel`. Check: the highlight follows playback, search works, and clicking seeks

**Phase 4: Notes**
13. Transcript renderer and `llm/client.py`. Check: unit tests. Live: one small call
14. Outline stage and its validation. Check: gap and overlap tests. Live: sensible topics
15. Notes stage and its validation. Check: unit tests. Live: notes are correct, and record usage

**Phase 5: Study UI**
16. Study page and `NotesPanel`. Check: 10 random chips land within about 2 s of the point
17. Glossary, Flashcards and Quiz panels. Check: every link and answer is correct on the clip

**Phase 6: Ask**
18. `ask.py` and `AskPanel`. Check: an on-topic question gets correct citations, an off-topic one gets "not covered"

**Phase 7: Learn It Your Way**
19. Settings model, route and page. Check: settings persist
20. `adapt.py` (schema, rules, idiom check, cache). Live: a topic explained with trains is literal and includes the analogy limit
21. `AdaptPanel`, read-aloud and dyslexia CSS. Check: works at 375 px with no horizontal scroll, and contrast passes WCAG AA

**Phase 8: Slides (bonus)**
22. Scene detection, de-duplication, vision, then add slides to the notes and the Ask context. Check: no duplicate slides, and Ask can cite a fact that appears only on a slide

**Phase 9: Hardening**
23. Error states, delete, a 2–3 h file, and resuming after a restart. Check: kill the server during the `notes` stage, and it finishes after a restart

## 9. Risks
- **Whisper invents text during silences:** trim silence first, and drop repeated or empty segments.
- **Wrong citations:** the model gives segment indexes only, code checks them, and we spot-check by hand.
- **HEVC or `.mov` files won't play:** transcode them.
- **Analogies add false facts:** the no-new-facts rule, the `analogy_limit` line, and a link back to the original moment.
