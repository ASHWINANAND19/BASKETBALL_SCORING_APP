# Business Logic, Constants & Edge Cases

## 1. Identity & ID formats
| Thing | Format | Source | Risk |
|---|---|---|---|
| user id | `USR` + 5 hex | `signup`: `uuid.uuid4().hex[:5]` | ~1M space, no collision retry; also the **MySQL table name** |
| team id | `TID` + 5 hex | `create_team` | same |
| game id | `GID` + 8 hex | `create_game` | 4B space, DB UNIQUE |
| tournament id | auto-increment INT | `lastrowid` | – |
| tournament-match id | full uuid4 (36 chars) | `start_match` | dead design |
| JWT | HS256, `sub`=username, 1 h | `create_access_token` | unused |

The scorer's `transformForFrontend` relies on player ids starting with `USR`. The Teams.js error regex assumes 36-char uuids (wrong). Keep one canonical ID format when rebuilding.

## 2. Game rules encoded in the scorer (`scoregame.js`)
- Scoring actions: +1, +2 only (no 3-point button — this is a 3x3 / street-ball style ruleset; **target score 21 hard-coded**, winner is first to 21 while the clock runs).
- Team size: 3 required + 1 optional 4th (roster arrays have 4 slots; empty slot id is `""` and renders a disabled row).
- Team fouls: 10-box tracker; **≥7 fouls ⇒ "2 free throws to the opponent"; ≥10 ⇒ "2 free throws and ball possession"** (display only; no automatic effect). Counter is unbounded (box 10 shows "10+").
- Technicals: T1, T2 per player; second technical ⇒ ejected (can't score/rebound/assist; can't un-check T1 while ejected). Technicals do not count as team fouls. Ejection is derived (`T1 && T2`), not stored.
- "Hot streak" 🔥 shown at ≥10 points for a player (scorer and viewer).
- All inputs (score, stats, fouls, technicals) are only allowed while the clock is `running`. To fix a mistake you must keep the clock running (undo is broken).
- Clock expiry stops the clock but doesn't finish the game; end is manual (`End Game`) or 21 points.
- Default durations: new game default `10:00` (UI), backend default state 600 s, scorer fallback 480 s when a `yet_to_start` game lacks `initialDuration`.
- Winner determination: client computes `is_teamA_winner = scoreA>scoreB`, `is_teamB_winner = scoreB>scoreA`; server independently computes `is_tie = scoreA==scoreB` from the *saved* JSON and ignores the winner flags on ties. Winner flags are trusted otherwise.

## 3. State shape translation (non-obvious, will break if done "the obvious way")
1. **Two key schemes for per-player stats**: browser uses roster-position keys (`A-0`…`B-3`), server persists user-id keys. Save must convert position→id; load must convert id→position (and drop anything unmatched). Technicals stay positional.
2. **Roster arrays preserve empty slots**: `teamA_players` is stored comma-joined with a trailing empty element. Don't `filter(Boolean)` before indexing; do filter before sending ids to `/players` and `/update_player_stats`.
3. **Status-dependent load**: `paused` → restore (clock forced stopped); `yet_to_start` → reset; `finished` → falls through to defaults.
4. **Resume semantics**: after restoring a paused game the clock status is `stopped`, and `Start` resets `remaining` to `initialDuration`. The saved `remaining` is therefore displayed but discarded on the first Start. (Almost certainly unintended; a rebuild should resume from `remaining`.)
5. **Live payload ≠ saved payload**: live `gameState` has `A-i` keys + `undoStack/redoStack`; saved has user-id keys. The viewer uses the live shape.
6. Legacy `playerScores` → `playerStats` migration exists in `GET /game/{id}` for old rows (points only; rebounds/assists = 0).

## 4. Stats accounting
- Lifetime user stats (`users.*`) are the only aggregated statistics, updated only at game finish via `update_player_stats` (increments, additive, non-idempotent).
- `teams.games_*`, `teams.tournaments_*`, `users.tournaments_*`, tournament leaderboard/stats are displayed but have **no writer**.
- `teams_played` counts "teams created that included this user" (increments at creation, never decremented).
- Homepage win% = `round(won/played*100)`, `0` if no games.

## 5. Tournament logic (client-generated)
- League: single round-robin of all unordered pairs (n·(n−1)/2 fixtures), all stored as round 1.
- Knockout: random pairing, bye for odd count; no bracket progression.
- Fixture lifecycle only `pending → in_progress`; byes are startable; there is no scoring link.
- `format` is free text server-side; UI offers `league` | `knockout`; header title uppercases it.

## 6. Magic values & tunables (collected)
| Value | Where |
|---|---|
| JWT secret `"your_secret_key"`, expiry 1 h | `main.py` L37, L146 |
| ID slices 5 / 5 / 8 hex | signup / create_team / create_game |
| Scoring target 21 | `scoregame.js` end-of-game effect |
| Foul thresholds 7, 10; boxes 10; hot streak 10 pts | `scoregame.js`, `LiveScoreboard.js` |
| Clock tick 1000 ms; slide animations 300 ms; toast 3000 ms | various |
| Games per page 6; teams per page 3; search results per page 3 | `games.js`, `Teams.js` |
| Live feed length 20 | `LiveScoreboard.js` |
| Default duration 600 s (`GameState`), 480 s fallback | `main.py`, `scoregame.js` |
| `VARCHAR(250)` for player lists | per-user game table |
| LAN dev API `http://192.168.1.6:10000`, prod `https://basketball-scoring-app.onrender.com` | `Config.js` |

## 7. Things that break if done "the obvious way"
- Starting uvicorn from the repo root: `get_db_connection` reads `"ca.pem"` relative to CWD and raises at **every** DB call.
- Route declaration order for `/api/tournaments/{tournament_id}` vs `/my` and `/search` (static first) and `/teams/{team_id}` vs `/teams/search/{q}` / `/teams/user/{id}` (distinct segment counts keep them apart).
- `from pymysql import Error` at L1423 silently replaces the earlier `mysql.connector.Error` import: all `except Error` clauses (and the `isinstance(e, pymysql.err.IntegrityError)` branch) rely on that. Removing the late import makes DB errors escape as 500s.
- `POST /teams/` requires the trailing slash; `/teams` would redirect (307) and lose the POST in some clients.
- `update_player_stats` takes `game_id`/`user_id` from the **query string** but the rest from the **JSON body** with `Body(...)` params (FastAPI treats multiple body params as an object with those keys).
- `/login` needs a `name` key in the body.
- `WebSocket('http://…')` works only in recent browsers; `ws://`/`wss://` is correct.
- Browser must stay in the foreground on the scorer tab or the clock drifts.
- CRA + React 19: `react-scripts@5` officially targets React ≤18; works with warnings; `@testing-library/react@16` requires `@testing-library/dom` peer (present).
