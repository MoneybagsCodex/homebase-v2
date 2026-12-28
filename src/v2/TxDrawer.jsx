import React, { useState } from 'react';
import { X } from 'lucide-react';
import { api } from './api';
import { DASH, fdate, money } from './data';
import { Drawer, Label } from './ui';

// Lane enum + labels (matches transactions.lane in the DB schema)
export const LANE_OPTIONS = [
  ['behavioral', 'Behavioral'], ['recurring', 'Recurring'], ['structural', 'Structural'], ['systemic', 'Systemic'],
  ['income', 'Income'], ['transfer', 'Transfer'], ['refund_cancel', 'Refund/Cancel'],
];

const sameTags = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);

function Form({ tx, onClose, onSaved }) {
  const init = {
    merchant: tx.merchant || '',
    lane: tx.lane || 'behavioral',
    description: tx.description || '',
    notes: tx.notes || '',
    excluded_from_ledger: !!tx.excluded_from_ledger,
    tags: Array.isArray(tx.tags) ? tx.tags : [],
  };
  const [f, setF] = useState(init);
  const [tagIn, setTagIn] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  const addTag = () => {
    const v = tagIn.trim();
    if (v && !f.tags.includes(v)) set('tags', [...f.tags, v]);
    setTagIn('');
  };

  // only edited fields are sent
  const buildPatch = () => {
    const tags = tagIn.trim() && !f.tags.includes(tagIn.trim()) ? [...f.tags, tagIn.trim()] : f.tags;
    const p = {};
    if (f.merchant !== init.merchant) p.merchant = f.merchant;
    if (f.lane !== init.lane) p.lane = f.lane;
    if (f.description !== init.description) p.description = f.description;
    if (f.notes !== init.notes) p.notes = f.notes;
    if (f.excluded_from_ledger !== init.excluded_from_ledger) p.excluded_from_ledger = f.excluded_from_ledger;
    if (!sameTags(tags, init.tags)) p.tags = tags;
    return p;
  };

  const save = async () => {
    const patch = buildPatch();
    if (Object.keys(patch).length === 0) { onClose(); return; }
    if (!patch.merchant && 'merchant' in patch) { setErr('Merchant is required.'); return; }
    setSaving(true); setErr('');
    try {
      const res = await api.entities.FinancialTransaction.update(tx.id, patch);
      onSaved(tx.id, res && typeof res === 'object' && res.id ? res : patch);
      onClose();
    } catch (e) {
      setErr(`Save failed: ${e?.message || 'unknown error'}`);
      setSaving(false);
    }
  };

  const laneOpts = LANE_OPTIONS.some(([k]) => k === f.lane) ? LANE_OPTIONS : [...LANE_OPTIONS, [f.lane, f.lane]];
  const dirty = Object.keys(buildPatch()).length > 0;

  return (
    <>
      <div className="v2-drawer-body v2-scroll">
        <div className="space-y-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <Label>Amount</Label>
              <div className={`v2-num text-3xl font-light mt-2 ${tx.type === 'income' ? 'text-emerald-300' : ''}`}>
                {tx.type === 'income' ? '+' : ''}{money(typeof tx.amount === 'number' ? tx.amount : null, 2)}
              </div>
            </div>
            <div className="text-xs v2-muted text-right">{fdate(tx.date)}<br />{tx.type || DASH}</div>
          </div>
          <div className="v2-field">
            <Label>Merchant</Label>
            <input className="v2-input plain" value={f.merchant} onChange={(e) => set('merchant', e.target.value)} />
          </div>
          <div className="v2-field">
            <Label>Spend lane</Label>
            <select className="v2-input plain" value={f.lane} onChange={(e) => set('lane', e.target.value)}>
              {laneOpts.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </div>
          <div className="v2-field">
            <Label>Category / description</Label>
            <input className="v2-input plain" value={f.description} onChange={(e) => set('description', e.target.value)} />
          </div>
          <div className="v2-field">
            <Label>Tags</Label>
            <div className="flex flex-wrap gap-2 mb-3">
              {f.tags.length === 0 && <span className="text-xs v2-muted">No tags</span>}
              {f.tags.map((t) => (
                <button type="button" key={t} className="v2-chip removable" onClick={() => set('tags', f.tags.filter((x) => x !== t))} aria-label={`Remove tag ${t}`}>
                  {t}<X size={11} />
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input className="v2-input plain" placeholder="Add tag…" value={tagIn} onChange={(e) => setTagIn(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} />
              <button type="button" className="v2-btn" onClick={addTag}>Add</button>
            </div>
          </div>
          <div className="v2-field">
            <Label>Notes</Label>
            <textarea className="v2-input plain" rows={4} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
          </div>
          <label className="v2-switch">
            <span>
              <span className="text-sm block">Exclude from ledger</span>
              <span className="text-xs v2-muted">Removed from finance calculations and this list</span>
            </span>
            <input type="checkbox" checked={f.excluded_from_ledger} onChange={(e) => set('excluded_from_ledger', e.target.checked)} />
          </label>
          {err && <div className="v2-err" role="alert">{err}</div>}
        </div>
      </div>
      <div className="v2-drawer-foot">
        <button type="button" className="v2-btn" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="button" className="v2-btn primary" onClick={save} disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save changes'}</button>
      </div>
    </>
  );
}

// Form is keyed per transaction so state resets between rows.
export default function TxDrawer({ tx, onClose, onSaved }) {
  return (
    <Drawer open={!!tx} onClose={onClose} bare title={tx?.merchant || tx?.description || 'Transaction'} subtitle="Edit transaction">
      {tx && <Form key={tx.id} tx={tx} onClose={onClose} onSaved={onSaved} />}
    </Drawer>
  );
}
