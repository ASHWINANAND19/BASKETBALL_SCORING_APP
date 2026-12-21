# Problems, Tech Debt & What To Do Differently

Severity: **P0** fix before anything else · **P1** breaks a feature/data integrity · **P2** quality. IDs are referenced from other docs.

## Security

| ID | Sev | Issue | Evidence | Fix in rebuild |
|---|---|---|---|---|
| S1 | **P0** | **Hard-coded DB credentials in source and git history.** The working tree's `main.py` has a local MySQL `root` password in `get_db_connection` **and** a leftover string literal (L45-53) containing the Aiven cloud MySQL host, port, user and password; `origin/main:backend/main.py` also contains that Aiven password; the root commit (`HEAD`) still exposes the Aiven hostname and a hard-coded `password=` literal (I did not print it; assume it is live until proven otherwise). (Values intentionally not reproduced in these docs.) | `main.py` L45-69; `git show origin/main:backend/main.py` | **Rotate the Aiven password and the local root password now**; purge from history (git filter-repo / new repo); load config from env (`DATABASE_URL`, `JWT_SECRET`, …); add `.env.example`; secret-scan in CI. |
| S2 | **P0** | **No authentication/authorization anywhere.** JWT is minted but `verify_token` is never used. Every endpoint trusts a caller-supplied `user_id` (query/path/body/`user-id` header). Anyone can read/modify any user's games, teams, tournaments; `creator_id` is spoofable. | all routes; `verify_token` unused | Enforce a bearer dependency on every non-public route; derive user id from the token only; ownership checks on teams/games/tournaments; short-lived access + refresh token. |
| S3 | **P0** | **SQL injection via table names**: `user_id` is f-string-interpolated as an identifier in `/creategame`, `/getgames`, `/game/{id}`, `/game/save`, `/update_player_stats`, and in `create_user_game_table`. `user_id=x\`; DROP TABLE …` style input is possible (also reads other users' game tables). | `main.py` L126, 279, 321-327, 455, 495, 565 | One `games` table with `owner_id` FK; parameterised queries only. |
| S4 | P0 | `JWT SECRET_KEY = "your_secret_key"` placeholder; HS256. | L37 | Random 256-bit secret from env. |
| S5 | P1 | CORS `*` with `allow_credentials=True`; WS has no origin/auth check; anyone can publish fake `live_update` into any game room. | L27-34, L622 | Explicit origin allow-list; authenticate WS (token in subprotocol/query) and restrict publishing to the game owner. |
| S6 | P1 | Raw DB exception text returned to clients (`detail=f"…: {e}"`). | everywhere | Map to stable error codes; log server-side. |
| S7 | P1 | Token in `localStorage` (XSS-exfiltratable), never validated for expiry client-side; 1 h expiry but UI keeps showing logged-in. | `App.js` | httpOnly cookie or in-memory + refresh; handle 401 globally. |
| S8 | P2 | No rate limiting / lockout on `/login`; username enumeration is avoided (same message) but timing differs. | | Add limiter. |
| S9 | P2 | `user_id` of 5 hex chars is guessable/enumerable and public (shown in UI to invite players). | | Use UUIDs internally; separate short public handle if needed. |

## Correctness bugs (found by reading; not run)

| ID | Sev | Bug | Where |
|---|---|---|---|
| B1 | P1 | **Team B panel iterates `teamAPlayers`** → wrong names, wrong roster size. | `scoregame.js` ~L1053 |
| B2 | P1 | **Stats double-counting**: `/update_player_stats` is not idempotent; auto-21 finish + manual "End Game", or re-finishing a restarted finished game, increments lifetime stats again. | `scoregame.js` L753-778 & `main.py` L306 |
| B3 | P1 | **Finished games reload as a blank state** (no hydration branch) and can be replayed/overwritten; `/game/save` has no status guard. | `scoregame.js` L84-167 |
| B4 | P1 | **Resume restarts the clock**: `Start` from `stopped` sets `remaining = initialDuration`; saved `remaining` is lost. | `scoregame.js` L356-372 |
| B5 | P1 | **Undo/Redo dead**: `canUndo/canRedo` never become true; single-level snapshot only. | `scoregame.js` L36-43, L523-543 |
| B6 | P1 | **Tournament flow unusable end to end**: Start Match navigates with a query string but scorer reads router state; `start_match` creates an orphan table not linked to any user game; nothing updates fixture result/score, leaderboard, stats. | `StartMatch.js` L22; `main.py` L1382 |
| B7 | P1 | **Tournament edit returns 422**: FE sends `{name, format}`, endpoint requires full `TournamentCreate`. | `EditTournaments.js`, `main.py` L1206 |
| B8 | P1 | **Schema drift**: `create_user_game_table` lacks `teamA_id`/`teamB_id` that `/creategame` inserts → new users' first game creation fails (unless DB altered manually). `fixtures.round` written vs `match_round` read. | `main.py` L121, L278; `Fixtures.js` |
| B9 | P1 | `GET /game/{id}/result` queries a non-existent table → always 500; `winner_team`/`is_tie` never written. | `main.py` L420 |
| B10 | P1 | `/game/{id}` converts its own 404 into a 500; `/game/save` returns 422 for every failure type and success for 0 rows updated. | L476-587 |
| B11 | P1 | Team-level stats (`games_*`, `tournaments_*`) and user `tournaments_*` never updated → homepage shows zeros. Homepage "Total points" sums players' lifetime points, not team's. | |
| B12 | P1 | `create_team` increments `teams_played` (committing each) *before* the insert; failure leaves counters bumped; edit/delete don't adjust them. | L770-772 |
| B13 | P1 | Duplicate-ID/collision risk: 5-hex IDs without retry on `INSERT`; team insert has no unique check. | L165, L783 |
| B14 | P2 | Clock drift: floors elapsed seconds each tick while resetting `lastUpdated`; hidden-tab throttling loses time; client-authoritative clock with no server time. | `scoregame.js` L292-348 |
| B15 | P2 | Late viewers get no state until the next scorer change; no reconnect; WS URL uses `http://` in `LiveScoreboard`. | |
| B16 | P2 | `getgames` returns finished games in the "Start a game" list; no ordering. | |
| B17 | P2 | After create-game success the selected teams stay selected. `handleReset` in `games.js` resets an unused `teams` state. | `games.js` |
| B18 | P2 | Teams.js invalid-ID regex expects 36-char UUIDs. `homepage`/`Teams` redirect to `/login`, a route that doesn't exist. `ViewTournament` route isn't gated. Navbar uses `<a href>` (full reloads). | |
| B19 | P2 | `PUT /teams/{id}` can't clear player 4 and treats `""` as a real id; `player4_id=""` inserted instead of NULL on create. | |
| B20 | P2 | Search endpoints query all users' data, un-encoded query strings; `LIKE` wildcards (`%`, `_`) not escaped. | |
| B21 | P2 | `login` requires an irrelevant `name` field (shared `UserRequest`). | L72, L180 |
| B22 | P2 | Timezone: `scheduled_time` is a naive local string; `new Date(match.scheduled_time).toLocaleString()` in StartMatch parses it as local; no TZ handling. | |

## Architecture / tech debt

- God-module backend (1.4k lines, no routers/services/repositories, duplicated imports, dead sibling modules). Blocking DB driver in `async def`; connection-per-call; no transactions across the two-DB writes.
- **Table-per-user** and **table-per-match** schema; three databases for one small domain; denormalised names in `teams`; comma-joined player lists in a VARCHAR(250); JSON blob as the only game record (no event log, so stats can't be recomputed and undo can't be authoritative).
- Client-authoritative scoring with full-state broadcast on every tick (bandwidth heavy), no server validation of game rules or ownership.
- Frontend: 1230-line scorer with duplicated A/B markup; CSS 3.7k lines; mixed fetch/axios; no types; no tests; unused deps (react-table, root package.json); CRA is deprecated.
- Dependency hygiene: 82-line freeze incl. pygame/pandas/…, duplicate `PyJWT`, `mysql-connector-python` imported only to be shadowed, Pydantic v1 idioms, `bcrypt 4.3 + passlib 1.7.4` warning, CRA 5 with React 19, `web-vitals 2`.
- Repo hygiene: 2256 tracked `node_modules` files, `.DS_Store`, `__pycache__` untracked-not-ignored, no root `.gitignore`, `frontend/build` present, CRA boilerplate README/manifest/title "React App", `.vscode` C++ config.
- Ops: no env config, no Dockerfile/compose, no CI, no health check, no logging/metrics, single-process WS registry, no migrations.
- Git: local `main` is 8 commits behind `origin/main` with uncommitted overlapping edits — reconcile before any rebuild branch.

## What to do differently in a rebuild (summary)
1. Env-based config + secrets management; rotate leaked credentials first.
2. Proper schema (below) with migrations (Alembic); one DB; `games`, `game_players`, `game_events`.
3. Real auth + ownership; WS auth; server validates every state transition.
4. Server-side game engine (pure functions, shared rules) with event log → derive score/stats/undo; idempotent "finish game" that applies stats exactly once in one transaction.
5. Authoritative clock timestamps from server (or at least resumable), snapshot-on-subscribe for viewers, reconnect.
6. Frontend: Vite + TypeScript, TanStack Query, routing with params (`/games/:id/score`), single `RosterTable`, `useGameClock`, reducer with tests, responsive layout, real 404.
7. Finish or drop tournaments: if kept, link fixtures → real games, update results/standings in the same transaction as game finish, generate knockout rounds.
8. Tests: unit (rules reducer, stats aggregation), API integration (pytest + test DB), E2E happy path (Playwright).
