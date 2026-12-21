# Stack & Setup

Everything here is derived from the code at the working-tree state of `main` (local `main` = `db9890c` + uncommitted edits; `origin/main` = `b5d3c3e`, which local does not contain — see ISSUES.md §Git).

## 1. Languages & runtimes

| Layer | Language / runtime | Evidence |
|---|---|---|
| Backend | Python **3.12** (`backend/__pycache__/main.cpython-312.pyc`) | The machine's default `python3` is 3.14.7 — the pinned `numpy==2.1.0` / `pandas==2.2.2` etc. will not install on 3.14; use 3.12. |
| Frontend | JavaScript (ES2022, JSX), no TypeScript | CRA (react-scripts 5.0.1) |
| DB | MySQL (local 8.x assumed; production used Aiven MySQL with TLS) | `pymysql`, JSON column type, `ENUM` |
| Node | v20.19.6 on dev machine | not pinned anywhere (no `.nvmrc`, no `engines`) |

## 2. Backend dependencies (what is actually imported)

`backend/requirements.txt` has 82 pinned lines (a `pip freeze` of a polluted global env). Only these are used by code:

| Package | Pin | Used for |
|---|---|---|
| fastapi | 0.115.11 | web framework (`main.py`) |
| starlette | 0.46.0 | via FastAPI; CORS, WebSocket |
| uvicorn | 0.34.0 | ASGI server (not invoked in code; run from CLI) |
| pydantic | 2.10.6 | request/response models (uses deprecated v1 APIs `.dict()`, `regex=`, `orm_mode`) |
| PyMySQL | 1.1.1 | DB driver (all queries) |
| PyJWT | 2.10.1 | `jwt.encode/decode` HS256 (listed twice in the file) |
| passlib | 1.7.4 + bcrypt 4.3.0 | password hashing (`CryptContext(schemes=["bcrypt"])`). passlib 1.7.4 + bcrypt ≥4.1 prints a harmless `AttributeError: module 'bcrypt' has no attribute '__about__'` trace at first hash. |
| python-multipart | 0.0.20 | imported transitively by `OAuth2PasswordRequestForm` import; the form is never used |
| mysql-connector-python | 9.2.0 | only `from mysql.connector import Error` (line 677) — and that name is **overwritten** by `from pymysql import Error` at line 1423. Effectively unused. |

Dead weight in requirements (nothing imports them): Flask, Werkzeug, Jinja2, itsdangerous, blinker, pygame, pymunk, matplotlib, seaborn, pandas, numpy, pillow, instaloader, pywhatkit, wikipedia, pyperclip, PyRect, PyScreeze, pytweening, beautifulsoup4, lxml, schedule, rich/typer/shellingham, etc. (The working tree already removed `pyobjc-*`, `PyAutoGUI`, `MouseInfo`, `PyGetWindow`, `PyMsgBox` and swapped the bogus `jwt==1.3.1` for `PyJWT`; these edits are uncommitted.)

`backend/tournament_models.py`, `tournament_routes.py`, `tournament_schemas.py` are **dead** (never imported by `main.py`; `tournament_routes.py` uses a package-relative import `.tournament_models` that cannot work when run as `main:app`).

## 3. Frontend dependencies (`frontend/package.json`)

| Package | Version | Used |
|---|---|---|
| react / react-dom | ^19.0.0 | yes (`ReactDOM.createRoot`, StrictMode) |
| react-router-dom | ^7.3.0 | yes (`BrowserRouter`, `Routes`, `useNavigate`, `useLocation`, `useParams`, `Link`) |
| react-scripts | 5.0.1 | CRA build/test tooling (webpack 5, Jest, ESLint `react-app`) — unmaintained |
| axios | ^1.8.2 | LoginPage + all tournament components |
| react-toastify | ^11.0.5 | `scoregame.js` toasts + `<ToastContainer/>` in `App.js` |
| @tanstack/react-table | ^8.21.3 | **unused** |
| @testing-library/* | dom ^10.4, jest-dom ^6.6.3, react ^16.2, user-event ^13.5 | only the stale CRA default test |
| web-vitals | ^2.1.4 | `reportWebVitals.js` (called with no callback → no-op) |

`fetch` is used in homepage/games/Teams/scoregame/LiveScoreboard; `axios` in LoginPage + tournament components. Both coexist.

Repo-root `package.json` (name `basketball_scoring_app`) lists react 18, framer-motion, react-icons, socket.io-client, @tanstack/react-table, tailwindcss 4.1.4, postcss, autoprefixer — **none are used** by the frontend (the frontend has its own package.json with different versions). The root `node_modules/` (2256 files) is committed to git. `tailwind.config.js` at root + `@tailwind base/components/utilities` in `frontend/src/index.css` are inert: CRA 5 only wires Tailwind when `tailwind.config.js` is inside `frontend/`, and Tailwind 4 doesn't use those directives anyway. No Tailwind utility classes appear anywhere.

## 4. Configuration & environment

There are **no env vars and no `.env` files**. All config is hard-coded:

| Setting | Where | Value / note |
|---|---|---|
| API base URL | `frontend/src/pages/Config.js` (`api_url`) | working tree: `http://192.168.1.6:10000` (LAN dev); committed HEAD: `https://basketball-scoring-app.onrender.com` (Render prod). Imported by every page. |
| DB connection | `get_db_connection()` in `backend/main.py` | working tree: `127.0.0.1:3306`, user `root`, password hard-coded in source; HEAD: Aiven cloud host/port/user/password hard-coded + TLS using `ca.pem`. A leftover triple-quoted string (lines 45-53) still contains the Aiven host, port, user **and password**. **Redacted here on purpose — see ISSUES.md S1.** |
| DB names | `get_db_connection(database=...)` | `basketball` (default), `user_games`, `tournament_management` |
| JWT secret | `SECRET_KEY = "your_secret_key"` | placeholder, HS256, 1 h expiry |
| CORS | `CORSMiddleware` | `allow_origins=["*"]` (working tree), `allow_credentials=True`; prod origin `https://basketball-scoring-app.vercel.app` is commented out |
| TLS CA | `backend/ca.pem` | Aiven CA cert (public, not secret). `get_db_connection` builds an `ssl` context from the **relative** path `"ca.pem"` on every call — so the process must be started with `backend/` as CWD, else `FileNotFoundError` — even though the context is no longer passed to `pymysql.connect`. |
| Fonts | `navbar.module.css` | Google Fonts `@import` for Poppins with a typo'd URL (`css2? family=`). Orbitron is referenced in scoreboard CSS but never loaded (falls back to sans-serif). |

## 5. How to run (reconstructed — no README for it exists)

Prereqs: Python 3.12, Node 20, MySQL running locally with three databases and tables per DATA_MODEL.md (**no DDL ships with the repo**, you must create it).

Backend:
```bash
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install fastapi==0.115.11 "uvicorn[standard]==0.34.0" PyMySQL==1.1.1 PyJWT==2.10.1 passlib==1.7.4 bcrypt==4.3.0 python-multipart==0.0.20 mysql-connector-python==9.2.0
uvicorn main:app --host 0.0.0.0 --port 10000 --reload   # port inferred from Config.js; must be run from backend/ (ca.pem)
```
Open `http://localhost:10000/docs` (Swagger); `/` returns a JSON welcome message.

Frontend:
```bash
cd frontend
npm install
# edit src/pages/Config.js so api_url points at the backend
npm start        # CRA dev server :3000
npm run build    # outputs frontend/build (git-ignored)
```
Tests: `npm test` runs only `App.test.js` ("renders learn react link") which **fails** (that text doesn't exist). No backend tests exist.

## 6. Deploy (inferred, nothing in repo)

- Frontend: Vercel (`basketball-scoring-app.vercel.app`, from the commented CORS line) — static CRA build; needs SPA rewrite to `index.html` for client-side routes (no `vercel.json` in repo).
- Backend: Render web service (`basketball-scoring-app.onrender.com`; port 10000 is Render's default). No `render.yaml`, `Dockerfile`, `Procfile` or `runtime.txt` in repo; start command unknown (probably `uvicorn main:app --host 0.0.0.0 --port 10000` with root dir `backend`).
- DB: Aiven MySQL (TLS) — replaced by local MySQL in the uncommitted working tree.
- WebSockets: in-process `ConnectionManager` dict → only works with a single backend process/instance.
- `.vscode/` (C/C++ Runner settings, lldb launch config) is unrelated editor noise; untracked.
