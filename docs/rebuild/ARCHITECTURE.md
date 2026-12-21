# Architecture

## 1. Shape of the system

A two-tier web app plus a WebSocket relay:

- **SPA** (`frontend/`, Create React App, React 19) — talks to the backend with `fetch`/`axios` over REST and with the browser `WebSocket` API.
- **API server** (`backend/main.py`, a single 1437-line FastAPI module) — REST + one WebSocket route. Opens a **new PyMySQL connection per call** (no pool), no ORM, raw SQL.
- **MySQL** — three logical databases on one server (see DATA_MODEL.md).
- **No other services**: no cache, queue, object store, email, third-party APIs, background workers, or migrations tool.

```mermaid
flowchart LR
  subgraph Browser
    SPA["React SPA<br/>(CRA, react-router)"]
    LS[("localStorage<br/>token, userId,<br/>basketballGameState")]
    SPA <--> LS
  end

  subgraph API["FastAPI process (backend/main.py)"]
    REST["REST routes<br/>/signup /login /teams* /game* /api/tournaments*"]
    WS["WebSocket /ws/{game_id}<br/>ConnectionManager (in-memory)"]
  end

  subgraph MySQL
    B[("basketball<br/>users, teams")]
    UG[("user_games<br/>one table PER user<br/>+ one table per tournament match")]
    TM[("tournament_management<br/>tournaments, fixtures, teams,<br/>leaderboard, stats")]
  end

  SPA -- "HTTP JSON (fetch/axios)" --> REST
  SPA -- "scorer: sends full state on every change" --> WS
  WS -- "broadcast same JSON to all sockets of game_id" --> SPA2["Viewer SPA<br/>LiveScoreboard"]
  REST --> B
  REST --> UG
  REST --> TM
```

## 2. Components and responsibilities

| Component | File(s) | Responsibility | Talks to |
|---|---|---|---|
| App shell / router | `frontend/src/App.js` | holds `token` state (mirrors `localStorage.token`), gates routes on token presence, mounts `ToastContainer` | pages |
| Auth page | `LoginPage.js` | login/signup flip card; stores `token` (via `setToken`) and `userId` | `POST /login`, `POST /signup` |
| Homepage | `homepage.js` | user's lifetime stats + carousel of own teams with per-player stats | `GET /user/{id}`, `GET /teams_homepage/user/{id}/full` |
| Teams | `Teams.js` | CRUD + search of teams (tabs: My Teams / Create / Search), pagination 3/page | `/teams*` |
| Games hub | `games.js` | 4 panels: create game (pick teams + MM:SS duration), start game (paginated list), live view (enter game id), "show games" (empty stub) | `/teams/search`, `/creategame`, `/getgames`, embeds `LiveScoreboard` |
| Scorer | `scoregame.js` | the authoritative game engine in the browser: clock, score, fouls, technicals, per-player stats, undo/redo (broken), autosave, end-of-game | `/game/{id}`, `/players`, `/game/save`, `/update_player_stats`, WS |
| Live viewer | `LiveScoreboard.js` | read-only scoreboard fed by WS, derives an action feed by diffing consecutive states | WS only |
| Tournaments | `Tournament.js` (tabs) + `Create/Edit/Delete/SearchTournaments.js`; `ViewTournament.js` (tabs) + `Fixtures/Leaderboard/Schedule/Stats/StartMatch.js` | create/list/edit/delete tournaments, fixtures, schedule, start match | `/api/tournaments*`, `/api/teams` |
| Navbar | `navbar.js` | static `<a href>` links (full page reloads) + logout | – |
| API server | `backend/main.py` | everything server-side (auth, users, teams, games, tournaments, WS) | MySQL |
| WS relay | `ConnectionManager` in `main.py` | `dict[game_id] → list[WebSocket]`; any valid message from one client is re-broadcast to **all** clients of that game, including the sender | – |

## 3. Communication patterns

1. **REST (JSON)**: CRUD and game persistence. No pagination server-side (clients paginate in memory). Errors are `{"detail": ...}`; clients show them in `alert`/toasts.
2. **WebSocket relay**: *not* a server-authoritative game channel. The server never reads or stores message content other than checking `type` and `payload` keys exist. The scorer client (`scoregame.js`) pushes `{type:"live_update", payload:{gameId, teamAName, teamBName, teamAPlayers, teamBPlayers, gameState}}` on **every** React state change (including the 1 Hz clock tick). Viewers (`LiveScoreboard.js`) are passive. There is no snapshot on connect: a viewer sees nothing until the scorer next changes state.
3. **Auth**: JWT is issued at login but **never verified by any endpoint** (`verify_token` is dead). Identity is whatever `user_id` the client sends (query, path, body, or the custom `user-id` header on tournament endpoints). See ISSUES.md S2.
4. **Client persistence**: `localStorage` keys `token`, `userId`, and `basketballGameState` (a write-only copy of scorer state, never read back).
5. **Routing between pages**: `navigate('/scoregame', {state:{gameId,userId}})` — router state, not URL; refresh or deep link loses it and bounces to `/games`.

## 4. Process model & concurrency

- Single uvicorn worker assumed (in-memory WS registry). `async def` handlers call blocking PyMySQL → they block the event loop (works at toy scale).
- Each handler opens/closes its own connection; multi-step operations that should be atomic (e.g. `update_player_stats`, `create_team`) span multiple connections/commits and are not safely atomic.
- State machines:
  - **Game row** `status`: `yet_to_start` → (`/game/save`) `paused` | `finished`. `in_progress` exists in the ENUM but nothing sets it.
  - **Scorer clock** (client): `stopped` ↔ `running` ↔ `paused` (see BUSINESS_LOGIC.md).
  - **Fixture** `result`: `pending` → `in_progress` (via start_match); nothing ever sets a final value.
