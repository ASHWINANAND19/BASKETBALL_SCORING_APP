# Data Model

**No DDL, migration, ORM model or seed file exists in the repo.** The only `CREATE TABLE` statements in code are the per-user game table (`create_user_game_table`) and the per-match event table (`start_match`). Everything else is **inferred from the SELECT/INSERT/UPDATE statements and from frontend field usage**. Inferred items are marked *(inferred)*; column types/defaults for those are my best guess and must be confirmed against the real database (open question O1).

MySQL server, three databases, selected by `get_db_connection(database)`:

| DB | Default? | Contents |
|---|---|---|
| `basketball` | yes | `users`, `teams` |
| `user_games` | no | one table **per user** (table name = `user_id`, e.g. `USR1a2b3`), plus junk tables named by a UUID created by `start_match` |
| `tournament_management` | no | `tournaments`, `tournament_teams`, `tournament_fixtures`, `tournament_leaderboard`, `tournament_stats` |

Cross-database FKs may exist (see `delete_team` handling of MySQL error 1451 → "part of a tournament"): the `teams` rows are referenced by something with an FK, presumably `tournament_management.tournament_teams` and/or `tournament_fixtures`. Unconfirmed.

## 1. `basketball.users` *(inferred)*

| Column | Type (guess) | Notes / where written |
|---|---|---|
| `id` | INT AUTO_INCREMENT PK | returned by `GET /user/{id}` |
| `username` | VARCHAR UNIQUE | login name; `IntegrityError` on insert → 400 "Username already exists" (so a UNIQUE index must exist) |
| `password_hash` | VARCHAR(≥60) | passlib bcrypt, `signup` |
| `user_id` | VARCHAR(8) | public ID `"USR" + uuid4().hex[:5]` (e.g. `USR1a2b3`); **no uniqueness handling** — collision space is 16⁵ ≈ 1M; used as the identity everywhere, and as a **table name** |
| `name` | VARCHAR | display name; `signup` |
| `games_played` | INT DEFAULT 0 | `+1` per player on finished game (`update_player_stats`) |
| `games_won` / `games_lost` | INT DEFAULT 0 | `+1` for each member of the winning/losing team; ties change neither |
| `points_scored` | INT DEFAULT 0 | `+= points` per game |
| `rebounds` / `assists` | INT DEFAULT 0 | `+=` per game. (Not selected by `GET /user/{id}`.) |
| `tournaments_played` / `tournaments_won` | INT DEFAULT 0 | **never written** by any code |
| `teams_played` | INT DEFAULT 0 | `+1` per player each time a team containing them is created (`create_team`); never decremented on delete/edit |

## 2. `basketball.teams` *(inferred)*

| Column | Type (guess) | Notes |
|---|---|---|
| `Sl` | INT AUTO_INCREMENT PK | exposed as `TeamResponse.Sl` (required field → must exist) |
| `team_id` | VARCHAR(8) UNIQUE | `"TID" + uuid4().hex[:5]` |
| `creator_id` | VARCHAR | `users.user_id` of creator; `GET /teams/user/{id}` filters on it ("my teams" = teams I **created**, not teams I play in) |
| `team_name` | VARCHAR | not unique |
| `player1_id`,`player2_id`,`player3_id` | VARCHAR NOT NULL | `users.user_id`s |
| `player4_id` | VARCHAR NULL | optional 4th player; empty string from client is converted to NULL? **No** — `create_team` only checks truthiness for validation, but INSERTs `team.player4_id` as sent, so `""` is stored as empty string rather than NULL. `creategame` and the UI both treat falsy as "no 4th player". |
| `player1`..`player4` | VARCHAR | **denormalised display names** snapshotted from `users.name` at create/update time; go stale if a user's name changes (nothing changes names though) |
| `games_played`,`games_won`,`games_lost` | INT DEFAULT 0 | **never written** → always 0 |
| `tournaments_played`,`tournaments_won`,`tournaments_lost` | INT DEFAULT 0 | **never written** → always 0 |

Response model `TeamResponse` requires all of: `Sl, team_name, team_id, creator_id, player1..3 (+ ids), games_*, tournaments_*` ⇒ the table must contain exactly these (plus anything else is ignored by `response_model`).

## 3. `user_games.<user_id>` — one table per user

Created by `create_user_game_table(usid)` at signup (table name is the raw user_id in backticks):

```sql
CREATE TABLE IF NOT EXISTS `{usid}` (
  Game_no INT AUTO_INCREMENT PRIMARY KEY,
  teamA_name VARCHAR(100) NOT NULL,
  teamA_players VARCHAR(250) NOT NULL,      -- comma-joined user_ids; 4th slot "" if absent => trailing comma ("U1,U2,U3,")
  teamB_name VARCHAR(100) NOT NULL,
  teamB_players VARCHAR(250) NOT NULL,
  game_id VARCHAR(50) NOT NULL UNIQUE,      -- "GID" + uuid4().hex[:8]
  status ENUM('yet_to_start','paused','in_progress','finished') DEFAULT 'yet_to_start',
  winner_team VARCHAR(255) DEFAULT NULL,    -- never written
  is_tie BOOLEAN DEFAULT FALSE,             -- never written
  game_data JSON DEFAULT NULL
)
```

**Schema drift:** `POST /creategame` also inserts `teamA_id` and `teamB_id`, and `GET /game/{id}` selects them, but `create_user_game_table` does not create those columns. Either the live tables were `ALTER`ed manually (likely, for existing users) or every **newly signed-up user's** first `creategame` fails with "Unknown column". A rebuild must include `teamA_id VARCHAR, teamB_id VARCHAR` (confirm: O2).

A game belongs to the user that **created** it (the table it lives in); anyone who knows `game_id` + `user_id` can read/modify it (no auth). Live viewers don't hit the DB at all (WS only).

### `game_data` JSON document (the game state)

Written by `creategame` (default state), overwritten wholesale by `/game/save`. Shape (`GameState.dict()`):

```jsonc
{
  "scoreA": 0, "scoreB": 0, "foulA": 0, "foulB": 0,
  "technicals": { "A-0-1": true, "A-0-2": false, "B-2-1": true },   // key = "{team}-{playerIndex}-{1|2}"
  "playerStats": { "<user_id>": {"points":0,"rebounds":0,"assists":0} },   // KEYED BY USER_ID when saved by the client
  "gameClock": { "initialDuration": 600, "remaining": 600, "status": "stopped",
                 "lastUpdated": null, "pauseDuration": 0 },            // seconds; epoch-ms for lastUpdated/pauseDuration
  "lastState": null, "nextState": null,     // always null; vestigial undo/redo
  "lastAction": null                        // human string of the last action
}
```

Key conventions that bite:
- In the **browser**, `playerStats` is keyed `"A-<idx>"`/`"B-<idx>"` (team letter + roster position); on **save** it is converted to `{ <user_id>: {points,rebounds,assists} }`; on **load** `transformForFrontend` converts back (keys matching `^[AB]-\d+$` pass through; keys starting `USR` are mapped through roster position; anything else dropped). The `USR` prefix check means IDs not starting with `USR` are silently lost.
- Legacy: `GET /game/{id}` migrates `playerScores: {key: points}` → `playerStats` on read (not persisted).
- `technicals` keys are always positional (`A-0-1`), never user_ids → they break if roster order changes.
- Roster index `i` = position in the comma-split `teamX_players`, which keeps empty strings, so index stability depends on the empty 4th slot.

## 4. `user_games.<uuid>` — tournament match tables

`start_match` creates `` `<uuid4>` (id INT AUTO_INCREMENT PK, event JSON) `` in `user_games` and stores the uuid in `tournament_fixtures.game_id`. Nothing ever reads or writes it. Dead design; do not reproduce.

## 5. `tournament_management` *(all inferred)*

### `tournaments`
`tournament_id` INT AUTO_INCREMENT PK · `name` · `format` ('league'|'knockout') · `created_by_user_id` (= `users.user_id`, taken from `user-id` header) · `status` (frontend shows `t.status`; nothing writes it ⇒ DB default) · probably `created_at`.

### `tournament_teams`
`tournament_id` FK · `team_id` (= `basketball.teams.team_id`, string). Insert-only; read only inside the search subquery.

### `tournament_fixtures`
| Column | Evidence |
|---|---|
| `fixture_id` INT PK | `PUT /schedule/{fixture_id}`, `start_match/{fixture_id}` |
| `tournament_id` | all queries |
| `round` | INSERT writes `round` (always 1) |
| `match_round` | **frontend reads `match.match_round`** (Fixtures, Schedule, StartMatch) — a different name from the inserted `round`. Either both columns exist, or the UI shows "Round undefined". (O3) |
| `team_a_id`, `team_b_id` | `team_b_id` NULL = bye |
| `result` | `'pending'` at insert, `'in_progress'` after start_match; UI shows it as "Status" |
| `scheduled_time` | DATETIME NULL; `PUT /schedule/{id}`; UI uses `datetime-local` value `.slice(0,16)` |
| `game_id` | set by start_match (uuid) |
| `score_a`, `score_b` | read by Fixtures.js; never written by code |

### `tournament_leaderboard`
Read-only in code: `team_id, games_played, wins, losses, points, tournament_id`. No code populates it ⇒ presumably triggers/views/manual (O4).

### `tournament_stats`
Read-only: `team_id, points_scored, fouls, assists, rebounds, tournament_id`. Same story.

## 6. Where data is read/written (index)

| Table | Writes | Reads |
|---|---|---|
| users | `/signup` (insert), `/update_player_stats` (increments), `/teams/` POST (`teams_played++`) | `/login`, `/players`, `/user/{id}`, `validate_user_ids`, team create/update name lookup, `/teams_homepage/.../full` (joins) |
| teams | `/teams/` POST, PUT, DELETE | `/teams/{id}`, `/teams/user/{id}`, `/teams/search/{q}`, `/api/teams`, `/creategame`, homepage join |
| user_games.<uid> | `/creategame` insert, `/game/save` update; table create at `/signup` | `/getgames`, `/game/{id}`, `/update_player_stats` |
| tournaments / _teams / _fixtures | `/api/tournaments/create`, PUT/DELETE, `/schedule/{id}`, `/start_match/{id}` | the `/api/tournaments/*` GETs |
| leaderboard / stats | – | `/leaderboard`, `/stats` |
