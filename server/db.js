// SQLite setup: DB path resolution, schema (idempotent) and the entity registry used by /api/entities.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function dbPath() {
  return path.resolve(process.env.HOMEBASE_DB_PATH || path.join(ROOT, 'data', 'homebase.db'));
}

export function openDb(file = dbPath()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  ensureSchema(db);
  return db;
}

// Every domain table: id TEXT PK (any unique string), created_date / updated_date ISO timestamps.
// JSON-valued columns are stored as TEXT (see JSON_COLS) and are parsed/serialised by the API.
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  account_name TEXT NOT NULL UNIQUE,
  account_type TEXT,            -- checking | savings | brokerage | retirement | credit_card | loan | mortgage | line_of_credit
  current_balance REAL,         -- USD; debts are stored as positive amounts owed
  interest_rate REAL, minimum_payment REAL, credit_limit REAL,
  status TEXT DEFAULT 'active',
  created_date TEXT, updated_date TEXT
);

CREATE TABLE IF NOT EXISTS finance_snapshots (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,           -- YYYY-MM-DD
  time_horizon TEXT NOT NULL DEFAULT 'daily',   -- daily | weekly | monthly
  confidence_level TEXT,
  cash_balance REAL, invested_balance REAL, total_debt REAL, free_liquid_cash REAL,
  total_spend REAL, spend_target REAL, monthly_burn_target REAL, days_in_period REAL, interest_drag REAL,
  behavioral_burn REAL, recurring_burn REAL, systemic_burn REAL, structural_burn REAL,
  behavioral_burn_mtd REAL, recurring_burn_mtd REAL, systemic_burn_mtd REAL, structural_burn_mtd REAL,
  total_burn_mtd REAL, interest_drag_mtd REAL, behavioral_burn_target REAL,
  cfo_verdict TEXT, system_health TEXT, raw_text_summary TEXT,
  account_balances TEXT,        -- JSON: [{account_id, account_name, balance}]
  debt_breakdown TEXT,          -- JSON: [{account_name, balance, interest_rate, minimum_payment, credit_limit}]
  transaction_ids TEXT, signals TEXT, weaknesses TEXT,   -- JSON arrays
  created_date TEXT, updated_date TEXT,
  UNIQUE (date, time_horizon)
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  external_id TEXT UNIQUE,      -- optional natural key from your bank export, for idempotent re-imports
  date TEXT NOT NULL,           -- YYYY-MM-DD
  type TEXT NOT NULL DEFAULT 'expense',   -- expense | income
  amount REAL NOT NULL,         -- USD, always positive; direction comes from "type"
  merchant TEXT, description TEXT, notes TEXT,
  account_id TEXT,
  lane TEXT,                    -- behavioral | recurring | structural | systemic | income | transfer | refund_cancel
  is_seasonal INTEGER DEFAULT 0, excluded_from_ledger INTEGER DEFAULT 0,
  tags TEXT,                    -- JSON array of strings
  created_date TEXT, updated_date TEXT
);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);

CREATE TABLE IF NOT EXISTS oura_readiness (
  id TEXT PRIMARY KEY, date TEXT NOT NULL UNIQUE,
  score REAL, resting_heart_rate REAL, temperature_deviation REAL,
  created_date TEXT, updated_date TEXT
);
CREATE TABLE IF NOT EXISTS oura_sleep (
  id TEXT PRIMARY KEY, date TEXT NOT NULL UNIQUE,
  score REAL, efficiency REAL,
  total_sleep_duration REAL,    -- SECONDS
  deep_sleep_duration REAL, rem_sleep_duration REAL,   -- SECONDS
  average_hrv REAL,             -- ms
  average_heart_rate REAL,      -- bpm
  created_date TEXT, updated_date TEXT
);
CREATE TABLE IF NOT EXISTS oura_activity (
  id TEXT PRIMARY KEY, date TEXT NOT NULL UNIQUE,
  score REAL, steps REAL, active_calories REAL,
  created_date TEXT, updated_date TEXT
);
CREATE TABLE IF NOT EXISTS day_logs (
  id TEXT PRIMARY KEY, date TEXT NOT NULL UNIQUE,
  energy REAL, sleep REAL, hrv REAL, resting_hr REAL, weight_kg REAL, focus REAL, stress REAL, notes TEXT,
  created_date TEXT, updated_date TEXT
);
CREATE TABLE IF NOT EXISTS protocols (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, objective TEXT,
  status TEXT DEFAULT 'active',  -- active | completed | paused
  start_date TEXT,
  created_date TEXT, updated_date TEXT
);
CREATE TABLE IF NOT EXISTS lab_results (
  id TEXT PRIMARY KEY,
  test_name TEXT NOT NULL,
  result_value REAL, result_unit TEXT,
  reference_range_low REAL, reference_range_high REAL,
  flag TEXT,                    -- High | Low | Normal | Critical (or NULL)
  collection_date TEXT NOT NULL,   -- YYYY-MM-DD
  provider_name TEXT, notes TEXT,
  created_date TEXT, updated_date TEXT,
  UNIQUE (test_name, collection_date)
);
CREATE TABLE IF NOT EXISTS lab_panels (
  id TEXT PRIMARY KEY, panel_name TEXT NOT NULL UNIQUE, description TEXT,
  test_names TEXT,              -- JSON array of lab_results.test_name values
  created_date TEXT, updated_date TEXT
);

CREATE TABLE IF NOT EXISTS agent_plans (
  id TEXT PRIMARY KEY, key TEXT UNIQUE, name TEXT, description TEXT, monthly_cost TEXT,
  used_pct REAL, reset_note TEXT, sort_order INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS agent_routines (
  id TEXT PRIMARY KEY, name TEXT UNIQUE, route TEXT, runs_7d INTEGER, share_pct REAL,
  cost_tier TEXT, status TEXT, sort_order INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS agent_usage_daily (
  date TEXT PRIMARY KEY, primary_units REAL, offload_units REAL
);

CREATE TABLE IF NOT EXISTS radar_items (
  id TEXT PRIMARY KEY, date TEXT, vendor TEXT, category TEXT, title TEXT, summary TEXT,
  decision TEXT, evidence TEXT, find_it TEXT, next_action TEXT, source_url TEXT, raw_json TEXT,
  reviewed INTEGER DEFAULT 0, reviewed_at TEXT, created_at TEXT, updated_at TEXT,
  section TEXT, release_date TEXT, area TEXT, area_label TEXT, status TEXT, kind TEXT, source_urls TEXT,
  takeaways TEXT                -- JSON array of short strings (max 4)
);
CREATE INDEX IF NOT EXISTS idx_radar_items_date ON radar_items(date);
CREATE TABLE IF NOT EXISTS radar_meta (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
`;

export function ensureSchema(db) {
  db.exec(SCHEMA_SQL);
}

// API entity name -> { table, json columns, booleans, default sort }
export const ENTITIES = {
  Account: { table: 'accounts' },
  FinanceSnapshot: { table: 'finance_snapshots', json: ['account_balances', 'debt_breakdown', 'transaction_ids', 'signals', 'weaknesses'] },
  FinancialTransaction: { table: 'transactions', json: ['tags'], bool: ['is_seasonal', 'excluded_from_ledger'] },
  OuraReadiness: { table: 'oura_readiness' },
  OuraSleep: { table: 'oura_sleep' },
  OuraActivity: { table: 'oura_activity' },
  DayLog: { table: 'day_logs' },
  Protocol: { table: 'protocols' },
  LabResult: { table: 'lab_results' },
  LabPanel: { table: 'lab_panels', json: ['test_names'] },
};

export function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}

export function isEmpty(db) {
  const n = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
  return n('finance_snapshots') + n('oura_readiness') + n('lab_results') + n('radar_items') === 0;
}
