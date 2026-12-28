import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { seedDatabase } from '../server/seed.js';
import { createApp } from '../server/app.js';
import { createOuraSync, NOT_CONFIGURED_MESSAGE } from '../server/oura.js';
import { formatSnapshotDate, latestDisplaySnapshot, reviewDuplicates, duplicateReviewCsv } from '../src/v2/finance.js';
import { titleForPath, isV2Path } from '../src/lib/routeTitle.js';
import { netWorthTrend } from '../src/v2/data.js';

let dir, db, server, base, ouraCalls, ouraMode;
const j = async (p) => (await fetch(base + p)).json();
const post = (p) => fetch(base + p, { method: 'POST' });

// Mocked Oura API (never touches the network).
const day = (offset) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
const ouraFetch = async (url, opts) => {
  const u = new URL(String(url));
  ouraCalls.push({ path: u.pathname, auth: opts?.headers?.Authorization });
  if (ouraMode === '401') return new Response('{}', { status: 401 });
  const name = u.pathname.split('/').pop();
  const rows = {
    sleep: [{ day: day(0), total_sleep_duration: 27000, efficiency: 91, deep_sleep_duration: 5400, rem_sleep_duration: 6000, average_hrv: 55, average_heart_rate: 52 }],
    daily_sleep: [{ day: day(0), score: 84 }],
    daily_readiness: [{ day: day(1), score: 77, temperature_deviation: 0.1, contributors: { resting_heart_rate: 60 } }],
    daily_activity: [{ day: day(1), score: 70, steps: 9100, active_calories: 480 }],
  }[name] || [];
  return new Response(JSON.stringify({ data: rows, next_token: null }), { status: 200 });
};

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'homebase-v2test-'));
  db = openDb(path.join(dir, 'test.db'));
  seedDatabase(db);
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<!doctype html><html><head><title>placeholder</title></head><body></body></html>');
  const app = createApp(db, { uploadDir: path.join(dir, 'up'), distDir: path.join(dir, 'dist'), env: { OURA_API_BASE: 'https://oura.test' }, ouraFetch });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('tab title: served HTML for /v2 and every /v2/* route, plus the shared client helper', async () => {
  for (const p of ['/v2', '/v2/health', '/v2/labs', '/v2/finance', '/v2/radar', '/v2/agents']) {
    const html = await (await fetch(base + p)).text();
    assert.match(html, /<title>Homebase v2<\/title>/, p);
    assert.doesNotMatch(html, /placeholder/);
  }
  assert.equal(titleForPath('/v2/finance'), 'Homebase v2');
  assert.ok(isV2Path('/v2') && isV2Path('/v2/x') && !isV2Path('/v22'));
  assert.match(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /<title>Homebase v2<\/title>/);
});

test('POST /api/oura/sync: unconfigured returns configured:false with setup help, no network calls', async () => {
  ouraCalls = [];
  const r = await post('/api/oura/sync');
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.equal(b.success, false);
  assert.equal(b.configured, false);
  assert.equal(b.message, NOT_CONFIGURED_MESSAGE);
  assert.match(b.message, /OURA_ACCESS_TOKEN/);
  assert.equal(ouraCalls.length, 0);
});

test('Oura sync (configured via env, mocked fetch): upserts by date idempotently and never leaks the token', async () => {
  const token = 'test-token-not-real';
  const sync = createOuraSync({ db, env: { OURA_ACCESS_TOKEN: token, OURA_API_BASE: 'https://oura.test' }, fetchImpl: ouraFetch });
  ouraCalls = []; ouraMode = 'ok';
  const count = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
  const before = [count('oura_sleep'), count('oura_readiness'), count('oura_activity')];
  const first = await sync();
  assert.equal(first.status, 200);
  assert.equal(first.body.success, true);
  assert.deepEqual(first.body.saved_records, { sleep: 1, readiness: 1, activity: 1 });
  assert.ok(ouraCalls.every((c) => c.auth === `Bearer ${token}`));
  assert.ok(ouraCalls.some((c) => c.path === '/v2/usercollection/daily_readiness'));
  const night = day(1); // sleep session of Oura day D is stored under the night it started (D - 1)
  assert.equal(db.prepare('SELECT score FROM oura_sleep WHERE date=?').get(night).score, 84);
  assert.equal(db.prepare('SELECT resting_heart_rate r FROM oura_readiness WHERE date=?').get(day(1)).r, 60);
  const mid = [count('oura_sleep'), count('oura_readiness'), count('oura_activity')];
  assert.ok(mid.every((n, i) => n <= before[i] + 1));
  const second = await sync();
  assert.equal(second.status, 200);
  assert.deepEqual([count('oura_sleep'), count('oura_readiness'), count('oura_activity')], mid); // no duplicate rows
  assert.ok(!JSON.stringify([first, second]).includes(token));
});

test('Oura sync: rejected token yields a fixed auth_expired message (no token echoed)', async () => {
  ouraMode = '401';
  const sync = createOuraSync({ db, env: { OURA_ACCESS_TOKEN: 'secret-xyz' }, fetchImpl: ouraFetch });
  const r = await sync();
  ouraMode = 'ok';
  assert.equal(r.status, 401);
  assert.equal(r.body.code, 'auth_expired');
  assert.ok(!JSON.stringify(r).includes('secret-xyz'));
});

test('latest snapshot: priority per date, newest date, MMM d, yyyy format', async () => {
  const snaps = [
    { date: '2026-12-27', time_horizon: 'daily' },
    { date: '2026-12-28', time_horizon: 'monthly' },
    { date: '2026-12-28', time_horizon: 'daily' },
  ];
  const s = latestDisplaySnapshot(snaps);
  assert.deepEqual([s.date, s.time_horizon], ['2026-12-28', 'daily']);
  assert.equal(formatSnapshotDate(s), 'Dec 28, 2026');
  assert.equal(formatSnapshotDate({ date: '2026-03-04' }), 'Mar 4, 2026');
  assert.equal(formatSnapshotDate({ date: '2026-02-31' }), null);
  assert.equal(formatSnapshotDate(null), null);
  assert.equal(latestDisplaySnapshot([]), null);
  const api = await j('/api/entities/FinanceSnapshot?sort=-date,-created_date&limit=500');
  assert.match(formatSnapshotDate(latestDisplaySnapshot(api)), /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/);
});

test('duplicate detection: same-date, cross-date, recurring skipped; CSV export', () => {
  const tx = (id, date, merchant, amount, created, extra = {}) => ({ id, date, merchant, amount, created_date: created, ...extra });
  const { ids, groups } = reviewDuplicates([
    tx('a', '2026-12-05', 'Cafe', 5, '1'), tx('b', '2026-12-05', 'Cafe', 5, '2'),      // TRUE_DUP
    tx('c', '2026-12-09', 'Deli, "Main"', 9.5, '1'), tx('d', '2026-12-10', 'deli, "main"', 9.5, '2'), // CROSS_DATE
    tx('e', '2026-12-03', 'Gym', 55, '1', { lane: 'recurring' }), tx('f', '2026-12-20', 'Gym', 55, '2', { lane: 'recurring' }), // skipped
    tx('i', '2026-12-01', 'Payroll', 3850, '1', { type: 'income' }), tx('k', '2026-12-15', 'Payroll', 3850, '2', { type: 'income' }), // income skipped
    tx('g', '2026-12-05', 'Other', 6, '1'), tx('h', '2026-11-05', 'Cafe', 5, '1'),   // unique / other month
  ]);
  assert.deepEqual([...ids].sort(), ['a', 'b', 'c', 'd']);
  assert.deepEqual(groups.map((g) => g.type).sort(), ['CROSS_DATE', 'TRUE_DUP']);
  const csv = duplicateReviewCsv(groups).split('\n');
  assert.equal(csv[0].split(',')[0], 'group_type');
  assert.match(csv[1], /^TRUE_DUP,2026-12,2026-12-05\|5\.00,2026-12-05,Cafe,5,a,1,KEEP \(oldest\)/);
  assert.match(csv[2], /EXCLUDE$/);
  assert.match(csv[3], /^CROSS_DATE.*"Deli, ""Main"""/);
  assert.match(csv[3], /LIKELY LEGIT \(review\)$/);
});

test('seed data contains intentional duplicates; headline balances unchanged', async () => {
  const txs = await j('/api/entities/FinancialTransaction?limit=5000');
  const { ids, groups } = reviewDuplicates(txs);
  const trueDups = groups.filter((g) => g.type === 'TRUE_DUP');
  assert.ok(trueDups.length >= 2 && trueDups.length <= 3, `true dup groups=${trueDups.length}`);
  assert.equal(ids.size, trueDups.length * 2); // no cross-date false positives (e.g. paychecks)
  assert.equal(groups.length, trueDups.length);
  const [s] = await j('/api/entities/FinanceSnapshot?sort=-date&limit=1');
  assert.equal(s.cash_balance + s.invested_balance, 142800);
  assert.equal(s.cash_balance + s.invested_balance - s.total_debt, 130400);
});

test('transaction edit (date + amount) and delete endpoint', async () => {
  const txs = await j('/api/entities/FinancialTransaction?limit=5000');
  const { groups } = reviewDuplicates(txs);
  const [keep, extra] = groups.find((g) => g.type === 'TRUE_DUP').rows;
  const patched = await (await fetch(`${base}/api/entities/FinancialTransaction/${extra.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: '2026-01-02', amount: 12.34 }),
  })).json();
  assert.equal(patched.date, '2026-01-02');
  assert.equal(patched.amount, 12.34);
  const del = await fetch(`${base}/api/entities/FinancialTransaction/${extra.id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.equal((await fetch(`${base}/api/entities/FinancialTransaction/${extra.id}`)).status, 404);
  assert.equal((await fetch(`${base}/api/entities/FinancialTransaction/${extra.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await fetch(`${base}/api/entities/FinancialTransaction/${keep.id}`)).status, 200);
});

test('netWorthTrend: totalAssets = cash + invested (debt excluded), netWorth unchanged', () => {
  const snaps = [
    // Two dates, both daily; newest snapshot per date wins.
    { date: '2026-01-02', time_horizon: 'daily', created_date: '2026-01-02T09:00:00Z', cash_balance: 1000, invested_balance: 5000, total_debt: 2000, account_balances: [] },
    { date: '2026-01-01', time_horizon: 'daily', created_date: '2026-01-01T09:00:00Z', cash_balance: 0, invested_balance: 0, total_debt: 0,
      account_balances: [{ balance: 800 }, { balance: -300 }] },
    // Non-daily snapshot is ignored.
    { date: '2026-01-03', time_horizon: 'monthly', created_date: '2026-01-03T09:00:00Z', cash_balance: 9999, invested_balance: 0, total_debt: 0, account_balances: [] },
  ];
  const trend = netWorthTrend(snaps);
  assert.deepEqual(trend, [
    // Derived from account_balances: cash 800 (positive), debt 300, invested 0.
    { date: '2026-01-01', netWorth: 500, totalAssets: 800 },
    { date: '2026-01-02', netWorth: 4000, totalAssets: 6000 },
  ]);
});
