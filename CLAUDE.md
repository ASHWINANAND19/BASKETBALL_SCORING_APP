# CLAUDE.md — Basketball Scoring App

Full technical write-up lives in `docs/rebuild/` (start at `docs/rebuild/README.md`). Read the relevant doc before changing code; the notes below are only the load-bearing facts.

## Two versions live here
`server/` + `web/` + `shared/` are the **new** app (see `README.md` for running and deploying). `backend/` + `frontend/` are the **old** one, still deployed; everything from "What it is" down describes the old app only.

New app, load-bearing facts:
- A game is a list of events. `replay()` turns it into state; undo is a `void` event, redo a `restore`. Never store counters. The same engine exists twice, `server/app/services/rules.py` and `web/src/game/rules.ts`; both run `shared/game-cases.json`, so change all three together.
- Finishing a game fills player lines and moves winners on (`services/games.py`, `brackets.py`); reopening takes that back.
- `web/src/game/store.ts` holds the scorer's unsent taps in localStorage; `/games/{id}/events` ignores ids it already has, so sending twice is safe.
- Scoring links need no account: token in the `X-Scorer-Token` header. Everything else uses the httpOnly session cookie.
- A league (`routers/leagues.py`) groups tournaments. Its tournaments always belong to the league's owner (`owner_id`); staff get their role in `deps.tournament_role()`. Rankings add up by team and player id, so a returning team must be entered from the league's list, not typed again.
- Live updates (`server/app/hub.py`) are in memory: one server process only.
- Every colour, font and size is a token in `web/src/styles/tokens.css`.
- Checks: `cd server && uv run ruff check . && uv run pytest -n auto`; `cd web && npm run check && npm test && npm run build`.

## What it is
FastAPI + MySQL backend (single file `backend/main.py`) and a Create-React-App SPA (`frontend/src/pages/*`) for scoring 3x3-style basketball games (first to 21), with teams, lifetime player stats, a WebSocket live scoreboard, and a half-finished tournament module.

## Run (no README exists; reconstructed)
- Backend (Python 3.12): `cd backend && uvicorn main:app --host 0.0.0.0 --port 10000` (config comes from env vars, see `backend/.env.example`; `DB_SSL_CA=ca.pem` is resolved relative to `main.py`, so any cwd works). Swagger at `/docs`.
- Frontend: `cd frontend && npm install && npm start`. API base URL: `REACT_APP_API_URL` env var, defaulting to the Render URL (`frontend/src/pages/Config.js`).
- MySQL with DBs `basketball` (users, teams), `user_games` (one table **per user**, named by user_id), `tournament_management`. **No DDL in repo** — see `docs/rebuild/DATA_MODEL.md`.
- Tests: none that work (`App.test.js` is stale CRA boilerplate).

## Layout
`backend/main.py` (everything: auth, teams, games, tournaments, WS) · `backend/tournament_*.py` (**dead**) · `frontend/src/App.js` (router + token gate) · `frontend/src/pages/` (all UI; `scoregame.js` = 1230-line scorer/engine, `LiveScoreboard.js` = WS viewer, `games.js` hub, `Teams.js`, `homepage.js`, tournament components). Root `package.json`, `node_modules/`, `tailwind.config.js` are **unused** leftovers.

## Facts that bite
- **Secrets**: `main.py` now reads `DB_*`, `JWT_SECRET`, `CORS_ORIGINS` from env (no secrets in source). Old Aiven/local passwords and the `your_secret_key` JWT secret still exist in **git history / origin/main** — treat as compromised (ISSUES S1/S4). Never commit `backend/.env`.
- **No endpoint enforces auth**; `verify_token` is unused; user ids come from the caller. Don't build on that assumption.
- `user_id` is used as a SQL **table name** (f-string) — injection risk; per-user table created at signup lacks `teamA_id/teamB_id` columns that `/creategame` inserts.
- Player stats are keyed `"A-0"`/`"B-2"` in the browser but by user id when saved; technicals stay positional; empty roster slot = `""` (don't filter before indexing). Load logic branches on game `status` (`finished` falls through to a blank state).
- `/update_player_stats` is **not idempotent** (double counts). Team-level and tournament counters are never updated.
- Known broken: Team B table iterates Team A's roster (`scoregame.js`), Undo/Redo (never enabled), `/game/{id}/result` (queries a non-existent table), tournament edit (422), tournament "Start Match" (can't open scorer).
- `from pymysql import Error` (late in `main.py`) shadows the earlier mysql-connector import — order is load-bearing.
- WebSocket `/ws/{game_id}` is a dumb in-memory broadcast of whatever the scorer sends (no auth, no snapshot, single process only).
- Git: local `main` is 8 commits behind `origin/main`, with uncommitted edits (`Config.js` points at LAN IP; `main.py` switched to local MySQL).

## Conventions
Raw SQL via PyMySQL with `%s` params, connection per call, `try/except Error → HTTPException(400)`; React function components, CSS Modules per page, `fetch`+`axios` mixed, `api_url` from `Config.js`. Details: `docs/rebuild/CONVENTIONS.md`.

## Docs map
STACK_AND_SETUP · ARCHITECTURE (Mermaid) · DIRECTORY_MAP · DATA_MODEL · API · FLOWS · BUSINESS_LOGIC · FRONTEND · CONVENTIONS · ISSUES · REBUILD_PLAN (milestones M0–M9 mapped to original files) — all under `docs/rebuild/`.
