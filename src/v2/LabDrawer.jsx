import React, { useId, useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DASH, fdate, flagOf, isFlagged } from './data';
import { Drawer, Label } from './ui';

const fin = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
const fmtNum = (v) => (fin(v) == null ? DASH : String(Math.round(fin(v) * 1000) / 1000));

export const rangeText = (l) => {
  const lo = fin(l?.reference_range_low), hi = fin(l?.reference_range_high);
  if (lo != null && hi != null) return `${lo}–${hi}`;
  if (hi != null) return `≤ ${hi}`;
  if (lo != null) return `≥ ${lo}`;
  return DASH;
};

function Flag({ flag }) {
  if (!flag) return <span className="v2-muted text-xs">{DASH}</span>;
  const f = flagOf(flag);
  return <span className={`v2-chip ${isFlagged(flag) ? (f === 'low' ? 'low' : 'high') : 'ok'}`}>{flag}</span>;
}

const tipStyle = {
  background: 'rgba(10,14,40,.92)', border: '1px solid rgba(255,255,255,.14)', borderRadius: 14,
  color: '#F8FAFC', fontSize: 12, boxShadow: '0 12px 30px rgba(0,0,0,.5)',
};

export function Trend({ rows, height = 230, compact = false }) {
  const id = useId().replace(/:/g, '');
  const data = rows.map((r) => ({ date: r.collection_date, v: fin(r.result_value), flag: r.flag, unit: r.result_unit }));
  const plotted = data.filter((p) => p.v != null);
  if (plotted.length < 1) return <div className="v2-muted text-sm flex items-center justify-center" style={{ height: compact ? height : 200 }}>No numeric values {DASH}</div>;
  // reference band from the most recent draw that has one (matches classic: ranges are per-result numeric fields)
  const ref = [...rows].reverse().find((r) => fin(r.reference_range_low) != null || fin(r.reference_range_high) != null);
  const lo = fin(ref?.reference_range_low), hi = fin(ref?.reference_range_high);
  const vals = plotted.map((p) => p.v).concat([lo, hi].filter((x) => x != null));
  const min = Math.min(...vals), max = Math.max(...vals);
  const pad = (max - min) * 0.12 || Math.abs(max) * 0.1 || 1;
  const dot = (p) => {
    const { cx, cy, payload } = p;
    if (cx == null || cy == null || payload.v == null) return null;
    const bad = isFlagged(payload.flag);
    return <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={4.5} fill={bad ? '#FB7185' : '#FBBF24'} stroke="#fff" strokeWidth={1.2} />;
  };
  return (
    <div className="v2-glow-line v2-chart-clean" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`b${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E2E8F0" stopOpacity={0.08} />
              <stop offset="100%" stopColor="#E2E8F0" stopOpacity={0.08} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickFormatter={(d) => fdate(d, plotted.length > 6)} tickLine={false} axisLine={false} minTickGap={32} padding={compact && plotted.length === 1 ? { left: 60, right: 60 } : undefined} />
          <YAxis tickLine={false} axisLine={false} width={48} domain={[min - pad, max + pad]} tickFormatter={(v) => String(Math.round(v * 100) / 100)} allowDataOverflow />
          {lo != null && hi != null && <ReferenceArea y1={lo} y2={hi} fill={`url(#b${id})`} stroke="rgba(226,232,240,.6)" strokeDasharray="4 4" ifOverflow="extendDomain" />}
          {lo != null && hi == null && <ReferenceLine y={lo} stroke="rgba(226,232,240,.6)" strokeDasharray="4 4" ifOverflow="extendDomain" />}
          {hi != null && lo == null && <ReferenceLine y={hi} stroke="rgba(226,232,240,.6)" strokeDasharray="4 4" ifOverflow="extendDomain" />}
          <Tooltip contentStyle={tipStyle} labelFormatter={(d) => fdate(d)} formatter={(v, n, p) => [`${fmtNum(v)} ${p?.payload?.unit || ''}`.trim(), 'Result']} cursor={{ stroke: 'rgba(255,255,255,.2)' }} />
          <Line type="monotone" dataKey="v" stroke="#FBBF24" strokeWidth={2.2} connectNulls dot={dot} activeDot={{ r: 6, fill: '#FBBF24', stroke: '#fff' }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function LabDrawer({ name, history, onClose }) {
  const rows = useMemo(() => (name ? history.get(name) || [] : []), [name, history]);
  const latest = rows[rows.length - 1];
  const units = useMemo(() => [...new Set(rows.map((r) => r.result_unit).filter(Boolean))], [rows]);
  const table = useMemo(
    () => rows.map((r, i) => {
      const prev = rows[i - 1];
      const a = fin(r.result_value), b = prev ? fin(prev.result_value) : null;
      return { r, delta: a != null && b != null ? a - b : null, pct: a != null && b != null && b !== 0 ? ((a - b) / Math.abs(b)) * 100 : null };
    }).reverse(),
    [rows]
  );
  return (
    <Drawer open={!!name} onClose={onClose} title={name} wide
      subtitle={rows.length ? `${rows.length} draw${rows.length === 1 ? '' : 's'} · ${fdate(rows[0].collection_date)} → ${fdate(latest.collection_date)}` : undefined}>
      {latest && (
        <div className="space-y-7">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div>
              <Label>Latest</Label>
              <div className="v2-num text-4xl font-light mt-2">
                {latest.result_value ?? DASH} <span className="text-sm v2-muted">{latest.result_unit || ''}</span>
              </div>
            </div>
            <div className="pb-1.5"><Flag flag={latest.flag} /></div>
            <div className="pb-1.5 text-xs v2-muted">
              range {rangeText(latest)}{latest.result_unit && rangeText(latest) !== DASH ? ` ${latest.result_unit}` : ''}
              <br />drawn {fdate(latest.collection_date)}{latest.provider_name ? ` · ${latest.provider_name}` : ''}
            </div>
          </div>
          {units.length > 1 && (
            <div className="text-xs text-amber-300/90 border border-amber-300/30 bg-amber-300/10 rounded-xl px-3 py-2">
              Mixed units across draws: {units.join(', ')} — trend and deltas compare raw values.
            </div>
          )}
          <div>
            <Label>Trend · all draws</Label>
            <div className="mt-3 -mx-2"><Trend rows={rows} /></div>
          </div>
          <div>
            <Label>Draw history</Label>
            <div className="mt-2">
              <div className="grid grid-cols-[1fr_1fr_70px_1fr] sm:grid-cols-[1.1fr_1fr_80px_1fr] gap-2 text-[.68rem] v2-muted uppercase tracking-widest px-1.5 py-2">
                <span>Date</span><span>Value</span><span>Flag</span><span className="text-right">Δ prev</span>
              </div>
              {table.map(({ r, delta, pct }) => (
                <div key={r.id || r.collection_date} className={`v2-row grid-cols-[1fr_1fr_70px_1fr] sm:grid-cols-[1.1fr_1fr_80px_1fr] ${isFlagged(r.flag) ? 'flagged' : ''}`}>
                  <span className="text-sm">{fdate(r.collection_date)}</span>
                  <span className="v2-num text-sm">{r.result_value ?? DASH} <span className="text-xs v2-muted">{r.result_unit || ''}</span></span>
                  <span><Flag flag={r.flag} /></span>
                  <span className="v2-num text-xs text-right v2-soft">
                    {delta == null ? DASH : `${delta > 0 ? '+' : ''}${fmtNum(delta)}`}
                    {pct != null && <span className="v2-muted"> ({pct > 0 ? '+' : ''}{pct.toFixed(1)}%)</span>}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}
