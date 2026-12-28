// Pure helpers for lab import (no React, no aliases): CSV parsing, header mapping, date/range/flag normalization.
// Shared by the /v2 LabImportDrawer (browser) and server/labPdfExtract.js (node) so both normalize identically.

/* ---------- CSV ---------- */
export function detectDelimiter(text) {
  const line = String(text).split(/\r?\n/).find((l) => l.trim()) || '';
  let best = ',', bestN = 0, inQ = false;
  const counts = { ',': 0, '\t': 0, ';': 0 };
  for (const ch of line) {
    if (ch === '"') inQ = !inQ;
    else if (!inQ && ch in counts) counts[ch]++;
  }
  for (const d of [',', '\t', ';']) if (counts[d] > bestN) { best = d; bestN = counts[d]; }
  return best;
}

// RFC-4180-ish: quoted fields, "" escapes, embedded delimiters/newlines, CRLF, BOM. Drops fully blank rows.
export function parseCsv(text, delimiter) {
  const src = String(text ?? '').replace(/^﻿/, '');
  const d = delimiter || detectDelimiter(src);
  const rows = [];
  let row = [], field = '', inQ = false;
  const endField = () => { row.push(field); field = ''; };
  const endRow = () => { endField(); if (row.some((c) => c.trim() !== '')) rows.push(row.map((c) => c.trim())); row = []; };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += ch;
    } else if (ch === '"' && field === '') inQ = true;
    else if (ch === d) endField();
    else if (ch === '\n') endRow();
    else if (ch === '\r') { if (src[i + 1] === '\n') i++; endRow(); }
    else field += ch;
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

/* ---------- scalars ---------- */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const validYmd = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const ymd = (y, m, d) => (validYmd(y, m, d) ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
const fullYear = (yy) => (yy >= 100 ? yy : yy < 70 ? 2000 + yy : 1900 + yy);

// -> 'YYYY-MM-DD' or null. Slash dates are US month/day unless the first part can only be a day.
export function normalizeDate(input) {
  if (input === null || input === undefined) return null;
  const s = String(input).trim().replace(/[T\s]\d{1,2}:\d{2}.*$/, '').replace(/(\d)(st|nd|rd|th)\b/i, '$1');
  if (!s) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (m) {
    let a = +m[1], b = +m[2];
    if (a > 12 && b <= 12) [a, b] = [b, a];
    return ymd(fullYear(+m[3]), a, b);
  }
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{2,4})$/.exec(s);
  if (m) { const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); return mi >= 0 ? ymd(fullYear(+m[3]), mi + 1, +m[2]) : null; }
  m = /^(\d{1,2})[\s-]([A-Za-z]{3,9})\.?,?[\s-](\d{2,4})$/.exec(s);
  if (m) { const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); return mi >= 0 ? ymd(fullYear(+m[3]), mi + 1, +m[1]) : null; }
  return null;
}

const NUM = '-?(?:\\d[\\d,]*\\.?\\d*|\\.\\d+)';
const toNum = (s) => { const n = Number(String(s).replace(/(?<=\d),(?=\d{3})/g, '')); return Number.isFinite(n) ? n : null; };

// "<0.1" / ">100" / "12.5" / "1,234" -> { value, qualifier } or null when not numeric.
export function parseValue(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? { value: input, qualifier: '' } : null;
  const m = new RegExp(`^\\s*(<=|>=|<|>|≤|≥)?\\s*(${NUM})\\s*[*]?\\s*$`).exec(String(input ?? ''));
  if (!m) return null;
  const value = toNum(m[2]);
  return value === null ? null : { value, qualifier: m[1] || '' };
}

// "60-130", "60 – 130", "60 to 130", "<5.7", "<=200", ">40", "≥ 40" -> { low, high } (nulls when unknown).
export function parseRangeText(input) {
  const s = String(input ?? '').trim();
  const none = { low: null, high: null };
  if (!s) return none;
  let m = new RegExp(`^(${NUM})\\s*(?:-|–|—|to)\\s*(${NUM})`, 'i').exec(s);
  if (m) { const low = toNum(m[1]), high = toNum(m[2]); return { low, high }; }
  m = new RegExp(`^(<=|<|≤)\\s*(${NUM})`).exec(s);
  if (m) return { low: null, high: toNum(m[2]) };
  m = new RegExp(`^(>=|>|≥)\\s*(${NUM})`).exec(s);
  if (m) return { low: toNum(m[2]), high: null };
  return none;
}

const numOrNull = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const p = parseValue(v);
  return p ? p.value : null;
};

// Source flag text -> High | Low | Normal | Critical | 'Abnormal' | null
export function normalizeFlag(input) {
  const s = String(input ?? '').trim().toLowerCase().replace(/[.*]/g, '');
  if (!s) return null;
  if (['h', 'hh', 'high', 'hi', 'above', 'above range', 'elevated', '>'].includes(s)) return 'High';
  if (['l', 'll', 'low', 'lo', 'below', 'below range', '<'].includes(s)) return 'Low';
  if (['n', 'normal', 'ok', 'wnl', 'within range', 'in range', 'within normal limits'].includes(s)) return 'Normal';
  if (['c', 'crit', 'critical', 'panic', 'cc'].includes(s)) return 'Critical';
  if (['a', 'abnormal', 'out of range', 'oor'].includes(s)) return 'Abnormal';
  return null;
}

export function computeFlag(value, low, high) {
  const v = Number(value);
  if (!Number.isFinite(v)) return null;
  const hi = numOrNull(high), lo = numOrNull(low);
  if (hi !== null && v > hi) return 'High';
  if (lo !== null && v < lo) return 'Low';
  if (hi !== null || lo !== null) return 'Normal';
  return null;
}

// Parsed flag wins when valid; otherwise derive from value vs range. 'Abnormal' only resolves if the range says which way.
export function resolveFlag(parsedFlag, value, low, high) {
  if (parsedFlag === 'High' || parsedFlag === 'Low' || parsedFlag === 'Normal' || parsedFlag === 'Critical') return parsedFlag;
  const c = computeFlag(value, low, high);
  if (parsedFlag === 'Abnormal') return c === 'High' || c === 'Low' ? c : null;
  return c;
}

/* ---------- header mapping ---------- */
const HEADER_ALIASES = {
  test_name: ['test_name', 'test name', 'test', 'name', 'marker', 'analyte', 'component', 'description', 'biomarker'],
  result_value: ['result_value', 'result value', 'value', 'result'],
  result_unit: ['result_unit', 'unit', 'units', 'result unit'],
  reference_range_low: ['reference_range_low', 'reference range low', 'ref low', 'ref_low', 'low', 'min', 'range low', 'lower'],
  reference_range_high: ['reference_range_high', 'reference range high', 'ref high', 'ref_high', 'high', 'max', 'range high', 'upper'],
  reference_range: ['reference_range', 'reference range', 'ref range', 'ref_range', 'range', 'reference interval', 'normal range', 'reference'],
  flag: ['flag', 'flags', 'status', 'abnormal', 'abnormal flag'],
  collection_date: ['collection_date', 'collection date', 'date', 'collected', 'specimen date', 'draw date', 'date collected', 'collected date', 'test date'],
  provider_name: ['provider_name', 'provider name', 'provider', 'lab', 'lab name', 'laboratory'],
  notes: ['notes', 'note', 'panel', 'comment', 'comments'],
};
const normHeader = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function mapHeaders(headers) {
  const norm = headers.map(normHeader);
  const map = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const a of aliases) {
      const i = norm.indexOf(normHeader(a));
      if (i >= 0 && !Object.values(map).includes(i)) { map[field] = i; break; }
    }
  }
  return map;
}

/* ---------- rows ---------- */
// Editable row shape shared by CSV and PDF paths. Numbers are numbers or null; flagSrc is the *source* flag.
export function makeRow({ test_name, result_value, result_unit, low, high, flag, collection_date, provider_name, notes }, i = 0) {
  return {
    key: `r${i}`,
    test_name: String(test_name ?? '').trim(),
    original_name: String(test_name ?? '').trim(),
    result_value,
    result_unit: result_unit ? String(result_unit).trim() : '',
    reference_range_low: low ?? null,
    reference_range_high: high ?? null,
    flagSrc: normalizeFlag(flag),
    flagManual: undefined,
    collection_date: collection_date || '',
    provider_name: provider_name ? String(provider_name).trim() : '',
    notes: notes ? String(notes).trim() : '',
  };
}

const looksLikeDate = (h) => normalizeDate(h) !== null;

// Returns { rows, skipped, skippedReasons[], mode, warnings[] }. Rows with no date keep collection_date '' (caller applies default).
export function parseLabCsv(text, { defaultProvider = '' } = {}) {
  const grid = parseCsv(text);
  const out = { rows: [], skipped: 0, skippedReasons: [], mode: 'long', warnings: [] };
  if (grid.length < 2) { out.warnings.push('Need a header row and at least one data row.'); return out; }
  const headers = grid[0];
  const map = mapHeaders(headers);
  const dateCols = headers.map((h, i) => (looksLikeDate(h) ? i : -1)).filter((i) => i >= 0);
  const wide = map.result_value === undefined && dateCols.length >= 1;
  const nameCol = map.test_name !== undefined ? map.test_name : (wide ? 0 : undefined);
  if (nameCol === undefined) { out.warnings.push('No test-name column found (try a header like "test_name", "test", "marker" or "analyte").'); return out; }
  if (!wide && map.result_value === undefined) { out.warnings.push('No value column found (try "value", "result" or "result_value").'); return out; }
  const skip = (reason) => { out.skipped++; if (out.skippedReasons.length < 8) out.skippedReasons.push(reason); };
  const cell = (r, i) => (i === undefined ? '' : r[i] ?? '');
  const rowProvider = (r) => cell(r, map.provider_name) || defaultProvider;
  let n = 0;
  if (wide) {
    out.mode = 'wide';
    grid.slice(1).forEach((r, ri) => {
      const name = cell(r, nameCol).trim();
      if (!name) { skip(`Row ${ri + 2}: no test name`); return; }
      const rng = parseRangeText(cell(r, map.reference_range));
      const low = map.reference_range_low !== undefined ? numOrNull(cell(r, map.reference_range_low)) : rng.low;
      const high = map.reference_range_high !== undefined ? numOrNull(cell(r, map.reference_range_high)) : rng.high;
      for (const ci of dateCols) {
        const raw = cell(r, ci).trim();
        if (!raw) continue;
        const pv = parseValue(raw);
        if (!pv) { skip(`${name} (${headers[ci]}): non-numeric value "${raw}"`); continue; }
        out.rows.push(makeRow({
          test_name: name, result_value: pv.value, result_unit: cell(r, map.result_unit), low, high, flag: '',
          collection_date: normalizeDate(headers[ci]), provider_name: rowProvider(r),
          notes: pv.qualifier ? `Reported as ${pv.qualifier}${pv.value}` : cell(r, map.notes),
        }, n++));
      }
    });
    return out;
  }
  grid.slice(1).forEach((r, ri) => {
    const name = cell(r, nameCol).trim();
    if (!name) { skip(`Row ${ri + 2}: no test name`); return; }
    const raw = cell(r, map.result_value).trim();
    const pv = parseValue(raw);
    if (!pv) { skip(`Row ${ri + 2} (${name}): non-numeric value "${raw}"`); return; }
    const rng = parseRangeText(cell(r, map.reference_range));
    const low = map.reference_range_low !== undefined && cell(r, map.reference_range_low).trim() !== '' ? numOrNull(cell(r, map.reference_range_low)) : rng.low;
    const high = map.reference_range_high !== undefined && cell(r, map.reference_range_high).trim() !== '' ? numOrNull(cell(r, map.reference_range_high)) : rng.high;
    const rawDate = cell(r, map.collection_date).trim();
    const date = rawDate ? normalizeDate(rawDate) : '';
    if (rawDate && !date) out.warnings.push(`Row ${ri + 2} (${name}): unrecognized date "${rawDate}" — set it in the table.`);
    const notesCell = cell(r, map.notes).trim();
    out.rows.push(makeRow({
      test_name: name, result_value: pv.value, result_unit: cell(r, map.result_unit), low, high, flag: cell(r, map.flag),
      collection_date: date || '', provider_name: rowProvider(r),
      notes: notesCell || (pv.qualifier ? `Reported as ${raw}` : ''),
    }, n++));
  });
  return out;
}

/* ---------- LLM output (PDF path) ---------- */
// Normalize the model's { lab_results: [...] } into editable rows. Never invents values: rows without a
// test name or numeric value are dropped and counted. Used on the server before returning to the client.
export function normalizeExtracted(obj, { defaultProvider = '' } = {}) {
  const list = Array.isArray(obj) ? obj : Array.isArray(obj?.lab_results) ? obj.lab_results : [];
  const rows = [];
  let skipped = 0;
  list.forEach((x) => {
    if (!x || typeof x !== 'object') { skipped++; return; }
    const name = String(x.test_name ?? '').trim();
    const pv = parseValue(typeof x.result_value === 'string' ? x.result_value : x.result_value ?? '');
    if (!name || !pv) { skipped++; return; }
    const rng = parseRangeText(x.reference_range_text);
    let low = numOrNull(x.reference_range_low), high = numOrNull(x.reference_range_high);
    // v1's prompt used 0 for "unknown"; treat a 0/0 or lone-0 pair as missing unless the text range says otherwise.
    if (low === 0 && (high === 0 || high === null)) low = null;
    if (high === 0 && low === null) high = null;
    if (low === null && rng.low !== null) low = rng.low;
    if (high === null && rng.high !== null) high = rng.high;
    rows.push({
      test_name: name,
      result_value: pv.value,
      result_unit: String(x.result_unit ?? '').trim(),
      reference_range_low: low,
      reference_range_high: high,
      flag: normalizeFlag(x.flag),
      collection_date: normalizeDate(x.collection_date) || '',
      provider_name: String(x.provider_name ?? '').trim() || defaultProvider,
      notes: String(x.notes ?? '').trim() || (pv.qualifier ? `Reported as ${pv.qualifier}${pv.value}` : ''),
    });
  });
  return { rows, skipped };
}
