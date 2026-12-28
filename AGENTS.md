# AGENTS.md

AI coding assistants: to help a user import their own health or finance data into HomeBase v2, follow **[AI_DATA_IMPORT.md](./AI_DATA_IMPORT.md)**
(schema, units, upserts, backup-before-import, verification, prompts). General project notes are in [README.md](./README.md).

Rules of thumb: back up `data/homebase.db` first, use idempotent upserts, keep personal data out of git, run `npm test` after code changes.
