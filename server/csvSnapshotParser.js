// Deterministic CSV -> FinanceSnapshot parser. No AI, no network. Mirrors the rules in the
// SnapshotIngestion.jsx prompt (column mapping, transfer skipping, burn lanes, MTD rollups).

const MARK_START = 'FINANCIAL DATA TO PARSE:';
const END_MARKERS = ['\n\nTHE INPUT IS A CSV.', '\n\nSTEP 1 — MAP TOP-LEVEL FIELDS:', '\n\nBURN_LAYER ASSIGNMENT'];
export const CSV_MARKER = 'THE INPUT IS A CSV.';
const LANES = ['behavioral', 'recurring', 'systemic', 'structural'];
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// ---------- prompt extraction ----------
export function isCsvSnapshotPrompt(prompt) {
  return typeof prompt === 'string' && prompt.includes(MARK_START) && prompt.includes('\n\n' + CSV_MARKER);
}

export function extractFromPrompt(prompt) {
  const p = String(prompt || '');
  const s = p.indexOf(MARK_START);
  let csvText = '';
  if (s >= 0) {
    const from = s + MARK_START.length;
    let end = -1;
    for (const m of END_MARKERS) {
      const i = p.lastIndexOf(m);
      if (i >= from && (end < 0 || i < end)) end = i; // earliest rules marker after the data
    }
    // raw data could in theory contain a marker; the rules block always follows the LAST data, so prefer lastIndexOf of the CSV marker
    const csvEnd = p.lastIndexOf('\n\n' + CSV_MARKER);
    if (csvEnd >= from) end = csvEnd;
    csvText = p.slice(from, end >= 0 ? end : p.length).replace(/^\r?\n/, '');
  }
  const prev = {};
  const header = s >= 0 ? p.slice(0, s) : p;
  for (const m of header.matchAll(/^- Previous (\w+): (-?[\d.]+(?:e[+-]?\d+)?)\s*$/gim)) prev[m[1]] = Number(m[2]) || 0;
  const ctx = { horizon: (/TIME HORIZON:\s*(\w+)/i.exec(header) || [])[1] || 'daily', mode: 'single' };
  const range = /DATE RANGE:\s*(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})/i.exec(header);
  const single = /DATE:\s*(\d{4}-\d{2}-\d{2})(?:\s*\(Day\s+(\d+)\s+of\s+(\d+)\))?/i.exec(header);
  if (range) { ctx.mode = 'range'; ctx.startDate = range[1]; ctx.endDate = range[2]; ctx.date = range[2]; }
  else if (single) { ctx.date = single[1]; if (single[3]) ctx.daysInMonth = Number(single[3]); }
  return { csvText, prev, ctx, hasPrevious: !/No previous snapshot/i.test(header) };
}

// ---------- CSV tokenizer (quotes, CRLF, BOM, embedded newlines) ----------
export function parseCsvRows(text) {
  const t = String(text || '').replace(/^﻿/, '');
  const rows = [];
  let row = [], f = '', q = false, i = 0;
  const endField = () => { row.push(f); f = ''; };
  const endRow = () => { endField(); if (row.some((c) => c.trim() !== '')) rows.push(row); row = []; };
  while (i < t.length) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"' && f === '') q = true;
    else if (c === ',') endField();
    else if (c === '\r') { if (t[i + 1] === '\n') i++; endRow(); }
    else if (c === '\n') endRow();
    else f += c;
    i++;
  }
  if (f !== '' || row.length) endRow();
  return rows.map((r) => r.map((c) => c.replace(/^﻿/, '').trim()));
}

// ---------- field helpers ----------
export function parseAmount(s) {
  let v = String(s ?? '').trim();
  if (!v) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(v)) { neg = true; v = v.slice(1, -1); }
  if (/-\s*$/.test(v)) { neg = true; v = v.replace(/-\s*$/, ''); }
  if (/^-|^\$-|^-\s*\$/.test(v)) neg = true;
  v = v.replace(/[^0-9.]/g, '');
  if (!v || v === '.') return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

export function normalizeDate(s) {
  const v = String(s ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v);
  let y, mo, d;
  if (m) [y, mo, d] = [m[1], m[2], m[3]];
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/.exec(v))) {
    [mo, d, y] = [m[1], m[2], m[3]];
    if (y.length === 2) y = '20' + y;
  } else return null;
  const Y = Number(y), M = Number(mo), D = Number(d);
  if (M < 1 || M > 12 || D < 1 || D > 31) return null;
  return `${String(Y).padStart(4, '0')}-${String(M).padStart(2, '0')}-${String(D).padStart(2, '0')}`;
}

const HEADER_ALIASES = {
  date: ['date', 'transaction date', 'posted date', 'post date', 'posting date'],
  description: ['description', 'merchant', 'name', 'payee'],
  amount: ['amount', 'transaction amount'],
  category: ['category'],
  account: ['account name', 'account'],
  type: ['transaction type', 'type', 'direction'],
  debit: ['debit'],
  credit: ['credit'],
};
// Default Mint-style column order, used only when a file has no header row.
const DEFAULT_COLS = { date: 0, description: 1, amount: 3, type: 4, category: 5, account: 6 };

function mapHeader(row) {
  const cells = row.map((c) => c.toLowerCase().trim());
  const map = {};
  for (const [k, names] of Object.entries(HEADER_ALIASES)) {
    const idx = cells.findIndex((c) => names.includes(c));
    if (idx >= 0) map[k] = idx;
  }
  const ok = map.date !== undefined && map.description !== undefined && (map.amount !== undefined || map.debit !== undefined || map.credit !== undefined);
  return ok ? map : null;
}

// ---------- classification ----------
// Internal-transfer rows only. A bare "payment" is NOT enough: "Rent Payment", "Insurance Payment",
// "Social Online Payments LL" are real spend. Skip only when the description names a card/bank-internal
// payment pattern, or the category says transfer / credit-card payment.
const SKIP_CATEGORY = /^(transfer|(credit )?card payments?|credit card payments?)$/i;
const SKIP_DESC = [
  /keep the change/i, /keepthechange/i, /interest payment/i,
  /\bpayment[\s,-]+thank you\b/i,                 // "Payment Thank You", "Online Payment Thank You"
  /\b(credit )?card (auto ?)?payment\b/i,         // "Credit Card Payment", "Chase Credit Card Payment", "Card Payment"
  /\bpayment to .*\bcard\b/i,                     // "Payment to Chase card"
  /^(crd |card )?auto ?pay\b/i,                   // "AUTOPAY", "CRD AUTOPAY", "Autopay Payment"
  /\bach pmt\b.*\b(card|crd|visa|mastercard|amex|discover)\b/i, // ACH PMT to a card
];
export function shouldSkip(description, category) {
  if (SKIP_CATEGORY.test(String(category || '').trim())) return true;
  return SKIP_DESC.some((re) => re.test(description || ''));
}

const RX = (s) => new RegExp(s, 'i');
const SYSTEMIC_MERCHANT = RX('\\b(anthropic|claude\\.ai|openai|mailchimp|slack|upwork|expressvpn|express vpn|google workspace|gsuite|g suite|google cloud|facebook ads|facebk|fb ads|meta ads|github|vercel|netlify|heroku|digitalocean|aws|amazon web services|cloudflare|godaddy|namecheap|squarespace|zapier|notion|figma|atlassian|jira|zoom|dropbox|twilio|sendgrid|stripe fee|quickbooks|intuit|adobe|canva|linkedin|hubspot|shopify|supabase|render\\.com|openrouter)\\b');
const SYSTEMIC_CATEGORY = RX('\\b(software|saas|advertising|business services?|office supplies|web services|hosting|domain|professional services?)\\b');
const STRUCTURAL = RX('\\b(mortgage|insurance|geico|state farm|progressive|allstate|lemonade|landlord|hoa)\\b|\\brent\\b(?![- ]a[- ]car)|\\brental payment|\\blease\\b');
const RECURRING = RX('\\b(grocery|groceries|trader joe|whole foods|safeway|kroger|aldi|sprouts|publix|costco|gas station|gas & fuel|fuel|chevron|shell|exxon|arco|mobil|pharmacy|cvs|walgreens|rite aid|health|fitness|gym|yoga|pilates|doctor|dental|dentist|medical|utilit(?:y|ies)|electric|water bill|pg&e|pge|comcast|xfinity|spectrum|verizon|at&t|t-mobile|internet|phone bill)\\b');
const BEHAVIORAL = RX('\\b(youtube|spotify|netflix|hulu|prime video|disney|hbo|max\\.com|apple music|entertainment|uber|lyft|rideshare|restaurant|dining|fast food|coffee|cafe|bar|doordash|grubhub|amazon|shopping|target|walmart|ebay|etsy)\\b');

export function classify({ merchant, category, direction }) {
  if (direction === 'income') return 'income';
  const m = String(merchant || ''), c = String(category || '');
  // structural first (rent/mortgage/insurance override SaaS-looking text), then systemic vendors, then behavior/recurring.
  if (STRUCTURAL.test(c) || STRUCTURAL.test(m)) return 'structural';
  if (SYSTEMIC_MERCHANT.test(m) || SYSTEMIC_CATEGORY.test(c)) return 'systemic';
  if (BEHAVIORAL.test(m)) return 'behavioral';
  if (RECURRING.test(c) || RECURRING.test(m)) return 'recurring';
  return 'behavioral';
}

const SEASONAL = RX('\\b(st\\.? jude|donation|donate|charity|gift|gifts)\\b');

// ---------- main ----------
export function parseCsvSnapshot(csvText, prev = {}, ctx = {}) {
  const rows = parseCsvRows(csvText);
  const fallbackDate = ctx.date || ctx.endDate || new Date().toISOString().slice(0, 10);
  let skipped = 0, bad = 0;
  const anyHeader = rows.some((r) => mapHeader(r));
  // each data row uses the most recent header above it (pastes may hold several CSVs); no header at all -> default order
  const raw = [];
  let cols = null;
  for (const row of rows) {
    const hdr = mapHeader(row);
    if (hdr) { cols = hdr; continue; }
    raw.push({ row, cols: cols || (anyHeader ? null : DEFAULT_COLS) });
  }

  const recs = [];
  for (const { row, cols: c } of raw) {
    if (!c) { bad++; continue; } // data rows before any header in a mixed paste
    const get = (k) => (c[k] !== undefined ? row[c[k]] ?? '' : '');
    const description = get('description');
    const category = get('category');
    if (shouldSkip(description, category)) { skipped++; continue; }
    let amt = parseAmount(get('amount'));
    let typeCell = get('type').toLowerCase();
    if (c.amount === undefined) { // separate Debit / Credit columns
      const d = parseAmount(get('debit')), cr = parseAmount(get('credit'));
      if (Number.isFinite(d) && d !== 0) { amt = Math.abs(d); typeCell = 'debit'; }
      else if (Number.isFinite(cr) && cr !== 0) { amt = Math.abs(cr); typeCell = 'credit'; }
    }
    if (!Number.isFinite(amt) || amt === 0) { bad++; continue; }
    const date = normalizeDate(get('date'));
    if (!date) { bad++; continue; }
    recs.push({ date, merchant: description || 'Unknown', category, amt, typeCell, account: get('account') });
  }

  // direction: explicit type column wins; otherwise sign (negative=spend) if the file mixes signs, else all spend
  const hasNeg = recs.some((r) => r.amt < 0), hasPos = recs.some((r) => r.amt > 0);
  const transactions = [];
  const burn = { behavioral: 0, recurring: 0, systemic: 0, structural: 0 };
  let income = 0, incomeCount = 0;
  for (const r of recs) {
    let direction;
    if (/credit|refund|deposit|income/.test(r.typeCell)) direction = 'income';
    else if (/debit|expense|purchase|sale|withdraw/.test(r.typeCell)) direction = 'expense';
    else direction = hasNeg && hasPos ? (r.amt > 0 ? 'income' : 'expense') : 'expense';
    const amount = r2(Math.abs(r.amt));
    const burn_layer = classify({ merchant: r.merchant, category: r.category, direction });
    if (burn_layer === 'income') { income += amount; incomeCount++; } else burn[burn_layer] += amount;
    transactions.push({
      date: r.date,
      merchant: r.merchant,
      category: r.category || 'uncategorized',
      amount,
      card_or_source: r.account || 'Unknown',
      burn_layer,
      is_seasonal: SEASONAL.test(r.merchant) || SEASONAL.test(r.category),
      capex: false,
      tags: [r.category || (burn_layer === 'income' ? 'income' : 'uncategorized')],
    });
  }
  for (const l of LANES) burn[l] = r2(burn[l]);
  const total_spend = r2(LANES.reduce((s, l) => s + burn[l], 0));

  // MTD: previous MTD + this period's burn. A period crossing a month boundary resets MTD to the latest month
  // only (same as the multi-day save path in SnapshotIngestion.handleSave).
  const months = [...new Set(transactions.map((t) => t.date.slice(0, 7)))].sort();
  const latest = months[months.length - 1];
  const inMtd = months.length > 1 ? transactions.filter((t) => t.date.startsWith(latest)) : transactions;
  const mtdBurn = { behavioral: 0, recurring: 0, systemic: 0, structural: 0 };
  for (const t of inMtd) if (t.burn_layer in mtdBurn) mtdBurn[t.burn_layer] += t.amount;
  const base = months.length > 1 ? {} : prev;
  const mtd = (k) => r2((Number(base[k]) || 0) + (mtdBurn[k.replace('_burn_mtd', '')] || 0));
  const mtdTotal = r2((Number(base.total_burn_mtd) || 0) + LANES.reduce((s, l) => s + mtdBurn[l], 0));

  const dates = transactions.map((t) => t.date).sort();
  let days_in_period;
  if (ctx.mode === 'range' && ctx.startDate && ctx.endDate) {
    days_in_period = Math.max(1, Math.round((Date.parse(ctx.endDate) - Date.parse(ctx.startDate)) / 864e5) + 1);
  } else if (ctx.horizon === 'weekly') days_in_period = 7;
  else if (ctx.horizon === 'monthly') days_in_period = 30;
  else days_in_period = ctx.daysInMonth || 30;

  const top = LANES.slice().sort((a, b) => burn[b] - burn[a])[0];
  const fmt = (n) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const span = dates.length ? (dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]} to ${dates[dates.length - 1]}`) : fallbackDate;
  const cfo_verdict = transactions.length === 0
    ? `No spend transactions found in the CSV (${skipped} transfer/payment rows skipped${bad ? `, ${bad} unreadable rows` : ''}).`
    : `${transactions.length - incomeCount} spend transactions (${span}) total ${fmt(total_spend)}, led by ${top} at ${fmt(burn[top])}` +
      `${incomeCount ? `, with ${fmt(r2(income))} income/refunds` : ''}; ${skipped} transfer/payment rows skipped${bad ? `, ${bad} unreadable rows` : ''}.`;

  return {
    cash_balance: 0, invested_balance: 0, total_debt: 0,
    total_spend,
    spend_target: 0, monthly_burn_target: 0,
    days_in_period,
    interest_drag: 0,
    behavioral_burn: burn.behavioral,
    behavioral_burn_seasonal: r2(transactions.filter((t) => t.burn_layer === 'behavioral' && t.is_seasonal).reduce((s, t) => s + t.amount, 0)),
    recurring_burn: burn.recurring,
    systemic_burn: burn.systemic,
    structural_burn: burn.structural,
    behavioral_burn_mtd: mtd('behavioral_burn_mtd'),
    recurring_burn_mtd: mtd('recurring_burn_mtd'),
    systemic_burn_mtd: mtd('systemic_burn_mtd'),
    structural_burn_mtd: mtd('structural_burn_mtd'),
    interest_drag_mtd: r2(Number(base.interest_drag_mtd) || 0),
    total_burn_mtd: mtdTotal,
    behavioral_burn_target: 0,
    transactions,
    debt_breakdown: [],
    weaknesses: [],
    signals: [],
    cfo_verdict,
    system_health: 'stable',
    _csv_stats: { rows_read: raw.length, skipped_transfers: skipped, unreadable: bad, income_total: r2(income) },
  };
}

// Convenience: full InvokeLLM prompt -> snapshot object.
export function parseSnapshotPrompt(prompt) {
  const { csvText, prev, ctx } = extractFromPrompt(prompt);
  return parseCsvSnapshot(csvText, prev, ctx);
}
