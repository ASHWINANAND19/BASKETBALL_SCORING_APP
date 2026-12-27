# GameScorer

A website for running 3v3 basketball tournaments: add teams, make the draw, score every game live from a phone, and share one link with everyone watching.

| Folder | What it is |
|---|---|
| `web/` | The website: React, TypeScript, Vite |
| `server/` | The API: FastAPI, SQLAlchemy, MySQL 8 |
| `shared/` | Game rule examples that both the website and the server are tested against |
| `backend/`, `frontend/` | The earlier version of the app. It stays until the new one is live. |

## Run it on your computer

You need Python 3.12 with [uv](https://docs.astral.sh/uv/), Node 22 or newer, and MySQL 8.

```sh
# 1. a database
mysql -u root -p -e "CREATE DATABASE threes; CREATE USER 'app'@'localhost' IDENTIFIED BY 'app'; GRANT ALL ON *.* TO 'app'@'localhost';"

# 2. the server, http://localhost:8000 (API docs at /docs)
cd server
cp .env.example .env
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload

# 3. the website, http://localhost:5173 (passes /api on to the server)
cd web
npm install
npm run dev
```

To try it on a phone, run `npm run dev -- --host` and open the network address it prints.

## Checks

```sh
cd server && uv run ruff check . && uv run pytest -n auto   # needs MySQL; makes its own test databases
cd web && npm run check && npm test && npm run build
```

GitHub runs the same checks on every pull request.

## Put it online

**Server.** Build with `uv sync --locked --no-dev`, run `uv run alembic upgrade head` before each release, start with:

```sh
uv run uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1
```

- Keep it at **one** worker and one instance. Live updates are held in memory, so a second process would not see the first one's games.
- Set the names in `server/.env.example`. `COOKIE_SECURE` must be `true`, `SITE_URL` is the website's address, and `TRUST_PROXY` is `true` only behind a proxy that sets `X-Forwarded-For` itself.
- Password reset emails need the `SMTP_*` settings. Without them everything else works and "Forgot your password" says it is not available.

**Website.** Build `web/` with `npm ci && npm run build` and serve `web/dist`. The host needs two rewrites, in this order:

1. `/api/*` to `https://<server>/api/*`, so sign-in cookies belong to the website's own address.
2. Everything else that is not a file to `/index.html`.

If the host cannot pass WebSockets through the first rewrite, build with `VITE_WS_URL=wss://<server>/api`.
