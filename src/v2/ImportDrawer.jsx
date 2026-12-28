// /v2 Finance import. CSV text is parsed locally and deterministically by the server (no AI, no network).
// Nothing is written until the user confirms on the review step. Accounts -> transactions (deduped) -> snapshot(s).
import React, { useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { api } from './api';
import { money } from './data';
import { Drawer, Label } from './ui';
import { LANE_OPTIONS } from './TxDrawer';

const todayStr = () => new Date().toISOString().split('T')[0];
const getConfidenceLevel = (h) => (h === 'daily' ? 'pending' : h === 'weekly' ? 'provisional' : h === 'monthly' ? 'confirmed' : 'pending');
const BURN_LAYERS = LANE_OPTIONS.slice(0, 4); // behavioral / recurring / systemic / structural, as in TransactionLineEditor
const PREFILL_FIELDS = ['cash_balance', 'invested_balance', 'total_debt', 'total_spend', 'spend_target', 'behavioral_burn', 'recurring_burn', 'systemic_burn', 'interest_drag'];

// ParsedDataReview's mostRecentSnapshot pre-fill (zero/blank numeric fields + debt min payment / credit limit).
function prefill(parsed, recent) {
  const filled = new Set();
  if (!recent) return { parsed, filled };
  const updated = { ...parsed };
  PREFILL_FIELDS.forEach((field) => {
    if ((!updated[field] || updated[field] === 0) && recent[field]) { updated[field] = recent[field]; filled.add(field); }
  });
  if (updated.debt_breakdown && updated.debt_breakdown.length > 0) {
    updated.debt_breakdown = updated.debt_breakdown.map((debt) => {
      const prev = recent.debt_breakdown?.find((d) => d.account_name === debt.account_name);
      if (!prev) return debt;
      const u = { ...debt };
      if (!debt.minimum_payment || debt.minimum_payment === 0) { u.minimum_payment = prev.minimum_payment; filled.add(`debt_${debt.account_name}_minimum_payment`); }
      if (!debt.credit_limit || debt.credit_limit === 0) { u.credit_limit = prev.credit_limit; filled.add(`debt_${debt.account_name}_credit_limit`); }
      return u;
    });
  }
  return { parsed: updated, filled };
}

const SCHEMA = {
  type: 'object',
  properties: {
    cash_balance: { type: 'number' }, invested_balance: { type: 'number' }, total_debt: { type: 'number' }, total_spend: { type: 'number' },
    spend_target: { type: 'number' }, monthly_burn_target: { type: 'number' }, days_in_period: { type: 'number' }, interest_drag: { type: 'number' },
    behavioral_burn: { type: 'number' }, behavioral_burn_seasonal: { type: 'number' }, recurring_burn: { type: 'number' }, systemic_burn: { type: 'number' },
    behavioral_burn_mtd: { type: 'number' }, recurring_burn_mtd: { type: 'number' }, systemic_burn_mtd: { type: 'number' }, structural_burn_mtd: { type: 'number' },
    interest_drag_mtd: { type: 'number' }, total_burn_mtd: { type: 'number' }, behavioral_burn_target: { type: 'number' },
    transactions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          date: { type: 'string' }, merchant: { type: 'string' }, category: { type: 'string' }, amount: { type: 'number' }, card_or_source: { type: 'string' },
          burn_layer: { type: 'string' }, is_seasonal: { type: 'boolean' }, capex: { type: 'boolean' }, tags: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    debt_breakdown: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          account_name: { type: 'string' }, balance: { type: 'number' }, interest_rate: { type: 'number' }, minimum_payment: { type: 'number' },
          credit_limit: { type: 'number' }, utilization: { type: 'number' },
        },
      },
    },
    weaknesses: { type: 'array', items: { type: 'object', properties: { category: { type: 'string' }, description: { type: 'string' }, severity: { type: 'string' } } } },
    signals: { type: 'array', items: { type: 'string' } },
    cfo_verdict: { type: 'string' },
    system_health: { type: 'string' },
  },
};

function buildPrompt({ rawText, date, dateMode, startDate, endDate, timeHorizon, recent }) {
  const currentDate = new Date(date);
  const dayOfMonth = currentDate.getDate();
  const daysInMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
  const dateRangeStr = dateMode === 'range'
    ? `DATE RANGE: ${startDate} to ${endDate} (multi-day ingest — group transactions by their actual dates)`
    : `DATE: ${date} (Day ${dayOfMonth} of ${daysInMonth})`;
  const isCsvInput = /date,description,amount/i.test(rawText.trim().substring(0, 200)) || rawText.trim().split('\n')[0]?.split(',').length >= 5;
  const prompt = `You are a financial data parser. The input may be a CSV transaction export OR a pasted narrative summary.

${dateRangeStr}
TIME HORIZON: ${timeHorizon}

PREVIOUS SNAPSHOT (for MTD accumulation):
${recent ? `
- Previous behavioral_burn_mtd: ${recent.behavioral_burn_mtd || 0}
- Previous recurring_burn_mtd: ${recent.recurring_burn_mtd || 0}
- Previous systemic_burn_mtd: ${recent.systemic_burn_mtd || 0}
- Previous structural_burn_mtd: ${recent.structural_burn_mtd || 0}
- Previous interest_drag_mtd: ${recent.interest_drag_mtd || 0}
- Previous total_burn_mtd: ${recent.total_burn_mtd || 0}
- Known accounts: ${recent.debt_breakdown?.map((d) => d.account_name).join(', ') || 'none'}
` : 'No previous snapshot - this is the first entry.'}

FINANCIAL DATA TO PARSE:
${rawText}

${isCsvInput ? `THE INPUT IS A CSV. Parse EACH data row as one transaction:
- Map columns: Date→date (convert MM/DD/YYYY to YYYY-MM-DD), Description→merchant, Amount→amount (absolute), Category→category, Account Name→card_or_source, Transaction Type→direction (debit=expense, credit=income/refund).
- SKIP rows where Category is "Transfer" or "Credit Card Payment" OR Description contains "Keep the Change", "KeepTheChange", "Interest Payment", or is a credit-card/internal payment ("Payment Thank You", "Credit Card Payment", "Card Payment", "Autopay", "Payment to ... card"). Do NOT skip real expenses that merely contain "Payment" (e.g. "Rent Payment", "Mortgage Payment", "Insurance Payment", merchant names like "... Payments LL").
- Set is_seasonal=false for all (unless clearly a gift/donation like "St Jude").
- Set cash_balance=0, total_debt=0, invested_balance=0 (CSV contains no balance data).` : `STEP 1 — MAP TOP-LEVEL FIELDS:
- cash_total → cash_balance
- debt_total → total_debt
- invested_total → invested_balance (brokerage, IRA, Robinhood, etc — investment account balances; 0 if not present)
- net_free_cash → free_liquid_cash (use directly)
- accounts.credit_cards → debt_breakdown (name → account_name, balance → balance, credit_limit = 0, interest_rate = 0, minimum_payment = 0)

STEP 2 — EXTRACT ALL TRANSACTIONS from line_items:
⚠️ INCLUDE ALL line_items across ALL dates in the array, not just the snapshot date.
- Skip if category is "Transfer" or name contains "Payment"
- Otherwise → add to transactions array with correct burn_layer`}

BURN_LAYER ASSIGNMENT — follow these rules EXACTLY:
- systemic: cloud hosting, software subscriptions, VPN, Slack, Google Workspace, any SaaS/business platform
- behavioral: Google YouTube, Spotify, Netflix, Hulu, Prime Video, entertainment subscriptions, Uber, Lyft, rideshare, dining, shopping, Amazon shopping
- recurring: groceries (Trader Joe's), gas, pharmacy, health/fitness, utility bills
- structural: rent, mortgage, insurance
- income/refund lane: leave as-is, set burn_layer="income" for income rows

CALCULATE BURN TOTALS (sum by lane, absolute values):
- behavioral_burn, recurring_burn, systemic_burn, structural_burn
- total_spend = sum of all burn lanes
- MTD fields = previous MTD values (above) + this period's burn

CFO VERDICT: 1-sentence executive summary.

OUTPUT STRICT JSON ONLY. Keep transactions flat — do NOT include metric_impacts or nested arrays per transaction.`;
  return { prompt, daysInMonth };
}

function normalize(result, { date, timeHorizon, daysInMonth }) {
  return {
    cash_balance: Number(result.cash_balance) || 0,
    invested_balance: Number(result.invested_balance) || 0,
    total_debt: Number(result.total_debt) || 0,
    total_spend: Number(result.total_spend) || 0,
    spend_target: Number(result.spend_target) || 0,
    monthly_burn_target: Number(result.monthly_burn_target) || 0,
    days_in_period: Number(result.days_in_period) || (timeHorizon === 'daily' ? daysInMonth : timeHorizon === 'weekly' ? 7 : 30),
    interest_drag: Number(result.interest_drag) || 0,
    behavioral_burn: Number(result.behavioral_burn) || 0,
    behavioral_burn_seasonal: Number(result.behavioral_burn_seasonal) || 0,
    recurring_burn: Number(result.recurring_burn) || 0,
    systemic_burn: Number(result.systemic_burn) || 0,
    behavioral_burn_mtd: Number(result.behavioral_burn_mtd) || 0,
    recurring_burn_mtd: Number(result.recurring_burn_mtd) || 0,
    systemic_burn_mtd: Number(result.systemic_burn_mtd) || 0,
    structural_burn_mtd: Number(result.structural_burn_mtd) || 0,
    interest_drag_mtd: Number(result.interest_drag_mtd) || 0,
    total_burn_mtd: Number(result.total_burn_mtd) || 0,
    behavioral_burn_target: Number(result.behavioral_burn_target) || 0,
    transactions: (result.transactions || []).map((t) => {
      const categoryLower = String(t.category || '').toLowerCase();
      const burnLayerLower = String(t.burn_layer || t.category || 'behavioral').toLowerCase();
      const isExcluded = Boolean(t.excluded_from_ledger) || categoryLower === 'excluded' || burnLayerLower === 'excluded';
      return {
        date: String(t.date || date),
        merchant: String(t.merchant || 'Unknown'),
        category: String(t.category || 'uncategorized'),
        burn_layer: String(t.burn_layer || t.category || 'behavioral'),
        amount: Number(t.amount) || 0,
        card_or_source: String(t.card_or_source || 'Unknown'),
        is_seasonal: Boolean(t.is_seasonal),
        capex: Boolean(t.capex),
        excluded_from_ledger: isExcluded,
        tags: Array.isArray(t.tags) ? t.tags : [],
        metric_impacts: (t.metric_impacts || []).map((m) => ({ metric: String(m.metric || ''), delta: Number(m.delta) || 0 })),
      };
    }),
    daily_metric_deltas: {
      behavioral_burn_delta: Number(result.daily_metric_deltas?.behavioral_burn_delta) || 0,
      recurring_burn_delta: Number(result.daily_metric_deltas?.recurring_burn_delta) || 0,
      systemic_burn_delta: Number(result.daily_metric_deltas?.systemic_burn_delta) || 0,
      free_cash_delta: Number(result.daily_metric_deltas?.free_cash_delta) || 0,
      total_debt_delta: Number(result.daily_metric_deltas?.total_debt_delta) || 0,
    },
    card_utilization_deltas: [],
    debt_breakdown: (result.debt_breakdown || []).map((d) => ({
      account_name: String(d.account_name || 'Unknown Account'),
      balance: Number(d.balance) || 0,
      interest_rate: Number(d.interest_rate) || 0,
      minimum_payment: Number(d.minimum_payment) || 0,
      credit_limit: Number(d.credit_limit) || 0,
      utilization: Number(d.utilization) || (d.credit_limit > 0 ? (d.balance / d.credit_limit) * 100 : 0),
    })),
    weaknesses: (result.weaknesses || []).map((w) => ({ category: String(w.category || 'General'), description: String(w.description || ''), severity: String(w.severity || 'signal') })),
    signals: (result.signals || []).map((s) => String(s)),
    cfo_verdict: String(result.cfo_verdict || 'No verdict provided'),
    system_health: String(result.system_health || 'stable'),
  };
}

// Persistence: copied from SnapshotIngestion.handleSave (accounts → transactions w/ dedupe → snapshot(s)).
async function persist(parsedData, mostRecentSnapshot) {
  const accountIds = [];
  const accountBalances = [];
  for (const debt of parsedData.debt_breakdown || []) {
    const existingAccounts = await api.entities.Account.filter({ account_name: debt.account_name });
    let account;
    if (existingAccounts.length > 0) {
      account = await api.entities.Account.update(existingAccounts[0].id, {
        current_balance: debt.balance, interest_rate: debt.interest_rate, minimum_payment: debt.minimum_payment, credit_limit: debt.credit_limit,
      });
    } else {
      account = await api.entities.Account.create({
        account_name: debt.account_name, account_type: 'credit_card', current_balance: debt.balance, interest_rate: debt.interest_rate,
        minimum_payment: debt.minimum_payment, credit_limit: debt.credit_limit, status: 'active',
      });
    }
    accountIds.push(account.id);
    accountBalances.push({ account_id: account.id, account_name: account.account_name, balance: debt.balance });
  }

  const transactionIds = [];
  const nonExcludedTransactions = (parsedData.transactions || []).filter((t) => !t.excluded_from_ledger);

  // Dedup guard: natural key of date + merchant + amount (same as classic)
  const uniqueDates = Array.from(new Set(nonExcludedTransactions.map((t) => String(t.date || parsedData.date))));
  const existingKeySet = new Set();
  for (const d of uniqueDates) {
    try {
      const existingTxns = await api.entities.FinancialTransaction.filter({ date: d });
      for (const et of existingTxns) existingKeySet.add(`${et.date}|${(et.merchant || '').toLowerCase().trim()}|${Math.abs(et.amount)}`);
    } catch (e) {
      console.warn(`Dedup fetch failed for ${d}:`, e);
    }
  }

  const dailyTotals = new Map();
  for (const txn of nonExcludedTransactions) {
    let lane = txn.burn_layer || 'behavioral';
    if (!txn.burn_layer) {
      const category = txn.category.toLowerCase();
      if (category.includes('recurring') || category.includes('groceries')) lane = 'recurring';
      else if (category.includes('systemic') || category.includes('interest') || category.includes('fee')) lane = 'systemic';
      else if (category.includes('structural') || category.includes('rent') || category.includes('utilities')) lane = 'structural';
    }
    const amount = Math.abs(txn.amount);
    const txnDate = txn.date || parsedData.date;
    const dedupKey = `${txnDate}|${(txn.merchant || '').toLowerCase().trim()}|${amount}`;
    if (existingKeySet.has(dedupKey)) continue;

    if (!dailyTotals.has(txnDate)) dailyTotals.set(txnDate, { behavioral: 0, recurring: 0, systemic: 0, structural: 0, transactionIds: [] });
    const dayTotals = dailyTotals.get(txnDate);
    if (lane === 'behavioral') dayTotals.behavioral += amount;
    else if (lane === 'recurring') dayTotals.recurring += amount;
    else if (lane === 'systemic') dayTotals.systemic += amount;
    else if (lane === 'structural') dayTotals.structural += amount;

    const accountMatch = accountBalances.find((a) => a.account_name === txn.card_or_source || txn.card_or_source.toLowerCase().includes(a.account_name.toLowerCase()));

    const transaction = await api.entities.FinancialTransaction.create({
      date: txnDate, type: 'expense', amount, merchant: txn.merchant, description: txn.category,
      account_id: accountMatch?.account_id || accountIds[0], lane, is_seasonal: txn.is_seasonal || false,
      excluded_from_ledger: false, tags: txn.tags || [txn.category],
    });
    transactionIds.push(transaction.id);
    dayTotals.transactionIds.push(transaction.id);
    existingKeySet.add(dedupKey);
  }

  const isMultiDay = parsedData.dateMode === 'range' && dailyTotals.size > 1;
  if (isMultiDay) {
    const sortedDates = Array.from(dailyTotals.keys()).sort();
    let mtdBehavioral = mostRecentSnapshot?.behavioral_burn_mtd || 0;
    let mtdRecurring = mostRecentSnapshot?.recurring_burn_mtd || 0;
    let mtdSystemic = mostRecentSnapshot?.systemic_burn_mtd || 0;
    let mtdStructural = mostRecentSnapshot?.structural_burn_mtd || 0;
    let mtdTotal = mostRecentSnapshot?.total_burn_mtd || 0;
    let currentMonth = sortedDates[0]?.substring(0, 7);
    const lastDate = sortedDates[sortedDates.length - 1];
    for (const snapshotDate of sortedDates) {
      const day = dailyTotals.get(snapshotDate);
      const monthKey = snapshotDate.substring(0, 7);
      const isLastDate = snapshotDate === lastDate;
      if (monthKey !== currentMonth) { mtdBehavioral = 0; mtdRecurring = 0; mtdSystemic = 0; mtdStructural = 0; mtdTotal = 0; currentMonth = monthKey; }
      mtdBehavioral += day.behavioral; mtdRecurring += day.recurring; mtdSystemic += day.systemic; mtdStructural += day.structural;
      mtdTotal += day.behavioral + day.recurring + day.systemic + day.structural;
      const snapshotData = {
        ...parsedData, date: snapshotDate,
        behavioral_burn: day.behavioral, recurring_burn: day.recurring, systemic_burn: day.systemic, structural_burn: day.structural,
        total_spend: day.behavioral + day.recurring + day.systemic + day.structural,
        behavioral_burn_mtd: mtdBehavioral, recurring_burn_mtd: mtdRecurring, systemic_burn_mtd: mtdSystemic, structural_burn_mtd: mtdStructural,
        total_burn_mtd: mtdTotal, transaction_ids: day.transactionIds,
      };
      if (isLastDate) {
        snapshotData.account_balances = accountBalances;
        snapshotData.cash_balance = parsedData.cash_balance;
        snapshotData.invested_balance = parsedData.invested_balance;
        snapshotData.total_debt = parsedData.total_debt;
        snapshotData.free_liquid_cash = parsedData.free_liquid_cash;
        snapshotData.debt_breakdown = parsedData.debt_breakdown;
      } else {
        snapshotData.account_balances = [];
        snapshotData.cash_balance = 0;
        snapshotData.invested_balance = 0;
        snapshotData.total_debt = 0;
        snapshotData.free_liquid_cash = 0;
        snapshotData.debt_breakdown = [];
      }
      const existing = await api.entities.FinanceSnapshot.filter({ date: snapshotDate, time_horizon: 'daily' });
      if (existing.length > 0) await api.entities.FinanceSnapshot.update(existing[0].id, snapshotData);
      else await api.entities.FinanceSnapshot.create(snapshotData);
    }
  } else {
    const sortedTxnDates = Array.from(dailyTotals.keys()).sort();
    const effectiveSnapshotDate = sortedTxnDates.length > 0 ? sortedTxnDates[sortedTxnDates.length - 1] : parsedData.date;
    const dayTotals = Array.from(dailyTotals.values())[0] || { behavioral: 0, recurring: 0, systemic: 0, structural: 0 };
    const b = dayTotals.behavioral, r = dayTotals.recurring, s = dayTotals.systemic, st = dayTotals.structural;
    await api.entities.FinanceSnapshot.create({
      ...parsedData, date: effectiveSnapshotDate,
      behavioral_burn: b, recurring_burn: r, systemic_burn: s, structural_burn: st, total_spend: b + r + s + st,
      behavioral_burn_mtd: (mostRecentSnapshot?.behavioral_burn_mtd || 0) + b,
      recurring_burn_mtd: (mostRecentSnapshot?.recurring_burn_mtd || 0) + r,
      systemic_burn_mtd: (mostRecentSnapshot?.systemic_burn_mtd || 0) + s,
      structural_burn_mtd: (mostRecentSnapshot?.structural_burn_mtd || 0) + st,
      total_burn_mtd: (mostRecentSnapshot?.total_burn_mtd || 0) + b + r + s + st,
      transaction_ids: transactionIds, account_balances: accountBalances,
    });
  }
}

/* ---------- UI ---------- */
function NumField({ label, value, onChange, filled }) {
  return (
    <div className="v2-field">
      <Label>{label}{filled && <span className="v2-chip ml-2" title="Value unchanged from previous snapshot">auto-filled</span>}</Label>
      <input className="v2-input plain" type="number" value={value || 0} onChange={(e) => onChange(parseFloat(e.target.value) || 0)} />
    </div>
  );
}

function Review({ p, setP, filled, setFilled }) {
  const setKey = (k, v) => { setP({ ...p, [k]: v }); if (filled.has(k)) { const n = new Set(filled); n.delete(k); setFilled(n); } };
  const setDebt = (i, k, v) => {
    const list = [...(p.debt_breakdown || [])];
    list[i] = { ...list[i], [k]: v };
    setP({ ...p, debt_breakdown: list });
    const fk = `debt_${list[i].account_name}_${k}`;
    if (filled.has(fk)) { const n = new Set(filled); n.delete(fk); setFilled(n); }
  };
  const setTx = (i, patch) => {
    const list = [...p.transactions];
    list[i] = { ...list[i], ...patch };
    setP({ ...p, transactions: list });
  };
  const txs = p.transactions || [];
  const kept = txs.filter((t) => !t.excluded_from_ledger).length;
  return (
    <div className="space-y-8">
      <div>
        <Label>Key metrics</Label>
        <div className="grid grid-cols-2 gap-4 mt-3">
          {[['cash_balance', 'Cash balance'], ['total_debt', 'Total debt'], ['invested_balance', 'Invested balance'], ['total_spend', 'Total spend'], ['spend_target', 'Spend target']].map(([k, t]) => (
            <NumField key={k} label={t} value={p[k]} filled={filled.has(k)} onChange={(v) => setKey(k, v)} />
          ))}
        </div>
      </div>
      <div>
        <Label>Burn breakdown</Label>
        <div className="grid grid-cols-2 gap-4 mt-3">
          {[['behavioral_burn', 'Behavioral'], ['recurring_burn', 'Recurring'], ['systemic_burn', 'Systemic'], ['interest_drag', 'Interest drag']].map(([k, t]) => (
            <NumField key={k} label={t} value={p[k]} filled={filled.has(k)} onChange={(v) => setKey(k, v)} />
          ))}
        </div>
      </div>
      {(p.debt_breakdown || []).length > 0 && (
        <div>
          <Label>Debt accounts ({p.debt_breakdown.length})</Label>
          <div className="space-y-3 mt-3">
            {p.debt_breakdown.map((d, i) => (
              <div key={i} className="v2-glass tight p-4 grid grid-cols-2 gap-3">
                <div className="col-span-2 v2-field"><Label>Account name</Label><input className="v2-input plain" value={d.account_name || ''} onChange={(e) => setDebt(i, 'account_name', e.target.value)} /></div>
                <NumField label="Balance" value={d.balance} onChange={(v) => setDebt(i, 'balance', v)} />
                <NumField label="APR (%)" value={d.interest_rate} onChange={(v) => setDebt(i, 'interest_rate', v)} />
                <NumField label="Min payment" value={d.minimum_payment} filled={filled.has(`debt_${d.account_name}_minimum_payment`)} onChange={(v) => setDebt(i, 'minimum_payment', v)} />
                <NumField label="Credit limit" value={d.credit_limit} filled={filled.has(`debt_${d.account_name}_credit_limit`)} onChange={(v) => setDebt(i, 'credit_limit', v)} />
              </div>
            ))}
          </div>
        </div>
      )}
      <div>
        <Label>Transactions · {kept} of {txs.length} will be saved</Label>
        <div className="text-xs v2-muted mt-1">Exact duplicates (same date + merchant + amount) already in the ledger are skipped on save.</div>
        <div className="space-y-3 mt-3">
          {txs.length === 0 && <div className="v2-muted text-sm">None parsed.</div>}
          {txs.map((t, i) => (
            <div key={i} className={`v2-glass tight p-4 space-y-3 ${t.excluded_from_ledger ? 'opacity-50' : ''}`}>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 v2-field"><Label>Merchant</Label><input className="v2-input plain" value={t.merchant || ''} onChange={(e) => setTx(i, { merchant: e.target.value })} /></div>
                <div className="v2-field"><Label>Date</Label><input type="date" className="v2-input plain" value={t.date || ''} onChange={(e) => setTx(i, { date: e.target.value })} /></div>
                <div className="v2-field"><Label>Amount</Label><input type="number" step="0.01" className="v2-input plain" value={Math.abs(t.amount) || 0} onChange={(e) => setTx(i, { amount: -Math.abs(parseFloat(e.target.value) || 0) })} /></div>
                <div className="col-span-2 v2-field">
                  <Label>Burn layer</Label>
                  <select className="v2-input plain" value={t.burn_layer || t.category || 'behavioral'} onChange={(e) => setTx(i, { burn_layer: e.target.value })}>
                    {!BURN_LAYERS.some(([k]) => k === (t.burn_layer || t.category || 'behavioral')) && <option value={t.burn_layer || t.category}>{t.burn_layer || t.category}</option>}
                    {BURN_LAYERS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs v2-soft">
                {[['capex', 'CapEx'], ['is_seasonal', 'Seasonal'], ['excluded_from_ledger', 'Exclude']].map(([k, n]) => (
                  <label key={k} className="flex items-center gap-2 cursor-pointer"><input type="checkbox" style={{ accentColor: '#8B5CF6' }} checked={!!t[k]} onChange={(e) => setTx(i, { [k]: e.target.checked })} />{n}</label>
                ))}
                <span className="v2-muted">{t.card_or_source}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-4">
        <div className="v2-field"><Label>CFO verdict</Label><input className="v2-input plain" value={p.cfo_verdict || ''} onChange={(e) => setKey('cfo_verdict', e.target.value)} /></div>
        <div className="v2-field"><Label>System health</Label><input className="v2-input plain" value={p.system_health || ''} onChange={(e) => setKey('system_health', e.target.value)} /></div>
      </div>
    </div>
  );
}

function ImportForm({ onClose, onDone }) {
  const [rawText, setRawText] = useState('');
  const [timeHorizon, setTimeHorizon] = useState('daily');
  const [dateMode, setDateMode] = useState('today');
  const [date, setDate] = useState(todayStr());
  const [startDate, setStartDate] = useState(todayStr());
  const [endDate, setEndDate] = useState(todayStr());
  const [busy, setBusy] = useState(false);
  const [parsed, setParsed] = useState(null);
  const [filled, setFilled] = useState(new Set());
  const [recent, setRecent] = useState(null);
  const [csvName, setCsvName] = useState(null);
  const [err, setErr] = useState('');

  const onFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) { setErr('Please upload a CSV file.'); e.target.value = ''; return; }
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result;
      if (typeof text === 'string') { setRawText((prev) => (prev ? prev + '\n\n' + text : text)); setCsvName(file.name); setErr(''); }
    };
    reader.onerror = () => setErr('Failed to read CSV file. Please try again.');
    reader.readAsText(file);
    e.target.value = '';
  };

  const parse = async () => {
    if (!rawText.trim()) return;
    setBusy(true); setErr('');
    try {
      const snapshots = await api.entities.FinanceSnapshot.list('-date', 1);
      const rec = snapshots.length > 0 ? snapshots[0] : null;
      setRecent(rec);
      const { prompt, daysInMonth } = buildPrompt({ rawText, date, dateMode, startDate, endDate, timeHorizon, recent: rec });
      const result = await api.integrations.Core.InvokeLLM({ prompt, response_json_schema: SCHEMA });
      if (result?.llm_error) throw new Error(result.llm_error);
      const normalized = normalize(result, { date, timeHorizon, daysInMonth });
      const processed = {
        date, time_horizon: timeHorizon, confidence_level: getConfidenceLevel(timeHorizon), raw_text_summary: rawText,
        dateMode, startDate, endDate, ...normalized, free_liquid_cash: normalized.cash_balance - normalized.total_debt,
      };
      const pf = prefill(processed, rec);
      setParsed(pf.parsed); setFilled(pf.filled);
    } catch (e) {
      setErr(`Failed to parse financial data${e?.message ? `: ${e.message}` : ''}.`);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true); setErr('');
    try {
      await persist(parsed, recent);
      await onDone();
      onClose();
    } catch (e) {
      console.error('Error saving snapshot:', e);
      setErr(`Failed to save financial snapshot${e?.message ? `: ${e.message}` : ''}. Some rows may already have been written — re-importing skips exact duplicates.`);
      setBusy(false);
    }
  };

  return (
    <>
      <div className="v2-drawer-body v2-scroll">
        {!parsed ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="v2-field">
                <Label>Time horizon</Label>
                <select className="v2-input plain" value={timeHorizon} onChange={(e) => setTimeHorizon(e.target.value)}>
                  <option value="daily">Daily (Pending)</option><option value="weekly">Weekly (Provisional)</option><option value="monthly">Monthly (Confirmed)</option>
                </select>
              </div>
              {timeHorizon === 'daily' && (
                <div className="v2-field">
                  <Label>Date mode</Label>
                  <select className="v2-input plain" value={dateMode} onChange={(e) => {
                    const v = e.target.value; setDateMode(v);
                    if (v === 'yesterday') { const y = new Date(); y.setDate(y.getDate() - 1); setDate(y.toISOString().split('T')[0]); }
                    else if (v === 'today') setDate(todayStr());
                  }}>
                    <option value="today">Today</option><option value="yesterday">Yesterday</option><option value="range">Custom date range</option>
                  </select>
                </div>
              )}
              {timeHorizon === 'daily' && dateMode === 'range' ? (
                <>
                  <div className="v2-field"><Label>Start date</Label><input type="date" className="v2-input plain" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
                  <div className="v2-field"><Label>End date</Label><input type="date" className="v2-input plain" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></div>
                  <div className="col-span-2 text-xs v2-muted">Multi-day mode: a separate daily snapshot is created for each date found in the data.</div>
                </>
              ) : (
                <div className="v2-field"><Label>Date</Label><input type="date" className="v2-input plain" value={date} onChange={(e) => setDate(e.target.value)} /></div>
              )}
            </div>
            <div className="v2-field">
              <div className="flex items-center justify-between gap-3 mb-2">
                <Label className="!mb-0">Financial summary</Label>
                <div className="flex items-center gap-3 min-w-0">
                  {csvName && <span className="flex items-center gap-1 text-xs v2-muted truncate"><FileText size={12} />{csvName}</span>}
                  <label className="v2-btn cursor-pointer !py-1.5 !px-3.5 text-xs"><Upload size={13} />Upload CSV<input type="file" accept=".csv" onChange={onFile} className="hidden" /></label>
                </div>
              </div>
              <textarea className="v2-input plain font-mono text-xs" rows={14} value={rawText} onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste financial summary here, or upload a CSV file above…" />
            </div>
          </div>
        ) : (
          <Review p={parsed} setP={setParsed} filled={filled} setFilled={setFilled} />
        )}
        {err && <div className="v2-err mt-5" role="alert">{err}</div>}
      </div>
      <div className="v2-drawer-foot">
        {!parsed ? (
          <>
            <button type="button" className="v2-btn" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="button" className="v2-btn primary" onClick={parse} disabled={!rawText.trim() || busy}>{busy ? 'Parsing…' : 'Parse & review'}</button>
          </>
        ) : (
          <>
            <button type="button" className="v2-btn" onClick={() => { setParsed(null); setErr(''); }} disabled={busy}>Back</button>
            <button type="button" className="v2-btn primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : `Approve & save · ${money(parsed.total_spend)} spend`}</button>
          </>
        )}
      </div>
    </>
  );
}

export default function ImportDrawer({ open, onClose, onDone }) {
  return (
    <Drawer open={open} onClose={onClose} bare wide title="Import snapshot" subtitle="CSV or pasted summary · review before anything is saved">
      {open && <ImportForm onClose={onClose} onDone={onDone} />}
    </Drawer>
  );
}
