# Directory Map

Counts: 57 tracked files outside `node_modules/` (+ 2256 tracked files *inside* a root `node_modules/` that should never have been committed). Source code is ~9.8k lines, of which ~3.7k is CSS.

```
BASKETBALL_SCORING_APP/
├── backend/
│   ├── main.py                 1437 lines. THE backend. App, config, models, all routes, WS manager.
│   ├── requirements.txt        82-line pip freeze (mostly unused packages).
│   ├── ca.pem                  Aiven MySQL CA certificate (public). Read via relative path at every DB connect.
│   ├── tournament_models.py    DEAD. Pydantic models for an abandoned in-memory tournament design.
│   ├── tournament_schemas.py   DEAD. Same, with orm_mode (pydantic v1 style).
│   ├── tournament_routes.py    DEAD. APIRouter with a mock in-memory DB; never mounted; relative import breaks.
│   └── __pycache__/            untracked build junk (3.12 .pyc).
├── frontend/                   Create React App project (react-scripts 5.0.1)
│   ├── package.json            scripts: start/build/test/eject
│   ├── public/                 index.html (title "React App"), manifest.json (CRA defaults), favicon, logos, robots.txt
│   ├── build/                  gitignored production build output (stale artefact on disk)
│   └── src/
│       ├── index.js            React 19 root + StrictMode + reportWebVitals()
│       ├── App.js              Router + token gate (see FRONTEND.md)
│       ├── App.css / logo.svg  CRA leftovers, unused
│       ├── App.test.js         stale CRA test; fails
│       ├── setupTests.js       jest-dom import
│       ├── reportWebVitals.js  CRA boilerplate
│       ├── index.css           global reset (*{margin:0;padding:0;box-sizing}), full-bleed background.jpg, inert @tailwind lines
│       ├── background.jpg      93 KB body background
│       └── pages/              (all feature code lives here; no components/ or hooks/ dirs)
│           ├── Config.js           1-line: `export default api_url`
│           ├── LoginPage.js (+loginpage.module.css)   login/signup flip card
│           ├── navbar.js (+navbar.module.css)         top bar
│           ├── homepage.js (+homepage.module.css)     dashboard: team carousel + user stats
│           ├── Teams.js (+teams.module.css)           team CRUD/search UI
│           ├── games.js (+games.module.css)           games hub; embeds LiveScoreboard
│           ├── scoregame.js (+scoregame.module.css)   1230-line scorer UI/engine
│           ├── LiveScoreboard.js (+LiveScoreboard.module.css)   WS viewer
│           ├── Tournament.js                      tournament management tabs
│           ├── CreateTournament.js / EditTournaments.js / DeleteTournaments.js / SearchTournaments.js
│           ├── ViewTournament.js                  per-tournament tabs
│           ├── Fixtures.js / Leaderboard.js / Schedule.js / Stats.js / StartMatch.js
│           └── tournament.module.css              shared by all tournament components
├── package.json / package-lock.json   ROOT. Unused deps (react 18, tailwind 4, framer-motion, socket.io-client, react-icons, react-table).
├── tailwind.config.js         inert (see STACK_AND_SETUP §3). Mentions font 'ClashDisplay-Regular' and colors tomato #E50914 / marigold #ffbe0b, none used.
├── node_modules/              2256 tracked files for the unused root deps. Delete from git.
├── .vscode/                   C/C++ Runner config; irrelevant (untracked)
└── .DS_Store                  tracked macOS junk
```

Naming inconsistencies to be aware of (case matters on Linux/Vercel): files are mixed `PascalCase.js` (`Teams.js`, `Config.js`) and `lowercase.js` (`homepage.js`, `games.js`, `scoregame.js`, `navbar.js`); imports match the on-disk case today, so keep them in sync. CSS modules use lowercase names even for PascalCase components (`teams.module.css` for `Teams.js`).

Tracked-but-should-not-be: `node_modules/`, `.DS_Store`, `backend/ca.pem` is OK but environment-specific.
