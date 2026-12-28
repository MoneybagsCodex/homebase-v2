// /v2 Health -> Labs: CSV upload + PDF scanner import. Everything lands in an editable review table first;
// nothing is written until the user clicks Save (bulk POST of the selected, validated rows to LabResult).
// CSV is parsed deterministically in the browser (labImport.js). PDFs go through POST /api/labs/extract-pdf
// (pdftotext + a deterministic line parser on the server); pasted report text uses POST /api/labs/extract-text.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileText, Trash2, Upload } from 'lucide-react';
import { canonicalTestName } from './data';
import { Drawer, Label } from './ui';
import { makeRow, normalizeDate, parseLabCsv, resolveFlag } from './labImport';

const todayStr = () => new Date().toISOString().split('T')[0];
const FLAGS = ['High', 'Low', 'Normal', 'Critical'];
const numOrNull = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : Number(v));
const dupKey = (name, date) => `${String(canonicalTestName(name) ?? '').trim().toLowerCase()}|${date}`;
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && normalizeDate(s) === s;
const effFlag = (r) => (r.flagManual !== undefined ? (r.flagManual || null) : resolveFlag(r.flagSrc, numOrNull(r.result_value), numOrNull(r.reference_range_low), numOrNull(r.reference_range_high)));
const flagColor = (f) => (f === 'High' || f === 'Critical' ? '#FDA4AF' : f === 'Low' ? '#BAE6FD' : '#F8FAFC');

async function readJson(res) {
  let body = null;
  try { body = await res.json(); } catch { /* non-json */ }
  if (!res.ok) throw new Error(body?.error || `Request failed (HTTP ${res.status})`);
  return body;
}

async function fetchExisting() {
  const rows = await readJson(await fetch('/api/entities/LabResult?limit=10000'));
  return new Set((Array.isArray(rows) ? rows : []).map((r) => dupKey(r.test_name, r.collection_date)));
}

function DropZone({ accept, hint, file, onFile, icon: Icon = Upload }) {
  const [over, setOver] = useState(false);
  const input = useRef(null);
  return (
    <div className={`v2-drop ${over ? 'on' : ''}`} role="button" tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}>
      <Icon size={22} />
      <div className="text-sm mt-2">{file ? file.name : 'Drop a file here, or click to choose'}</div>
      <div className="text-xs v2-muted mt-1">{hint}</div>
      <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
    </div>
  );
}

function ReviewTable({ rows, setRows, info, defDate }) {
  const set = (key, patch) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const allOn = rows.length > 0 && rows.every((r) => r.include);
  const txt = (r, field, props = {}) => (
    <input value={r[field] ?? ''} onChange={(e) => set(r.key, { [field]: e.target.value })} aria-label={`${field.replace(/_/g, ' ')} for ${r.test_name || 'row'}`} {...props} />
  );
  return (
    <div className="v2-scroll" style={{ overflowX: 'auto' }}>
      <table className="v2-labtbl">
        <thead>
          <tr>
            <th style={{ width: 36 }}><input type="checkbox" checked={allOn} onChange={() => setRows((rs) => rs.map((r) => ({ ...r, include: !allOn })))} aria-label="Select all rows" /></th>
            <th style={{ width: 220 }}>Test</th><th style={{ width: 90 }}>Value</th><th style={{ width: 90 }}>Unit</th>
            <th style={{ width: 78 }}>Ref low</th><th style={{ width: 78 }}>Ref high</th><th style={{ width: 108 }}>Flag</th>
            <th style={{ width: 140 }}>Date</th><th style={{ width: 130 }}>Lab</th><th style={{ width: 40 }} />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const i = info.get(r.key);
            const canon = canonicalTestName(r.test_name);
            return (
              <tr key={r.key} className={`${i.errors.length ? 'err' : ''} ${r.include ? '' : 'off'}`}>
                <td><input type="checkbox" checked={!!r.include} onChange={(e) => set(r.key, { include: e.target.checked })} aria-label={`Include ${r.test_name || 'row'}`} /></td>
                <td>
                  {txt(r, 'test_name')}
                  {canon && canon !== r.test_name && <div className="text-xs v2-muted mt-1">Canonical: {canon}</div>}
                  {i.dup && <span className="v2-chip mt-1">{i.dup === 'existing' ? 'Duplicate · already saved' : 'Duplicate in this import'}</span>}
                  {i.errors.length > 0 && <div className="v2-rowerr" role="alert">{i.errors.join(' · ')}</div>}
                </td>
                <td>{txt(r, 'result_value', { inputMode: 'decimal' })}</td>
                <td>{txt(r, 'result_unit')}</td>
                <td>{txt(r, 'reference_range_low', { inputMode: 'decimal' })}</td>
                <td>{txt(r, 'reference_range_high', { inputMode: 'decimal' })}</td>
                <td>
                  <select value={i.flag || ''} style={{ color: flagColor(i.flag) }} onChange={(e) => set(r.key, { flagManual: e.target.value })} aria-label={`Flag for ${r.test_name || 'row'}`}>
                    <option value="">—</option>
                    {FLAGS.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </td>
                <td>{txt(r, 'collection_date', { type: 'date', placeholder: defDate })}</td>
                <td>{txt(r, 'provider_name')}</td>
                <td><button type="button" className="v2-iconbtn" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`Remove ${r.test_name || 'row'}`}><Trash2 size={14} /></button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ImportForm({ onClose, onDone }) {
  const [mode, setMode] = useState('csv');
  const [csvText, setCsvText] = useState('');
  const [csvFile, setCsvFile] = useState(null);
  const [pdfFile, setPdfFile] = useState(null);
  const [pdfText, setPdfText] = useState('');
  const [defDate, setDefDate] = useState(todayStr());
  const [defProvider, setDefProvider] = useState('');
  const [rows, setRows] = useState(null);
  const [meta, setMeta] = useState({ skipped: 0, reasons: [], warnings: [], note: '' });
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(null);
  const [existing, setExisting] = useState(null);
  const existingP = useRef(null);
  const closeTimer = useRef(null);

  useEffect(() => {
    let live = true;
    existingP.current = fetchExisting().then((s) => { if (live) setExisting(s); return s; }).catch(() => null);
    return () => { live = false; clearTimeout(closeTimer.current); };
  }, []);

  const info = useMemo(() => {
    const m = new Map();
    const seen = new Set();
    (rows || []).forEach((r) => {
      const date = r.collection_date;
      const key = dupKey(r.test_name, date);
      let dup = null;
      if (r.test_name.trim() && date) {
        if (existing?.has(key)) dup = 'existing';
        else if (seen.has(key)) dup = 'import';
        seen.add(key);
      }
      const errors = [];
      if (!r.test_name.trim()) errors.push('Test name required');
      if (String(r.result_value ?? '').trim() === '' || !Number.isFinite(Number(r.result_value))) errors.push('Numeric value required');
      if (!isDay(date)) errors.push('Valid date required');
      ['reference_range_low', 'reference_range_high'].forEach((f) => { if (String(r[f] ?? '').trim() !== '' && !Number.isFinite(Number(r[f]))) errors.push('Range must be numeric'); });
      m.set(r.key, { dup, errors: [...new Set(errors)], flag: effFlag(r) });
    });
    return m;
  }, [rows, existing]);

  const beginReview = async (list, extra) => {
    const set = await existingP.current;
    if (!set) extra.warnings = [...(extra.warnings || []), 'Could not load existing labs — duplicates were not checked.'];
    const seen = new Set();
    const out = list.map((r, i) => {
      const row = { ...r, key: `r${i}`, collection_date: r.collection_date || defDate, provider_name: r.provider_name || defProvider };
      const k = dupKey(row.test_name, row.collection_date);
      const dup = !!(set?.has(k) || seen.has(k));
      seen.add(k);
      return { ...row, include: !dup };
    });
    setMeta({ skipped: extra.skipped || 0, reasons: extra.reasons || [], warnings: extra.warnings || [], note: extra.note || '' });
    setRows(out);
  };

  const onCsvFile = async (f) => {
    setErr('');
    if (!/\.(csv|tsv|txt)$/i.test(f.name)) { setErr('Please choose a .csv file.'); return; }
    try { setCsvText(await f.text()); setCsvFile(f); } catch { setErr('Could not read that file.'); }
  };
  const parseCsvStep = async () => {
    setErr('');
    const p = parseLabCsv(csvText, { defaultProvider: defProvider });
    if (p.rows.length === 0) {
      setErr(p.warnings[0] || (p.skipped ? `No usable rows — ${p.skipped} skipped. ${p.skippedReasons[0] || ''}` : 'No lab rows found.'));
      return;
    }
    await beginReview(p.rows, { skipped: p.skipped, reasons: p.skippedReasons, warnings: p.warnings, note: p.mode === 'wide' ? 'Wide format detected (one column per date).' : '' });
  };

  const fromServer = async (res) => {
    const body = await readJson(res);
    const list = (body.rows || []).map((x, i) => makeRow({ ...x, low: x.reference_range_low, high: x.reference_range_high, flag: x.flag }, i));
    if (list.length === 0) throw new Error(`No lab results found${body.skipped ? ` (${body.skipped} skipped)` : ''}. Try CSV upload instead.`);
    await beginReview(list, { skipped: body.skipped, reasons: [], warnings: body.truncated ? ['Report was long — only the first part was scanned.'] : [], note: 'Extracted locally by a line parser — check every value against the report.' });
  };
  const scanPdf = async () => {
    setErr('');
    try {
      setBusy('Uploading PDF…');
      const fd = new FormData();
      fd.append('file', pdfFile);
      const up = await readJson(await fetch('/api/integrations/core/UploadFile', { method: 'POST', body: fd }));
      setBusy('Reading the report…');
      await fromServer(await fetch('/api/labs/extract-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file_url: up.file_url }) }));
    } catch (e) { setErr(e.message || 'PDF scan failed'); }
    setBusy('');
  };
  const scanText = async () => {
    setErr('');
    try {
      setBusy('Reading the report text…');
      await fromServer(await fetch('/api/labs/extract-text', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: pdfText }) }));
    } catch (e) { setErr(e.message || 'Text scan failed'); }
    setBusy('');
  };
  const onPdfFile = (f) => {
    setErr('');
    if (!/\.pdf$/i.test(f.name)) { setErr('Please choose a .pdf file.'); return; }
    setPdfFile(f);
  };

  const stats = useMemo(() => {
    const list = rows || [];
    return {
      parsed: list.length,
      selected: list.filter((r) => r.include).length,
      dups: list.filter((r) => info.get(r.key)?.dup).length,
      flagged: list.filter((r) => ['High', 'Low', 'Critical'].includes(info.get(r.key)?.flag)).length,
      bad: list.filter((r) => r.include && info.get(r.key)?.errors.length).length,
    };
  }, [rows, info]);

  const save = async () => {
    setErr('');
    const pick = rows.filter((r) => r.include);
    if (pick.length === 0) { setErr('Select at least one row to save.'); return; }
    if (stats.bad > 0) { setErr(`${stats.bad} selected row${stats.bad === 1 ? ' has' : 's have'} errors — fix or deselect ${stats.bad === 1 ? 'it' : 'them'} first.`); return; }
    const payload = pick.map((r) => ({
      test_name: r.test_name.trim(),
      result_value: Number(r.result_value),
      result_unit: r.result_unit.trim() || null,
      reference_range_low: numOrNull(r.reference_range_low),
      reference_range_high: numOrNull(r.reference_range_high),
      flag: info.get(r.key).flag || null,
      collection_date: r.collection_date,
      provider_name: r.provider_name.trim() || null,
      notes: r.notes.trim() || null,
      related_pathways: [],
    }));
    setBusy('Saving…');
    try {
      await readJson(await fetch('/api/entities/LabResult/bulk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }));
    } catch (e) { setErr(`Save failed: ${e.message}. Nothing was imported.`); setBusy(''); return; }
    setBusy('');
    setSaved(payload.length);
    try { await onDone?.(); } catch { /* data refresh is best-effort */ }
    closeTimer.current = setTimeout(onClose, 1600);
  };

  if (saved !== null) {
    return (
      <>
        <div className="v2-drawer-body v2-scroll">
          <div className="flex flex-col items-center text-center py-16 gap-3 v2-labimport" role="status">
            <CheckCircle2 size={40} />
            <div className="text-lg font-light">Imported {saved} lab result{saved === 1 ? '' : 's'}</div>
            <div className="text-sm v2-muted">Your Labs view is refreshing.</div>
          </div>
        </div>
        <div className="v2-drawer-foot"><button type="button" className="v2-btn primary" onClick={onClose}>Done</button></div>
      </>
    );
  }

  const csvReady = csvText.trim().length > 0;
  return (
    <>
      <div className="v2-drawer-body v2-scroll v2-labimport">
        {!rows ? (
          <div className="space-y-6">
            <div className="flex gap-2" role="tablist" aria-label="Import mode">
              {[['csv', 'CSV Upload'], ['pdf', 'PDF Scanner']].map(([k, t]) => (
                <button key={k} type="button" role="tab" aria-selected={mode === k} className={`v2-tab ${mode === k ? 'on' : ''}`} onClick={() => { setMode(k); setErr(''); }}>{t}</button>
              ))}
            </div>
            {mode === 'csv' ? (
              <>
                <DropZone accept=".csv,.tsv,.txt,text/csv" file={csvFile} onFile={onCsvFile} icon={FileText}
                  hint="Columns like test, value, unit, ref low/high or range, flag, date, lab. Or one column per date." />
                <div className="v2-field">
                  <Label>Or paste CSV</Label>
                  <textarea className="v2-input plain font-mono text-xs" rows={8} value={csvText} onChange={(e) => { setCsvText(e.target.value); setCsvFile(null); }}
                    placeholder={'test_name,result_value,result_unit,reference_range,flag,collection_date\nZinc,71,mcg/dL,60-130,Normal,2026-10-07'} />
                </div>
              </>
            ) : (
              <>
                <DropZone accept=".pdf,application/pdf" file={pdfFile} onFile={onPdfFile} icon={FileText}
                  hint="Text-based lab report PDFs only (not photos or scans). Text is read locally with pdftotext (poppler); nothing leaves your machine." />
                <div className="v2-field">
                  <Label>Or paste report text</Label>
                  <textarea className="v2-input plain font-mono text-xs" rows={8} value={pdfText} onChange={(e) => setPdfText(e.target.value)}
                    placeholder="Paste the text of a lab report here (useful for scanned PDFs you can copy from)…" />
                </div>
              </>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="v2-field"><Label>Default collection date</Label><input type="date" className="v2-input plain" value={defDate} onChange={(e) => setDefDate(e.target.value)} /></div>
              <div className="v2-field"><Label>Default lab / provider</Label><input className="v2-input plain" value={defProvider} onChange={(e) => setDefProvider(e.target.value)} placeholder="e.g. Example Diagnostics Lab" /></div>
              <div className="col-span-2 text-xs v2-muted">Used only for rows that have no date or lab of their own.</div>
            </div>
            {busy && <div className="text-sm v2-soft" role="status">{busy}</div>}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-sm" style={{ color: '#F5E9C8' }} role="status">
              {stats.parsed} parsed · {stats.selected} selected · {stats.dups} duplicate{stats.dups === 1 ? '' : 's'} · {stats.flagged} flagged · {meta.skipped} skipped
            </div>
            {meta.note && <div className="text-xs v2-muted">{meta.note}</div>}
            {meta.reasons.length > 0 && (
              <details className="text-xs v2-muted"><summary className="cursor-pointer">Why rows were skipped</summary>
                <ul className="mt-1 list-disc pl-5">{meta.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
              </details>
            )}
            {meta.warnings.slice(0, 5).map((w) => <div key={w} className="text-xs v2-soft">⚠ {w}</div>)}
            <ReviewTable rows={rows} setRows={setRows} info={info} defDate={defDate} />
          </div>
        )}
        {err && <div className="v2-err mt-5" role="alert">{err}</div>}
      </div>
      <div className="v2-drawer-foot">
        {!rows ? (
          <>
            <button type="button" className="v2-btn" onClick={onClose} disabled={!!busy}>Cancel</button>
            {mode === 'csv'
              ? <button type="button" className="v2-btn primary" onClick={parseCsvStep} disabled={!csvReady}>Parse &amp; review</button>
              : (
                <>
                  <button type="button" className="v2-btn" onClick={scanText} disabled={!pdfText.trim() || !!busy}>Scan pasted text</button>
                  <button type="button" className="v2-btn primary" onClick={scanPdf} disabled={!pdfFile || !!busy}>{busy ? 'Scanning…' : 'Scan PDF'}</button>
                </>
              )}
          </>
        ) : (
          <>
            <button type="button" className="v2-btn" onClick={() => { setRows(null); setErr(''); }} disabled={!!busy}>Back</button>
            <button type="button" className="v2-btn primary" onClick={save} disabled={!!busy || stats.selected === 0}>{busy || `Save ${stats.selected} result${stats.selected === 1 ? '' : 's'}`}</button>
          </>
        )}
      </div>
    </>
  );
}

export default function LabImportDrawer({ open, onClose, onDone }) {
  return (
    <Drawer open={open} onClose={onClose} bare wide title="Import labs" subtitle="CSV upload or PDF scan · review before anything is saved">
      {open && <ImportForm onClose={onClose} onDone={onDone} />}
    </Drawer>
  );
}
