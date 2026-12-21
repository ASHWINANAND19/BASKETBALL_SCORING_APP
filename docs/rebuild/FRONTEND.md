# Frontend

CRA 5 / React 19 SPA in `frontend/src`. No state library, no data-fetching library, no TypeScript, no custom hooks, no shared components besides `Navbar`.

## 1. Routing (`App.js`)

`BrowserRouter` + `Routes`. Auth gate = `token` truthy (`useState(localStorage.getItem("token"))`).

| Path | Component | Gate | Notes |
|---|---|---|---|
| `/` | `LoginPage` (`Login`) or `<Navigate to="/homepage">` | – | |
| `/homepage` | `Homepage` | token | |
| `/games` | `Games` | token | |
| `/scoregame` | `Scoregame` | token | needs `location.state = {gameId, userId}`; else redirects `/games` |
| `/Tournament` | `Tournament` | token | capital T |
| `/Teams` | `Teams` | token | capital T |
| `/ViewTournament/:id` | `ViewTournament` | **none** | |
| *(no catch-all 404)* | | | `navigate('/login')` in homepage/Teams targets a non-existent route |

`ToastContainer` (react-toastify) mounted once in `App`; `scoregame.js` uses `toast.*`; other pages use ad-hoc toasts/alerts (below). `setToken` is passed to every page only so `Navbar` can null it on logout (`Homepage` gets raw `setToken`, `Login` gets `saveToken`).

## 2. State management
Local `useState`/`useEffect` per page. Cross-page state: `localStorage` (`token`, `userId`) and React Router `state` (`gameId`,`userId` for scorer). No context, no reducer (the scorer's big `gameState` object would be the first candidate). Every page re-reads `localStorage.userId` itself.

## 3. Pages / components

| Component (file) | UI | State | API calls |
|---|---|---|---|
| `Login` (`LoginPage.js`) | two forms in a CSS flip wrapper (`wrapperActive`), shared `username`/`password` state | `signup`, `username`, `name`, `password` | axios `POST /signup|/login` |
| `Navbar` (`navbar.js`) | header "GameScorer.com" + links Home/Teams/Games/Tournaments/Logout (plain anchors) | – | – |
| `Homepage` | team carousel card (overview boxes, roster table, dots) + "My Stats" panel | `userData, teams, currentTeamIndex, loading, error, animationDirection, activePanel` | fetch ×2 in parallel |
| `Teams` | tabs My Teams / Create (also Edit) / Search; paginated cards; confirm toast | `teams, activeTab, newTeam, editingTeam, validationErrors, searchQuery/Results, pages, toast` | fetch `/teams/*` |
| `Games` | initial 4-panel launcher → expanded panels create / start / view / show | `activePanel, gameId, teamA/B search+selection, gameDuration, gamesList, selectedGame, paging+slide, toast, isCreating` | fetch `/teams/search`, `/creategame`, `/getgames`; embeds `LiveScoreboard` |
| `Scoregame` | 3-column layout: Team A table / center boards (score, clock, fouls) / Team B table; bottom panels (Save, End, Reset; Undo, last action, Redo) | `gameState`, rosters, `lastState/nextState`, loading, etc. | fetch `/game/{id}`, `/players`, `/game/save`, `/update_player_stats`; WS |
| `LiveScoreboard` | header (team names, scores, fouls, clock, "LIVE"), two player tables, centre "GAME FEED" | `gameData, scoreAnimations, actionFeed` + refs | WS only |
| `Tournament` | tabs Create / Edit / Delete / Search | `activeTab` | – |
| `CreateTournament`, `EditTournaments`, `DeleteTournaments`, `SearchTournaments` | forms/lists in `tournament.module.css` | local | axios `/api/*` with `user-id` header |
| `ViewTournament` | title `NAME (FORMAT)` + tabs | `tournament, activeTab` | axios `GET /api/tournaments/{id}` |
| `Fixtures`, `Leaderboard`, `Stats`, `Schedule`, `StartMatch` | tab panels; take `tournamentId` prop; show "No … yet" when empty | local | axios; inline styles (`color:'#00ffe5'`) |

Unused/dead in FE: `GameResult`, `updatePlayerStats`, `handlePlayerScore`, `resetAll`, `input` state, `canUndo/canRedo` (never true), `teams` state in `games.js`, `Config` duplicates, `react-table`.

## 4. Styling
- **CSS Modules**, one per big page (`homepage`, `games`, `scoregame`, `teams`, `loginpage`, `navbar`, `LiveScoreboard`, shared `tournament.module.css`) — ~3.7k lines total, heavy on keyframe animations (fade-in, slide in/out, glow, expand panel). Tournament sub-components also use inline `style={{}}`.
- Look: dark neon "arena" theme over full-bleed `src/background.jpg`; primary accent **#00ffe5** (aqua, ~124 uses), also `#ff5555`/`#ff3333` (danger/foul), `#00ccbb`, `#19c4b3`, `#0ff`, `#b3f0ff`, white text; translucent/glassy panels, hexagon-shaped score/time boards in the scorer, glowing text-shadows (`rgba(0,255,0,.7)`). Fonts: Orbitron (scoreboards; **not actually loaded**), Poppins (navbar; broken @import), system stack for body.
- Responsive: almost none (`@media` in LiveScoreboard ×3, games ×1, homepage ×1). Scorer is designed for a wide landscape screen.
- Global `index.css`: universal reset + body background. Tailwind directives there do nothing.

## 5. API call conventions
`fetch` with manual `res.ok` checks (homepage, games, Teams, scoregame) and `axios` (login, tournaments). Base URL from `Config.js`. No interceptors, no auth header, no retry, no shared client, errors surfaced via `alert`, custom toast div, or `react-toastify`. Query-string values are interpolated without `encodeURIComponent`.

## 6. Rebuild guidance for the UI
Keep the UX (4-panel games hub, tabbed teams/tournaments, carousel, hex scorer, live feed) but extract: `api/client`, `AuthContext`, `useGameClock`, a pure `gameReducer` (+tests) for the scorer, `RosterTable` (shared by A/B — the copy-paste is what caused the Team B bug), `Pagination`, `Toast`. See REBUILD_PLAN.md.
