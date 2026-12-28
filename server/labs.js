// Lab report import backend (no AI, no network):
//   POST /api/labs/extract-pdf  { file_url }  -> text via poppler's `pdftotext` (if installed) -> deterministic line parser
//   POST /api/labs/extract-text { text }      -> same parser on pasted text
// Never writes to the DB; the browser reviews rows and saves them through /api/entities/LabResult/bulk.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { normalizeDate, normalizeExtracted, parseRangeText, parseValue } from '../src/v2/labImport.js';

export class LabError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const MIN_TEXT_CHARS = 40;
const MAX_TEXT_CHARS = 200000;
const PDFTOTEXT_CANDIDATES = ['/opt/homebrew/bin/pdftotext', '/usr/local/bin/pdftotext', '/usr/bin/pdftotext'];
const pdftotextBin = () => process.env.PDFTOTEXT_BIN
  || PDFTOTEXT_CANDIDATES.find((p) => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } })
  || 'pdftotext';

const FLAG_TOKEN = /^(H|L|HH|LL|HIGH|LOW|CRITICAL|NORMAL|\*|A|ABNORMAL)$/i;
const RANGE_TOKEN = /^(?:-?[\d.,]+\s*(?:-|–|—|to)\s*-?[\d.,]+|[<>]=?\s*[\d.,]+|[≤≥]\s*[\d.,]+)$/i;
const DATE_IN_TEXT = /(?:collect(?:ed|ion)(?:\s+date)?|specimen(?:\s+date)?|drawn|date\s+collected)\s*[:#]?\s*([0-9]{1,4}[-/.][0-9]{1,2}[-/.][0-9]{1,4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{2,4})/i;
const PROVIDER_IN_TEXT = /^(?:lab(?:oratory)?|performing lab|provider)\s*[:#]\s*(.+)$/im;

// Parse a "layout" text lab report. A result line looks like:
//   Glucose, Fasting      92    mg/dL    70-99    H
// (columns separated by 2+ spaces or tabs; unit, range and flag are optional).
export function parseLabText(text) {
  const raw = String(text ?? '');
  const header = DATE_IN_TEXT.exec(raw);
  const defaultDate = header ? normalizeDate(header[1]) || '' : '';
  const provider = (PROVIDER_IN_TEXT.exec(raw) || [])[1]?.trim() || '';
  const lab_results = [];
  let skipped = 0;
  for (const line of raw.split(/\r?\n/)) {
    const cells = line.trim().split(/\s{2,}|\t+/).map((c) => c.trim()).filter(Boolean);
    if (cells.length < 2) continue;
    const [name, valueCell, ...rest] = cells;
    if (!/[A-Za-z]/.test(name) || name.length > 60 || /^(test|result|page|patient|date|specimen|collected|reference)/i.test(name)) continue;
    const pv = parseValue(valueCell.replace(/\s*(H|L|HIGH|LOW)$/i, ''));
    if (!pv) { if (/^(negative|positive|see note)/i.test(valueCell)) skipped++; continue; }
    let unit = '', range = '', flag = '';
    for (const c of rest) {
      if (FLAG_TOKEN.test(c)) flag = c;
      else if (RANGE_TOKEN.test(c)) range = c;
      else if (!unit && c.length <= 20 && !/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(c)) unit = c;
    }
    const inlineFlag = /\s(H|L|HIGH|LOW)$/i.exec(valueCell);
    const r = parseRangeText(range);
    lab_results.push({
      test_name: name, result_value: pv.value, result_unit: unit, reference_range_low: r.low, reference_range_high: r.high,
      reference_range_text: range, flag: flag || (inlineFlag ? inlineFlag[1] : ''), collection_date: defaultDate, provider_name: provider, notes: '',
    });
  }
  const { rows, skipped: dropped } = normalizeExtracted({ lab_results });
  return { rows, skipped: skipped + dropped };
}

export function resolveUploadPath(uploadDir, fileUrl) {
  if (typeof fileUrl !== 'string' || !fileUrl.trim()) throw new LabError(400, 'file_url required');
  let s = fileUrl.trim();
  if (s.startsWith('/uploads/')) s = s.slice('/uploads/'.length);
  if (!/^[\w][\w.-]*\.pdf$/i.test(s) || s.includes('..')) throw new LabError(400, 'Invalid file_url: only an uploaded .pdf file is allowed');
  const root = fs.realpathSync(uploadDir);
  let real;
  try { real = fs.realpathSync(path.join(root, s)); } catch { throw new LabError(404, 'Uploaded file not found'); }
  if (path.dirname(real) !== root || !fs.statSync(real).isFile()) throw new LabError(400, 'Invalid file_url');
  return real;
}

export function extractPdfText(file, { bin = pdftotextBin(), timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn(bin, ['-layout', '-enc', 'UTF-8', file, '-'], { shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { return reject(new LabError(503, 'Could not start pdftotext')); }
    let out = '', done = false;
    const finish = (fn, v) => { if (!done) { done = true; clearTimeout(timer); fn(v); } };
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } finish(reject, new LabError(504, 'PDF text extraction timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => { if (out.length < 8 * 1024 * 1024) out += d; });
    child.stderr.on('data', () => {});
    child.on('error', (e) => finish(reject, new LabError(503, e.code === 'ENOENT'
      ? 'PDF text extraction needs the "pdftotext" tool (poppler: `brew install poppler` or `apt install poppler-utils`). Use CSV upload or paste the report text instead.'
      : 'Could not run pdftotext')));
    child.on('close', (code) => {
      if (code !== 0) return finish(reject, new LabError(422, 'Could not read this PDF (corrupt or password-protected). Use CSV upload or paste the report text instead.'));
      const text = out.replace(/\f/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
      if (text.replace(/\s/g, '').length < MIN_TEXT_CHARS) return finish(reject, new LabError(422, 'No text found in this PDF (it looks like a scanned image). Use CSV upload or paste the report text instead.'));
      finish(resolve, text);
    });
  });
}

export function extractFromText(text) {
  const raw = String(text ?? '').trim();
  if (raw.replace(/\s/g, '').length < MIN_TEXT_CHARS) throw new LabError(400, 'Not enough text to extract lab results from');
  const truncated = raw.length > MAX_TEXT_CHARS;
  return { ...parseLabText(truncated ? raw.slice(0, MAX_TEXT_CHARS) : raw), truncated };
}

export function labsRouter({ uploadDir, pdf = {} }) {
  const r = express.Router();
  const send = (res, p) => Promise.resolve(p).then((v) => res.json(v)).catch((e) => {
    if (e instanceof LabError) return res.status(e.status).json({ error: e.message });
    console.error('[labs] extraction failed:', e.message);
    res.status(500).json({ error: 'Lab extraction failed' });
  });
  r.post('/extract-pdf', (req, res) => send(res, (async () => {
    const text = await extractPdfText(resolveUploadPath(uploadDir, req.body?.file_url), pdf);
    return { ...extractFromText(text), text_chars: text.length };
  })()));
  r.post('/extract-text', (req, res) => send(res, (async () => extractFromText(req.body?.text))()));
  return r;
}
