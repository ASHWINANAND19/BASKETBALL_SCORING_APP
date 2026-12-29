# CLAUDE.md — Basketball Scoring App

Full technical write-up lives in `docs/rebuild/` (start at `docs/rebuild/README.md`). Read the relevant doc before changing code; the notes below are only the load-bearing facts.

## What it is
GameScorer: score 3x3 basketball games (first to 21), watch them live, and keep teams, player stats and tournaments. FastAPI + MySQL backend, and a website written in plain JavaScript modules that `react-scripts` only bundles (React is not used).

## Run
- Backend (Python 3.12): `cd backend && uvicorn main:app --host 0.0.0.0 --port 10000`; settings in `backend/.env.example`. Set `JWT_SECRET` (16+ characters), or everyone is logged out at each restart.
- Website: `cd frontend && npm install && npm start`. Server address: `REACT_APP_API_URL`, else the Render URL (`src/arena/api.js`).
- Tests: `cd backend && DB_HOST=127.0.0.1 DB_USER=... DB_PASSWORD=... DB_SSL_CA= python -m pytest test_arena.py`. They only run against a local MySQL (`backend/schema.sql`).

## Layout
- `backend/arena.py`: everything the website uses, under `/v2` (accounts, teams, games, tournaments, live WebSocket). Creates its own tables `gs_teams`, `gs_games`, `gs_cups` in `basketball` and copies new rows from the old website's tables at start. The old tables are only read.
- `backend/main.py`: the old website's endpoints. They check nobody's login; `OLD_API=off` switches them off. `backend/tournament_*.py` is dead code.
- `frontend/src/arena/`: `app.js` (home, game page, scorer, moving between pages) · `pages.js` (all other pages) · `data.js` (store and every calculation) · `api.js` (server, saving, offline, live) · `ui.js` · `motion.js` · `venue.js` (arena photos) · `court3d.js` (Three.js, loaded for the scorer) · `demo.js` (practice game). Styles and photos: `frontend/public/arena/`, served as they are because CRA's CSS minifier breaks modern CSS.

## Facts that bite
- Nothing is stored as a running total: scores, records, averages and standings are always counted from the plays (`ev`) of each game. Games from the old website have `k: 'old'` plays with totals only.
- A player is known by the key `k` inside a team, not by place or number; `uid` links them to an account. Games hold a copy of both teams as they were.
- The draw exists twice and must stay equal: `draw` in `arena.py` and in `data.js`.
- A game save carries `ver` and `sid`; another device's save gives a 409. An answer from the server can be older than what is on screen, so compare `ver` first.
- The live WebSocket works with one server process only.
- Old database passwords and the old `your_secret_key` are in git history: treat them as compromised. Never commit `backend/.env`.
- `from pymysql import Error` (late in `main.py`) shadows an earlier import; order matters.

## Docs map
These describe the OLD website, whose frontend is gone (see git history); still right for `main.py` and the old tables.
STACK_AND_SETUP · ARCHITECTURE (Mermaid) · DIRECTORY_MAP · DATA_MODEL · API · FLOWS · BUSINESS_LOGIC · FRONTEND · CONVENTIONS · ISSUES · REBUILD_PLAN (milestones M0–M9 mapped to original files) — all under `docs/rebuild/`.
