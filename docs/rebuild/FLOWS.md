# Core Flows (traced through the code)

Notation: `file → function` then what happens. FE = frontend (`frontend/src/pages/…`), BE = `backend/main.py`.

## F1. Signup / login / session

1. FE `LoginPage.js → handleSubmit` posts `{username,password,name}` to `/signup` or `/login` via axios (`name` is `''` on login — the backend model requires the key).
2. BE `signup`: bcrypt-hash → `INSERT users` → `create_user_game_table(usid)` (new per-user table). Returns message; FE `alert()`s it and flips back to login view.
3. BE `login`: SELECT hash+user_id → `pwd_context.verify` → `create_access_token(username)` → `{access_token, userid}`.
4. FE: `setToken(access_token)` (App's `saveToken` → `localStorage.token` + state) and `localStorage.userId = userid`. Failure: `alert(error.response?.data?.detail || "An unexpected error…")`.
5. `App.js` routes: `/` redirects to `/homepage` when `token` truthy. Token is **never sent** on later requests, never refreshed, never checked for expiry; "logged in" = `localStorage.token` exists. Logout (`navbar.js → handleLogout`) removes `token` only (leaves `userId`), nulls state, navigates `/`. Note: the navbar `<a href="/">` links cause full page loads anyway.

## F2. Homepage dashboard
`homepage.js` effect: if no `userId` → `navigate('/login')` (route doesn't exist → blank). Parallel `fetch` `GET /user/{id}` and `GET /teams_homepage/user/{id}/full`. States: loading / error / "No teams found" (still renders Navbar) / content. Carousel index with a 300 ms CSS slide-out → swap index → slide-in. "Team Overview" computes win% = round(won/played·100) (0 when played=0). **Team-level games/tournaments counters come from `teams` columns that nothing ever updates (always 0); "Total Points/Rebounds/Assists" are sums of the players' lifetime stats, not the team's.**

## F3. Team management (`Teams.js`)
- **List**: `GET /teams/user/{userId}` (teams *created by* me). 3 per page, in-memory pagination with slide animation by toggling CSS classes via ref.
- **Create**: form → `validateForm` (players 1-3 required and distinct, client-side only; player 4 optional and *not* in duplicate check) → `POST /teams/` with `{...newTeam, user_id}` → BE validates ids exist + duplicates (incl. player 4), increments `teams_played`, inserts → FE appends to list, toast. Invalid-id errors are mapped to field errors with a regex for **36-char UUIDs** (`/[a-f0-9-]{36}/g`) — but ids are 8 chars (`USRxxxxx`), so the field highlighting never matches; only the toast shows.
- **Edit**: "Edit" sets `editingTeam` and reuses the create form; submit sends only changed fields (`PUT /teams/{id}`); BE re-validates the merged roster.
- **Delete**: confirmation implemented with a custom toast (OK/Cancel) → `DELETE /teams/{id}`; 409 message surfaces. Page index adjusts if last card on page removed.
- **Search**: `GET /teams/search/{query}` across all users; results are read-only cards.

## F4. Create a game (`games.js`, panel "Create Game")
1. User searches Team A and Team B separately (`GET /teams/search/{q}`) and clicks a result to select (any user's team may be chosen).
2. Duration text `MM:SS` (default `10:00`, HTML `pattern=\d{1,2}:\d{2}`); `handleSubmit` splits, rejects NaN or seconds>59, `durationInSeconds = m*60+s`.
3. `POST /creategame {user_id, teamA_id, teamB_id, game_duration}` → BE reads both teams, inserts row `yet_to_start` with default state whose clock = duration. FE toasts `Game created! ID: GIDxxxxxxxx` for 3 s then resets panel.
   - Gotcha: after a successful create, `selectedTeamA/B`, search boxes and results are **not** cleared (only `activePanel`, `isCreating`, and an unused `teams` object are reset).

## F5. Start / resume a game (`games.js` → `scoregame.js`)
1. Panel "Start": `GET /getgames?user_id=` → grid of cards, 6/page with slide animation; click card → overlay → "Start Game" → `navigate('/scoregame', {state:{gameId,userId}})`. The list includes finished games too.
2. `scoregame.js` mount effect (`loadGameData`): if no `gameId && userId` in router state → `navigate('/games')`. Else `GET /game/{id}?user_id=`; set team names; collect all player ids (including `""` slots) → `POST /players` to resolve names (`filter(id=>id)`); build rosters `[{id, name}]` (fallback name `Player {n}`; **empty-slot entries keep `id:""`** so row indices line up).
3. State hydration by `data.status`:
   - `paused`: restore saved state, **force clock status `stopped`**, convert `playerStats` keys back to `A-i`/`B-i`.
   - `yet_to_start`: reset to zeros, clock `remaining = initialDuration` (fallback 480 when missing — note default elsewhere is 600).
   - `finished` (or anything else): **neither branch runs**, so the scorer shows the zeroed `DEFAULT_GAME_STATE` (600 s clock) — a finished game can be "restarted" from scratch and ended again (double-counting player stats, F8).
4. A second effect opens `WebSocket(ws://…/ws/{gameId})`; a third effect sends the whole state to the socket on every dependency change (see F7).

## F6. Scoring a game (`scoregame.js`) — all state is client-side
State: one `gameState` object `{scoreA, scoreB, foulA, foulB, technicals, playerStats, gameClock}` plus separate rosters and undo/redo helpers.

- **Clock** (`useEffect` on `gameClock.status`/`lastUpdated`): when `running`, if `lastUpdated` is null it stamps `Date.now()` and returns; otherwise a 1 s `setInterval` computes `elapsed = floor((now-lastUpdated)/1000)`, `remaining = max(remaining-elapsed,0)`, `lastUpdated = now`, auto-`stopped` at 0. Because `lastUpdated` is reset to `now` every tick and `elapsed` is floored, sub-second remainders are dropped each tick (clock runs slightly slow; background-tab throttling loses more). A `visibilitychange` handler re-stamps `lastUpdated` on return (hidden time is lost).
- **Start/Pause/Resume** (`handleStartPause`): `stopped`→ `running` **and `remaining = initialDuration`** (so "Start" after loading a paused game, or after clock hit 0, restarts the full period); `running`→`paused` (`pauseDuration = now`, unused); `paused`→`running`. Start button is disabled when `remaining===0 && status!=='running'`. `Reset` button (`handleReset`) only resets the clock to `initialDuration`/stopped.
- **Player stats** (`handlePlayerStat(team, idx, 'points'|'rebounds'|'assists', value)`): ignored if the player is ejected or has no id (empty slot). Points also add to the team score. Buttons `+1`, `+2`, `REB`, `AST` per row, **all disabled unless clock is `running`**. Keys `A-{idx}`/`B-{idx}`; each stat object also stores `playerId`.
- **Team fouls**: big `FOUL` button per team → `updateScoreA(4)` / `updateScoreB(4)` (any value other than 1/2 means "foul"). Disabled unless running. Foul tracker renders 10 boxes; messages: 7–9 fouls "2 free throws to the opponent"; ≥10 "2 free throws and ball possession to the opponent".
- **Technicals** (`toggleCheckbox`): T1/T2 checkboxes per player (only while running). T2 is disabled until T1 is checked; ticking T2 auto-ticks T1; two technicals = **ejected** (row styled, all stat buttons blocked, T1 can't be un-ticked while ejected). Technicals don't add to team fouls.
- **Undo/Redo** (`handleAction`, `handleUndo/Redo`): `handleAction` snapshots `gameState` into `lastState` and clears `nextState`, but `canUndo`/`canRedo` are only ever set during load ⇒ **both buttons are permanently disabled** in practice. If enabled, undo is single-level and restores *everything* including clock. The state-shaped `undoStack/redoStack` in `DEFAULT_GAME_STATE` is vestigial.
- **Last action** label under the board is `lastAction`. Note some action strings render `[object Object]` (e.g. `handlePlayerScore` interpolates a player object) but that function is unused; the live path (`handlePlayerStat`) uses `.name`.
- **Auto end at 21** (`useEffect` on scores): while `running`, if either team ≥ 21 → clock `stopped`, success toast "Game Over — {team} has won!", then `saveGameWithStatus('finished')`. 21 is a hard-coded target; the clock expiring does **not** end/save the game automatically.
- **Local persistence**: every `gameState` change writes `localStorage.basketballGameState` (never read).
- **Team B roster bug**: the Team B table maps over `teamAPlayers`, not `teamBPlayers` — so Team B's panel shows Team A's names and, with a 3-player Team B vs 4-player Team A, wrong empty-slot handling. Stat keys are `B-{i}` so counts are stored under B's indices but labelled with A's players. (Live viewer uses the correct rosters.)

## F7. Live broadcast (scorer → viewers)
- Scorer: effect deps `[gameId, teamAName, teamBName, teamAPlayers, teamBPlayers, gameState]`; if socket `OPEN`, sends `{type:'live_update', payload:{...}}` (full state, including the 1 Hz clock ticks while running). The scorer also receives its own broadcasts (`onmessage` just logs).
- BE `/ws/{game_id}` re-broadcasts to everyone in the room.
- Viewer: `games.js` panel "Live Game stats": user types a `game_id` → "View scorecard" → `<LiveScoreboard gameId>`; it opens `WebSocket(`${api_url}/ws/${gameId}`)`; the **first** message just sets state; later messages are diffed against `prevGameState` to append feed lines (clock status change; team foul increase; per-player point/rebound/assist increments with a floating "+N" animation; T1/T2 technical events). Feed keeps the last 20 entries (`slice(-19)` + new). Timer shows `m:ss`; header always says "LIVE".
- Gaps: no catch-up for late joiners; no reconnect; viewers don't verify the game exists; "Show my games" panel is a stub.

## F8. Save / end game & stats aggregation
- **Save Game** button (disabled while running) → `saveGameWithStatus('paused')`: builds `playerStatsForBackend` keyed by user_id from `A-i`/`B-i` (only players with an id); `POST /game/save?game_id&user_id&status=paused` with state (clock forced `stopped`, `lastAction`). Toast on success.
- **End Game** (always enabled) and auto-21 → `saveGameWithStatus('finished')`: same save, then **`POST /update_player_stats`** with per-player stats, rosters, `is_teamA_winner = scoreA>scoreB`, `is_teamB_winner = scoreB>scoreA`. BE re-reads saved scores; increments users' lifetime stats and W/L. Toasts "Game finished and stats updated!".
- Consequences: (1) auto-21 followed by a manual End Game applies stats **twice**; (2) End Game clicked twice, or restarting a finished game (F5.3), double counts; (3) ties record `games_played` only; (4) team-level counters (`teams.games_*`) are never updated; (5) `games.winner_team/is_tie` never written, so `/game/{id}/result` has nothing to read even if it queried the right table; (6) there's no navigation after finishing (user stays on scorer).
- `GameResult` modal component and `updatePlayerStats()` helper in `scoregame.js` are defined but never rendered/called (dead code).

## F9. Tournaments
1. **Create** (`CreateTournament.js`): `GET /api/teams` (all teams) → checkboxes; effect regenerates fixtures whenever `format` or `selectedTeams` changes: league = all pairs `i<j` (single round-robin, no scheduling rounds); knockout = **randomly shuffled** (`sort(()=>0.5-Math.random())`, re-shuffles on every selection change) pairs; odd team gets `teamB:null` ("Bye"). Needs name + ≥2 teams. `POST /api/tournaments/create` with header `user-id`. All fixtures get `round=1`; no later knockout rounds are generated.
2. **List/Edit/Delete** (`Tournament.js` tabs): `GET /api/tournaments/my` → Edit form (name, format) → `PUT` (**fails 422**, see API §5), "View" link to `/ViewTournament/:id`; Delete → `DELETE` then refetch. Search tab → `GET /api/tournaments/search?q=` (query string not URL-encoded).
3. **View** (`/ViewTournament/:id`, route not auth-gated): loads tournament, tabs Fixtures / Leaderboard / Schedule / Stats / Start Match, each fetching its endpoint. Fixtures/Leaderboard/Stats display raw `team_id`s (no names).
4. **Schedule**: per-fixture `datetime-local` + Save → `PUT /schedule/{fixture_id}`.
5. **Start Match**: lists `upcoming` (result pending, includes byes) → `POST /start_match/{fixture_id}` → `navigate('/scoregame?tournamentId=…&gameId=…')`. But `Scoregame` reads `location.state`, not the query string → `navigate('/games')` immediately. **The tournament flow cannot score a match, and no code updates fixtures/leaderboard/stats after a game.**
