# Rebuild documentation — index

Produced by reading every source file in the repo (backend ~1.6k lines, frontend ~2.9k lines JS + ~3.7k lines CSS, config). Facts come from code; anything inferred is labelled *(inferred)*; open questions are in the final section below.

| Doc | Contents |
|---|---|
| [STACK_AND_SETUP.md](STACK_AND_SETUP.md) | languages, real vs dead dependencies, config/env, how to run/test/deploy |
| [ARCHITECTURE.md](ARCHITECTURE.md) | components, communication, Mermaid diagram, state machines |
| [DIRECTORY_MAP.md](DIRECTORY_MAP.md) | every folder/file and what it does (or that it's dead) |
| [DATA_MODEL.md](DATA_MODEL.md) | MySQL databases/tables (inferred DDL), game JSON, who reads/writes what |
| [API.md](API.md) | every REST route + WebSocket protocol, inputs/outputs/behaviour/quirks |
| [FLOWS.md](FLOWS.md) | end-to-end traces: auth, teams, create/start/score/save/finish game, live feed, tournaments |
| [BUSINESS_LOGIC.md](BUSINESS_LOGIC.md) | rules, constants, key-scheme translations, "don't do it the obvious way" list |
| [FRONTEND.md](FRONTEND.md) | routes, components, state, styling, API usage |
| [CONVENTIONS.md](CONVENTIONS.md) | naming/style/error/testing patterns observed |
| [ISSUES.md](ISSUES.md) | security (S*), bugs (B*), tech debt, what to change |
| [REBUILD_PLAN.md](REBUILD_PLAN.md) | target schema + ordered milestones M0–M9 mapped to original files |

## Open questions (need the owner / the live DB)
- **O1** Real DDL for `users`, `teams`, and the five `tournament_management` tables (types, defaults, FKs, cascades, triggers/views). Export with `mysqldump --no-data`.
- **O2** Were existing per-user game tables `ALTER`ed to add `teamA_id`/`teamB_id`? (Code for new users won't have them.)
- **O3** Does `tournament_fixtures` have both `round` and `match_round`?
- **O4** What populates `tournament_leaderboard`/`tournament_stats` (triggers? views? manual)? Is it expected that the app never updates them?
- **O5** Exact production start command/Render settings, and whether Vercel needs SPA rewrites.
- **O6** Are the Aiven credentials already rotated? Is the GitHub repo public?
- **O7** Intended ruleset (3x3-style, first to 21, no 3-pointers) — confirm; is a 3-point button desired?
- **O8** Should tournaments be rebuilt, or dropped (they're ~half-implemented)?
- **O9** Data migration: must existing users/games/stats be preserved?
