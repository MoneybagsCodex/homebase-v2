// Seeds a database with 100% synthetic demo data for the fictional persona "Alex Rivera".
// Deterministic (seeded PRNG); all dates are relative to "today" so the demo always looks fresh.
import { ensureSchema, isEmpty } from './db.js';
import { setMeta, upsertItems, normalizeItem } from './radar.js';
import * as D from './seedData.js';

const TARGET = { cash: 48300, invested: 94500, debt: 12400 }; // => assets 142,800 / net worth 130,400

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (base, n) => { const d = new Date(base); d.setDate(d.getDate() - n); return d; };
const r2 = (n) => Math.round(n * 100) / 100;
const J = (v) => (v === undefined || v === null ? null : JSON.stringify(v));

export function seedDatabase(db, { today = new Date(), force = false } = {}) {
  ensureSchema(db);
  if (!force && !isEmpty(db)) return { seeded: false };
  const rand = rng(20260102);
  const now = new Date().toISOString();
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const ids = { n: 0 };
  const id = (p) => `${p}_${String(++ids.n).padStart(5, '0')}`;
  const ins = (table, row) => {
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map((c) => '@' + c).join(',')})`).run(row);
  };
  const stamp = { created_date: now, updated_date: now };

  db.transaction(() => {
    if (force) {
      for (const t of ['accounts', 'finance_snapshots', 'transactions', 'oura_readiness', 'oura_sleep', 'oura_activity', 'day_logs', 'protocols',
        'lab_results', 'lab_panels', 'agent_plans', 'agent_routines', 'agent_usage_daily', 'radar_items', 'radar_meta', 'app_settings']) db.exec(`DELETE FROM ${t}`);
    }

    // ---------- persona ----------
    for (const [k, v] of Object.entries(D.PERSONA)) db.prepare('INSERT OR REPLACE INTO app_settings (key,value) VALUES (?,?)').run('persona_' + k, v);

    // ---------- accounts (sum to the target balances) ----------
    const ACCTS = [
      ['Everyday Checking', 'checking', 12300, null, null, null],
      ['High-Yield Savings', 'savings', 36000, 4.1, null, null],
      ['Brokerage Account', 'brokerage', 52400, null, null, null],
      ['Retirement IRA', 'retirement', 42100, null, null, null],
      ['Rewards Credit Card', 'credit_card', 3150, 22.9, 95, 8000],
      ['Travel Credit Card', 'credit_card', 1250, 19.9, 40, 5000],
      ['Auto Loan', 'loan', 8000, 5.4, 310, null],
    ];
    const acctId = {};
    for (const [name, type, bal, apr, minp, limit] of ACCTS) {
      acctId[name] = id('acct');
      ins('accounts', { id: acctId[name], account_name: name, account_type: type, current_balance: bal, interest_rate: apr, minimum_payment: minp, credit_limit: limit, status: 'active', ...stamp });
    }
    const checking = acctId['Everyday Checking'], card = acctId['Rewards Credit Card'];

    // ---------- transactions: 120 days ----------
    const txs = [];
    const add = (k, merchant, amount, lane, desc, type = 'expense', account = card, tags) => {
      const date = ymd(daysAgo(base, k));
      txs.push({ id: id('tx'), external_id: null, date, type, amount: r2(amount), merchant, description: desc, notes: null, account_id: account, lane,
        is_seasonal: 0, excluded_from_ledger: 0, tags: J(tags || [desc]), ...stamp });
    };
    for (let k = 0; k <= 120; k++) {
      const d = daysAgo(base, k); const dom = d.getDate(); const dow = d.getDay();
      if (dom === 1) { add(k, 'Bayview Apartments', 2950, 'structural', 'Rent', 'expense', checking); add(k, 'Acme Robotics Payroll', 3850, 'income', 'Paycheck', 'income', checking); }
      if (dom === 15) add(k, 'Acme Robotics Payroll', 3850, 'income', 'Paycheck', 'income', checking);
      if (dom === 5) add(k, 'Golden State Insurance', 148, 'structural', 'Insurance', 'expense', checking);
      if (dom === 8) add(k, 'PowerGrid Utilities', 82 + Math.floor(rand() * 24), 'structural', 'Utilities', 'expense', checking);
      if (dom === 3) { add(k, 'Summit Gym', 55, 'recurring', 'Fitness'); add(k, 'Metro Transit Pass', 85, 'recurring', 'Transit'); }
      if (dom === 10) { add(k, 'CloudHost Pro', 24, 'systemic', 'Software subscription'); add(k, 'Notebook AI Plus', 20, 'systemic', 'Software subscription'); }
      if (dom === 12) { add(k, 'VPN Shield', 11.99, 'systemic', 'Software subscription'); add(k, 'Streamly', 15.49, 'behavioral', 'Entertainment'); }
      if (dom === 20) add(k, 'Transfer to Savings', 500, 'transfer', 'Transfer', 'expense', checking);
      if (k % 4 === 0) add(k, 'Fresh Market Grocery', 58 + rand() * 62, 'recurring', 'Groceries');
      if (dow >= 1 && dow <= 5 && rand() < 0.7) add(k, 'Corner Coffee', 4.5 + rand() * 4, 'behavioral', 'Dining');
      if (rand() < 0.16) add(k, 'Tasty Thai Kitchen', 26 + rand() * 38, 'behavioral', 'Dining');
      if (rand() < 0.08) add(k, 'Ride Share Co', 13 + rand() * 20, 'behavioral', 'Transportation');
      if (rand() < 0.06) add(k, 'Shopmart Online', 24 + rand() * 70, 'behavioral', 'Shopping');
      if (rand() < 0.04) add(k, 'Page & Ink Books', 18 + rand() * 22, 'behavioral', 'Shopping');
      if (rand() < 0.05) add(k, 'Citywide Pharmacy', 14 + rand() * 30, 'recurring', 'Pharmacy');
    }
    // Intentional synthetic duplicates (same date + amount, e.g. a double-posted charge) so the Finance
    // "possible duplicates" review/cleanup tool has something to show. The second copy is created later.
    for (const [k, merchant, amount, lane, desc] of [
      [6, 'Shopmart Online', 42.18, 'behavioral', 'Shopping'],
      [14, 'Page & Ink Books', 27.4, 'behavioral', 'Shopping'],
      [20, 'Tasty Thai Kitchen', 38.5, 'behavioral', 'Dining'],
    ]) {
      add(k, merchant, amount, lane, desc);
      add(k, merchant, amount, lane, desc);
      txs[txs.length - 1].created_date = new Date(Date.parse(now) + 60_000).toISOString();
    }
    for (const t of txs) ins('transactions', t);

    // ---------- snapshots ----------
    const burn = { behavioral: 0, recurring: 0, systemic: 0, structural: 0 };
    const dayBurn = (dateStr) => {
      const out = { behavioral: 0, recurring: 0, systemic: 0, structural: 0 };
      for (const t of txs) if (t.date === dateStr && t.type === 'expense' && out[t.lane] !== undefined) out[t.lane] += t.amount;
      return out;
    };
    const mtd = (dateStr) => {
      const m = dateStr.slice(0, 7); const o = { ...burn };
      for (const k of Object.keys(o)) o[k] = 0;
      for (const t of txs) if (t.date.slice(0, 7) === m && t.date <= dateStr && t.type === 'expense' && o[t.lane] !== undefined) o[t.lane] += t.amount;
      return o;
    };
    const level = (k) => {
      const noise = k === 0 ? 0 : 1;
      return {
        cash: Math.round(TARGET.cash * (1 - 0.0008 * k) + noise * (Math.sin(k * 1.7) * 380 + (rand() - 0.5) * 200)),
        invested: Math.round(TARGET.invested * (1 - 0.0016 * k) + noise * (Math.sin(k * 0.9) * 900 + (rand() - 0.5) * 500)),
        debt: Math.round(TARGET.debt + 18 * k + noise * (Math.sin(k * 2.3) * 90 + (rand() - 0.5) * 60)),
      };
    };
    const snap = (k, horizon, withBurn) => {
      const date = ymd(daysAgo(base, k)); const L = level(k);
      const row = {
        id: id('snap'), date, time_horizon: horizon, confidence_level: horizon === 'daily' ? 'pending' : horizon === 'weekly' ? 'provisional' : 'confirmed',
        cash_balance: L.cash, invested_balance: L.invested, total_debt: L.debt, free_liquid_cash: L.cash - L.debt, ...stamp,
      };
      if (withBurn) {
        const dB = dayBurn(date), m = mtd(date);
        Object.assign(row, {
          behavioral_burn: r2(dB.behavioral), recurring_burn: r2(dB.recurring), systemic_burn: r2(dB.systemic), structural_burn: r2(dB.structural),
          total_spend: r2(dB.behavioral + dB.recurring + dB.systemic + dB.structural),
          behavioral_burn_mtd: r2(m.behavioral), recurring_burn_mtd: r2(m.recurring), systemic_burn_mtd: r2(m.systemic), structural_burn_mtd: r2(m.structural),
          total_burn_mtd: r2(m.behavioral + m.recurring + m.systemic + m.structural),
          cfo_verdict: 'Spending is on track; structural costs dominate and behavioral spend is within target.', system_health: 'stable',
        });
      }
      const checkingBal = Math.round(L.cash * (12300 / 48300)), savingsBal = L.cash - checkingBal;
      const brokerBal = Math.round(L.invested * (52400 / 94500)), iraBal = L.invested - brokerBal;
      row.account_balances = J([
        { account_id: acctId['Everyday Checking'], account_name: 'Everyday Checking', balance: checkingBal },
        { account_id: acctId['High-Yield Savings'], account_name: 'High-Yield Savings', balance: savingsBal },
        { account_id: acctId['Brokerage Account'], account_name: 'Brokerage Account', balance: brokerBal },
        { account_id: acctId['Retirement IRA'], account_name: 'Retirement IRA', balance: iraBal },
      ]);
      ins('finance_snapshots', row);
    };
    for (let k = 0; k <= 59; k++) snap(k, 'daily', true);
    for (let k = 63; k <= 364; k += 7) snap(k, 'weekly', false);
    for (let m = 1; m <= 12; m++) { // month-end snapshots
      const end = new Date(base.getFullYear(), base.getMonth() - m + 1, 0);
      const k = Math.round((base - end) / 86400000);
      if (k > 59) snap(k, 'monthly', false);
    }

    // ---------- Oura (30 days; last 60 stored) ----------
    for (let k = 0; k < 60; k++) {
      const date = ymd(daysAgo(base, k)); const wob = Math.sin(k / 3.1);
      ins('oura_readiness', { id: id('rdy'), date, score: Math.round(78 + wob * 7 + (rand() - 0.5) * 8), resting_heart_rate: Math.round(55 - wob * 2 + (rand() - 0.5) * 3),
        temperature_deviation: r2((rand() - 0.5) * 0.6), ...stamp });
      const sleepSec = Math.round((7.2 + Math.sin(k / 2.2) * 0.7 + (rand() - 0.5) * 0.6) * 3600);
      ins('oura_sleep', { id: id('slp'), date, score: Math.round(80 + Math.sin(k / 2.6) * 6 + (rand() - 0.5) * 7), efficiency: Math.round(90 + (rand() - 0.5) * 8),
        total_sleep_duration: sleepSec, deep_sleep_duration: Math.round(sleepSec * (0.17 + rand() * 0.04)), rem_sleep_duration: Math.round(sleepSec * (0.21 + rand() * 0.05)),
        average_hrv: Math.round(62 + wob * 8 + (rand() - 0.5) * 8), average_heart_rate: Math.round(53 + (rand() - 0.5) * 4), ...stamp });
      ins('oura_activity', { id: id('act'), date, score: Math.round(81 + Math.sin(k / 4) * 8 + (rand() - 0.5) * 8), steps: Math.round(8200 + Math.sin(k / 1.9) * 2600 + rand() * 1500),
        active_calories: Math.round(480 + Math.sin(k / 2.4) * 120 + rand() * 80), ...stamp });
    }
    for (let k = 0; k < 14; k++) {
      ins('day_logs', { id: id('log'), date: ymd(daysAgo(base, k)), energy: Math.round(6 + rand() * 3), sleep: r2(6.8 + rand() * 1.4), hrv: Math.round(58 + rand() * 14),
        resting_hr: Math.round(53 + rand() * 4), weight_kg: r2(74.2 - k * 0.03 + (rand() - 0.5) * 0.4), focus: Math.round(6 + rand() * 3), stress: Math.round(2 + rand() * 4),
        notes: null, ...stamp });
    }

    // ---------- protocols ----------
    for (const [name, objective, status, ago] of D.PROTOCOLS) {
      ins('protocols', { id: id('proto'), name, objective, status, start_date: ymd(daysAgo(base, ago)), ...stamp });
    }

    // ---------- labs ----------
    for (const [panel, description, markers] of D.LAB_PANELS) {
      ins('lab_panels', { id: id('panel'), panel_name: panel, description, test_names: J(markers.map((m) => m[0])), ...stamp });
      for (const [name, unit, lo, hi, vals] of markers) {
        vals.forEach((v, i) => {
          const flag = v > hi ? 'High' : v < lo ? 'Low' : 'Normal';
          ins('lab_results', { id: id('lab'), test_name: name, result_value: v, result_unit: unit, reference_range_low: lo, reference_range_high: hi, flag,
            collection_date: ymd(daysAgo(base, D.LAB_DRAW_DAYS_AGO[i])), provider_name: D.LAB_PROVIDER, notes: null, ...stamp });
        });
      }
    }

    // ---------- agents ----------
    D.AGENT_PLANS.forEach(([key, name, description, cost, used, reset], i) =>
      ins('agent_plans', { id: id('plan'), key, name, description, monthly_cost: cost, used_pct: used, reset_note: reset, sort_order: i }));
    D.AGENT_ROUTINES.forEach(([name, route, runs, share, tier, status], i) =>
      ins('agent_routines', { id: id('rt'), name, route, runs_7d: runs, share_pct: share, cost_tier: tier, status, sort_order: i }));
    const P = [18, 22, 15, 27, 31, 24, 19, 35, 40, 28, 22, 33, 30, 26], O = [44, 39, 52, 48, 57, 41, 46, 55, 50, 62, 48, 53, 58, 61];
    P.forEach((p, i) => ins('agent_usage_daily', { date: ymd(daysAgo(base, 13 - i)), primary_units: p, offload_units: O[i] }));
    db.prepare('INSERT OR REPLACE INTO app_settings (key,value) VALUES (?,?)').run('agents_est_saved', D.AGENT_KPIS.est_saved);
    db.prepare('INSERT OR REPLACE INTO app_settings (key,value) VALUES (?,?)').run('agents_est_saved_caption', D.AGENT_KPIS.est_saved_caption);

    // ---------- radar ----------
    const items = D.RADAR_ITEMS.map(([ago, vendor, section, area, decision, title, summary, takeaways, status, reviewed], i) => {
      const date = ymd(daysAgo(base, ago));
      const areaLabel = area ? D.RADAR_GROUPS.tooling_areas.find((a) => a.key === area).label : null;
      const r = normalizeItem({
        id: `demo-radar-${String(i + 1).padStart(3, '0')}`, date, vendor, section, area, area_label: areaLabel, decision, title, summary, takeaways, status,
        release_date: date, kind: 'update',
        evidence: 'Synthetic demo record: no real vendor announcement exists for this item.',
        find_it: 'Example vendor changelog (example.com)',
        next_action: decision === 'Action required' ? 'Review and schedule the change this week.' : decision === 'Worth testing' ? 'Run a small trial and compare results.' : 'No action; revisit next month.',
        source_urls: [`https://example.com/radar/${i + 1}`],
      });
      if (r.error) throw new Error(r.error);
      return { ...r.item, _reviewed: reviewed };
    });
    upsertItems(db, items.map(({ _reviewed, ...rest }) => rest));
    items.forEach((it, i) => { if (it._reviewed) db.prepare('UPDATE radar_items SET reviewed=1, reviewed_at=? WHERE id=?').run(now, it.id); });
    setMeta(db, 'last_scan_date', ymd(base));
    setMeta(db, 'source', 'https://example.com/radar-demo');
    setMeta(db, 'groups', D.RADAR_GROUPS);
    setMeta(db, 'last_scan_at', now); // no last_seen_scan_at => the first visit shows the "unseen scan" highlight
  })();
  return { seeded: true };
}
