import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import get_settings
from app.db import init_db
from app.jobs import Worker
from app.pipeline import PIPELINE
from app.routers import assist, feedback, lectures, topics
from app.routers import settings as settings_routes

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    settings.ensure_dirs()
    engine = init_db(settings.db_path)
    worker = Worker(settings, engine, PIPELINE)
    worker.start()
    app.state.worker = worker
    yield
    worker.stop()


app = FastAPI(title="FineLife", version="0.1.0", lifespan=lifespan)
app.include_router(lectures.router)
app.include_router(settings_routes.router)
app.include_router(topics.router)
app.include_router(assist.router)
app.include_router(feedback.router)


@app.get("/api/health")
def health() -> dict[str, bool]:
    return {"ok": True}


@app.get("/api/info")
def info() -> dict[str, str]:
    """Which AI provider writes the notes (the upload page's privacy note depends on it)."""
    s = get_settings()
    return {"llm_provider": s.llm_provider, "llm_model": s.gemini_model if s.llm_provider == "gemini" else s.claude_model}
