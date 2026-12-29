# CLAUDE.md — Basketball Scoring App

Full technical write-up lives in `docs/rebuild/` (start at `docs/rebuild/README.md`). Read the relevant doc before changing code; the notes below are only the load-bearing facts.

## What it is
GameScorer: score 3x3 basketball games (first to 21), watch them live, and keep teams, player stats and tournaments. Everything that runs is in `frontend/`: a website in plain JavaScript modules (built with Vite) and a FastAPI server that runs next to it as one Vercel function, with a Neon (Postgres) database.
`backend/` is the OLD website's server (Render + MySQL). The new website uses nothing from it; it stays only until the old site is switched off.

## Run
- Server (Python 3.12): `cd frontend && pip install -r requirements.txt uvicorn && DATABASE_URL=postgresql://... uvicorn index:app --app-dir api --port 10000`. It creates its own tables.
- Website: `cd frontend && npm install && npm start` (port 3000, sends `/v2` to port 10000).
- Tests: `cd frontend && pip install pytest httpx && DATABASE_URL=postgresql://...@127.0.0.1/... python -m pytest tests`. They only run against a local Postgres.
- Vercel: project root `frontend`, settings in `vercel.json`. The only setting it needs is `DATABASE_URL` (connecting Neon in Vercel sets it). Optional: `JWT_SECRET` (32+ characters); without it one is made and kept in the database. `GMAIL_USER` and `GMAIL_APP_PASSWORD` turn on email (forgot password); without them everything about email stays hidden.

## Layout
- `frontend/api/index.py`: the whole server, under `/v2` (accounts, teams, games, tournaments, live). Every `.py` in `api/` becomes a function of its own on Vercel, so keep tests and helpers elsewhere.
- `frontend/src/arena/`: `app.js` (home, game page, scorer, moving between pages) · `pages.js` (all other pages) · `data.js` (store and every calculation) · `api.js` (server, saving, offline, live) · `ui.js` · `motion.js` · `venue.js` (arena photos) · `court3d.js` (Three.js, loaded for the scorer) · `demo.js` (practice game). Styles and photos: `frontend/public/arena/`, served as they are.

## Facts that bite
- Nothing is stored as a running total: scores, records, averages and standings are always counted from the plays (`ev`) of each game.
- A player is known by the key `k` inside a team, not by place or number; `uid` links them to an account. Games hold a copy of both teams as they were.
- The draw exists twice and must stay equal: `draw` in `api/index.py` and in `data.js`.
- A game save carries `ver` and `sid`; another device's save gives a 409. An answer from the server can be older than what is on screen, so compare `ver` first.
- Saves also carry `seq`, which only goes up: the server ignores a save that arrives after a newer one from the same device. A login token holds a stamp of the password, so a new password ends all other logins.
- Text from people goes into pages as HTML strings: always through `esc()`. `vercel.json` also sends a Content-Security-Policy, so a new outside script, picture or address must be added there.
- The site gets the newest 500 finished games plus all tournament games, and counts stats from those only.
- A game counts in records and stats once the owners of both teams agree: `own` = owners other than the scorer, `ask` = still to answer, `no` (`nay` in the table) = said no. A tournament asks once for all its games. Tournament tables and brackets use every finished game, agreed or not; everything else goes through `D.list()`, and tournaments through `D.seen()`.
- The owner `gone` stands for a deleted account.
- Emails and email addresses are private: only `person()`, sent to the account itself, may hold one.
- Server copies share no memory: login limits, the login secret and `rev` live in the database.
- `rev` counts changes to teams, finished games, tournaments and names. Every write that touches those must call `db.news()` last, or viewers keep an old copy (`/v2/all?rev=N` is kept by Vercel for a day).
- `/v2/all` and `/v2/live` are the same for everyone and cached: never put anything about the asker in them. That is what `/v2/me` is for.
- Live scores are asked for every 2 to 5 seconds; with no live game and nobody touching the page the asking stops, so that Neon's free database can sleep.
- Old database passwords and the old `your_secret_key` are in git history: treat them as compromised. Never commit `.env` files.

## Docs map
These describe the OLD website, whose frontend is gone (see git history); still right for `backend/` and the old MySQL tables.
STACK_AND_SETUP · ARCHITECTURE (Mermaid) · DIRECTORY_MAP · DATA_MODEL · API · FLOWS · BUSINESS_LOGIC · FRONTEND · CONVENTIONS · ISSUES · REBUILD_PLAN (milestones M0–M9 mapped to original files) — all under `docs/rebuild/`.
