import React, { useEffect, useState } from 'react';
import { GlowArea, Glass, Label, Stat } from './ui';

/*
 * Agents tab — PROTOTYPE LAYOUT, STATIC SAMPLE DATA ONLY.
 * Sample data served by GET /api/agents (tables agent_plans, agent_routines, agent_usage_daily).
 * Every number on this page is an example; point those tables at your own usage data.
 * Coral is reserved for budget/cap alerts (none in this sample).
 */

const GOLD = { grad: 'linear-gradient(90deg,#F59E0B,#FBBF24)', glow: 'rgba(251,191,36,.55)' };
const CHAMPAGNE = { grad: 'linear-gradient(90deg,#EAB308,#FDE68A)', glow: 'rgba(253,230,138,.5)' };
const PLATINUM = { grad: 'linear-gradient(90deg,#CBD5E1,#E2E8F0)', glow: 'rgba(226,232,240,.45)' };

const shiftDay = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

const PLAN_STYLES = [GOLD, CHAMPAGNE, PLATINUM];
const PLAN_STYLE_BY_KEY = (i) => PLAN_STYLES[i % PLAN_STYLES.length];

const STATUS_CLASS = { Active: 'ag-st-active', Scheduled: 'ag-st-sched', Idle: 'ag-st-idle' };
const SampleTag = () => <span className="ag-sample">sample</span>;

function Header() {
  return (
    <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-light v2-soft">Agents</h1>
        <p className="text-sm v2-soft mt-1.5 max-w-2xl leading-relaxed">
          Layout for tracking an AI workforce&rsquo;s usage &amp; economics. Every number on this page is a synthetic example.
        </p>
      </div>
      <span className="ag-banner"><span className="ag-banner-dot" aria-hidden />Sample data · Ready to wire up</span>
    </div>
  );
}

function PlanBars({ plans }) {
  return (
    <div className="space-y-6">
      {plans.map((p, i) => ({ ...p, ...PLAN_STYLE_BY_KEY(i) })).map((p) => (
        <div key={p.key}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm" style={{ color: '#F5E9C8' }}>{p.name}</span>
            <span className="v2-num text-sm">{p.used}% used <SampleTag /></span>
          </div>
          <div className="text-xs v2-soft mt-1">{p.desc}</div>
          <div className="v2-track mt-2.5">
            <div className="v2-fill" style={{ width: `${p.used}%`, background: p.grad, boxShadow: `0 0 14px ${p.glow}` }} />
          </div>
          <div className="flex flex-wrap justify-between gap-x-4 text-xs v2-muted mt-1.5">
            <span>{p.reset}</span>
            <span className="v2-num">{p.cost}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function RoutineTable({ routines }) {
  return (
    <div className="ag-scroll">
      <table className="ag-table">
        <thead>
          <tr>
            <th>Bot / Routine</th>
            <th>Model / Route</th>
            <th className="ag-num">Runs (7d)</th>
            <th>Usage share</th>
            <th>Cost tier</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {routines.map((r) => (
            <tr key={r.name}>
              <td className="ag-name">{r.name}</td>
              <td className="v2-soft">{r.route}</td>
              <td className="ag-num v2-num">{r.runs}</td>
              <td>
                <div className="ag-share">
                  <div className="v2-track"><div className="v2-fill" style={{ width: `${r.share}%`, background: GOLD.grad, boxShadow: `0 0 10px ${GOLD.glow}` }} /></div>
                  <span className="v2-num text-xs">{r.share}%</span>
                </div>
              </td>
              <td className="ag-tier">{r.tier}</td>
              <td><span className={`ag-status ${STATUS_CLASS[r.status]}`}>{r.status}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AgentsView() {
  const [st, setSt] = useState({ loading: true, error: null, data: null });
  useEffect(() => {
    let live = true;
    fetch('/api/agents')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => live && setSt({ loading: false, error: null, data: j }))
      .catch((e) => live && setSt({ loading: false, error: e.message, data: null }));
    return () => { live = false; };
  }, []);
  const { loading, error, data } = st;
  if (error) return <div className="v2-err">Agents failed to load: {error}</div>;
  if (loading || !data) return <Glass className="p-10 text-center v2-muted">Loading agents…</Glass>;
  const { plans, routines, usage, kpis } = data;
  return (
    <div className="v2-fade space-y-8">
      <Header />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-y-10 md:divide-x md:divide-white/10 py-2">
        <Stat label="Monthly AI spend" value={`$${kpis.monthly_spend}`} caption={`${kpis.plan_count} active plans · sample`} />
        <Stat label="Weekly usage" value={`${kpis.weekly_usage_pct}%`} caption="blended quota · sample" />
        <Stat label="Active bots" value={String(kpis.active_bots)} caption={`${kpis.radar_routines} radar routines · sample`} />
        <div className="ag-kpi-save"><Stat label="Est. saved / mo" value={kpis.est_saved || '—'} caption={kpis.est_saved_caption || 'sample'} /></div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <Glass className="lg:col-span-5 p-6 md:p-9">
          <div className="flex items-center justify-between gap-3">
            <Label>Subscription &amp; quota breakdown</Label>
            <SampleTag />
          </div>
          <div className="mt-6"><PlanBars plans={plans} /></div>
        </Glass>

        <Glass className="lg:col-span-7 p-6 md:p-9">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex items-center gap-3">
              <Label>Weekly usage trend · 14 days</Label>
              <SampleTag />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs v2-soft">
              {[['Orchestrator pool', '#FBBF24'], ['Local CLI offload', '#E2E8F0']].map(([name, c]) => (
                <span key={name} className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2 h-2 rounded-full" style={{ background: c, boxShadow: `0 0 6px ${c}` }} />
                  {name}
                </span>
              ))}
            </div>
          </div>
          <div className="mt-4 -mx-2">
            <GlowArea data={usage} height={280} className="v2-chart-clean"
              series={[
                { key: 'primary', name: 'Orchestrator pool', color: '#FBBF24', fillOpacity: 0.22 },
                { key: 'offload', name: 'Local CLI offload', color: '#E2E8F0', fillOpacity: 0.14 },
              ]} />
          </div>
          <div className="text-xs v2-muted mt-3 flex items-center gap-2">Daily consumption, sample units <SampleTag /></div>
        </Glass>
      </div>

      <Glass className="p-6 md:p-9">
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3">
            <Label>Per-bot &amp; routine economics</Label>
            <SampleTag />
          </div>
          <span className="text-xs v2-muted">{routines.length} rows · sample</span>
        </div>
        <RoutineTable routines={routines} />
      </Glass>
    </div>
  );
}

export default AgentsView;
