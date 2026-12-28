import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Search, FlaskConical, Pill, Radar, Upload, X, ChevronDown, RefreshCw, Download, AlertTriangle } from 'lucide-react';
import { DASH, LAB_INTERVAL_MONTHS, useFirstName, fdate, flagOf, hm, isFlagged, money, nextLabDue, num } from './data';
import { GlowArea, Glass, LANES, Label, Ring, Stat, rowButton } from './ui';
import LabDrawer, { Trend } from './LabDrawer';
import TxDrawer, { LANE_OPTIONS } from './TxDrawer';
import ImportDrawer from './ImportDrawer';
import LabImportDrawer from './LabImportDrawer';
import { nextRadarSchedule } from './radarSchedule';
import { duplicateReviewCsv, reviewDuplicates } from './finance';

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/* ---------- shared blocks ---------- */
/* Vault tile hero: TOTAL ASSETS (+ cash/invested breakdown) on the left, TOTAL DEBT / NET WORTH on the right.
   Own markup (not Stat) so no padding/divider logic can offset a column edge. */
function VaultStat({ tier, label, value, caption, loading }) {
  return (
    <div className={`v2-vault-stat v2-vault-stat-${tier} min-w-0`}>
      <Label>{label}</Label>
      <div className={`v2-num v2-hero-num mt-3 ${loading ? 'v2-skel' : ''}`}>{loading ? DASH : value}</div>
      <div className="text-xs v2-muted mt-2">{caption || ' '}</div>
    </div>
  );
}

function VaultHero({ d, loading }) {
  const s = d?.snap;
  const asOf = s ? `as of ${fdate(s.date)}` : '';
  const cash = n(s?.cash_balance), inv = n(s?.invested_balance), debt = n(s?.total_debt);
  // Sum whenever at least one side is a number; dash only when both are missing.
  const assets = cash != null || inv != null ? (cash ?? 0) + (inv ?? 0) : null;
  const net = cash != null && inv != null && debt != null ? cash + inv - debt : null;
  return (
    <div className="v2-vault-hero grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-6">
      <div className="v2-vault-col min-w-0">
        <VaultStat tier="lead" loading={loading} label="Total assets" value={money(assets)} caption="cash + invested" />
        <div className="v2-vault-breakdown">
          <VaultStat tier="sub" loading={loading} label="Liquid cash" value={money(cash)} caption={asOf} />
          <VaultStat tier="sub" loading={loading} label="Invested balance" value={money(inv)} caption={asOf} />
        </div>
      </div>
      <div className="v2-vault-col v2-vault-col-right min-w-0">
        <VaultStat tier="lead" loading={loading} label="Net worth" value={money(net)} caption="assets − debt" />
        <VaultStat tier="main" loading={loading} label="Total debt" value={money(debt)} caption={asOf} />
      </div>
    </div>
  );
}

function HeroRow({ d, loading, finance, compact }) {
  if (compact) return <VaultHero d={d} loading={loading} />;
  const s = d?.snap;
  const asOf = s ? `as of ${fdate(s.date)}` : '';
  const cash = n(s?.cash_balance), inv = n(s?.invested_balance), debt = n(s?.total_debt);
  const net = cash != null && inv != null && debt != null ? cash + inv - debt : null;
  const layout = 'grid grid-cols-2 md:grid-cols-4 gap-y-8 gap-x-4 md:gap-x-0 md:divide-x md:divide-white/10 py-2';
  return (
    <div className={layout}>
      <Stat loading={loading} label="Liquid Cash" value={money(n(s?.cash_balance))} caption={asOf} />
      <Stat loading={loading} label="Total Debt" value={money(n(s?.total_debt))} caption={asOf} />
      <Stat loading={loading} label="Invested Balance" value={money(n(s?.invested_balance))} caption={asOf} />
      {finance ? (
        <Stat loading={loading} label="Net Worth" value={money(net)} caption="cash + invested − debt" />
      ) : (
        <Stat loading={loading} label="Readiness Score" value={num(n(d?.bio.readiness.value))}
          caption={d?.bio.readiness.date ? `Oura · ${fdate(d.bio.readiness.date)}` : ''} />
      )}
    </div>
  );
}

function BurnLanes({ s }) {
  const rows = LANES.map((l) => ({ ...l, v: n(s?.[l.key]) })).sort((a, b) => (b.v ?? 0) - (a.v ?? 0));
  const max = Math.max(0, ...rows.map((r) => r.v || 0));
  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between pb-2 border-b border-white/10">
        <span className="v2-label">Total burn · MTD</span>
        <span className="v2-num text-lg">{money(n(s?.total_burn_mtd))}</span>
      </div>
      {rows.map((r) => (
        <div key={r.key}>
          <div className="flex items-baseline justify-between mb-2">
            <span className="text-sm v2-soft">{r.name}</span>
            <span className="v2-num text-sm">{money(r.v)}</span>
          </div>
          <div className="v2-track">
            <div className="v2-fill" style={{ width: max > 0 && r.v ? `${Math.max(3, (r.v / max) * 100)}%` : 0, background: r.grad, boxShadow: `0 0 14px ${r.glow}` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Orbit({ d }) {
  const b = d?.bio;
  const hasSleepScore = b && b.sleepScore.value != null;
  return (
    <div className="v2-orbit">
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <Ring value={n(b?.readiness.value)} colors={['#F59E0B', '#FBBF24']} label="Readiness" sub={fdate(b?.readiness.date, false)} size={118} />
        <Ring value={n(hasSleepScore ? b.sleepScore.value : b?.sleepEff.value)} colors={['#CBD5E1', '#E2E8F0']}
          label={hasSleepScore ? 'Sleep' : 'Sleep eff.'} sub={fdate(hasSleepScore ? b.sleepScore.date : b?.sleepEff.date, false)} size={118} />
        <Ring value={n(b?.activityScore.value)} colors={['#F59E0B', '#FDE68A']} label="Activity" sub={fdate(b?.activityScore.date, false)} size={118} />
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-6 mt-9">
        {[
          ['Sleep', hm(n(b?.sleepDur.value)), b?.sleepDur.date],
          ['Steps', num(n(b?.steps.value)), b?.steps.date],
          ['HRV', b?.hrv.value != null ? `${num(n(b.hrv.value))} ms` : DASH, b?.hrv.date],
          ['Resting HR', b?.rhr.value != null ? `${num(n(b.rhr.value))} bpm` : (b?.sleepHr.value != null ? `${num(n(b.sleepHr.value))} bpm` : DASH), b?.rhr.value != null ? b.rhr.date : b?.sleepHr.date],
        ].map(([k, v, dt]) => (
          <div key={k}>
            <Label>{k}</Label>
            <div className="v2-num text-2xl font-light mt-1.5">{v}</div>
            <div className="text-xs v2-muted mt-1">{dt ? fdate(dt) : ' '}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function FlagChip({ l }) {
  const f = flagOf(l.flag);
  return <span className={`v2-chip ${f === 'low' ? 'low' : 'high'}`}>{l.flag}</span>;
}
const rangeOf = (l) => {
  const lo = n(l.reference_range_low), hi = n(l.reference_range_high);
  if (lo != null && hi != null) return `${lo}–${hi}`;
  if (hi != null) return `≤ ${hi}`;
  if (lo != null) return `≥ ${lo}`;
  return DASH;
};

// Why a latest lab result is flagged, derived from that row's own reference range / flag text (never invented)
const flagReason = (l) => {
  const lo = n(l.reference_range_low), hi = n(l.reference_range_high);
  const u = l.result_unit ? ` ${l.result_unit}` : '';
  const f = flagOf(l.flag);
  const v = n(l.result_value);
  if (f === 'high') {
    // value sitting exactly on the bound but flagged High by the lab: say so rather than claim "above"
    if (hi != null && v != null && v === hi) return `At upper limit, flagged High by lab (≤ ${hi}${u})`;
    if (hi != null) return lo != null ? `Above range (${lo}–${hi}${u})` : `Above range (≤ ${hi}${u})`;
    if (lo != null) return `Flagged High (reference ≥ ${lo}${u})`;
  } else if (f === 'low') {
    if (lo != null && v != null && v === lo) return `At lower limit, flagged Low by lab (≥ ${lo}${u})`;
    if (lo != null) return hi != null ? `Below range (${lo}–${hi}${u})` : `Below range (≥ ${lo}${u})`;
    if (hi != null) return `Flagged Low (reference ≤ ${hi}${u})`;
  } else if (rangeOf(l) !== DASH) return `Flagged ${l.flag} (reference ${rangeOf(l)}${u})`;
  return `Flagged ${l.flag || ''} by lab, no numeric reference range on file`.replace('  ', ' ');
};

function FlaggedTile({ loading, flagged, open, onToggle }) {
  const count = flagged?.length;
  return (
    <div className="px-2 md:px-8 first:md:pl-0 min-w-0">
      <button type="button" className={`v2-flagtile ${open ? 'on' : ''}`} aria-expanded={open} aria-controls="v2-flagged-list"
        onClick={onToggle} disabled={loading || !count}>
        <Label>Flagged now <ChevronDown size={13} className="v2-flagtile-chev" aria-hidden="true" /></Label>
        <div className={`v2-num v2-hero-num mt-3 ${loading ? 'v2-skel' : ''}`}>{loading ? DASH : num(count)}</div>
        <div className="text-xs v2-muted mt-2 truncate">latest result per marker</div>
      </button>
    </div>
  );
}

function NextLabDue({ latestDate }) {
  const next = nextLabDue(latestDate);
  if (!next) {
    return (
      <div className="mt-4 pt-4 border-t border-white/10">
        <Label>Next lab due</Label>
        <div className="v2-num text-lg font-light mt-1.5">{DASH}</div>
      </div>
    );
  }
  return (
    <div className="mt-4 pt-4 border-t border-white/10">
      <Label>Next lab due</Label>
      <div className="v2-num text-lg font-light mt-1.5 break-words">{fdate(next.dueDate)}</div>
      <span
        className="inline-flex items-center mt-1.5 px-2.5 py-0.5 rounded-full text-xs whitespace-nowrap border"
        style={{ color: next.color, borderColor: `${next.color}B3`, background: `${next.color}33`, fontWeight: 500 }}
      >
        {next.countdown}
      </span>
      <div className="text-xs v2-muted mt-1.5">{LAB_INTERVAL_MONTHS} mo from {fdate(next.sourceDate)}</div>
    </div>
  );
}

function LabDock({ d }) {
  const L = d?.labs;
  const top = L?.flagged.slice(0, 4) || [];
  return (
    <Glass className="p-5 md:p-7">
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-3">
          <div className="flex items-center gap-2"><FlaskConical size={14} className="text-fuchsia-300" /><Label>Flagged labs</Label></div>
          <div className="v2-num text-5xl font-light mt-3">{L ? L.flagged.length : DASH}</div>
          <div className="text-xs v2-muted mt-2 leading-relaxed">
            of {num(L?.unique)} markers · {num(L?.total)} results<br />latest collection {fdate(L?.latestDate)}
          </div>
          <NextLabDue latestDate={L?.latestDate} />
        </div>
        <div className="lg:col-span-6 grid sm:grid-cols-2 gap-3">
          {top.length === 0 && <div className="v2-muted text-sm">No flagged markers {DASH}</div>}
          {top.map((l) => (
            <div key={l.id || l.test_name} className="v2-glass tight p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm v2-soft truncate">{l.test_name}</span><FlagChip l={l} />
              </div>
              <div className="v2-num text-xl font-light mt-2">
                {l.result_value ?? DASH} <span className="text-xs v2-muted">{l.result_unit || ''}</span>
              </div>
              <div className="text-xs v2-muted mt-1">range {rangeOf(l)}</div>
            </div>
          ))}
        </div>
        <div className="lg:col-span-3">
          <div className="flex items-center gap-2"><Pill size={14} className="text-sky-300" /><Label>Active protocols</Label></div>
          <div className="mt-3 space-y-3">
            {(d?.protocols || []).length === 0 && <div className="v2-muted text-sm">{DASH}</div>}
            {(d?.protocols || []).map((p) => (
              <div key={p.id || p.name}>
                <div className="text-sm">{p.name}</div>
                <div className="text-xs v2-muted mt-0.5 line-clamp-2">{p.objective || DASH}{p.start_date ? ` · since ${fdate(p.start_date)}` : ''}</div>
              </div>
            ))}
          </div>
          <Link to={LABS_HREF} className="inline-block mt-5 text-xs text-violet-300 hover:text-white">Explore all labs →</Link>
        </div>
      </div>
    </Glass>
  );
}

/* ---------- views ---------- */
function greetingFor(now) {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function Overview({ d, loading }) {
  const netWorth = d?.netWorthTrend || [];
  const firstName = useFirstName();
  const now = new Date();
  const dateLabel = now.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  return (
    <div className="v2-fade space-y-6">
      <header className="px-1">
        <Label>{dateLabel}</Label>
        <h1 className="v2-greet text-2xl md:text-3xl font-light mt-2">{greetingFor(now)}{firstName ? `, ${firstName}` : ''}</h1>
      </header>
      <div className="v2-stage">
        <div className="v2-orb" style={{ width: 560, height: 560, left: -140, top: -120, background: 'rgba(168,85,247,.34)', filter: 'blur(110px)' }} />
        <div className="v2-orb" style={{ width: 460, height: 460, left: '30%', bottom: -160, background: 'rgba(37,99,235,.3)', filter: 'blur(110px)' }} />
        <div className="v2-orb" style={{ width: 420, height: 420, right: -80, top: 20, background: 'rgba(217,70,239,.26)', filter: 'blur(110px)' }} />
        <div className="v2-orb" style={{ width: 340, height: 340, right: '8%', bottom: -60, background: 'rgba(14,165,233,.22)', filter: 'blur(100px)' }} />
        <div className="v2-layer grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Glass className="lg:col-span-7 p-5 md:p-7">
            <div className="flex items-center justify-between">
              <Label>The Vault</Label>
              <Link to="/v2/finance" className="text-xs text-violet-300 hover:text-white">Finance →</Link>
            </div>
            <div className="mt-5 pb-5 border-b border-white/10">
              <HeroRow d={d} loading={loading} finance compact />
            </div>
            <div className="grid md:grid-cols-2 gap-10 mt-5">
              <BurnLanes s={d?.snap} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <Label>Net worth trend</Label>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs v2-soft">
                    {[['Net Worth', '#FBBF24'], ['Total Assets', '#E2E8F0']].map(([name, c]) => (
                      <span key={name} className="inline-flex items-center gap-1.5">
                        <span className="inline-block w-2 h-2 rounded-full" style={{ background: c, boxShadow: `0 0 6px ${c}` }} />
                        {name}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="mt-3 -mx-2">
                  <GlowArea data={netWorth} className="v2-chart-clean v2-glow-gold" height={200}
                    series={[
                      { key: 'netWorth', name: 'Net Worth', color: '#FBBF24', fillOpacity: 0.3 },
                      { key: 'totalAssets', name: 'Total Assets', color: '#E2E8F0', fillOpacity: 0.08, strokeWidth: 1.6, strokeDasharray: '5 4' },
                    ]}
                    fmt={(v) => (typeof v === 'number' ? '$' + Math.round(v / 1000) + 'k' : v)}
                    tooltipFmt={(v) => (typeof v === 'number' ? money(v) : v)} />
                </div>
              </div>
            </div>
          </Glass>
          <Glass className="lg:col-span-5 p-5 md:p-7">
            <div className="flex items-center justify-between mb-5">
              <Label>Biometric Orbit</Label>
              <Link to="/v2/health" className="text-xs text-violet-300 hover:text-white">Health →</Link>
            </div>
            <Orbit d={d} />
          </Glass>
        </div>
      </div>
      <LabDock d={d} />
      <RadarAgentsTile />
    </div>
  );
}

export const LABS_HREF = '/v2/health?tab=labs';

// Top-level Health tab: "Daily & Oura" | "Labs & Protocols". /v2/labs and ?tab=labs both land on the labs sub-view.
export function HealthHub(props) {
  const { view } = useParams();
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const sub = view === 'labs' || sp.get('tab') === 'labs' ? 'labs' : 'daily';
  const go = (k) => navigate(k === 'labs' ? LABS_HREF : '/v2/health');
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);
  const syncOura = async () => {
    setSyncing(true);
    setSyncStatus(null);
    try {
      const response = await fetch('/api/oura/sync', { method: 'POST' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        setSyncStatus({ error: true, message: result.message || result.error || 'Oura sync failed. Try again in a moment.' });
        return;
      }
      const { errors } = await props.reload();
      const refreshFailed = errors.some((error) => /^(sleep|readiness|activity|daylogs):/.test(error));
      setSyncStatus(refreshFailed
        ? { error: true, message: 'Oura synced, but the health data could not refresh. Reload the page to see the latest records.' }
        : { message: result.latest_date ? `Oura synced through ${fdate(result.latest_date)}.` : 'Oura sync complete. No recent records were returned.' });
    } catch {
      setSyncStatus({ error: true, message: 'Oura sync failed. Try again in a moment.' });
    } finally {
      setSyncing(false);
    }
  };
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Health views">
          {[['daily', 'Daily & Oura'], ['labs', 'Labs & Protocols']].map(([k, t]) => (
            <button key={k} type="button" aria-pressed={sub === k} className={`v2-tab rd-pill ${sub === k ? 'on' : ''}`} onClick={() => go(k)}>{t}</button>
          ))}
        </div>
        {sub === 'labs' ? (
          <button type="button" className="v2-btn primary" onClick={() => setImporting(true)}><Upload size={15} />Import Labs</button>
        ) : (
          <button type="button" className="v2-btn primary" onClick={syncOura} disabled={syncing}>
            <RefreshCw size={15} className={syncing ? 'animate-spin' : undefined} aria-hidden="true" />
            {syncing ? 'Syncing Oura…' : 'Sync Oura'}
          </button>
        )}
      </div>
      {sub === 'daily' && syncStatus && (
        <div className={syncStatus.error ? 'v2-err' : 'text-sm v2-soft'} role={syncStatus.error ? 'alert' : 'status'}>{syncStatus.message}</div>
      )}
      {sub === 'labs' ? <LabsView {...props} /> : <HealthView {...props} />}
      {sub === 'labs' && <LabImportDrawer open={importing} onClose={() => setImporting(false)} onDone={props.reload} />}
    </div>
  );
}

function RadarAgentsTile() {
  const [st, setSt] = useState({ loading: true, error: null, data: null });
  useEffect(() => {
    let live = true;
    fetch('/api/radar')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => live && setSt({ loading: false, error: null, data: j }))
      .catch((e) => live && setSt({ loading: false, error: e.message, data: null }));
    return () => { live = false; };
  }, []);
  const { loading, error, data } = st;
  const items = Array.isArray(data?.items) ? data.items : [];
  const by = data?.stats?.by_decision || {};
  // same semantics as the Radar tab KPIs: headline = total per decision; "open" = Action required not yet reviewed
  const act = by['Action required'] ?? items.filter((i) => i.decision === 'Action required').length;
  const open = data?.stats?.open_action_required ?? items.filter((i) => i.decision === 'Action required' && !i.reviewed).length;
  const test = by['Worth testing'] ?? items.filter((i) => i.decision === 'Worth testing').length;
  const lastScan = data?.meta?.last_scan_date || items[0]?.date || null;
  const top = items
    .filter((i) => i.decision === 'Action required' && !i.reviewed)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
  return (
    <Glass className="p-5 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2"><Radar size={14} className="text-amber-200" /><Label>Radar &amp; Agents</Label></div>
        <div className="flex items-center gap-4 text-xs">
          <Link to="/v2/radar" className="text-violet-300 hover:text-white">Radar →</Link>
          <Link to="/v2/agents" className="text-violet-300 hover:text-white">Agents →</Link>
        </div>
      </div>
      {error ? (
        <div className="text-sm v2-muted mt-3">Radar unavailable ({error}) {DASH} <Link to="/v2/radar" className="text-violet-300 hover:text-white">open Radar</Link></div>
      ) : (
        <div className="mt-3 grid grid-cols-[auto_auto_1fr] items-start gap-x-6 gap-y-2">
          <div>
            <div className={`v2-num text-3xl font-light ${loading ? 'v2-skel' : ''}`} style={{ color: '#FDE9A9' }}>{loading ? DASH : num(act)}</div>
            <div className="text-xs v2-muted mt-1">Action required{loading ? '' : ` · ${num(open)} open`}</div>
          </div>
          <div>
            <div className={`v2-num text-3xl font-light ${loading ? 'v2-skel' : ''}`}>{loading ? DASH : num(test)}</div>
            <div className="text-xs v2-muted mt-1">Worth testing</div>
          </div>
          <div className="min-w-0">
            <div className="text-xs v2-muted">Last scan {fdate(lastScan)}</div>
            <div className="text-xs v2-muted mt-1">Next scan {nextRadarSchedule().daily.label}</div>
            <div className="text-sm v2-soft mt-1 truncate" title={top?.title || ''}>
              {loading ? DASH : top ? top.title : items.length ? 'No open action items' : 'No radar data yet'}
            </div>
          </div>
        </div>
      )}
      <div className="text-xs v2-muted mt-3 pt-3 border-t border-white/10">3 plans · 2 routines · sample</div>
    </Glass>
  );
}

export function HealthView({ d, loading }) {
  const b = d?.bio;
  const s = d?.series || [];
  const logs = (d?.daylogs || []).filter((l) => ['energy', 'sleep', 'hrv', 'resting_hr', 'weight_kg', 'focus', 'stress'].some((k) => l[k] != null)).slice(0, 5);
  return (
    <div className="v2-fade space-y-10">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-y-10 md:divide-x md:divide-white/10 py-4">
        <Stat loading={loading} label="Readiness" value={num(n(b?.readiness.value))} caption={fdate(b?.readiness.date)} />
        <Stat loading={loading} label="Sleep" value={hm(n(b?.sleepDur.value))} caption={fdate(b?.sleepDur.date)} />
        <Stat loading={loading} label="HRV" value={b?.hrv.value != null ? `${num(n(b.hrv.value))} ms` : DASH} caption={fdate(b?.hrv.date)} />
        <Stat loading={loading} label="Steps" value={num(n(b?.steps.value))} caption={fdate(b?.steps.date)} />
      </div>
      <div className="v2-stage">
        <div className="v2-orb" style={{ width: 520, height: 520, right: -100, top: -100, background: 'rgba(14,165,233,.22)', filter: 'blur(110px)' }} />
        <div className="v2-orb" style={{ width: 520, height: 520, left: -120, bottom: -80, background: 'rgba(168,85,247,.3)', filter: 'blur(120px)' }} />
        <div className="v2-layer grid lg:grid-cols-12 gap-6">
          <Glass className="lg:col-span-8 p-6 md:p-9">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <Label>Readiness · Activity · last 30 days</Label>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs v2-soft">
                {[['Readiness', '#FBBF24'], ['Activity', '#34D399'], ['Sleep score', '#E2E8F0']].map(([name, c]) => (
                  <span key={name} className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-2 h-2 rounded-full" style={{ background: c, boxShadow: `0 0 6px ${c}` }} />
                    {name}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-4 -mx-2">
              <GlowArea data={s} height={260} yDomain={[0, 100]} className="v2-chart-clean v2-glow-multi"
                series={[{ key: 'readiness', name: 'Readiness', color: '#FBBF24' }, { key: 'activity', name: 'Activity', color: '#34D399' }, { key: 'sleepScore', name: 'Sleep score', color: '#E2E8F0' }]} />
            </div>
          </Glass>
          <Glass className="lg:col-span-4 p-6 md:p-9"><Orbit d={d} /></Glass>
          <Glass className="lg:col-span-6 p-6 md:p-9">
            <Label>Sleep duration · hours</Label>
            <div className="mt-4 -mx-2"><GlowArea data={s} className="v2-chart-clean" height={200} fmt={(v) => (typeof v === 'number' ? v.toFixed(1) + 'h' : v)} series={[{ key: 'sleepHrs', name: 'Sleep (h)', color: '#E2E8F0' }]} /></div>
          </Glass>
          <Glass className="lg:col-span-6 p-6 md:p-9">
            <Label>Steps</Label>
            <div className="mt-4 -mx-2"><GlowArea data={s} className="v2-chart-clean" height={200} fmt={(v) => (typeof v === 'number' ? num(v) : v)} series={[{ key: 'steps', name: 'Steps', color: '#34D399' }]} /></div>
          </Glass>
          <Glass className="lg:col-span-6 p-6 md:p-9">
            <Label>HRV · ms</Label>
            <div className="mt-4 -mx-2"><GlowArea data={s} className="v2-chart-clean" height={180} series={[{ key: 'hrv', name: 'HRV', color: '#FBBF24' }]} /></div>
          </Glass>
          <Glass className="lg:col-span-6 p-6 md:p-9">
            <Label>Recent day log</Label>
            <div className="mt-3">
              {logs.length === 0 && <div className="v2-muted text-sm py-4">{DASH}</div>}
              {logs.map((l) => (
                <div key={l.id || l.date} className="v2-row" style={{ gridTemplateColumns: '90px 1fr' }}>
                  <span className="text-sm v2-muted">{fdate(l.date, false)}</span>
                  <span className="text-sm v2-soft">
                    {[['Energy', l.energy], ['Sleep', l.sleep], ['HRV', l.hrv], ['RHR', l.resting_hr], ['Weight', l.weight_kg != null ? `${l.weight_kg} kg` : null]]
                      .filter(([, v]) => v != null).map(([k, v]) => `${k} ${v}`).join(' · ') || DASH}
                  </span>
                </div>
              ))}
            </div>
          </Glass>
        </div>
      </div>
    </div>
  );
}

export function FinanceView({ d, loading, reload }) {
  const s = d?.snap;
  const accounts = useMemo(() => [...(d?.accounts || [])].sort((a, b) => (n(b.current_balance) ?? -Infinity) - (n(a.current_balance) ?? -Infinity)), [d]);
  const PAGE = 40;
  const [tq, setTq] = useState('');
  const [tlane, setTlane] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const { ids: duplicateIds, groups } = useMemo(() => reviewDuplicates(d?.txs || []), [d]);
  const allTxs = useMemo(() => (d?.txs || [])
    .filter((row) => (onlyDuplicates ? duplicateIds.has(row.id) : !row.excluded_from_ledger))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '')), [d, duplicateIds, onlyDuplicates]);
  const downloadReview = () => {
    const url = URL.createObjectURL(new Blob([duplicateReviewCsv(groups)], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'duplicate-review.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  const laneCounts = useMemo(() => {
    const m = new Map();
    allTxs.forEach((t) => { const k = t.lane || 'unassigned'; m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [allTxs]);
  const filtered = useMemo(() => {
    const needle = tq.trim().toLowerCase();
    return allTxs.filter((t) => {
      if (tlane !== 'all' && (t.lane || 'unassigned') !== tlane) return false;
      const dt = String(t.date || '').slice(0, 10);
      if (from && dt < from) return false;
      if (to && dt > to) return false;
      if (needle && !`${t.merchant || ''} ${t.description || ''}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [allTxs, tq, tlane, from, to]);
  const txs = filtered.slice(0, shown);
  const hasFilter = !!(tq || tlane !== 'all' || from || to);
  const resetFilters = () => { setTq(''); setTlane('all'); setFrom(''); setTo(''); setShown(PAGE); };
  const laneLabel = (k) => (LANE_OPTIONS.find(([v]) => v === k)?.[1] || String(k).replace(/_/g, ' '));
  const debtTypes = ['credit_card', 'loan', 'mortgage', 'line_of_credit'];
  return (
    <div className="v2-fade space-y-10">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-light v2-soft">Finance</h1>
          {d?.latestSnapshotDate && <p className="text-xs v2-muted mt-1">Latest Snapshot <span className="v2-num v2-soft">{d.latestSnapshotDate}</span></p>}
        </div>
        <button type="button" className="v2-btn primary" onClick={() => setImporting(true)}><Upload size={15} />Import</button>
      </div>
      <HeroRow d={d} loading={loading} finance />
      <div className="v2-stage">
        <div className="v2-orb" style={{ width: 560, height: 560, left: -140, top: -80, background: 'rgba(168,85,247,.3)', filter: 'blur(120px)' }} />
        <div className="v2-orb" style={{ width: 480, height: 480, right: -100, top: '40%', background: 'rgba(37,99,235,.28)', filter: 'blur(120px)' }} />
        <div className="v2-layer grid lg:grid-cols-12 gap-6">
          <Glass className="lg:col-span-5 p-6 md:p-9">
            <Label>Burn by lane · month to date</Label>
            <div className="mt-6"><BurnLanes s={s} /></div>
          </Glass>
          <Glass className="lg:col-span-7 p-6 md:p-9">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <Label>Snapshot history · net worth, cash, invested &amp; debt</Label>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs v2-soft">
                {[['Net Worth', '#FBBF24'], ['Cash', '#FDE68A'], ['Invested', '#E2E8F0'], ['Debt', '#FB7185']].map(([name, c]) => (
                  <span key={name} className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-2 h-2 rounded-full" style={{ background: c, boxShadow: `0 0 6px ${c}` }} />
                    {name}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-4 -mx-2">
              <GlowArea data={d?.trend || []} height={300} className="v2-chart-clean v2-glow-multi"
                fmt={(v) => (typeof v === 'number' ? '$' + Math.round(v / 1000) + 'k' : v)}
                tooltipFmt={(v) => (typeof v === 'number' ? money(v) : v)}
                series={[
                  { key: 'invested', name: 'Invested', color: '#E2E8F0', fillOpacity: 0.14 },
                  { key: 'cash', name: 'Cash', color: '#FDE68A', fillOpacity: 0.14 },
                  { key: 'netWorth', name: 'Net Worth', color: '#FBBF24', fillOpacity: 0.2 },
                  { key: 'debt', name: 'Debt', color: '#FB7185', fillOpacity: 0.12 },
                ]} />
            </div>
            <div className="text-xs v2-muted mt-3">{d?.trend.length ?? 0} daily snapshots with cash data</div>
          </Glass>
          <Glass className="lg:col-span-5 p-6 md:p-9">
            <Label>Accounts</Label>
            <div className="mt-3 v2-scroll" style={{ maxHeight: 440 }}>
              {accounts.length === 0 && <div className="v2-muted text-sm py-4">{DASH}</div>}
              {accounts.map((a) => (
                <div key={a.id || a.account_name} className="v2-row" style={{ gridTemplateColumns: '1fr auto' }}>
                  <div className="min-w-0">
                    <div className="text-sm truncate">{a.account_name || DASH}</div>
                    <div className="text-xs v2-muted mt-0.5">{String(a.account_type || DASH).replace(/_/g, ' ')}{a.status ? ` · ${a.status}` : ''}</div>
                  </div>
                  <div className={`v2-num text-sm ${debtTypes.includes(a.account_type) ? 'text-fuchsia-300' : ''}`}>{money(n(a.current_balance), 2)}</div>
                </div>
              ))}
            </div>
          </Glass>
          <Glass className="lg:col-span-7 p-6 md:p-9">
            <Label>Recent transactions</Label>
            {(duplicateIds.size > 0 || onlyDuplicates) && (
              <div className="v2-duplicate-banner mt-4">
                <div className="flex items-center gap-2 text-sm font-medium"><AlertTriangle size={16} aria-hidden="true" />{duplicateIds.size} possible duplicate transactions</div>
                <div className="v2-soft text-xs mt-1">Same date and amount, or the same merchant and amount within one month. Recurring charges and income are skipped for cross-date matches.</div>
                <div className="flex flex-wrap gap-2 mt-3">
                  <button type="button" className="v2-btn" onClick={() => { setOnlyDuplicates(!onlyDuplicates); setShown(PAGE); }}>
                    {onlyDuplicates ? 'Show all transactions' : 'Show only duplicates'}
                  </button>
                  <button type="button" className="v2-btn" onClick={downloadReview} disabled={!groups.length}><Download size={14} />Download review CSV</button>
                </div>
              </div>
            )}
            <div className="mt-4 space-y-3">
              <div className="relative">
                <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-200/70" />
                <input className="v2-input" placeholder="Search merchant or description" aria-label="Search transactions" value={tq} onChange={(e) => { setTq(e.target.value); setShown(PAGE); }} />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={`v2-tab ${tlane === 'all' ? 'on' : ''}`} onClick={() => { setTlane('all'); setShown(PAGE); }}>All</button>
                {laneCounts.map(([k]) => (
                  <button type="button" key={k} className={`v2-tab ${tlane === k ? 'on' : ''}`} onClick={() => { setTlane(k); setShown(PAGE); }}>{laneLabel(k)}</button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input type="date" className="v2-input plain !w-auto flex-1 min-w-[130px]" aria-label="From date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setShown(PAGE); }} />
                <span className="text-xs v2-muted">to</span>
                <input type="date" className="v2-input plain !w-auto flex-1 min-w-[130px]" aria-label="To date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setShown(PAGE); }} />
                {hasFilter && <button type="button" className="v2-btn !py-2" onClick={resetFilters}><X size={13} />Reset</button>}
              </div>
            </div>
            <div className="text-xs v2-muted mt-5">showing {txs.length.toLocaleString()} of {filtered.length.toLocaleString()}{hasFilter ? ` (filtered from ${allTxs.length.toLocaleString()})` : ''}</div>
            <div className="mt-2 v2-scroll">
              {txs.length === 0 && <div className="v2-muted text-sm py-4">{loading ? DASH : 'No transactions match.'}</div>}
              {txs.map((t) => (
                <div key={t.id} {...rowButton(() => setEditing(t))} aria-label={`Edit ${t.merchant || t.description || 'transaction'}`}
                  className={`v2-row clickable ${duplicateIds.has(t.id) ? 'duplicate' : ''}`} style={{ gridTemplateColumns: '64px 1fr auto' }}>
                  <span className="text-xs v2-muted">{fdate(t.date, false)}</span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm truncate">{t.merchant || t.description || DASH}</span>
                      {duplicateIds.has(t.id) && <span className="v2-duplicate-badge" aria-label="Possible duplicate">DUP</span>}
                    </div>
                    <div className="text-xs v2-muted mt-0.5">{t.lane ? laneLabel(t.lane) : DASH}{t.excluded_from_ledger && ' · Excluded'}</div>
                  </div>
                  <span className={`v2-num text-sm ${t.type === 'income' ? 'text-emerald-300' : ''}`}>{t.type === 'income' ? '+' : ''}{money(n(t.amount), 2)}</span>
                </div>
              ))}
              {filtered.length > txs.length && (
                <div className="flex justify-center pt-4 pb-1">
                  <button type="button" className="v2-btn" onClick={() => setShown((c) => c + PAGE)}>Load {Math.min(PAGE, filtered.length - txs.length)} more</button>
                </div>
              )}
            </div>
          </Glass>
        </div>
      </div>
      <TxDrawer tx={editing} onClose={() => setEditing(null)} onChanged={reload} />
      <ImportDrawer open={importing} onClose={() => setImporting(false)} onDone={reload} />
    </div>
  );
}

export function LabsView({ d, loading, reload }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [openMarker, setOpenMarker] = useState(null);
  const [panelName, setPanelName] = useState(null);
  const [flagOpen, setFlagOpen] = useState(false);
  const L = d?.labs;
  useEffect(() => {
    if (!flagOpen || openMarker) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setFlagOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flagOpen, openMarker]);
  const panels = L?.panels || [];
  const activePanel = panels.find((p) => p.name === panelName) || null;
  const rows = useMemo(() => {
    if (!L) return [];
    const needle = q.trim().toLowerCase();
    const inPanel = activePanel ? new Set(activePanel.testNames) : null;
    return L.markers
      .filter((m) => !inPanel || inPanel.has(m.test_name))
      .filter((m) => (filter === 'all' ? true : filter === 'flagged' ? isFlagged(m.flag) : !isFlagged(m.flag)))
      .filter((m) => !needle || m.test_name.toLowerCase().includes(needle));
  }, [L, q, filter, activePanel]);
  const controls = (
    <div className="flex flex-col md:flex-row gap-4 md:items-center md:justify-between">
      <div className="relative md:w-96">
        <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-200/70" />
        <input className="v2-input" placeholder="Search markers" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {[['all', 'All'], ['flagged', 'Flagged'], ['normal', 'Normal']].map(([k, t]) => (
          <button key={k} className={`v2-tab ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{t}</button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="v2-fade space-y-10">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-y-10 md:divide-x md:divide-white/10 py-4">
        <FlaggedTile loading={loading} flagged={L?.flagged} open={flagOpen} onToggle={() => setFlagOpen((o) => !o)} />
        <Stat loading={loading} label="Markers" value={num(L?.unique)} caption="unique tests" />
        <Stat loading={loading} label="Results" value={num(L?.total)} caption="all time" />
        <Stat loading={loading} label="Latest draw" value={fdate(L?.latestDate)} caption="collection date" />
      </div>
      {flagOpen && L?.flagged.length > 0 && (
        <Glass id="v2-flagged-list" className="v2-flaglist" aria-label="Flagged markers">
          <div className="flex items-start justify-between gap-4 mb-3">
            <div>
              <h2 className="text-lg" style={{ color: '#F5E9C8' }}>Flagged markers</h2>
              <div className="text-sm v2-muted mt-1">{L.flagged.length} outside reference range · latest result per marker</div>
            </div>
            <button type="button" className="v2-flagclose" aria-label="Close flagged list" onClick={() => setFlagOpen(false)}><X size={16} /></button>
          </div>
          <div>
            {L.flagged.map((m) => (
              <div key={m.id || m.test_name} {...rowButton(() => setOpenMarker(m.test_name))} aria-label={`Open ${m.test_name} history`}
                className="v2-row clickable v2-flagrow">
                <div className="min-w-0">
                  <div className="text-sm truncate">{m.test_name}</div>
                  <div className="text-xs v2-muted mt-0.5">{fdate(m.collection_date)}</div>
                </div>
                <div className="v2-num text-sm">{m.result_value ?? DASH} <span className="text-xs v2-muted">{m.result_unit || ''}</span></div>
                <div className="flex items-center gap-3 min-w-0 flex-wrap">
                  <span className="v2-flagbadge">{m.flag}</span>
                  <span className="text-xs v2-soft">{flagReason(m)}</span>
                </div>
              </div>
            ))}
          </div>
        </Glass>
      )}
      {panels.length > 0 && (
        <section aria-label="Lab panels">
          <div className="flex items-end justify-between gap-4 mb-4">
            <div>
              <h2 className="text-lg" style={{ color: '#F5E9C8' }}>Lab panels</h2>
              <div className="text-sm v2-muted mt-1">Clinical panels — jump to Hormones, Lipids, Thyroid, and more</div>
            </div>
            {activePanel && <button className="v2-tab" onClick={() => setPanelName(null)}>All panels</button>}
          </div>
          <div className="v2-panels">
            {panels.map((p) => (
              <button key={p.name} type="button" aria-pressed={activePanel?.name === p.name}
                className={`v2-panel ${activePanel?.name === p.name ? 'on' : ''}`}
                onClick={() => setPanelName(activePanel?.name === p.name ? null : p.name)}>
                <div className="v2-panel-name">{p.name}</div>
                <div className="text-xs v2-muted mt-1">{p.description}</div>
                <div className="flex items-center justify-between gap-2 mt-4">
                  <span className="text-sm v2-num">{p.markerCount} marker{p.markerCount === 1 ? '' : 's'}</span>
                  {p.flaggedCount > 0
                    ? <span className="v2-panel-flag">{p.flaggedCount} flagged</span>
                    : <span className="v2-panel-ok">All in range</span>}
                </div>
                <div className="text-xs v2-muted mt-2">Latest draw {p.latestDate ? fdate(p.latestDate) : DASH}</div>
              </button>
            ))}
          </div>
        </section>
      )}
      {activePanel && (
        <section aria-label={`${activePanel.name} trends`} className="space-y-5">
          {controls}
          {rows.length === 0 && <div className="v2-muted text-sm py-4">No markers match.</div>}
          <div className="grid grid-cols-1 min-[900px]:grid-cols-2 gap-5">
            {rows.map((m) => {
              const hist = L.history.get(m.test_name) || [m];
              const latest = hist[hist.length - 1] || m;
              return (
                <Glass key={m.id || m.test_name} {...rowButton(() => setOpenMarker(m.test_name))} aria-label={`Open ${m.test_name} history`}
                  className="p-5 cursor-pointer">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm truncate" style={{ color: '#F5E9C8' }}>{m.test_name}</div>
                      <div className="text-xs v2-muted mt-1">range {rangeOf(latest)}{latest.result_unit && rangeOf(latest) !== DASH ? ` ${latest.result_unit}` : ''}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="v2-num text-xl font-light">{latest.result_value ?? DASH} <span className="text-xs v2-muted">{latest.result_unit || ''}</span></div>
                      {isFlagged(latest.flag) && <div className="mt-1"><FlagChip l={latest} /></div>}
                    </div>
                  </div>
                  <div className="text-xs v2-muted mt-1">{hist.length} draw{hist.length === 1 ? '' : 's'} · {fdate(latest.collection_date)}</div>
                  <div className="mt-3 -mx-2"><Trend rows={hist} height={190} compact /></div>
                </Glass>
              );
            })}
          </div>
        </section>
      )}
      <div className="v2-stage">
        <div className="v2-orb" style={{ width: 520, height: 520, left: -120, top: -60, background: 'rgba(192,38,211,.26)', filter: 'blur(120px)' }} />
        <div className="v2-orb" style={{ width: 520, height: 520, right: -120, top: '30%', background: 'rgba(37,99,235,.28)', filter: 'blur(120px)' }} />
        <Glass className="v2-layer p-6 md:p-9">
          {!activePanel && controls}
          <div className={`text-xs v2-muted ${activePanel ? '' : 'mt-5'} flex items-center gap-3 flex-wrap`}>
            {activePanel && (
              <>
                <span style={{ color: '#F5E9C8' }}>{activePanel.name} · {activePanel.markerCount} markers</span>
                <button type="button" className="v2-tab" style={{ padding: '2px 10px', fontSize: '.72rem' }} onClick={() => setPanelName(null)}>Clear</button>
                <span>·</span>
              </>
            )}
            <span>{rows.length} marker{rows.length === 1 ? '' : 's'} shown</span>
          </div>
          <div className="mt-2 v2-scroll" style={{ maxHeight: 640 }}>
            {rows.length === 0 && <div className="v2-muted text-sm py-6">{loading ? DASH : 'No markers match.'}</div>}
            {rows.map((m) => (
              <div key={m.id || m.test_name} {...rowButton(() => setOpenMarker(m.test_name))} aria-label={`Open ${m.test_name} history`}
                className={`v2-row clickable grid-cols-[1fr_auto] sm:grid-cols-[1.6fr_1fr_1fr_90px_100px] ${isFlagged(m.flag) ? 'flagged' : ''}`}>
                <div className="min-w-0">
                  <div className="text-sm truncate">{m.test_name}</div>
                  <div className="text-xs v2-muted sm:hidden mt-0.5">{rangeOf(m)} · {fdate(m.collection_date, false)}</div>
                </div>
                <div className="v2-num text-sm text-right sm:text-left">{m.result_value ?? DASH} <span className="text-xs v2-muted">{m.result_unit || ''}</span></div>
                <div className="hidden sm:block text-xs v2-muted">{rangeOf(m)}</div>
                <div className="hidden sm:block">{isFlagged(m.flag) ? <FlagChip l={m} /> : m.flag ? <span className="v2-chip ok">{m.flag}</span> : <span className="v2-muted text-xs">{DASH}</span>}</div>
                <div className="hidden sm:block text-xs v2-muted text-right">{fdate(m.collection_date)}</div>
              </div>
            ))}
          </div>
        </Glass>
      </div>
      <LabDrawer name={openMarker} history={L?.history || new Map()} onClose={() => setOpenMarker(null)} />
    </div>
  );
}
