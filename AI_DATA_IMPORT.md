# AI_DATA_IMPORT.md: porting your own data into HomeBase v2

This guide is written for **AI assistants** (Claude Code, Codex, ChatGPT, etc.) helping a user replace the bundled
**synthetic demo data** with their own health and finance data. It is also a plain reference for humans.

Everything lives in one local SQLite file: `data/homebase.db` (or `$HOMEBASE_DB_PATH`). There is no cloud, no API key
and no account. **All examples below use synthetic values only.**

## Ground rules for the assistant

1. **Back up first**, every time (see below). Never edit the DB while the user has no backup.
2. **Inspect the live schema** before writing SQL; this document can lag behind the code: `sqlite3 data/homebase.db .schema`.
3. Use **upserts** (`INSERT ... ON CONFLICT ... DO UPDATE`) so re-running an import never duplicates rows.
4. Wrap bulk work in a **transaction** (`BEGIN; ... COMMIT;`) so a failure leaves the DB untouched.
5. Keep the user's raw exports **outside the repo** (or in `data/`, which is git-ignored). Never commit personal data.
6. After importing, **verify** with the queries below and tell the user what changed (row counts per table).
7. Do not send the user's data to third-party services. Parse files locally.
8. To start from an empty database instead of the demo data: stop the server, delete the DB (`npm run reset` re-creates demo data; to get an *empty* schema, delete `data/homebase.db*` and run `node -e "import('./server/db.js').then(m=>m.openDb().close())"`). Note: the server **auto-seeds demo data whenever the DB has no finance/Oura/lab/radar rows**, so import something right away or set up your rows before starting `npm start`. To clear only the demo rows but keep your own, see "Removing demo data".

## Back up before importing

```bash
mkdir -p data/backups
sqlite3 data/homebase.db ".backup data/backups/homebase.$(date +%Y%m%d-%H%M%S).db"
# restore if needed (server stopped):
# cp data/backups/<file>.db data/homebase.db
```

`npm run import` makes a `homebase.backup.db` copy automatically, but timestamped backups are safer.

## Inspect the schema

```bash
sqlite3 data/homebase.db .tables
sqlite3 data/homebase.db .schema
sqlite3 data/homebase.db "PRAGMA table_info(lab_results);"
```

## Conventions

| Thing | Rule |
|---|---|
| Dates | `YYYY-MM-DD` text (e.g. `2026-03-04`). Never `MM/DD/YYYY`. |
| Money | USD, REAL, plain number (`1234.5`, no `$` or commas). Transaction `amount` is **always positive**; direction is `type` (`expense`/`income`). Debts are **positive** amounts owed. |
| Durations | Oura sleep durations are **seconds**. HRV in ms. Heart rate in bpm. |
| IDs | `id` is any unique TEXT. Use a stable prefix (e.g. `imp_...`) or let the importer generate one. |
| Timestamps | `created_date`, `updated_date`: ISO-8601 UTC, e.g. `2026-03-04T12:00:00.000Z`. |
| JSON columns | stored as JSON **text** (e.g. `'["a","b"]'`). |

## Tables, columns and unique keys

Health:

| Table | Required | Optional columns | Unique key (use for `ON CONFLICT`) |
|---|---|---|---|
| `oura_readiness` | `id`, `date` | `score` (0-100), `resting_heart_rate` (bpm), `temperature_deviation` (C) | `date` |
| `oura_sleep` | `id`, `date` | `score`, `efficiency` (%), `total_sleep_duration` (**s**), `deep_sleep_duration` (s), `rem_sleep_duration` (s), `average_hrv` (ms), `average_heart_rate` (bpm) | `date` |
| `oura_activity` | `id`, `date` | `score`, `steps`, `active_calories` | `date` |
| `day_logs` | `id`, `date` | `energy`, `sleep`, `hrv`, `resting_hr`, `weight_kg`, `focus`, `stress`, `notes` | `date` |
| `lab_results` | `id`, `test_name`, `collection_date` | `result_value` (number), `result_unit`, `reference_range_low`, `reference_range_high`, `flag` (`High`/`Low`/`Normal`/`Critical`), `provider_name`, `notes` | `(test_name, collection_date)` |
| `lab_panels` | `id`, `panel_name` | `description`, `test_names` (JSON array of `lab_results.test_name`) | `panel_name` |
| `protocols` | `id`, `name` | `objective`, `status` (`active`/`completed`/`paused`), `start_date` | `name` |

Finance:

| Table | Required | Optional columns | Unique key |
|---|---|---|---|
| `accounts` | `id`, `account_name` | `account_type` (`checking`/`savings`/`brokerage`/`retirement`/`credit_card`/`loan`/`mortgage`/`line_of_credit`), `current_balance`, `interest_rate`, `minimum_payment`, `credit_limit`, `status` | `account_name` |
| `finance_snapshots` | `id`, `date`, `time_horizon` | `cash_balance`, `invested_balance`, `total_debt`, `free_liquid_cash`, burn columns (`behavioral_burn`, `recurring_burn`, `systemic_burn`, `structural_burn`, each also `_mtd`), `total_burn_mtd`, `account_balances` (JSON) | `(date, time_horizon)` |
| `transactions` | `id`, `date`, `type`, `amount` | `external_id`, `merchant`, `description`, `notes`, `account_id`, `lane`, `tags` (JSON), `is_seasonal`, `excluded_from_ledger` | `external_id` (nullable; set it for idempotent imports) |

Notes that make the UI look right:

* **Net worth** = `cash_balance + invested_balance - total_debt` of the newest snapshot. For a history chart, insert **one `daily` snapshot per day** (the Overview chart plots the last 30 daily rows) and optionally `weekly`/`monthly` rows for older history (the Finance chart plots every date).
* `transactions.lane` is one of `behavioral`, `recurring`, `structural`, `systemic`, `income`, `transfer`, `refund_cancel`. The four burn lanes feed the "Monthly burn" bars; `income`, `transfer` and `refund_cancel` do not.
* The Oura rings and 30-day chart read the newest rows of `oura_readiness`, `oura_sleep`, `oura_activity` (score 0-100).
* The Labs page groups markers using `lab_panels.test_names`. A marker only appears in a panel if its `test_name` is listed there. Panels named exactly `Lipid Panel`, `Hormone Panel`, `Thyroid Function`, `Metabolic Panel`, `Liver Function`, `Kidney Function`, `Complete Blood Count`, `Electrolytes`, `Vitamins & Minerals` are the classic nine; other names are shown after them.
* A lab is "flagged" when `flag` is `High`, `Low` or `Critical`. Compute it as `High` if value > `reference_range_high`, `Low` if value < `reference_range_low`, else `Normal`.
* `radar_items`/`radar_meta`/`agent_*` hold the sample Radar and Agents tabs; Radar accepts items over HTTP (see below).

## Fast path: the bundled CSV importer

Header names must equal column names; dates must be `YYYY-MM-DD`. It backs up, upserts, and validates.

```bash
npm run import -- oura-readiness readiness.csv   # date,score,resting_heart_rate
npm run import -- oura-sleep sleep.csv           # date,score,efficiency,total_sleep_duration,average_hrv,...
npm run import -- oura-activity activity.csv     # date,score,steps,active_calories
npm run import -- labs labs.csv                  # test_name,result_value,result_unit,reference_range_low,reference_range_high,flag,collection_date,provider_name
npm run import -- snapshots snapshots.csv        # date,time_horizon,cash_balance,invested_balance,total_debt
npm run import -- transactions tx.csv            # date,type,amount,merchant,lane  (external_id optional)
npm run import -- accounts accounts.csv          # account_name,account_type,current_balance
npm run import -- day-logs daylogs.csv
```

The importer uses `(natural key) -> insert or update`, so running it twice changes nothing the second time.
Transactions without `external_id` get a hash of `date|merchant|amount|row-number`, so **re-importing the same file is a
no-op, but a different export of overlapping dates is not de-duplicated**. When your bank export has a unique reference
number, put it in `external_id`.

The UI also imports locally: **Finance -> Import** (transaction CSV) and **Health -> Labs & Protocols -> Import Labs** (CSV or text-based PDF).

## Direct SQL: safe, idempotent examples (synthetic values)

Run with `sqlite3 data/homebase.db < file.sql`.

### Oura (wearable) days

```sql
BEGIN;
INSERT INTO oura_readiness (id, date, score, resting_heart_rate, created_date, updated_date)
VALUES ('imp_rdy_2026-03-04', '2026-03-04', 81, 54, datetime('now'), datetime('now'))
ON CONFLICT(date) DO UPDATE SET score = excluded.score, resting_heart_rate = excluded.resting_heart_rate, updated_date = excluded.updated_date;

INSERT INTO oura_sleep (id, date, score, efficiency, total_sleep_duration, deep_sleep_duration, rem_sleep_duration, average_hrv, average_heart_rate, created_date, updated_date)
VALUES ('imp_slp_2026-03-04', '2026-03-04', 84, 92, 26100, 4500, 5700, 66, 52, datetime('now'), datetime('now'))   -- 26100 s = 7h15m
ON CONFLICT(date) DO UPDATE SET score = excluded.score, efficiency = excluded.efficiency, total_sleep_duration = excluded.total_sleep_duration,
  deep_sleep_duration = excluded.deep_sleep_duration, rem_sleep_duration = excluded.rem_sleep_duration, average_hrv = excluded.average_hrv,
  average_heart_rate = excluded.average_heart_rate, updated_date = excluded.updated_date;

INSERT INTO oura_activity (id, date, score, steps, active_calories, created_date, updated_date)
VALUES ('imp_act_2026-03-04', '2026-03-04', 79, 9120, 510, datetime('now'), datetime('now'))
ON CONFLICT(date) DO UPDATE SET score = excluded.score, steps = excluded.steps, active_calories = excluded.active_calories, updated_date = excluded.updated_date;
COMMIT;
```

Mapping hints for the Oura Cloud API / export: `readiness.score` -> `score`; `readiness.resting_heart_rate` (or the lowest sleeping HR) ->
`resting_heart_rate`; `sleep.total_sleep_duration` is already seconds; `average_hrv` is ms; `activity.steps`, `active_calories`.
Some exports give hours or minutes; **convert to seconds**.

**Optional live sync instead of file import:** set `OURA_ACCESS_TOKEN` (and optionally `OURA_REFRESH_TOKEN` + `OURA_CLIENT_ID` + `OURA_CLIENT_SECRET`) in the server's environment, restart, and use *Sync Oura* on `/v2/health` or `POST /api/oura/sync`.
It upserts the last ~14 days into `oura_readiness` / `oura_sleep` / `oura_activity` by `date` (sleep is dated to the night it started). Never paste tokens into prompts, files in git, or logs. Without a token the endpoint returns `configured:false` and does nothing.

### Lab results and a panel

```sql
BEGIN;
INSERT INTO lab_results (id, test_name, result_value, result_unit, reference_range_low, reference_range_high, flag, collection_date, provider_name, created_date, updated_date)
VALUES ('imp_lab_ldl_2026-03-04', 'LDL Cholesterol', 118, 'mg/dL', 0, 100, 'High', '2026-03-04', 'Example Diagnostics Lab', datetime('now'), datetime('now'))
ON CONFLICT(test_name, collection_date) DO UPDATE SET
  result_value = excluded.result_value, result_unit = excluded.result_unit, reference_range_low = excluded.reference_range_low,
  reference_range_high = excluded.reference_range_high, flag = excluded.flag, provider_name = excluded.provider_name, updated_date = excluded.updated_date;

INSERT INTO lab_panels (id, panel_name, description, test_names, created_date, updated_date)
VALUES ('imp_panel_lipid', 'Lipid Panel', 'Cholesterol and triglyceride levels', '["Total Cholesterol","LDL Cholesterol","HDL Cholesterol","Triglycerides"]', datetime('now'), datetime('now'))
ON CONFLICT(panel_name) DO UPDATE SET test_names = excluded.test_names, description = excluded.description, updated_date = excluded.updated_date;
COMMIT;
```

Keep `test_name` spelling **identical across draws** (the trend chart groups by exact name). When a lab report names one analyte
two ways, normalise to one name before inserting.

### Protocols

```sql
INSERT INTO protocols (id, name, objective, status, start_date, created_date, updated_date)
VALUES ('imp_proto_sleep', 'Sleep Consistency', 'Fixed wake time', 'active', '2026-01-15', datetime('now'), datetime('now'))
ON CONFLICT(name) DO UPDATE SET objective = excluded.objective, status = excluded.status, start_date = excluded.start_date, updated_date = excluded.updated_date;
```

### Accounts and net-worth snapshots

```sql
BEGIN;
INSERT INTO accounts (id, account_name, account_type, current_balance, created_date, updated_date)
VALUES ('imp_acct_chk', 'Example Checking', 'checking', 5200.00, datetime('now'), datetime('now'))
ON CONFLICT(account_name) DO UPDATE SET current_balance = excluded.current_balance, updated_date = excluded.updated_date;

INSERT INTO finance_snapshots (id, date, time_horizon, cash_balance, invested_balance, total_debt, created_date, updated_date)
VALUES ('imp_snap_2026-03-04_daily', '2026-03-04', 'daily', 20500, 61000, 4300, datetime('now'), datetime('now'))
ON CONFLICT(date, time_horizon) DO UPDATE SET cash_balance = excluded.cash_balance, invested_balance = excluded.invested_balance,
  total_debt = excluded.total_debt, updated_date = excluded.updated_date;
COMMIT;
```

If you only know month-end balances, insert them as `time_horizon = 'monthly'`. If you have daily balances, use `'daily'`.
For brokerage/retirement accounts, sum them into `invested_balance`; checking + savings -> `cash_balance`; cards + loans -> `total_debt`.

### Transactions (bank / brokerage CSV)

Map the bank CSV to: `date` (YYYY-MM-DD), `amount` (absolute value), `type` (`expense` for debits, `income` for credits), `merchant`, `lane`.
Skip credit-card payments and internal transfers (or mark them `lane = 'transfer'`).

```sql
INSERT INTO transactions (id, external_id, date, type, amount, merchant, description, lane, tags, created_date, updated_date)
VALUES ('imp_tx_bank-ref-000123', 'bank-ref-000123', '2026-03-02', 'expense', 6.75, 'Corner Coffee', 'Dining', 'behavioral', '["Dining"]', datetime('now'), datetime('now'))
ON CONFLICT(external_id) DO UPDATE SET date = excluded.date, amount = excluded.amount, merchant = excluded.merchant,
  description = excluded.description, lane = excluded.lane, updated_date = excluded.updated_date;
```

Suggested lane rules: rent/mortgage/insurance -> `structural`; groceries/utilities/transport/health -> `recurring`;
software/business subscriptions -> `systemic`; dining/shopping/entertainment -> `behavioral`; paychecks -> `income` with `type='income'`.

### Recomputing month-to-date burn on a snapshot (optional)

```sql
UPDATE finance_snapshots SET
  structural_burn_mtd = (SELECT COALESCE(SUM(amount),0) FROM transactions WHERE type='expense' AND lane='structural' AND substr(date,1,7)=substr(finance_snapshots.date,1,7) AND date<=finance_snapshots.date),
  recurring_burn_mtd  = (SELECT COALESCE(SUM(amount),0) FROM transactions WHERE type='expense' AND lane='recurring'  AND substr(date,1,7)=substr(finance_snapshots.date,1,7) AND date<=finance_snapshots.date),
  systemic_burn_mtd   = (SELECT COALESCE(SUM(amount),0) FROM transactions WHERE type='expense' AND lane='systemic'   AND substr(date,1,7)=substr(finance_snapshots.date,1,7) AND date<=finance_snapshots.date),
  behavioral_burn_mtd = (SELECT COALESCE(SUM(amount),0) FROM transactions WHERE type='expense' AND lane='behavioral' AND substr(date,1,7)=substr(finance_snapshots.date,1,7) AND date<=finance_snapshots.date)
WHERE time_horizon = 'daily';
UPDATE finance_snapshots SET total_burn_mtd = structural_burn_mtd + recurring_burn_mtd + systemic_burn_mtd + behavioral_burn_mtd WHERE time_horizon = 'daily';
```

### Radar items (HTTP, server running)

```bash
curl -s -X POST http://127.0.0.1:3460/api/radar/ingest -H 'Content-Type: application/json' -d '{
  "scan_date": "2026-03-04",
  "items": [{ "id": "example-001", "date": "2026-03-04", "vendor": "Example Vendor", "decision": "Watch",
              "title": "Example release", "summary": "One sentence.", "takeaways": ["Point one", "Point two"],
              "source_urls": ["https://example.com/post"] }]
}'
```
`decision` must be `Action required`, `Worth testing` or `Watch`. Posting the same `id` again updates the item.

## Removing demo data

Demo rows can be told apart: ids like `acct_00001`, `snap_00200`, `lab_00514`, `demo-radar-001`, etc. (prefixes `acct_ snap_ tx_ rdy_ slp_ act_ log_ proto_ panel_ lab_ plan_ rt_`). Imported rows should use a different prefix (`imp_`).

```sql
BEGIN;
DELETE FROM transactions       WHERE id LIKE 'tx\_%'    ESCAPE '\';
DELETE FROM finance_snapshots  WHERE id LIKE 'snap\_%'  ESCAPE '\';
DELETE FROM accounts           WHERE id LIKE 'acct\_%'  ESCAPE '\';
DELETE FROM oura_readiness     WHERE id LIKE 'rdy\_%'   ESCAPE '\';
DELETE FROM oura_sleep         WHERE id LIKE 'slp\_%'   ESCAPE '\';
DELETE FROM oura_activity      WHERE id LIKE 'act\_%'   ESCAPE '\';
DELETE FROM day_logs           WHERE id LIKE 'log\_%'   ESCAPE '\';
DELETE FROM protocols          WHERE id LIKE 'proto\_%' ESCAPE '\';
DELETE FROM lab_results        WHERE id LIKE 'lab\_%'   ESCAPE '\';
DELETE FROM lab_panels         WHERE id LIKE 'panel\_%' ESCAPE '\';
DELETE FROM radar_items        WHERE id LIKE 'demo-radar-%';
COMMIT;
```
Do this **after** importing your own rows (otherwise the next `npm start` will re-seed an empty DB), and only after a backup.
Also update the persona: `UPDATE app_settings SET value='Your Name' WHERE key IN ('persona_name'); UPDATE app_settings SET value='Your' WHERE key='persona_first_name';`
(or set `HOMEBASE_PERSONA_NAME`).

## Verify

```sql
SELECT 'oura_readiness', COUNT(*), MIN(date), MAX(date) FROM oura_readiness
UNION ALL SELECT 'oura_sleep', COUNT(*), MIN(date), MAX(date) FROM oura_sleep
UNION ALL SELECT 'oura_activity', COUNT(*), MIN(date), MAX(date) FROM oura_activity
UNION ALL SELECT 'lab_results', COUNT(*), MIN(collection_date), MAX(collection_date) FROM lab_results
UNION ALL SELECT 'finance_snapshots', COUNT(*), MIN(date), MAX(date) FROM finance_snapshots
UNION ALL SELECT 'transactions', COUNT(*), MIN(date), MAX(date) FROM transactions;

-- Newest snapshot and implied net worth
SELECT date, time_horizon, cash_balance + invested_balance - total_debt AS net_worth FROM finance_snapshots ORDER BY date DESC LIMIT 3;

-- Bad dates (should return 0 rows)
SELECT 'bad date', date FROM oura_sleep WHERE date NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
UNION ALL SELECT 'bad date', collection_date FROM lab_results WHERE collection_date NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
UNION ALL SELECT 'bad date', date FROM transactions WHERE date NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]';

-- Sleep stored in hours by mistake? (should be 0 rows; seconds are > 3600)
SELECT date, total_sleep_duration FROM oura_sleep WHERE total_sleep_duration < 1000;

-- Labs with no panel membership
SELECT DISTINCT test_name FROM lab_results WHERE test_name NOT IN (SELECT value FROM lab_panels, json_each(lab_panels.test_names));

-- Flag sanity
SELECT test_name, result_value, flag FROM lab_results
WHERE (reference_range_high IS NOT NULL AND result_value > reference_range_high AND flag <> 'High')
   OR (reference_range_low  IS NOT NULL AND result_value < reference_range_low  AND flag <> 'Low');
```

Then restart (or just reload; data is read on page load): `npm start`, open `/v2`, `/v2/health`, `/v2/labs`, `/v2/finance`.

## Copy-paste starter prompts

**Health (wearable + labs):**
> You are helping me port my own data into HomeBase v2 (this repo). Read `AI_DATA_IMPORT.md` first. Work only inside this repo and `data/`.
> 1. Back up `data/homebase.db` as described. 2. Run `sqlite3 data/homebase.db .schema` and confirm the tables.
> 3. My Oura export is at `<PATH>` and my lab reports (CSV/PDF) are in `<PATH>`. Parse them locally (no uploading anywhere), map them to
> `oura_readiness`, `oura_sleep`, `oura_activity`, `lab_results`, `lab_panels`, `protocols`, converting units/dates exactly as documented
> (sleep in seconds, dates as YYYY-MM-DD). 4. Write an idempotent SQL file or CSVs for `npm run import`, show me a 5-row preview, then run it.
> 5. Run the verification queries and summarise row counts. Do not delete anything unless I confirm.

**Finance (balances, history, transactions):**
> Read `AI_DATA_IMPORT.md`. Back up the database. My bank/brokerage exports are at `<PATH>`. Create `accounts`, daily/monthly `finance_snapshots`
> (cash = checking+savings, invested = brokerage+retirement, debt = cards+loans) and `transactions` (amount positive, type expense/income,
> lane per the rules, `external_id` from the bank reference when present, skip card payments/transfers). Use upserts so re-runs are safe.
> Recompute month-to-date burn, run the verification queries, and tell me the implied net worth so I can sanity-check it.

**Clean-up (replace the demo data):**
> After my data is imported and verified, back up again and remove only the synthetic demo rows using the "Removing demo data" SQL in
> `AI_DATA_IMPORT.md`. Show me row counts before and after. Update the persona name in `app_settings`.

**Customize the look/persona:**
> Read `README.md` "Customizing". Change the persona to `<NAME>` and the default port to `<PORT>`, without touching the database schema.
