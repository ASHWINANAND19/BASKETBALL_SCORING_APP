# Rebuild Plan

Goal: a functionally equivalent app (accounts, teams, games with live scoring + live viewer, lifetime stats, tournaments) without the defects in ISSUES.md. Each milestone ends with something runnable and testable. "Replaces" maps to original files. Recommended target stack (not mandated — the original stack also works): **FastAPI + SQLAlchemy 2 + Alembic + MySQL 8 (or Postgres), pytest; React 18/19 + Vite + TypeScript + TanStack Query + React Router; Docker Compose.** Keep MySQL if the data must be migrated (see M9).

## Target data model (replaces the 3-DB / table-per-user layout)

```
users(id PK uuid, public_code UNIQUE "USR…", username UNIQUE, password_hash, name, created_at)
user_stats(user_id PK/FK, games_played, games_won, games_lost, points, rebounds, assists)       -- or computed from events
teams(id PK uuid, public_code UNIQUE "TID…", name, creator_id FK, created_at)
team_members(team_id FK, user_id FK, slot 1..4, PK(team_id, slot), UNIQUE(team_id,user_id))      -- 3..4 members enforced in service
games(id PK uuid, public_code UNIQUE "GID…", owner_id FK, team_a_id FK, team_b_id FK, duration_s, target_score DEFAULT 21,
      status ENUM('scheduled','live','paused','finished'), clock_remaining_s, clock_status, clock_updated_at,
      score_a, score_b, foul_a, foul_b, winner ENUM('A','B','TIE') NULL, finished_at, stats_applied BOOL DEFAULT 0, tournament_fixture_id FK NULL)
game_players(game_id FK, side 'A'|'B', slot, user_id FK NULL, PRIMARY KEY(game_id, side, slot))   -- snapshot of roster
game_events(id PK, game_id FK, seq, type ENUM('points','rebound','assist','team_foul','tech1','tech2','undo', 'clock'), side, slot, value, created_at)
tournaments(id, owner_id, name, format ENUM('league','knockout'), status, created_at)
tournament_teams(tournament_id, team_id)
fixtures(id, tournament_id, round, position, team_a_id, team_b_id NULL, scheduled_at NULL, game_id NULL, status ENUM('pending','live','done'), score_a, score_b, winner_team_id)
```
Derived: player/team stats and standings are computed from `game_events`/`games` (or maintained transactionally in the same commit that sets `finished`).

## Milestones

### M0 — Repo & tooling baseline
- New repo layout `backend/` (app package), `frontend/`, `docker-compose.yml` (MySQL + api + web), `.env.example`, `.gitignore`, pre-commit (ruff, eslint), CI (lint + tests).
- **Rotate leaked credentials; purge history (ISSUES S1).**
- Done when: `docker compose up` serves an empty API (`/health`) and a Vite page.
- Replaces: root `package.json`, `package-lock.json`, `node_modules/`, `tailwind.config.js`, `.vscode/`, `.DS_Store`, `backend/requirements.txt` (→ minimal pinned file), `frontend/public/*` CRA boilerplate.

### M1 — Schema & migrations
- Alembic migrations for the model above; seed script (2 users, 2 teams). Pytest fixture with a throwaway DB.
- Done when: `alembic upgrade head` on empty DB + migration test passes.
- Replaces: the missing DDL; `create_user_game_table`; `ca.pem` use (TLS configured via env DSN).

### M2 — Auth
- `POST /auth/signup`, `/auth/login` (bcrypt via passlib/argon2, JWT with env secret, expiry + refresh), `GET /me`, dependency `current_user` on all later routes; unique-ID generation with retry. Frontend: Vite app shell, `AuthContext`, API client with auth header + 401 handling, Login/Signup page (flip-card UX), protected routes, Navbar with SPA links, 404 page.
- Tests: signup duplicate → 409/400, bad password → 401, token expiry, protected route without token → 401.
- Replaces: `main.py` L36-43, 145-200 (`/signup`, `/login`, `verify_token`); `LoginPage.js`, `App.js`, `navbar.js`, `Config.js`, `index.js`, `loginpage.module.css`, `navbar.module.css`.

### M3 — Users & Teams
- `GET /users/{code}` (public stats subset), `POST /players`→`GET /users?ids=`; teams CRUD with member validation (3–4 distinct existing users), ownership checks, search (escaped LIKE), `GET /teams/mine`. Frontend: Teams page (tabs, pagination, inline field errors from structured error codes), Homepage (carousel; stats computed correctly).
- Tests: duplicate members, invalid ids, 3 vs 4 players, delete-blocked-by-games (409), counters correct.
- Replaces: `main.py` L202-224, 641-674, 677-1128 (`validate_user_ids`, `/teams*`, `/teams_homepage…`, `/user/{id}`, `/players`), `Teams.js`, `homepage.js`, `teams.module.css`, `homepage.module.css`.

### M4 — Games CRUD
- `POST /games` (teams + `duration_s`; snapshot roster to `game_players`), `GET /games?status=`, `GET /games/{id}` (owner-checked), status transitions enforced (`scheduled→live→paused→finished`, finished immutable). Frontend: Games hub (create panel with team search + MM:SS parsing, start list excluding finished, pagination), router param `/games/:id/score`.
- Tests: create with unknown team 404, same team A=B rejected, list excludes finished, finished is read-only.
- Replaces: `main.py` L77-118 models, 228-304 `/creategame`, 443-535 `/getgames`, `/game/{id}`; `games.js` (create/start panels), `games.module.css`.

### M5 — Game engine & scorer UI
- Pure TS/py rules module (shared spec): actions `points(side,slot,1|2)`, `rebound`, `assist`, `team_foul`, `tech(side,slot,1|2)`, ejection rule, target score 21 ⇒ finish, foul-threshold messages, undo as event pop. Server endpoint `POST /games/{id}/events` appends validated events and returns the new state; `POST /games/{id}/clock` (start/pause/resume with server timestamps; resume continues from `remaining`). Frontend: `useGameClock`, `gameReducer`, one `RosterTable` component used for both teams, hex scoreboard, working Undo/Redo, Save/Pause, auto-finish at target.
- Tests: reducer unit tests incl. ejection, T2-requires-T1, scoring blocked when clock not running, undo/redo, 21-point finish; clock resume math.
- Replaces: `scoregame.js` (all), `scoregame.module.css`, `main.py` `/game/save` L537-587 and GameState models.

### M6 — Live viewer (WebSocket)
- `WS /ws/games/{id}` with auth for publishers (owner) and open/auth for viewers; server fan-out of authoritative **events/state** (not client-sent blobs); send a **snapshot on connect**; heartbeat; client auto-reconnect; viewer diffs for the feed (or server sends feed events). Throttle to state changes, not per-second ticks (clock via `clock_updated_at`+`remaining` computed client-side).
- Tests: two clients, one publishes, other receives; late joiner gets snapshot; unauthorized publish rejected.
- Replaces: `ConnectionManager` + `/ws/{game_id}` L589-638, `LiveScoreboard.js`, `LiveScoreboard.module.css`, live panel in `games.js`.

### M7 — Finish game & stats
- `POST /games/{id}/finish` (or auto at target): in **one transaction** set winner/tie, apply user stats once (`stats_applied` guard), update team W/L counters; `GET /games/{id}/result`; "my games / game stats" panel (the unbuilt "Show my games"). Homepage numbers now truthful.
- Tests: idempotency (finish twice ⇒ stats once), tie handling, auto-finish + manual finish.
- Replaces: `main.py` `/update_player_stats` L306-418, `/game/{id}/result` L420-441, stub "Show games" panel.

### M8 — Tournaments (optional; do only if still wanted)
- Fixture generation on the server (round-robin with rounds; single-elimination with byes and generated next rounds), schedule updates, "start match" creates a real game linked to the fixture (opens `/games/:id/score`), finish hook updates fixture result, standings (W/L/points) and stats; owner-only edit/delete (partial `PATCH`).
- Tests: generation counts for n teams, bye handling, standings after results, edit ownership.
- Replaces: `main.py` L1132-1438, dead `tournament_*.py`, `Tournament.js`, `Create/Edit/Delete/SearchTournaments.js`, `ViewTournament.js`, `Fixtures/Leaderboard/Schedule/Stats/StartMatch.js`, `tournament.module.css`.

### M9 — Data migration, hardening, deploy
- One-off script: read old DBs (`basketball.users/teams`, each `user_games.<uid>`, tournaments) → new schema (map `USR…`/`TID…` ids to `public_code`, split comma lists, convert `game_data.playerStats` to events or final totals). Dry-run + row-count verification.
- Rate limits, structured logging, CORS allow-list, Dockerfiles, CI deploy, backups, Playwright E2E (signup → team → game → score to 21 → viewer sees it → stats updated), accessibility/responsive pass.
- Replaces: ad-hoc deployment (Render/Vercel/Aiven), `ca.pem` handling.

## Acceptance checklist for functional parity
Signup/login/logout · create/edit/delete/search teams (3–4 players) · homepage carousel with correct stats · create game with duration · list/resume paused games · scorer: +1/+2/REB/AST per player, team fouls with 7/10 messages, T1/T2 + ejection, clock start/pause/resume/reset, undo/redo, save (pause), end game, auto-finish at 21 · live viewer by game code with feed and +N animation · lifetime user stats update exactly once per game · tournaments: create (league/knockout), list/search/edit/delete, fixtures, schedule, start match, leaderboard, stats.
