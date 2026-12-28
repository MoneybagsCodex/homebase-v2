import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { seedDatabase } from '../server/seed.js';
import { createApp } from '../server/app.js';
import { importCsv } from '../server/importer.js';
import { parseLabText } from '../server/labs.js';

let dir, db, server, base;
const get = (p) => fetch(base + p);
const j = async (p) => (await get(p)).json();
const send = (m, p, body) => fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'homebase-test-'));
  db = openDb(path.join(dir, 'test.db'));
  assert.equal(seedDatabase(db).seeded, true);
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<!doctype html><title>spa</title>');
  const app = createApp(db, { uploadDir: path.join(dir, 'up'), distDir: path.join(dir, 'dist') });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('seeding is idempotent and populates every domain', () => {
  assert.equal(seedDatabase(db).seeded, false);
  const n = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
  for (const t of ['accounts', 'finance_snapshots', 'transactions', 'oura_readiness', 'oura_sleep', 'oura_activity', 'lab_results', 'lab_panels', 'protocols', 'radar_items', 'agent_plans']) assert.ok(n(t) > 0, t);
  assert.equal(n('lab_panels'), 9);
  assert.ok(n('oura_readiness') >= 30);
});

test('latest snapshot matches the demo balances', async () => {
  const [s] = await j('/api/entities/FinanceSnapshot?sort=-date&limit=1');
  assert.equal(s.cash_balance, 48300);
  assert.equal(s.invested_balance, 94500);
  assert.equal(s.total_debt, 12400);
  assert.equal(s.cash_balance + s.invested_balance, 142800);
  assert.equal(s.cash_balance + s.invested_balance - s.total_debt, 130400);
  assert.ok(Array.isArray(s.account_balances));
});

test('labs: 4-5 flagged latest markers; panels have JSON test_names', async () => {
  const labs = await j('/api/entities/LabResult?sort=-collection_date');
  const latest = new Map();
  for (const l of labs) if (!latest.has(l.test_name)) latest.set(l.test_name, l);
  const flagged = [...latest.values()].filter((l) => ['High', 'Low'].includes(l.flag));
  assert.ok(flagged.length >= 4 && flagged.length <= 5, `flagged=${flagged.length}`);
  const panels = await j('/api/entities/LabPanel');
  assert.ok(panels.every((p) => Array.isArray(p.test_names) && p.test_names.length));
});

test('radar: items have takeaways, unseen scan flag, mark seen, toggle reviewed', async () => {
  const r = await j('/api/radar');
  assert.ok(r.items.length >= 12);
  assert.ok(r.items.every((i) => i.takeaways.length >= 2 && i.takeaways.length <= 3));
  assert.equal(r.meta.has_unseen_scan, true);
  assert.ok(['Action required', 'Worth testing', 'Watch'].every((d) => r.stats.by_decision[d] > 0));
  assert.equal((await (await send('POST', '/api/radar/seen', {})).json()).has_unseen_scan, false);
  assert.equal((await j('/api/radar')).meta.has_unseen_scan, false);
  const p = await (await send('PATCH', `/api/radar/${r.items[0].id}`, { reviewed: 1 })).json();
  assert.equal(p.reviewed, 1);
});

test('agents + profile endpoints', async () => {
  const a = await j('/api/agents');
  assert.ok(a.plans.length && a.routines.length && a.usage.length === 14);
  assert.equal((await j('/api/profile')).name, 'Alex Rivera');
});

test('transaction edit round-trip and unknown entity 404', async () => {
  const [t] = await j('/api/entities/FinancialTransaction?sort=-date&limit=1');
  const res = await send('PATCH', `/api/entities/FinancialTransaction/${t.id}`, { merchant: 'Edited Merchant', tags: ['a', 'b'], excluded_from_ledger: true });
  const u = await res.json();
  assert.equal(u.merchant, 'Edited Merchant');
  assert.deepEqual(u.tags, ['a', 'b']);
  assert.equal(u.excluded_from_ledger, true);
  assert.equal((await get('/api/entities/Nope')).status, 404);
});

test('finance CSV import endpoint parses a snapshot', async () => {
  const csv = 'Date,Description,Amount,Transaction Type,Category,Account Name\n12/01/2026,Corner Coffee,5.25,debit,Coffee,Visa 1111\n';
  const r = await send('POST', '/api/finance/parse-csv-snapshot', { csv, date: '2026-12-01' });
  assert.equal(r.status, 200);
  const s = await r.json();
  assert.equal(s.transactions.length, 1);
});

test('lab bulk save + lab text/PDF-text extraction', async () => {
  const text = 'Collected: 03/04/2026\nLab: Example Diagnostics Lab\nTest   Result   Units   Range   Flag\nGlucose, Fasting   101   mg/dL   70-99   H\nZinc   71   mcg/dL   60-130\n';
  const r = await send('POST', '/api/labs/extract-text', { text });
  const body = await r.json();
  assert.equal(body.rows.length, 2);
  assert.equal(body.rows[0].collection_date, '2026-03-04');
  assert.equal(body.rows[0].flag, 'High');
  const save = await send('POST', '/api/entities/LabResult/bulk', body.rows);
  assert.equal(save.status, 201);
  assert.equal((await send('POST', '/api/entities/LabResult/bulk', body.rows)).status, 409); // unique (test_name, collection_date)
  assert.equal(parseLabText('nothing useful here at all, just prose without any results').rows.length, 0);
});

test('SPA routes serve index.html; / redirects to /v2; unknown /api is JSON 404', async () => {
  for (const p of ['/v2', '/v2/health', '/v2/labs', '/v2/finance', '/v2/radar', '/v2/agents']) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /<title>Homebase v2<\/title>/);
  }
  const root = await fetch(base + '/', { redirect: 'manual' });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get('location'), '/v2');
  assert.equal((await get('/api/nope')).status, 404);
});

test('foreign Host header is rejected', async () => {
  const res = await new Promise((resolve) => {
    import('node:http').then(({ default: http }) => {
      http.get({ host: '127.0.0.1', port: server.address().port, path: '/api/health', headers: { Host: 'evil.example' } }, (r) => resolve(r.statusCode));
    });
  });
  assert.equal(res, 403);
});

test('CSV importer is idempotent (upsert) and validates', () => {
  const csv = 'date,score,resting_heart_rate\n2026-01-01,80,55\n2026-01-02,82,54\n';
  assert.deepEqual(importCsv(db, 'oura-readiness', csv), { table: 'oura_readiness', inserted: 2, updated: 0 });
  assert.deepEqual(importCsv(db, 'oura-readiness', csv.replace('80', '90')), { table: 'oura_readiness', inserted: 0, updated: 2 });
  assert.equal(db.prepare("SELECT score FROM oura_readiness WHERE date='2026-01-01'").get().score, 90);
  assert.throws(() => importCsv(db, 'oura-readiness', 'date,score\n01/02/2026,5\n'), /YYYY-MM-DD/);
  assert.throws(() => importCsv(db, 'oura-readiness', 'date,bogus\n2026-01-01,5\n'), /Unknown column/);
  const tx = 'date,merchant,amount,type,lane\n2026-02-01,Test Cafe,4.5,expense,behavioral\n';
  assert.equal(importCsv(db, 'transactions', tx).inserted, 1);
  assert.equal(importCsv(db, 'transactions', tx).inserted, 0);
});

test('seed data contains no private markers', () => {
  const dump = db.prepare("SELECT group_concat(merchant) m FROM transactions").get().m + JSON.stringify(db.prepare('SELECT * FROM app_settings').all());
  assert.ok(!/@(?!example\.com)[a-z0-9.-]+\.[a-z]{2,}/i.test(dump)); // only example.com addresses
  assert.ok(dump.includes('alex@example.com'));
});
