# HomeBase v2

A local-first personal dashboard: **Overview, Health (Oura + Labs), Finance, AI Radar and Agents**, in a glassy dark UI.
Node.js + Express + SQLite (`better-sqlite3`) on the back end, React + Vite + Tailwind + Recharts on the front end.

> **All bundled data is 100% synthetic demo data.** The persona "Alex Rivera" (alex@example.com, San Francisco, CA), every balance,
> transaction, Oura reading, lab value, Radar item, vendor and URL is fabricated. Radar vendors are fictional and links point to `example.com`.
> Nothing is fetched from, or sent to, any external service at runtime: no API keys, no accounts, no telemetry.

<!-- Screenshots: run the app, then capture /v2, /v2/health, /v2/labs, /v2/finance, /v2/radar, /v2/agents into docs/screenshots/ and link them here. -->

## Release Notes

Each merge to `main` adds a short entry below (newest first).

- **2026-12-28 — `.env.example` & API key setup guide:** Added `.env.example` and step-by-step setup links in `README.md` for optional Oura Cloud tokens/OAuth, local Poppler PDF parsing, and loading `.env`.
- **2026-12-28 (`81da108`) — Overview Total Assets trend line:** Added a dashed platinum **Total Assets** line alongside warm-gold **Net Worth** on the Overview Net Worth Trend chart, with a compact legend and dual-value currency hover tooltip.
- **2026-12-28 (`beb7987`) — Tab title, Oura sync, Finance snapshot date & duplicate review:**
  - Served `<title>Homebase v2</title>` across `/v2` and all `/v2/*` routes.
  - Added the **Sync Oura** button on Health → Daily & Oura and `POST /api/oura/sync` (using optional `OURA_ACCESS_TOKEN` / refresh env vars or `app_settings`).
  - Added the **Latest Snapshot** date to Finance.
  - Added Finance duplicate transaction detection, count banner, *Show only duplicates* filter, `DUP` badges, date/amount editing, delete confirmation, duplicate-review CSV export, and 3 synthetic duplicate pairs in demo seed data.
- **2026-12-28 (`5960e49`) — Initial open-source release:** Standalone local-first HomeBase v2 (Overview, Health & Labs, Finance, AI Radar, Agents) with 100% synthetic demo data (Alex Rivera), setup guide, `AI_DATA_IMPORT.md` SQLite porting guide, and MIT license.

## Features

* **Overview** (`/v2`): time-of-day greeting; **The Vault** (Total Assets, Liquid Cash, Invested Balance, Net Worth, Total Debt, monthly burn); Net Worth Trend; Radar and Agents highlights; Health summary (biometric rings, flagged labs, active protocols).
* **Health** (`/v2/health`, "Daily & Oura", with an optional **Sync Oura** button, see Configuration): 30-day Readiness / Activity / Sleep chart, biometric rings, sleep, steps, HRV charts, day log.
* **Labs & Protocols** (`/v2/labs`): the classic nine panels (Lipid, Hormone, Thyroid, Metabolic, Liver, Kidney, CBC, Electrolytes, Vitamins & Minerals), inline trend chart per marker, a clickable **Flagged Now** list, marker detail drawer, next-lab-due countdown, and **Import Labs** (CSV works in-browser; text-based PDFs are read with local `pdftotext`, see below).
* **Finance** (`/v2/finance`): snapshot history chart (net worth, cash, invested, **debt** line), monthly burn by lane, accounts, transaction search / lane filter / date range, edit drawer, and a working local **CSV import**.
* **Radar** (`/v2/radar`): AI / dev-ecosystem intelligence feed with **Action required**, **Worth testing** and **Watching** groups, "takeaways" bullets, next-scan banner, an "unseen scan" highlight on the nav until you open the tab, reviewed toggles, landscape and history views.
* **Agents** (`/v2/agents`): sample AI-agent usage and cost dashboard (plans, quota bars, 14-day trend, per-routine table).
* `/` redirects to `/v2`; every `/v2/*` route works on direct load / refresh.

## Quickstart

Requires Node.js 18+ (developed on 22).

```bash
npm install
npm start          # builds the frontend on first run, seeds demo data, serves http://127.0.0.1:3460/v2
```

`npm start` runs `vite build` automatically if `dist/` is missing (re-run `npm run build` after editing `src/`).
For development with hot reload: `npm run dev` (API on :3460, Vite on http://127.0.0.1:5173).

On first start, if the database is missing or empty, `./data/` is created and seeded with the synthetic demo data.

## Configuration

| Env var | Default | Meaning |
|---|---|---|
| `PORT` | `3460` | HTTP port. The server always binds to `127.0.0.1`. |
| `HOMEBASE_DB_PATH` | `./data/homebase.db` | SQLite file. Its folder is created automatically (uploads go to `<folder>/uploads`). |
| `HOMEBASE_PERSONA_NAME` | stored value (`Alex Rivera`) | Overrides the name shown in the greeting. |
| `PDFTOTEXT_BIN` | auto-detected | Path to poppler's `pdftotext` for PDF lab import. |
| `OURA_ACCESS_TOKEN` | unset | Optional. Enables **Sync Oura** (Health -> Daily & Oura): pulls the last ~14 days of Oura Cloud API v2 sleep / readiness / activity and upserts by date. Unset = fully offline demo. |
| `OURA_REFRESH_TOKEN`, `OURA_CLIENT_ID`, `OURA_CLIENT_SECRET` | unset | Optional, all three needed to auto-refresh an expired OAuth access token. Refreshed tokens are stored in the local `app_settings` table. |
| `OURA_API_BASE` | `https://api.ouraring.com` | Optional override (e.g. for testing against a mock). |

Oura credentials are read from the environment (or `app_settings` rows `oura_access_token`, `oura_refresh_token`, `oura_client_id`, `oura_client_secret`); they are never logged, returned by the API or committed.
Without them, `POST /api/oura/sync` returns `{ "success": false, "configured": false, "message": "..." }` and the button shows that message.

### Where to set up keys & `.env`

No AI, bank, or Plaid API keys are required — HomeBase v2 runs 100% locally out of the box. Everything below is optional:

1. **Create a local `.env` file (never committed):**
   ```bash
   cp .env.example .env
   ```
   `.env` is already in `.gitignore`. Load it in your shell before starting:
   ```bash
   set -a; source .env; set +a; npm start
   ```
   Or pass values inline: `PORT=4000 HOMEBASE_DB_PATH=/tmp/hb.db npm start`.

2. **Oura Ring (`OURA_ACCESS_TOKEN`, optional):**
   - **Quickest (Personal Access Token):** Generate a token at [Oura Cloud Personal Access Tokens](https://cloud.ouraring.com/personal-access-tokens) and set `OURA_ACCESS_TOKEN` in `.env`.
   - **OAuth with auto-refresh:** Create an app at [Oura Developer Applications](https://cloud.ouraring.com/oauth/applications) (see [Oura API v2 Authentication](https://cloud.ouraring.com/v2/docs#section/Authentication)) and set `OURA_ACCESS_TOKEN`, `OURA_REFRESH_TOKEN`, `OURA_CLIENT_ID`, and `OURA_CLIENT_SECRET`.

3. **Lab PDF parsing (`PDFTOTEXT_BIN`, optional, no key needed):**
   - Install Poppler locally: `brew install poppler` ([Homebrew poppler](https://formulae.brew.sh/formula/poppler)) on macOS, or `sudo apt install poppler-utils` on Debian/Ubuntu. Set `PDFTOTEXT_BIN` only if `pdftotext` is not on your `PATH`.

4. **Finance & Labs data (no API keys needed):**
   - Use the built-in Finance CSV and Lab CSV/PDF importers in the UI, or follow [`AI_DATA_IMPORT.md`](./AI_DATA_IMPORT.md) to have an AI assistant import your exports straight into SQLite.

## Seed, reset, test

```bash
npm run seed                 # seed only if the configured DB is empty
npm run seed -- --force      # wipe demo tables in the configured DB and re-seed
npm run reset                # delete ONLY the configured DB files (db, -wal, -shm) and re-seed
npm test                     # node:test suite on a disposable temp DB (seeding, API, SPA routes, importer, lab parser)
```

`seed`/`reset` only ever touch the path from `HOMEBASE_DB_PATH` (or `./data/homebase.db`). Seed data is deterministic and dates are relative to "today", so the demo always looks current.

## Customizing

* **Persona**: edit `server/seedData.js` (`PERSONA`) and `npm run reset`, or change the row in the DB:
  `sqlite3 data/homebase.db "UPDATE app_settings SET value='Sam Lee' WHERE key='persona_name'; UPDATE app_settings SET value='Sam' WHERE key='persona_first_name';"`, or set `HOMEBASE_PERSONA_NAME`.
* **Demo data**: `server/seedData.js` (labs, protocols, Radar items, Agents) and `server/seed.js` (balances, transactions, Oura generators; `TARGET` holds the headline balances).
* **Styling**: `src/v2/v2.css` (all rules scoped under `.v2-root`; colors, glass, glow), Tailwind utilities in the JSX. Rebuild with `npm run build`.
* **Port / DB path**: env vars above.
* **Radar schedule label**: `src/v2/radarSchedule.js` (8:00 AM Pacific by default).
* **Schema**: `server/db.js`. Tables are created idempotently on every start.

## Importing your own data

Use the UI (Finance -> Import, Labs -> Import Labs), the CLI (`npm run import -- <kind> <file.csv>`, safe upserts with an automatic backup),
or plain SQL. The full, exact reference is in **[AI_DATA_IMPORT.md](./AI_DATA_IMPORT.md)**.

### For AI assistants (Claude Code, Codex, ChatGPT, ...)

Point your assistant at `AI_DATA_IMPORT.md` (also referenced from `CLAUDE.md` and `AGENTS.md`). In short:

1. **Back up**: `mkdir -p data/backups && sqlite3 data/homebase.db ".backup data/backups/homebase.$(date +%Y%m%d-%H%M%S).db"`
2. **Inspect**: `sqlite3 data/homebase.db .schema`
3. **Map and import** with upserts on the unique keys: `oura_*` and `day_logs` -> `date`; `lab_results` -> `(test_name, collection_date)`; `finance_snapshots` -> `(date, time_horizon)`; `accounts` -> `account_name`; `transactions` -> `external_id`. Dates are `YYYY-MM-DD`, money is positive USD, Oura sleep durations are seconds.
4. **Verify** with the queries in the guide, then **remove the demo rows** if desired.

Starter prompt:

> Read `AI_DATA_IMPORT.md` in this repo. Back up `data/homebase.db`, inspect the schema, then import my Oura export and lab reports at `<PATH>` using idempotent upserts and the documented units. Show a preview, run the verification queries, and summarise row counts. Keep my data local and out of git.

More prompts (finance, clean-up, customizing) are in the guide.

## Lab PDF import

CSV import is parsed in the browser. For PDFs, the server runs poppler's `pdftotext -layout` (install with `brew install poppler` or `apt install poppler-utils`)
and a deterministic line parser (`Name   value   unit   range   flag` columns, plus a "Collected: <date>" header). **No AI or network is used.** You always get an editable review table before anything is saved.
Scanned/image PDFs have no text layer: use CSV or paste text. If `pdftotext` is missing you get a clear message and can still use CSV or pasted text.

## Finance CSV import

Finance shows the **Latest Snapshot** date and a **possible duplicates** banner (same date + amount, or same merchant + amount in a month; recurring and income skipped) with a *Show only duplicates* filter, `DUP` badges, an edit/delete drawer (date and amount editable) and a *Download review CSV* export. The demo seed contains a few intentional duplicates.

Finance -> Import accepts a transaction CSV (`date, description, amount, category, account`; separate debit/credit columns are supported). Card payments and transfers are skipped, rows are classified into burn lanes
(structural / recurring / systemic / behavioral) by built-in keyword rules, duplicates (same date + merchant + amount) are not re-inserted, and you review everything before saving. Pasted narrative summaries are not supported (no AI backend is bundled).

## API (local, unauthenticated, loopback only)

`GET /api/health`, `GET /api/profile`, `GET /api/agents`, `GET|POST /api/entities/:Entity[?sort=-date&limit=N&q={json}]`, `GET|PATCH|DELETE /api/entities/:Entity/:id`, `POST /api/entities/:Entity/bulk`
(entities: `Account, FinanceSnapshot, FinancialTransaction, OuraReadiness, OuraSleep, OuraActivity, DayLog, Protocol, LabResult, LabPanel`),
`GET /api/radar`, `POST /api/radar/ingest`, `POST /api/radar/seen`, `PATCH /api/radar/:id`, `POST /api/labs/extract-pdf|extract-text`, `POST /api/finance/parse-csv-snapshot`, `POST /api/oura/sync`.
Requests whose `Host` header is not loopback are rejected (DNS-rebinding guard). Do not expose this server to a network: it has no authentication.

## Project layout

```
server/   Express app (app.js), schema (db.js), seeding (seed.js, seedData.js), radar.js, labs.js, importer.js, CSV parser
src/v2/   React UI (V2App, views, RadarView, AgentsView, drawers, charts, v2.css)
scripts/  start.js, seed.js, reset.js, import-helper.js
test/     node:test suites
```

## License

MIT, see [LICENSE](./LICENSE). Not medical or financial advice; the demo numbers are made up.
