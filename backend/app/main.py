from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import get_settings


@asynccontextmanager
async def lifespan(_: FastAPI):
    get_settings().ensure_dirs()
    yield


app = FastAPI(title="FineLife", version="0.1.0", lifespan=lifespan)


@app.get("/api/health")
def health() -> dict[str, bool]:
    return {"ok": True}
