# CLAUDE.md

Helping a user load their own data into HomeBase v2? Read **[AI_DATA_IMPORT.md](./AI_DATA_IMPORT.md)** first: it has the exact SQLite schema,
units, date formats, idempotent upserts, backup steps, verification queries and starter prompts.

Quick facts: Node + Express + SQLite (`better-sqlite3`) + React/Vite. DB at `data/homebase.db` (`HOMEBASE_DB_PATH` overrides). Tests: `npm test`.
All bundled data is synthetic; never commit real personal data (`data/` and `*.db` are git-ignored).
