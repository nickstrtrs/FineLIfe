from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import get_settings
from app.db import init_db
from app.routers import lectures


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    settings.ensure_dirs()
    init_db(settings.db_path)
    yield


app = FastAPI(title="FineLife", version="0.1.0", lifespan=lifespan)
app.include_router(lectures.router)


@app.get("/api/health")
def health() -> dict[str, bool]:
    return {"ok": True}
