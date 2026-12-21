# Conventions (as found — descriptive, not prescriptive)

## Backend (`main.py`)
- **Single module**, sections separated by `# ====== … ======` comments; models declared next to the routes that use them; imports scattered mid-file (`from mysql.connector import Error` at L677, `from fastapi import FastAPI…` again at L1133, `from pymysql import Error` at L1423 — **import order is load-bearing**).
- **Raw SQL** with `%s` parameters for values (good) but f-strings for identifiers (table names = user ids; bad). `DictCursor` everywhere, so rows are dicts.
- **Connection lifecycle**: `conn = get_db_connection(db)` → `cursor` → `try/except/finally: cursor.close(); conn.close()`. Two styles: `with db.cursor() as cursor` (older endpoints) and manual cursor (newer). No pooling, no dependency injection, no transactions spanning endpoints.
- **Naming**: snake_case functions, camelCase JSON keys for game state (`teamA_name`, `scoreA`, `gameClock`) mixed with snake_case elsewhere; model `TeamResponsealt` (typo "alt" = alternative); mixed `async def` (new code) and `def` (signup/login/creategame/getgames).
- **Errors**: catch DB `Error` → `HTTPException(400, f"Failed to …: {e}")`; some endpoints catch bare `Exception` → 500 (which swallows intended 404s). Validation = Pydantic + manual checks. No logging framework — only `print` in `ConnectionManager`.
- **Auth pattern intended**: OAuth2 password bearer + JWT dependency (`verify_token`) — defined but never applied.
- **Pydantic v2 with v1 idioms** (`.dict()`, `Query(regex=)`, `orm_mode`) — all emit deprecation warnings.
- **Comments**: sporadic; one block of commented-out production credentials (must go).

## Frontend
- Function components + hooks only, default exports, one component per file (+ small inline component `GameResult` inside `scoregame.js`).
- Files in `src/pages/` regardless of kind; CSS Modules imported as `styles`; class names camelCase (`teamCarouselCard`, `panelExpanded`).
- Naming: handlers `handleX`, booleans `isX`, API base `api_url` (snake_case — inconsistent with JS norm); tournament files are PascalCase (`CreateTournament.js`) vs older lowercase (`homepage.js`).
- Data fetching inline in `useEffect`/handlers; `async/await` with try/catch; user feedback via `alert`, custom toast state, or `react-toastify`.
- Heavy inline JSX duplication (Team A/B panels, Create-game Team A/B search blocks, 3 near-identical team card renderings).
- Emojis in UI strings and logs (🔥 🚫 ✌️ 🏀 ✅ ❌ 📦).
- Comments are conversational/AI-assist style ("Remove these state declarations", "✅ added").

## Testing
None meaningful. `App.test.js` is the CRA default and fails. No backend tests, no CI (`.github/` absent), no lint/format config besides CRA's `eslintConfig`, no pre-commit hooks.

## Git
Local `main` is one commit ("Clean reset: removed secret and pycache", `db9890c`, a root commit) and is **8 commits behind** `origin/main` (`b5d3c3e`, last dated 2025-12-04; `db9890c` is the merge-base). The uncommitted working tree contains edits that overlap what origin/main later committed. Commit messages are GitHub-UI defaults ("Update main.py").
