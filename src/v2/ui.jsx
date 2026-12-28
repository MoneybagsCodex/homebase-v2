import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DASH, fdate } from './data';

export const Glass = ({ className = '', children, ...p }) => (
  <section className={`v2-glass ${className}`} {...p}>{children}</section>
);

export const Label = ({ children, className = '' }) => <div className={`v2-label ${className}`}>{children}</div>;

export function Stat({ label, value, caption, loading }) {
  return (
    <div className="px-2 md:px-8 first:md:pl-0 min-w-0">
      <Label>{label}</Label>
      <div className={`v2-num v2-hero-num mt-3 ${loading ? 'v2-skel' : ''}`}>{loading ? DASH : value}</div>
      <div className="text-xs v2-muted mt-2 truncate">{caption || ' '}</div>
    </div>
  );
}

// Glowing radial ring with gradient stroke
export function Ring({ value, max = 100, colors, label, sub, size = 132 }) {
  const id = useId().replace(/:/g, '');
  const stroke = 11;
  const r = (size - stroke * 2) / 2;
  const c = 2 * Math.PI * r;
  const has = typeof value === 'number' && Number.isFinite(value);
  const pct = has ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className="flex flex-col items-center text-center min-w-0">
      <div className="v2-label">{label}</div>
      <div className="text-xs v2-muted mt-1">{sub || ' '}</div>
      <div className="relative mt-3" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ overflow: 'visible' }}>
          <defs>
            <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={colors[0]} />
              <stop offset="100%" stopColor={colors[1]} />
            </linearGradient>
            <filter id={`f${id}`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="5" result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(6, 9, 24, 0.55)" strokeWidth={stroke} />
            {has && pct > 0 && (
              <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#g${id})`} strokeWidth={stroke}
                strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} filter={`url(#f${id})`} />
            )}
          </g>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="v2-num text-3xl font-light">{has ? Math.round(value) : DASH}</div>
        </div>
      </div>
    </div>
  );
}

const tipStyle = {
  background: 'rgba(10,14,40,.92)', border: '1px solid rgba(255,255,255,.14)', borderRadius: 14,
  color: '#F8FAFC', fontSize: 12, boxShadow: '0 12px 30px rgba(0,0,0,.5)',
};

// Glowing multi-series area chart. series: [{key,name,color,fillOpacity?,strokeWidth?,strokeDasharray?}]
export function GlowArea({ data, series, height = 220, fmt = (v) => v, tooltipFmt = fmt, yDomain, hideY, className = '' }) {
  const id = useId().replace(/:/g, '');
  if (!data || data.length < 2) {
    return <div className="v2-muted text-sm flex items-center justify-center" style={{ height }}>Not enough data {DASH}</div>;
  }
  return (
    <div className={`v2-glow-line ${className}`} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 6, left: hideY ? -34 : 0, bottom: 0 }}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`a${id}${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={s.fillOpacity ?? 0.38} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickFormatter={(d) => fdate(d, false)} tickLine={false} axisLine={false} minTickGap={36} />
          <YAxis tickLine={false} axisLine={false} width={hideY ? 0 : 52} tickFormatter={fmt} domain={yDomain || ['auto', 'auto']} hide={hideY} />
          <Tooltip contentStyle={tipStyle} labelFormatter={(d) => fdate(d)} formatter={(v, n) => [tooltipFmt(v), n]} cursor={{ stroke: 'rgba(255,255,255,.2)' }} />
          {series.map((s) => (
            <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={s.strokeWidth ?? 2.2}
              strokeDasharray={s.strokeDasharray} fill={`url(#a${id}${s.key})`} connectNulls dot={false} activeDot={{ r: 4, fill: s.color, stroke: '#fff' }} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export const LANES = [
  { key: 'systemic_burn_mtd', name: 'Systemic', grad: 'linear-gradient(90deg,#CBD5E1,#E2E8F0)', glow: 'rgba(226,232,240,.45)' },
  { key: 'behavioral_burn_mtd', name: 'Behavioral', grad: 'linear-gradient(90deg,#F59E0B,#FBBF24)', glow: 'rgba(251,191,36,.55)' },
  { key: 'recurring_burn_mtd', name: 'Recurring', grad: 'linear-gradient(90deg,#EAB308,#FDE68A)', glow: 'rgba(253,230,138,.5)' },
  { key: 'structural_burn_mtd', name: 'Structural', grad: 'linear-gradient(90deg,#D97706,#F59E0B)', glow: 'rgba(245,158,11,.55)' },
];

// Frosted-glass slide-over (right on desktop, full-width sheet on mobile). Esc / backdrop / X close it.
// Portaled into .v2-root so the scoped v2 styles apply and backdrop-filter ancestors can't trap position:fixed.
export function Drawer({ open, onClose, title, subtitle, children, footer, wide, bare }) {
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const root = document.querySelector('.v2-root');
    const prevFocus = document.activeElement;
    const prevOverflow = root?.style.overflowY;
    if (root) root.style.overflowY = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current?.(); } };
    window.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      if (root) root.style.overflowY = prevOverflow || '';
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, [open]);
  if (!open) return null;
  const host = document.querySelector('.v2-root') || document.body;
  return createPortal(
    <div className="v2-overlay" role="presentation">
      <div className="v2-backdrop" onClick={() => onClose?.()} />
      <aside className={`v2-drawer ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Details'}>
        <div className="v2-drawer-head">
          <div className="min-w-0">
            <div className="text-lg font-light truncate">{title}</div>
            {subtitle && <div className="text-xs v2-muted mt-1 truncate">{subtitle}</div>}
          </div>
          <button ref={closeRef} type="button" className="v2-iconbtn" onClick={() => onClose?.()} aria-label="Close"><X size={16} /></button>
        </div>
        {bare ? children : <div className="v2-drawer-body v2-scroll">{children}</div>}
        {!bare && footer && <div className="v2-drawer-foot">{footer}</div>}
      </aside>
    </div>,
    host
  );
}

// keyboard-accessible clickable row props
export const rowButton = (onActivate) => ({
  role: 'button',
  tabIndex: 0,
  onClick: onActivate,
  onKeyDown: (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActivate(e); }
  },
});
