// Idempotent CSV -> SQLite importer used by `npm run import`. Header names must equal column names (see AI_DATA_IMPORT.md).
import crypto from 'node:crypto';
import { parseCsv } from '../src/v2/labImport.js';

export const KINDS = {
  'oura-readiness': { table: 'oura_readiness', key: ['date'] },
  'oura-sleep': { table: 'oura_sleep', key: ['date'] },
  'oura-activity': { table: 'oura_activity', key: ['date'] },
  'day-logs': { table: 'day_logs', key: ['date'] },
  labs: { table: 'lab_results', key: ['test_name', 'collection_date'] },
  snapshots: { table: 'finance_snapshots', key: ['date', 'time_horizon'] },
  transactions: { table: 'transactions', key: ['external_id'] },
  accounts: { table: 'accounts', key: ['account_name'] },
};
const DATE_COLS = new Set(['date', 'collection_date', 'start_date']);

export function importCsv(db, kind, csvText) {
  const spec = KINDS[kind];
  if (!spec) throw new Error(`Unknown kind "${kind}". Choose one of: ${Object.keys(KINDS).join(', ')}`);
  const grid = parseCsv(csvText);
  if (grid.length < 2) throw new Error('CSV needs a header row and at least one data row');
  const cols = db.prepare(`PRAGMA table_info(${spec.table})`).all().map((c) => c.name);
  const headers = grid[0].map((h) => h.trim());
  const unknown = headers.filter((h) => !cols.includes(h));
  if (unknown.length) throw new Error(`Unknown column(s) for ${spec.table}: ${unknown.join(', ')}`);
  const missing = spec.key.filter((k) => !headers.includes(k) && !(kind === 'transactions' && k === 'external_id'));
  if (missing.length) throw new Error(`Missing required column(s): ${missing.join(', ')}`);
  const now = new Date().toISOString();
  let inserted = 0, updated = 0;
  db.transaction(() => {
    for (const [i, cells] of grid.slice(1).entries()) {
      const row = {};
      headers.forEach((h, j) => {
        const v = (cells[j] ?? '').trim();
        if (v === '') return;
        if (DATE_COLS.has(h) && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`Row ${i + 2}: ${h} must be YYYY-MM-DD, got "${v}"`);
        row[h] = v;
      });
      if (kind === 'transactions' && !row.external_id) { // stable key so re-importing the same file is a no-op
        row.external_id = crypto.createHash('sha1').update([row.date, row.merchant, row.amount, i].join('|')).digest('hex').slice(0, 16);
      }
      if (kind === 'snapshots' && !row.time_horizon) row.time_horizon = 'daily';
      const hasKey = spec.key.every((k) => row[k] !== undefined);
      if (!hasKey) throw new Error(`Row ${i + 2}: missing ${spec.key.join(' + ')}`);
      const existing = db.prepare(`SELECT id FROM ${spec.table} WHERE ${spec.key.map((k) => `${k}=@${k}`).join(' AND ')}`).get(row);
      const data = { ...row };
      if (existing) {
        const sets = Object.keys(data).filter((k) => !spec.key.includes(k) && k !== 'id');
        if (sets.length) db.prepare(`UPDATE ${spec.table} SET ${[...sets.map((k) => `${k}=@${k}`), 'updated_date=@updated_date'].join(', ')} WHERE id=@id`).run({ ...data, updated_date: now, id: existing.id });
        updated++;
      } else {
        const full = { id: data.id || `imp_${crypto.randomBytes(8).toString('hex')}`, ...data, created_date: now, updated_date: now };
        const names = Object.keys(full).filter((c) => cols.includes(c));
        db.prepare(`INSERT INTO ${spec.table} (${names.join(',')}) VALUES (${names.map((c) => '@' + c).join(',')})`).run(full);
        inserted++;
      }
    }
  })();
  return { table: spec.table, inserted, updated };
}
