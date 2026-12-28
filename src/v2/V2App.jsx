import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import './v2.css';
import { useV2Data } from './data';
import { titleForPath } from '../lib/routeTitle';
import { FinanceView, HealthHub, Overview } from './views';
import { RadarView } from './RadarView';
import { AgentsView } from './AgentsView';

const TABS = [
  { id: 'overview', label: 'Overview', to: '/v2' },
  { id: 'health', label: 'Health', to: '/v2/health' },
  { id: 'finance', label: 'Finance', to: '/v2/finance' },
  { id: 'radar', label: 'Radar', to: '/v2/radar' },
  { id: 'agents', label: 'Agents', to: '/v2/agents' },
];

export default function V2App() {
  const { view } = useParams();
  // /v2/labs is the Labs & Protocols sub-view of the Health tab
  const active = view === 'labs' ? 'health' : TABS.some((t) => t.id === view) ? view : 'overview';
  const { loading, errors, d, reload } = useV2Data();
  useEffect(() => { document.title = titleForPath(window.location.pathname); }, [view]);

  // Radar "new scan" state. radarUnseen drives the orange nav highlight (only shown off the Radar tab);
  // radarNewOnVisit drives the "New scan" badge for the current Radar visit.
  const [radarUnseen, setRadarUnseen] = useState(false);
  const [radarNewOnVisit, setRadarNewOnVisit] = useState(false);
  const seenPostedRef = useRef(false); // guards against duplicate POST /api/radar/seen

  // On mount and on every tab change: check for an unseen scan. Failures are ignored silently.
  useEffect(() => {
    let live = true;
    setRadarNewOnVisit(false);
    fetch('/api/radar')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!live || !j) return;
        if (!j.meta?.has_unseen_scan) {
          seenPostedRef.current = false;
          setRadarUnseen(false);
          return;
        }
        if (active !== 'radar') {
          setRadarUnseen(true);
          return;
        }
        if (seenPostedRef.current) return;
        seenPostedRef.current = true;
        setRadarUnseen(false);
        setRadarNewOnVisit(true);
        fetch('/api/radar/seen', { method: 'POST' }).catch(() => { seenPostedRef.current = false; });
      })
      .catch(() => {});
    return () => { live = false; };
  }, [active]);

  // keep the page behind the fixed layer dark so nothing flashes white
  useEffect(() => {
    const prev = [document.documentElement.style.background, document.body.style.background];
    document.documentElement.style.background = '#050714';
    document.body.style.background = '#050714';
    return () => {
      document.documentElement.style.background = prev[0];
      document.body.style.background = prev[1];
    };
  }, []);

  const View = { overview: Overview, health: HealthHub, finance: FinanceView, radar: RadarView, agents: AgentsView }[active];

  return (
    <div className="v2-root">
      <div className="v2-bg" aria-hidden>
        <div className="v2-orb a" /><div className="v2-orb b" /><div className="v2-orb c" /><div className="v2-orb d" />
        <div className="v2-stars" /><div className="v2-grain" />
      </div>
      <div className="relative z-10 px-4 sm:px-6 pb-20">
        <header className="sticky top-3 z-20 max-w-[1380px] mx-auto mt-3">
          <div className="v2-glass pill v2-nav px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <Link to="/v2" className="flex items-center gap-2.5 order-1">
              <span className="v2-dot" />
              <span className="v2-wordmark text-lg">HomeBase</span>
            </Link>
            <nav className="v2-seg v2-seg-nav order-3 md:order-2 w-full md:w-auto justify-start md:justify-center">
              {TABS.map((t) => {
                const unseen = t.id === 'radar' && radarUnseen && active !== 'radar';
                const cls = [active === t.id ? 'on' : '', unseen ? 'radar-unseen' : ''].filter(Boolean).join(' ');
                return (
                  <Link key={t.id} to={t.to} className={cls} title={unseen ? 'New Radar scan available' : undefined}>
                    {t.label}
                    {unseen && <span className="radar-dot" aria-hidden />}
                  </Link>
                );
              })}
            </nav>
            <span className="v2-link order-2 md:order-3" title="All bundled data is synthetic demo data">Demo data</span>
          </div>
        </header>
        <main className="max-w-[1380px] mx-auto mt-6 md:mt-8">
          {errors.length > 0 && (
            <div className="mb-6 text-xs text-rose-300/80">Some sources failed to load: {errors.join(' · ')}</div>
          )}
          <View d={d} loading={loading} reload={reload} newScan={radarNewOnVisit} />
        </main>
      </div>
    </div>
  );
}
