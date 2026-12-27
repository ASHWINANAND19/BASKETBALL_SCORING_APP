"""Tests run on a real MySQL server, set with the usual DB_* variables.
Each test runs inside a transaction that is rolled back."""

import os

WORKER = os.environ.get("PYTEST_XDIST_WORKER", "main")
os.environ["DB_NAME"] = f"threes_test_{WORKER}"

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app import db as app_db  # noqa: E402
from app.config import SERVER_DIR, get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.routers import games as games_router  # noqa: E402
from app.security import limiter  # noqa: E402


@pytest.fixture(scope="session")
def engine():
    s = get_settings()
    name = s.db_name
    admin = create_engine(s.database_url.set(database="mysql"), connect_args=s.connect_args)
    with admin.begin() as c:
        c.execute(text(f"DROP DATABASE IF EXISTS `{name}`"))
        c.execute(text(f"CREATE DATABASE `{name}` CHARACTER SET utf8mb4"))
    command.upgrade(Config(SERVER_DIR / "alembic.ini"), "head")
    yield app_db.engine
    app_db.engine.dispose()
    with admin.begin() as c:
        c.execute(text(f"DROP DATABASE `{name}`"))


@pytest.fixture
def db(engine, monkeypatch):
    with engine.connect() as connection:
        outer = connection.begin()

        def session():
            return Session(connection, join_transaction_mode="create_savepoint", expire_on_commit=False)

        def override():
            with session() as s:
                yield s

        app.dependency_overrides[app_db.get_db] = override
        monkeypatch.setattr(games_router, "SessionLocal", session)
        limiter.reset()
        with session() as s:
            yield s
        app.dependency_overrides.clear()
        outer.rollback()


class Api:
    """A signed-in (or anonymous) browser."""

    def __init__(self, name: str | None = None):
        self.http = TestClient(app)
        self.name = name
        if name:
            body = {"name": name, "email": f"{name}@example.com", "password": "long enough"}
            self.me = self.post("/auth/signup", body, status=201)

    def call(self, method, path, body=None, status=None, **kw):
        r = self.http.request(method, f"/api{path}", json=body, **kw)
        if status is None:
            assert r.status_code < 300, r.text
        else:
            assert r.status_code == status, r.text
        return r.json() if r.content else None

    def get(self, path, **kw):
        return self.call("GET", path, **kw)

    def post(self, path, body=None, **kw):
        return self.call("POST", path, body if body is not None else {}, **kw)

    def put(self, path, body, **kw):
        return self.call("PUT", path, body, **kw)

    def patch(self, path, body, **kw):
        return self.call("PATCH", path, body, **kw)

    def delete(self, path, **kw):
        return self.call("DELETE", path, **kw)


@pytest.fixture
def ann(db):
    return Api("ann")


@pytest.fixture
def bob(db):
    return Api("bob")


@pytest.fixture
def guest(db):
    return Api()


def names(prefix: str, n: int = 3) -> list[dict]:
    return [{"name": f"{prefix} {i}", "number": str(i)} for i in range(1, n + 1)]


@pytest.fixture
def cup(ann):
    """A published tournament with one category, and a way to fill it."""

    class Cup:
        def __init__(self):
            self.id = ann.post(
                "/tournaments", {"name": "Cup", "published": True, "timezone": "Asia/Kolkata"}
            )["id"]

        def category(self, teams: int, **values):
            body = {"name": "Open", "format": "league", **values}
            cid = ann.post(f"/tournaments/{self.id}/categories", body)["id"]
            for i in range(1, teams + 1):
                ann.post(
                    f"/categories/{cid}/entries", {"name": f"T{i}", "players": names(f"T{i}"), "seed": i}
                )
            return cid

        def draw(self, cid):
            ann.post(f"/categories/{cid}/draw")
            return self.read()

        def read(self):
            return ann.get(f"/tournaments/{self.id}")

    return Cup()
