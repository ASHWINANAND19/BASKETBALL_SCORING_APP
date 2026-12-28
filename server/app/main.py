from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from . import errors
from .config import get_settings
from .deps import COOKIE, Db
from .routers import auth, games, leagues, teams, tournaments

app = FastAPI(title="3v3 tournament API")
errors.install(app)


@app.middleware("http")
async def same_site_only(request: Request, call_next):
    """The session lives in a cookie, so changes must come from our own website."""
    if request.method not in ("GET", "HEAD", "OPTIONS") and COOKIE in request.cookies:
        origin = request.headers.get("origin")
        own_host = origin and urlsplit(origin).netloc == request.headers.get("host")
        if origin and not own_host and origin not in get_settings().allowed_origins:
            return JSONResponse({"error": {"code": "bad_origin", "message": "Request refused."}}, 403)
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(get_settings().allowed_origins),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["Content-Type", "X-Scorer-Token"],
)

for module in (auth, teams, tournaments, games, leagues):
    app.include_router(module.router)


@app.get("/api/health")
def health(db: Db):
    db.execute(text("SELECT 1"))
    return {"ok": True}
