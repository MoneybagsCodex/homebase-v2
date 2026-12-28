import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, ChevronDown, Check, ExternalLink, Eye, EyeOff } from 'lucide-react';
import { DASH, fdate, num } from './data';
import { Glass, Label, Stat } from './ui';
import { nextRadarSchedule } from './radarSchedule';

const ZD = 'Developer Tooling & Open Source';
const AI = 'AI Platform Evolution';
const DECISION_CLASS = { 'Action required': 'act', 'Worth testing': 'test', Watch: 'watch' };
const DECISION_ORDER = ['Action required', 'Worth testing', 'Watch'];
const AI_VENDORS = ['Northwind AI', 'Lumen Labs', 'Orbit Models', 'Helix Research'];

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const shiftDay = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

function useRadar() {
  const [state, setState] = useState({ loading: true, error: null, items: [], meta: {}, stats: null });
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/radar');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      setState({ loading: false, error: null, items: j.items, meta: j.meta, stats: j.stats });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e.message }));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const [saveError, setSaveError] = useState(null);
  const itemsRef = useRef([]);
  itemsRef.current = state.items;
  // optimistic toggle with rollback
  const setReviewed = useCallback(async (id, next) => {
    const stamp = next ? new Date().toISOString() : null;
    const apply = (reviewed, reviewed_at) =>
      setState((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? { ...i, reviewed, reviewed_at } : i)) }));
    const prev = itemsRef.current.find((i) => i.id === id);
    apply(next, stamp);
    setSaveError(null);
    try {
      const r = await fetch(`/api/radar/${encodeURIComponent(id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reviewed: next }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      apply(j.reviewed, j.reviewed_at);
    } catch (e) {
      apply(prev?.reviewed ?? (next ? 0 : 1), prev?.reviewed_at ?? null);
      setSaveError(`Could not save review state (${e.message}). Change rolled back.`);
    }
  }, []);
  return { ...state, setReviewed, saveError };
}

/* ---------- small pieces ---------- */
const DecisionBadge = ({ decision }) => <span className={`rd-badge ${DECISION_CLASS[decision] || 'watch'}`}>{decision}</span>;

function Sources({ item }) {
  if (!item.source_urls?.length) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {item.source_urls.map((u) => (
        <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="rd-src" onClick={(e) => e.stopPropagation()}>
          {hostOf(u)} <ExternalLink size={12} />
        </a>
      ))}
    </div>
  );
}

// Short bullet list; renders nothing when the item has no takeaways.
function Takeaways({ items }) {
  if (!items?.length) return null;
  return (
    <ul className="rd-takeaways">
      {items.map((t, i) => <li key={i}>{t}</li>)}
    </ul>
  );
}

// inline: takeaways are already shown on the card, so the detail block omits them.
function Details({ item, inline = false }) {
  const rows = [['Evidence', item.evidence], ['Find it', item.find_it], ['Next action', item.next_action], ['Status', item.status], ['Released', item.release_date]]
    .filter(([, v]) => v);
  const showTk = !inline && item.takeaways?.length > 0;
  return (
    <div className="rd-details">
      {showTk && (
        <div className="rd-detail rd-detail-full">
          <div className="v2-label">Takeaways</div>
          <div className="mt-1.5"><Takeaways items={item.takeaways} /></div>
        </div>
      )}
      {rows.map(([k, v]) => (
        <div key={k} className="rd-detail">
          <div className="v2-label">{k}</div>
          <div className="text-sm v2-soft mt-1 break-words">{v}</div>
        </div>
      ))}
      {rows.length === 0 && !showTk && <div className="text-sm v2-muted">No further detail recorded.</div>}
      <div className="rd-detail"><div className="v2-label">Sources</div><div className="mt-1.5">{item.source_urls?.length ? <Sources item={item} /> : <span className="text-sm v2-muted">{DASH}</span>}</div></div>
    </div>
  );
}

function ReviewBtn({ item, onToggle }) {
  const on = !!item.reviewed;
  return (
    <button type="button" className={`rd-review ${on ? 'on' : ''}`} aria-pressed={on} onClick={(e) => { e.stopPropagation(); onToggle(item.id, on ? 0 : 1); }}>
      <Check size={14} /> {on ? 'Reviewed' : 'Mark reviewed'}
    </button>
  );
}

function ItemCard({ item, onToggle, featured }) {
  const [open, setOpen] = useState(false);
  return (
    <article className={`rd-card ${DECISION_CLASS[item.decision]} ${item.reviewed ? 'reviewed' : ''} ${featured ? 'featured' : ''}`} data-reviewed={item.reviewed ? '1' : '0'}>
      <div className="flex flex-wrap items-center gap-2">
        <DecisionBadge decision={item.decision} />
        <span className="rd-vendor">{item.vendor}</span>
        {item.category && item.section === ZD && <span className="text-xs v2-muted">{item.category}</span>}
        <span className="text-xs v2-muted ml-auto v2-num">{fdate(item.date)}</span>
      </div>
      <h3 className="rd-title">{item.title}</h3>
      {item.summary && <p className="text-sm v2-soft leading-relaxed">{item.summary}</p>}
      {item.takeaways?.length > 0 && item.decision !== 'Watch' && (
        <div className="rd-takeaways-card"><Takeaways items={item.takeaways} /></div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Sources item={item} />
        <div className="flex items-center gap-2 ml-auto">
          <button type="button" className="rd-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide detail' : 'Detail'} <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
          </button>
          <ReviewBtn item={item} onToggle={onToggle} />
        </div>
      </div>
      {open && <Details item={item} inline={item.decision !== 'Watch'} />}
    </article>
  );
}

const Pills = ({ options, value, onChange, label }) => (
  <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
    {options.map(([k, t]) => (
      <button key={k} type="button" className={`v2-tab rd-pill ${value === k ? 'on' : ''}`} aria-pressed={value === k} onClick={() => onChange(k)}>{t}</button>
    ))}
  </div>
);

function Section({ title, count, hint, children }) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline gap-3 px-1">
        <h2 className="text-lg" style={{ color: '#F5E9C8' }}>{title}</h2>
        {count != null && <span className="text-sm v2-muted v2-num">{count}</span>}
        {hint && <span className="text-xs v2-muted ml-auto">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/* ---------- Brief ---------- */
function Brief({ items, lastScan, onToggle }) {
  const [win, setWin] = useState('day');
  const [showReviewed, setShowReviewed] = useState(true);
  const start = win === 'day' ? lastScan : win === 'week' ? shiftDay(lastScan, -6) : '0000-00-00';
  const vis = (i) => showReviewed || !i.reviewed;
  const inWin = useMemo(() => items.filter((i) => i.date >= start && i.date <= lastScan), [items, start, lastScan]);
  const urgent = items.filter((i) => i.decision === 'Action required').filter(vis);
  const rest = inWin.filter((i) => i.decision !== 'Action required').filter(vis);
  const test = rest.filter((i) => i.decision === 'Worth testing');
  const watch = rest.filter((i) => i.decision === 'Watch');
  const hiddenReviewed = items.filter((i) => i.reviewed).length;
  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row gap-4 md:items-center md:justify-between">
        <Pills label="Window" value={win} onChange={setWin}
          options={[['day', `Daily · ${fdate(lastScan, false)}`], ['week', '7-day'], ['all', 'All']]} />
        <button type="button" className="rd-toggle" aria-pressed={showReviewed} onClick={() => setShowReviewed((s) => !s)}>
          {showReviewed ? <Eye size={15} /> : <EyeOff size={15} />} {showReviewed ? 'Showing' : 'Hiding'} reviewed ({hiddenReviewed})
        </button>
      </div>
      <Section title="Action required" count={urgent.length} hint="all open items, regardless of window">
        {urgent.length ? <div className="grid gap-4 lg:grid-cols-2">{urgent.map((i) => <ItemCard key={i.id} item={i} onToggle={onToggle} featured />)}</div>
          : <Glass className="p-6 text-sm v2-muted tight">Nothing needs action{showReviewed ? '' : ' (reviewed items hidden)'}.</Glass>}
      </Section>
      <Section title="Worth testing" count={test.length}>
        {test.length ? <div className="grid gap-4 lg:grid-cols-2">{test.map((i) => <ItemCard key={i.id} item={i} onToggle={onToggle} />)}</div>
          : <Glass className="p-6 text-sm v2-muted tight">No test candidates in this window.</Glass>}
      </Section>
      <Section title="Recent findings · Watching" count={watch.length}>
        {watch.length ? <div className="grid gap-4 lg:grid-cols-2">{watch.map((i) => <ItemCard key={i.id} item={i} onToggle={onToggle} />)}</div>
          : <Glass className="p-6 text-sm v2-muted tight">No watching items in this window.</Glass>}
      </Section>
    </div>
  );
}

/* ---------- Landscape ---------- */
function DecisionPills({ items }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {DECISION_ORDER.map((d) => {
        const c = items.filter((i) => i.decision === d).length;
        return c ? <span key={d} className={`rd-badge ${DECISION_CLASS[d]}`}>{c} {d}</span> : null;
      })}
    </div>
  );
}

function MiniRow({ item, onToggle }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`rd-mini ${item.reviewed ? 'reviewed' : ''}`}>
      <button type="button" className="rd-minihead" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <DecisionBadge decision={item.decision} />
        <span className="rd-minititle">{item.title}</span>
        <span className="text-xs v2-muted v2-num shrink-0">{fdate(item.date, false)}</span>
        <ChevronDown size={15} className={`shrink-0 v2-muted ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-1 pb-3 space-y-3">
          {item.summary && <p className="text-sm v2-soft leading-relaxed">{item.summary}</p>}
          <Details item={item} />
          <ReviewBtn item={item} onToggle={onToggle} />
        </div>
      )}
    </div>
  );
}

function Landscape({ items, groups, onToggle }) {
  const zd = items.filter((i) => i.section === ZD);
  const ai = items.filter((i) => i.section === AI);
  const areas = groups?.tooling_areas || [];
  const withRecs = areas.filter((a) => zd.some((i) => i.area === a.key));
  const empty = areas.filter((a) => !zd.some((i) => i.area === a.key));
  return (
    <div className="space-y-10">
      <Section title={ZD} count={`${zd.length} records · ${withRecs.length} areas`}>
        <div className="grid gap-4 lg:grid-cols-2">
          {withRecs.map((a) => {
            const list = zd.filter((i) => i.area === a.key);
            return (
              <Glass key={a.key} className="p-5 md:p-6 tight" data-area={a.key}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-base" style={{ color: '#F5E9C8' }}>{a.label}</div>
                    <div className="text-xs v2-muted mt-1">{a.description}</div>
                  </div>
                  <span className="v2-num text-2xl font-light">{list.length}</span>
                </div>
                <div className="mt-3"><DecisionPills items={list} /></div>
                <div className="mt-3">{list.map((i) => <MiniRow key={i.id} item={i} onToggle={onToggle} />)}</div>
              </Glass>
            );
          })}
        </div>
        {empty.length > 0 && (
          <div className="text-xs v2-muted px-1">No records yet: {empty.map((a) => a.label).join(' · ')}</div>
        )}
      </Section>
      <Section title={AI} count={`${ai.length} records`}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(groups?.ai_platforms || AI_VENDORS).map((v) => {
            const list = ai.filter((i) => i.vendor === v);
            return (
              <Glass key={v} className="p-5 md:p-6 tight" data-vendor={v}>
                <div className="flex items-center justify-between">
                  <div className="text-base" style={{ color: '#F5E9C8' }}>{v}</div>
                  <span className="v2-num text-2xl font-light">{list.length}</span>
                </div>
                <div className="mt-3"><DecisionPills items={list} /></div>
                <div className="v2-label mt-4">Latest updates</div>
                <div className="mt-1">{list.slice(0, 3).map((i) => <MiniRow key={i.id} item={i} onToggle={onToggle} />)}</div>
                {list.length === 0 && <div className="text-sm v2-muted mt-2">No updates recorded.</div>}
              </Glass>
            );
          })}
        </div>
      </Section>
    </div>
  );
}

/* ---------- History ---------- */
function HistoryRow({ item, onToggle }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`rd-hrow ${item.reviewed ? 'reviewed' : ''}`}>
      <button type="button" className="rd-hhead" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="v2-num text-xs v2-muted rd-hdate">{fdate(item.date)}</span>
        <span className="rd-vendor rd-hvendor">{item.vendor}</span>
        <span className="rd-htitle">{item.title}</span>
        <span className="rd-hbadge"><DecisionBadge decision={item.decision} />{item.reviewed ? <Check size={14} className="rd-checked" aria-label="reviewed" /> : null}</span>
        <ChevronDown size={15} className={`v2-muted ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-2 pb-4 space-y-3">
          {item.summary && <p className="text-sm v2-soft leading-relaxed">{item.summary}</p>}
          <Details item={item} />
          <ReviewBtn item={item} onToggle={onToggle} />
        </div>
      )}
    </div>
  );
}

function History({ items, onToggle }) {
  const [q, setQ] = useState('');
  const [vendor, setVendor] = useState('all');
  const [decision, setDecision] = useState('all');
  const [rev, setRev] = useState('all');
  const vendors = useMemo(() => [...new Set(items.map((i) => i.vendor))].sort(), [items]);
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return items.filter((i) =>
      (vendor === 'all' || i.vendor === vendor) && (decision === 'all' || i.decision === decision)
      && (rev === 'all' || (rev === 'reviewed' ? i.reviewed : !i.reviewed))
      && (!n || [i.title, i.summary, i.vendor, i.category, i.evidence, i.next_action].some((f) => f && f.toLowerCase().includes(n))));
  }, [items, q, vendor, decision, rev]);
  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row gap-3 lg:items-center">
        <div className="relative lg:w-96 lg:shrink-0">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-200/70" />
          <input className="v2-input" placeholder="Search title, summary, vendor" aria-label="Search history" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="v2-input plain rd-select" aria-label="Vendor filter" value={vendor} onChange={(e) => setVendor(e.target.value)}>
          <option value="all">All vendors</option>
          {vendors.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <select className="v2-input plain rd-select" aria-label="Decision filter" value={decision} onChange={(e) => setDecision(e.target.value)}>
          <option value="all">All decisions</option>
          {DECISION_ORDER.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select className="v2-input plain rd-select" aria-label="Reviewed filter" value={rev} onChange={(e) => setRev(e.target.value)}>
          <option value="all">Reviewed + unreviewed</option>
          <option value="unreviewed">Unreviewed</option>
          <option value="reviewed">Reviewed</option>
        </select>
      </div>
      <Glass className="p-4 md:p-6">
        <div className="text-xs v2-muted mb-2 px-1" data-testid="history-count">{rows.length} of {items.length} records</div>
        {rows.map((i) => <HistoryRow key={i.id} item={i} onToggle={onToggle} />)}
        {rows.length === 0 && <div className="py-10 text-center text-sm v2-muted">No records match these filters.</div>}
      </Glass>
    </div>
  );
}

/* ---------- view ---------- */
export function RadarView({ newScan = false }) {
  const { loading, error, items, meta, stats, setReviewed, saveError } = useRadar();
  const [sub, setSub] = useState('brief');
  const lastScan = meta.last_scan_date || items[0]?.date || null;
  const by = stats?.by_decision || {};
  const open = stats?.open_action_required;
  const next = nextRadarSchedule();
  return (
    <div className="v2-fade space-y-8">
      {newScan && <div><span className="rd-newscan" role="status">New scan</span></div>}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-y-10 md:divide-x md:divide-white/10 py-4">
        <div className="rd-kpi-act"><Stat loading={loading} label="Action required" value={num(by['Action required'] ?? 0)} caption={stats ? `${open} open · ${stats.by_decision['Action required'] - open} reviewed` : ''} /></div>
        <div className="rd-kpi-test"><Stat loading={loading} label="Worth testing" value={num(by['Worth testing'] ?? 0)} caption="candidates to trial" /></div>
        <Stat loading={loading} label="Total intel" value={num(stats?.total)} caption={stats ? `${Object.keys(stats.by_vendor).length} vendors · ${by.Watch ?? 0} watching` : ''} />
        <div className="rd-kpi-date"><Stat loading={loading} label="Last scan" value={fdate(lastScan)} caption={meta.source ? hostOf(meta.source) : 'daily scan'} /></div>
        <div className="rd-kpi-next"><Stat loading={loading} label="Next scan" value={next.daily.label} caption={`Weekly review ${next.weekly.label}`} /></div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Radar views">
        {[['brief', 'Today / Brief'], ['landscape', 'Landscape'], ['history', 'History']].map(([k, t]) => (
          <button key={k} type="button" aria-pressed={sub === k} className={`v2-tab rd-pill ${sub === k ? 'on' : ''}`} onClick={() => setSub(k)}>{t}</button>
        ))}
      </div>
      {(error || saveError) && <div className="v2-err">{error ? `Radar failed to load: ${error}` : saveError}</div>}
      {loading ? <Glass className="p-10 text-center v2-muted">Loading radar…</Glass> : !lastScan ? (
        <Glass className="p-10 text-center v2-muted">No radar data yet. Run <code>npm run seed -- --force</code> or POST items to <code>/api/radar/ingest</code>.</Glass>
      ) : sub === 'brief' ? <Brief items={items} lastScan={lastScan} onToggle={setReviewed} />
        : sub === 'landscape' ? <Landscape items={items} groups={meta.groups} onToggle={setReviewed} />
          : <History items={items} onToggle={setReviewed} />}
    </div>
  );
}
export default RadarView;
