// Data layer for /v2. Loads via GET; writes only happen from explicit user actions (edit drawer / import) via the local API (see api.js).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatSnapshotDate, latestDisplaySnapshot } from './finance.js';

const SOURCES = {
  snapshots: 'FinanceSnapshot?sort=-date,-created_date&limit=500',
  accounts: 'Account?limit=200',
  txs: 'FinancialTransaction?sort=-date&limit=5000',
  readiness: 'OuraReadiness?sort=-date&limit=60',
  sleep: 'OuraSleep?sort=-date&limit=60',
  activity: 'OuraActivity?sort=-date&limit=60',
  daylogs: 'DayLog?sort=-date&limit=30',
  protocols: 'Protocol?limit=100',
  labs: 'LabResult?sort=-collection_date&limit=5000',
  labPanels: 'LabPanel?limit=200',
};

// Classic panel order + fallback descriptions (mirrors src/components/labs/PanelManager.jsx)
const PANEL_ORDER = [
  ['Lipid Panel', 'Cholesterol and triglyceride levels'],
  ['Hormone Panel', 'Hormone levels'],
  ['Thyroid Function', 'Thyroid hormone levels'],
  ['Metabolic Panel', 'Basic metabolic function'],
  ['Liver Function', 'Liver enzymes and function'],
  ['Kidney Function', 'Kidney health markers'],
  ['Complete Blood Count', 'Blood cell counts'],
  ['Electrolytes', 'Electrolyte balance'],
  ['Vitamins & Minerals', 'Essential nutrient levels'],
];

let cache;
function loadAll() {
  if (!cache) {
    const keys = Object.keys(SOURCES);
    cache = Promise.all(
      keys.map((k) =>
        fetch(`/api/entities/${SOURCES[k]}`, { method: 'GET' })
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${k}: HTTP ${r.status}`))))
          .then((v) => ({ k, v: Array.isArray(v) ? v : [] }))
          .catch((e) => ({ k, v: [], err: e.message }))
      )
    ).then((res) => {
      const data = {};
      const errors = [];
      res.forEach(({ k, v, err }) => { data[k] = v; if (err) errors.push(err); });
      return { data, errors };
    });
  }
  return cache;
}

export function useV2Data() {
  const [state, setState] = useState({ loading: true, data: null, errors: [] });
  useEffect(() => {
    let live = true;
    const pending = loadAll();
    pending.then((r) => live && cache === pending && setState({ loading: false, ...r }));
    return () => { live = false; };
  }, []);
  // Invalidate the cache and refetch everything (used after an import).
  const reload = useCallback(async () => {
    cache = undefined;
    const pending = loadAll();
    const r = await pending;
    if (cache === pending) setState({ loading: false, ...r });
    return r;
  }, []);
  const derived = useMemo(() => (state.data ? derive(state.data) : null), [state.data]);
  return { loading: state.loading, errors: state.errors, d: derived, reload };
}

// First name of the (fictional) persona, from GET /api/profile. Falls back to a neutral greeting.
export function useFirstName() {
  const [name, setName] = useState('');
  useEffect(() => {
    let live = true;
    fetch('/api/profile').then((r) => (r.ok ? r.json() : null)).then((j) => live && j && setName(j.first_name || '')).catch(() => {});
    return () => { live = false; };
  }, []);
  return name;
}

/* ---------- formatting (missing => em dash, never invented) ---------- */
export const DASH = '—';
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
export const money = (n, dp = 0) =>
  isNum(n) ? (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }) : DASH;
export const num = (n, dp = 0) => (isNum(n) ? n.toLocaleString('en-US', { maximumFractionDigits: dp }) : DASH);
export const hm = (sec) => {
  if (!isNum(sec)) return DASH;
  const m = Math.round(sec / 60);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fdate = (s, withYear = true) => {
  if (!s) return DASH;
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return DASH;
  return `${MON[m - 1]} ${d}${withYear ? `, ${y}` : ''}`;
};

/* ---------- next lab due (pure) ---------- */
export const LAB_INTERVAL_MONTHS = 3;
export const LAB_SOON_DAYS = 14;
export const LAB_ACCENT = { ok: '#22D3EE', soon: '#FBBF24', overdue: '#FB7185' };
const DAY_MS = 86400000;
const parseYmd = (s) => {
  const [y, m, d] = String(s || '').slice(0, 10).split('-').map(Number);
  return y && m && d ? { y, m, d } : null;
};
// Local-calendar math only: never `new Date('YYYY-MM-DD')` (parsed as UTC).
export const nextLabDue = (latestDate, today = new Date()) => {
  const p = parseYmd(latestDate);
  if (!p) return null;
  const total = p.m - 1 + LAB_INTERVAL_MONTHS;
  const ny = p.y + Math.floor(total / 12);
  const nm = (total % 12) + 1; // 1-based
  const lastDay = new Date(ny, nm, 0).getDate(); // day 0 of next month = last day of nm
  const nd = Math.min(p.d, lastDay);
  const dueDate = `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
  // Whole calendar days via UTC-anchored midnights: immune to DST offsets.
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const dueUtc = Date.UTC(ny, nm - 1, nd);
  const days = Math.round((dueUtc - todayUtc) / DAY_MS);
  const status = days < 0 ? 'overdue' : days <= LAB_SOON_DAYS ? 'soon' : 'ok';
  const countdown =
    days === 0 ? 'Due today'
    : days > 0 ? `in ${days} ${days === 1 ? 'day' : 'days'}`
    : `Overdue by ${-days} ${-days === 1 ? 'day' : 'days'}`;
  return { dueDate, days, status, countdown, color: LAB_ACCENT[status], sourceDate: String(latestDate).slice(0, 10) };
};

/* ---------- lab marker aliases ---------- */
// alias test_name -> canonical test_name. Each pair was checked against units, reference ranges and dates in
// LabResult (same analyte reported under a different lab/LOINC-style name). Matching is case-insensitive.
// Deliberately NOT here: % vs absolute differentials (Basophils vs Absolute Basophils, Eos, Lymphs),
// LDL vs LDL subfractions, T4 vs T4 Free, Magnesium vs Magnesium Rbc, IGF-1 vs its Z-score, Eag vs A1c,
// Immature Grans vs Immature Granulocytes (%), and two rows that mix analytes under one name:
// 'Alp Serpl-ccnc' (one row is really ALT) and 'Basophils/leuk Nfr Bld Auto' (one row equals Eosinophils).
export const LAB_ALIASES = {
  'Thyroid Peroxidase Ab': 'Thyroid Peroxidase Antibodies',
  'A/g Ratio': 'Albumin/globulin Ratio',
  'Albumin/glob Serpl': 'Albumin/globulin Ratio',
  'ApoB': 'Apolipoprotein B',
  'Bun/creat Serpl': 'BUN/Creatinine Ratio',
  'DHEA-S': 'Dhea Sulfate',
  'Shbg': 'Sex Hormone Binding Globulin',
  'Prostate Specific Ag': 'PSA',
  'Thyroglobulin Antibody': 'Thyroglobulin Antibodies',
  'Thyroglob Ab Serpl-acnc': 'Thyroglobulin Antibodies',
  'T4,free': 'T4, Free',
  'Triiodothyronine, Free': 'T3, Free',
  'T3reverse Serpl-mcnc': 'T3 Reverse, Lc/ms/ms',
  'Igf-i Serpl-mcnc': 'Igf 1, Lc/ms',
  'Igf-i Z-score Serpl': 'Z Score',
  'Androstanolone Serpl-mcnc': 'Dihydrotestosterone, Lc/ms/ms',
  'Free Testosterone': 'Testosterone, Free',
  'Testost Free Serpl-mcnc': 'Testosterone, Free',
  'Testost Serpl-mcnc': 'Testosterone, Total, Males, Ia',
  'Vitamin D, 25-oh, Total, Ia': 'Vitamin D',
  'Iron Bind.cap.': 'Iron Binding Capacity',
  'Iron Saturation': '% Saturation',
  'C-reactive Protein, Cardiac': 'Hs Crp',
  'Hgb Bld-mcnc': 'Hemoglobin',
  'Hct Vfr Bld Auto': 'Hematocrit',
  'Bilirub Serpl-mcnc': 'Bilirubin',
  'Prot Serpl-mcnc': 'Total Protein',
  'Co2 Serpl-scnc': 'Carbon Dioxide',
  'Rdw Rbc Auto-rto': 'Rdw',
  'Platelet # Bld Auto': 'Platelet Count',
  'Pmv Bld Rees-ecker': 'Mpv',
  'Baso': 'Absolute Basophils',
  'Lymphocytes # Bld Auto': 'Absolute Lymphocytes',
  'Neutrophils # Bld Auto': 'Absolute Neutrophils',
  'Monocytes # Bld Auto': 'Absolute Monocytes',
  'Eosinophil # Bld Auto': 'Absolute Eosinophils',
  'Basos': 'Basophils',
};
const ALIAS_LC = new Map(Object.entries(LAB_ALIASES).map(([a, c]) => [a.toLowerCase(), c]));
// Canonical display name for any lab test name (canonical names and unknown names pass through unchanged).
export const canonicalTestName = (name) => {
  if (typeof name !== 'string') return name;
  return ALIAS_LC.get(name.trim().toLowerCase()) ?? name;
};
const canonKey = (name) => String(canonicalTestName(name)).trim().toLowerCase();

/* ---------- derivations ---------- */
const byDateDesc = (key) => (a, b) => String(b[key] || '').localeCompare(String(a[key] || ''));
const latestWith = (rows, key) => {
  const r = rows.find((x) => x[key] !== null && x[key] !== undefined);
  return r ? { value: r[key], date: r.date } : { value: null, date: null };
};
export const flagOf = (f) => String(f || '').toLowerCase();
export const isFlagged = (f) => ['high', 'low', 'critical'].includes(flagOf(f));

// Mirrors getLatestSnapshot in src/pages/Finance.jsx
function latestSnapshot(snaps) {
  if (!snaps.length) return null;
  const pri = { daily: 3, weekly: 2, monthly: 1 };
  const real = (s) => (s.cash_balance && s.cash_balance !== 0) || (s.total_debt && s.total_debt !== 0);
  const pool = snaps.filter(real);
  const src = pool.length ? pool : snaps;
  return [...src].sort((a, b) => {
    const dc = new Date(b.date).getTime() - new Date(a.date).getTime();
    return dc !== 0 ? dc : (pri[b.time_horizon] || 0) - (pri[a.time_horizon] || 0);
  })[0];
}

// Mirrors the "Net Worth Trend (30d)" series in src/pages/MasterDashboard.jsx (finance useMemo).
// v1 gets FinanceSnapshot.list() in created_date DESC order; the dedupe tie-break depends on it.
export function netWorthTrend(snaps) {
  const acctCash = (s) => {
    if (s?.cash_balance != null && s.cash_balance !== 0) return s.cash_balance;
    return (s?.account_balances || []).reduce((sum, a) => sum + (a.balance > 0 ? a.balance : 0), 0);
  };
  const acctDebt = (s) => {
    if (s?.total_debt != null && s.total_debt !== 0) return s.total_debt;
    return (s?.account_balances || []).reduce((sum, a) => sum + (a.balance < 0 ? Math.abs(a.balance) : 0), 0);
  };
  const acctInvested = (s) => s?.invested_balance || 0;
  const hasData = (s) => !!s && (acctCash(s) !== 0 || acctInvested(s) !== 0 || acctDebt(s) !== 0);

  const createdDesc = (a, b) => {
    const ca = String(a.created_date ?? ''), cb = String(b.created_date ?? '');
    return ca < cb ? 1 : ca > cb ? -1 : 0;
  };
  const byDate = new Map();
  [...snaps].sort(createdDesc).filter((s) => s.time_horizon === 'daily').forEach((s) => {
    if (!s?.date) return;
    const prev = byDate.get(s.date);
    if (!prev || (s.account_balances?.length || 0) > (prev.account_balances?.length || 0)) byDate.set(s.date, s);
  });
  return [...byDate.values()]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .filter(hasData)
    .slice(0, 30)
    .reverse()
    .map((s) => ({
      date: s.date,
      netWorth: acctCash(s) + acctInvested(s) - acctDebt(s),
      totalAssets: acctCash(s) + acctInvested(s),
    }));
}

function derive(raw) {
  const snaps = raw.snapshots;
  const snap = latestSnapshot(snaps);

  // trend: one real-cash snapshot per date (daily preferred), ascending
  const pri = { daily: 3, weekly: 2, monthly: 1 };
  const perDate = new Map();
  snaps.filter((s) => s.cash_balance && s.cash_balance !== 0).forEach((s) => {
    const cur = perDate.get(s.date);
    if (!cur || (pri[s.time_horizon] || 0) > (pri[cur.time_horizon] || 0)) perDate.set(s.date, s);
  });
  const trend = [...perDate.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => ({
      date: s.date, cash: s.cash_balance, invested: s.invested_balance, debt: s.total_debt,
      netWorth: (s.cash_balance ?? 0) + (s.invested_balance ?? 0) - (s.total_debt ?? 0),
    }));

  const readiness = [...raw.readiness].sort(byDateDesc('date'));
  const sleep = [...raw.sleep].sort(byDateDesc('date'));
  const activity = [...raw.activity].sort(byDateDesc('date'));
  const daylogs = [...raw.daylogs].sort(byDateDesc('date'));

  const bio = {
    readiness: latestWith(readiness, 'score'),
    rhr: latestWith(readiness, 'resting_heart_rate'),
    sleepScore: latestWith(sleep, 'score'),
    sleepEff: latestWith(sleep, 'efficiency'),
    sleepDur: latestWith(sleep, 'total_sleep_duration'),
    hrv: latestWith(sleep, 'average_hrv'),
    sleepHr: latestWith(sleep, 'average_heart_rate'),
    deep: latestWith(sleep, 'deep_sleep_duration'),
    rem: latestWith(sleep, 'rem_sleep_duration'),
    activityScore: latestWith(activity, 'score'),
    steps: latestWith(activity, 'steps'),
    cals: latestWith(activity, 'active_calories'),
  };

  // merged daily series for charts (ascending, last 30 days present)
  const days = new Map();
  const put = (date, patch) => days.set(date, { date, ...(days.get(date) || {}), ...patch });
  readiness.forEach((r) => put(r.date, { readiness: r.score, rhr: r.resting_heart_rate }));
  sleep.forEach((r) => put(r.date, { sleepScore: r.score, sleepHrs: isNum(r.total_sleep_duration) ? +(r.total_sleep_duration / 3600).toFixed(2) : null, hrv: r.average_hrv }));
  activity.forEach((r) => put(r.date, { activity: r.score, steps: r.steps }));
  const series = [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-30);

  // labs: latest per marker
  // every row is re-keyed to its canonical test_name; the lab's original name stays in source_test_name
  // placeholder rows (notes === "PENDING", case-insensitive) are not results and are excluded from every lab derivation
  const isPlaceholder = (l) => String(l.notes ?? '').trim().toLowerCase() === 'pending';
  const labs = raw.labs.filter((l) => !isPlaceholder(l)).map((l) => {
    const c = canonicalTestName(l.test_name);
    return c === l.test_name ? l : { ...l, test_name: c, source_test_name: l.test_name };
  });
  const latestBy = new Map();
  labs.forEach((l) => {
    if (!l.test_name) return;
    const cur = latestBy.get(l.test_name);
    if (!cur || String(l.collection_date || '') > String(cur.collection_date || '')) latestBy.set(l.test_name, l);
  });
  // full history per marker (ascending by draw date) for the detail drawer; grouped by exact test_name like classic LabTrends
  const history = new Map();
  labs.forEach((l) => {
    if (!l.test_name) return;
    if (!history.has(l.test_name)) history.set(l.test_name, []);
    history.get(l.test_name).push(l);
  });
  // Drop cross-alias duplicates (same draw reported under two lab names with identical value and equivalent unit).
  // Order-independent: per (date, value, unit) the winning source name is the canonical name if present, else the
  // alphabetically first alias. Only rows from losing source names are dropped, so same-name repeat draws survive.
  const unitKey = (u) => String(u ?? '').trim().toLowerCase().replace(/[µμ]/g, 'u').replace(/^mcg/, 'ug');
  const srcOf = (l) => l.source_test_name ?? l.test_name;
  history.forEach((arr, name) => {
    const groups = new Map();
    arr.forEach((l) => {
      const k = JSON.stringify([l.collection_date, l.result_value, unitKey(l.result_unit)]);
      if (!groups.has(k)) groups.set(k, new Set());
      groups.get(k).add(srcOf(l));
    });
    const winner = new Map();
    groups.forEach((srcs, k) => {
      if (srcs.size < 2) return;
      winner.set(k, srcs.has(name) ? name : [...srcs].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()) || a.localeCompare(b))[0]);
    });
    history.set(name, arr.filter((l) => {
      const w = winner.get(JSON.stringify([l.collection_date, l.result_value, unitKey(l.result_unit)]));
      return w === undefined || w === srcOf(l);
    }));
  });
  history.forEach((arr) => arr.sort((a, b) => String(a.collection_date || '').localeCompare(String(b.collection_date || ''))));
  const markers = [...latestBy.values()].sort((a, b) => a.test_name.localeCompare(b.test_name));
  const sev = (l) => {
    const v = Number(l.result_value), lo = Number(l.reference_range_low), hi = Number(l.reference_range_high);
    if (!Number.isFinite(v)) return 0;
    if (flagOf(l.flag) === 'high' && Number.isFinite(hi) && hi > 0) return (v - hi) / hi;
    if (flagOf(l.flag) === 'low' && Number.isFinite(lo) && lo > 0) return (lo - v) / lo;
    return 0;
  };
  const flagged = markers.filter((l) => isFlagged(l.flag)).sort((a, b) => sev(b) - sev(a));
  const latestLabDate = labs.reduce((m, l) => (l.collection_date && l.collection_date > m ? l.collection_date : m), '') || null;

  const saved = Array.isArray(raw.labPanels) ? raw.labPanels : [];
  const toNames = (p) => (Array.isArray(p?.test_names) ? p.test_names.filter(Boolean) : []);
  const predefined = PANEL_ORDER.map(([name, desc]) => {
    const rec = saved.find((p) => p.panel_name === name);
    return { name, description: rec?.description || desc, testNames: toNames(rec), keep: !!rec };
  }).filter((p) => p.keep);
  const extras = saved
    .filter((p) => p.panel_name && !PANEL_ORDER.some(([n]) => n === p.panel_name) && toNames(p).length)
    .map((p) => ({ name: p.panel_name, description: p.description || '', testNames: toNames(p) }));
  const panels = [...predefined, ...extras].map(({ name, description, testNames: rawNames }) => {
    // saved names may be canonical or alias: compare canonical forms on both sides; expose canonical, de-duplicated names
    const keys = new Set(rawNames.map(canonKey));
    const testNames = [...new Map(rawNames.map((t) => [canonKey(t), canonicalTestName(t)])).values()];
    const pm = markers.filter((m) => keys.has(canonKey(m.test_name)));
    const latestDate = pm.reduce((m, l) => (l.collection_date && String(l.collection_date) > m ? String(l.collection_date) : m), '') || null;
    return { name, description, testNames, markers: pm, markerCount: testNames.length, flaggedCount: pm.filter((m) => isFlagged(m.flag)).length, latestDate };
  });

  const protocols = raw.protocols.filter((p) => String(p.status || '').toLowerCase() === 'active');

  return {
    snap, trend, netWorthTrend: netWorthTrend(snaps), bio, series, daylogs,
    accounts: raw.accounts,
    txs: raw.txs, // includes ledger-excluded rows: the Finance view filters them (duplicate review needs them)
    latestSnapshotDate: formatSnapshotDate(latestDisplaySnapshot(snaps)),
    labs: { markers, history, flagged, total: labs.length, unique: latestBy.size, latestDate: latestLabDate, panels },
    protocols,
    snapCount: snaps.length,
  };
}
