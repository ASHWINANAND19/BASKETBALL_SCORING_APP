# API Reference (as implemented)

Base URL = `api_url` in `frontend/src/pages/Config.js`. Single FastAPI app, `backend/main.py`; auto docs at `/docs` (root `/` redirects there). **Auth column: no endpoint enforces authentication.** "Trusts" means the endpoint believes an identifier supplied by the caller. Errors are `{"detail": "..."}` unless noted. Line numbers refer to `backend/main.py`.

CORS: all origins/methods/headers, credentials allowed.

## 1. Auth & users

| Method Path | Input | Output | Notes |
|---|---|---|---|
| `GET /` (L23) | – | 307 → `/docs` | hidden from schema |
| `POST /signup` (L160) | JSON `{username, password, name}` (all required) | `{"message":"User registered successfully"}` | bcrypt hash; `user_id="USR"+uuid4().hex[:5]`; inserts into `users`, then creates `user_games.<user_id>` table. Duplicate username → 400 `Username already exists`. Other DB errors → unhandled 500. If table creation fails after the insert, user exists without a games table. |
| `POST /login` (L180) | JSON `{username, password, name}` — **`name` is required by the shared `UserRequest` model** (frontend sends `name:''`) | `{access_token, token_type:"bearer", userid}` | 401 `Invalid credentials` (same for unknown user and bad password). JWT HS256, payload `{sub: username, exp: now+1h}`. Token is never validated server-side afterwards. |
| `POST /players` (L202) | `{player_ids: string[]}` | `{ "<user_id>": {"name": "..."} }` (unknown ids omitted; `{}` if empty) | used by scorer to resolve names. Any failure → 400. |
| `GET /user/{user_id}` (L641) | path | `{id, username, user_id, name, games_played, games_won, games_lost, tournaments_played, tournaments_won, teams_played, points_scored}` | 404 if missing. (rebounds/assists not included.) Trusts path id; any user's stats are public. |

## 2. Teams (db `basketball`)

Models (L703-): `TeamCreate{team_name,user_id,player1_id,player2_id,player3_id,player4_id?}`, `TeamUpdate{team_name?,player1_id?..player4_id?}`, `TeamResponse` = `Sl, team_name, team_id, creator_id, player1?,player1_id,player2?,player2_id,player3?,player3_id,player4?,player4_id?, games_played, games_won, games_lost, tournaments_played, tournaments_won, tournaments_lost`.

| Method Path | Input | Output | Behaviour |
|---|---|---|---|
| `POST /teams/` (L740) (**trailing slash**) | `TeamCreate` | `TeamResponse` | Validates every player id exists in `users` (400 listing invalid ids) → rejects duplicate ids (400) → **then** `UPDATE users SET teams_played=teams_played+1` for each player with a commit each → looks up names → INSERT team (`team_id="TID"+hex5`) → returns the row. `creator_id` = `user_id` from body (spoofable). Insert failure after the increments leaves counters incremented. |
| `GET /teams/{team_id}` (L816) | path | `TeamResponse` | 404 if absent. |
| `GET /teams/user/{user_id}` (L835) | path | `TeamResponse[]` | teams where `creator_id = user_id`. |
| `PUT /teams/{team_id}` (L854) | `TeamUpdate` (only provided fields, `exclude_unset`) | `TeamResponse` | 404 if absent; recomputes the full player-id list (existing merged with updates), validates ids + duplicates; updates `team_name`, and for each changed `playerN_id` also refreshes the `playerN` name. Returns existing row if nothing changed. **Cannot clear player4** (`None` is ignored, and an updated name/ID for slot 4 is only handled if provided). Does not adjust `teams_played`. No ownership check. |
| `DELETE /teams/{team_id}` (L940) | path | `{"message":"Team deleted successfully"}` | 404 if absent. MySQL FK error 1451 → **409** `Team cannot be deleted as it is part of a tournament.` (implies an FK from a tournament table). No ownership check. |
| `GET /teams/search/{query}` (L971) | path | `TeamResponse[]` | `LIKE %q%` on `team_name`, `player1_id..4_id`, `team_id` (OR). Searches **all** users' teams. Empty query is impossible (path segment). |
| `GET /teams_homepage/user/{user_id}/full` (L1018) | path | `TeamResponsealt[]`: `{team_id, team_name, creator_id, games_*, tournaments_*, player1..3: PlayerStats, player4?: PlayerStats}`; `PlayerStats{id,name,games_played,games_won,games_lost,points_scored,rebounds,assists}` | One 4-way LEFT JOIN with `users`; `name` here is `users.username` (not display `name`!). Teams created by `user_id`. If a player row is missing (LEFT JOIN null), response validation fails → 500. |
| `GET /api/teams` (L1425) | – | `[{team_id, team_name}]` | **all teams of all users**; feeds CreateTournament checkbox list. |

## 3. Games (db `user_games`; the user's own table)

All of these interpolate `user_id` directly into SQL as a table name (`` f"... `{user_id}` ..." ``) — injection and cross-user access risk (ISSUES S3).

| Method Path | Input | Output | Behaviour |
|---|---|---|---|
| `POST /creategame` (L228) | `{user_id, teamA_id, teamB_id, game_duration:int seconds}` | `{message, game_id}` (`"GID"+hex8`) | Loads both teams from `basketball.teams` (404 `Team A not found`/`Team B not found`); builds `teamX_players = [p1,p2,p3,p4 or ""]` → comma-joined; default `GameState` with `gameClock{initialDuration=remaining=game_duration, status:"stopped"}`; INSERT with status `yet_to_start`. No check that the user owns the teams or that A≠B. `MySQLError` → 500. |
| `GET /getgames?user_id=` (L443) | query | `{"games":[{game_id, teamA_name, teamA_players:[...], teamB_name, teamB_players:[...]}]}` | **All** the user's games regardless of status (finished ones included; no status field returned), unordered. Player lists are comma-split (empty 4th slot yields `""` element). |
| `GET /game/{game_id}?user_id=` (L476) | path + query | `{status, game_data, teamA_name, teamB_name, teamA_players[], teamB_players[], teamA_id, teamB_id}` | 404 `Game not found`. **Bug:** the blanket `except Exception` wraps the 404 `HTTPException`, converting it to 500. Applies legacy `playerScores`→`playerStats` migration. |
| `POST /game/save?user_id=&game_id=&status=` (L537) | query `status` ∈ `paused`\|`finished` (regex); JSON body ≈ GameState: `scoreA,scoreB,foulA,foulB,technicals,playerStats{userId:{points,rebounds,assists}},gameClock{initialDuration,remaining,status,lastUpdated?,pauseDuration?},lastAction` | `{"message":"Game state saved successfully"}` | Rebuilds `GameState` (missing fields default; `lastState/nextState` forced `null`), writes `status` + `game_data`. **Any** exception (bad JSON, DB error, unknown `game_id`…) → **422** `Invalid game data: …`. An UPDATE matching 0 rows still returns success. Can be re-saved after `finished` (no guard). |
| `POST /update_player_stats?game_id=&user_id=` (L306) | JSON body (4 *body* params, FastAPI embeds them): `{player_stats:{<uid>:{points,rebounds,assists}}, teamA_players:[uid], teamB_players:[uid], is_teamA_winner:bool, is_teamB_winner:bool}` | `{"message":"Player stats updated successfully"}` | Reads saved `game_data.scoreA/scoreB` → `is_tie = scoreA == scoreB`; for each distinct non-empty player id: `points_scored+=, rebounds+=, assists+=, games_played+=1`; if not tie: winners (chosen by the **client-sent** `is_teamA_winner`/`is_teamB_winner`, not recomputed from scores) get `games_won+=1`, the other team `games_lost+=1`. Commits both connections. **Not idempotent** — calling twice double-counts; nothing records "stats applied". Any exception → rollback + 400. |
| `GET /game/{game_id}/result` (L420) | path | `{winner_team, is_tie}` | **Broken:** queries `` `user_games`.`user_games` `` which doesn't exist → always 500 (`except Exception`→500, even for the 404 branch). Only consumer is the unused `GameResult` component. |

## 4. WebSocket

`WS /ws/{game_id}` (L622) — no auth, no origin check. `ConnectionManager.active_connections: Dict[game_id, List[WebSocket]]`.

Protocol: client sends text JSON `{"type": <any>, "payload": <any>}` (both keys required). Server **broadcasts the parsed message re-serialised** to every socket registered for `game_id`, **including the sender**. Invalid JSON → `{"error":"Invalid JSON format"}` to sender; missing keys → `{"error":"Invalid message format"}`. Failed sends drop the socket. No heartbeat, no history/snapshot, no rooms auth, no limit on message size or rate.

The only message type used: `live_update` with
```jsonc
{ "type":"live_update",
  "payload": { "gameId", "teamAName", "teamBName",
               "teamAPlayers":[{"id","name"}], "teamBPlayers":[{"id","name"}],
               "gameState": { ...scorer state incl. scoreA/B, foulA/B, technicals, playerStats keyed "A-0", gameClock, undoStack, redoStack, lastAction } } }
```
Scorer connects with `api_url.replace(/^http/,"ws")`; `LiveScoreboard` connects with the raw `http(s)://…/ws/…` URL (modern browsers accept it; older do not).

## 5. Tournaments (db `tournament_management`; prefix `/api/tournaments`)

Identity is the **`user-id` request header** (value from `localStorage.userId`). Models: `Fixture{teamA:str, teamB:str|null}`, `TournamentCreate{name, format, teams:[team_id], fixtures:[Fixture]}`.

Route order matters (static `/my`, `/search` are declared before `/{tournament_id}`).

| Method Path | Input | Output | Behaviour |
|---|---|---|---|
| `POST /api/tournaments/create` (L1148) | `TournamentCreate` + header `user-id` | `{message, tournament_id}` | 401 `User not logged in` if header missing. Inserts `tournaments(name, format, created_by_user_id)`, one `tournament_teams` row per team, one `tournament_fixtures` row per fixture with `round=1`, `result='pending'`. One transaction (single connection) — rollback on `Error`. |
| `GET /api/tournaments/my` (L1188) | header `user-id` | `tournaments[]` | missing header → query with NULL → `[]`. |
| `GET /api/tournaments/search?q=` (L1240) | query | `tournaments[]` | name LIKE or any member `team_id` LIKE (`%q%`), all users' tournaments. |
| `GET /api/tournaments/{id}` (L1260) | int | tournament row | 404 if absent. |
| `PUT /api/tournaments/{id}` (L1206) | **body must be a full `TournamentCreate`** (name, format, teams, fixtures) | `{message}` | Updates only `name`, `format`. **The frontend `EditTournaments` sends only `{name, format}` → 422 from validation**, so editing is broken. No ownership check; unknown id still returns success. |
| `DELETE /api/tournaments/{id}` (L1224) | path | `{message}` | deletes the row (child rows rely on DB cascade; unknown). No ownership check; unknown id succeeds. |
| `GET /api/tournaments/{id}/fixtures` (L1277) and `/schedule` (L1311) | – | `tournament_fixtures` rows | identical queries. |
| `GET /api/tournaments/{id}/leaderboard` (L1294) | – | `tournament_leaderboard` rows | read-only table. |
| `GET /api/tournaments/{id}/stats` (L1347) | – | `tournament_stats` rows | read-only table. |
| `GET /api/tournaments/{id}/upcoming` (L1364) | – | fixtures where `result='pending'` | feeds StartMatch (includes byes). |
| `PUT /api/tournaments/schedule/{fixture_id}` (L1328) | `{scheduled_time}` (raw dict) | `{message}` | sets `scheduled_time` (string from `datetime-local`, `YYYY-MM-DDTHH:MM`). |
| `POST /api/tournaments/start_match/{fixture_id}` (L1382) | `{tournament_id}` (ignored except read) | `{message, game_id}` (full uuid4) | creates junk table `user_games.<uuid>(id, event JSON)`, sets fixture `game_id`, `result='in_progress'`. Does **not** create a row in any user's game table, so the scorer cannot open it. |

## 6. Error-handling idiom (all endpoints)

`try: ... except pymysql/mysql Error as e: rollback; raise HTTPException(400, f"Failed to ...: {e}") finally: close cursor+conn`. Raw DB error text is returned to the client (information leak). `except Exception → 500` is used in the game read endpoints and swallows the intended 404s.
