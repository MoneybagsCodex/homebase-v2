// HomeBase v2 Express app factory (used by server/index.js and by the test suite).
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ENTITIES, ROOT, columnsOf } from './db.js';
import { radarRouter } from './radar.js';
import { labsRouter } from './labs.js';
import { createOuraSync } from './oura.js';
import { isV2Path, titleForPath } from '../src/lib/routeTitle.js';
import { isCsvSnapshotPrompt, parseCsvSnapshot, parseSnapshotPrompt } from './csvSnapshotParser.js';

const newId = () => crypto.randomBytes(12).toString('hex');
const nowIso = () => new Date().toISOString();
const RESERVED = new Set(['id', 'created_date', 'updated_date']);

export function createApp(db, { uploadDir, distDir = path.join(ROOT, 'dist'), env = process.env, ouraFetch } = {}) {
  uploadDir = uploadDir || fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'homebase-uploads-'));
  fs.mkdirSync(uploadDir, { recursive: true });
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  // Loopback Host header only (DNS-rebinding defense).
  app.use((req, res, next) => {
    const h = (req.headers.host || '').replace(/:\d+$/, '');
    if (h && !['127.0.0.1', 'localhost', '[::1]'].includes(h)) return res.status(403).json({ error: 'forbidden host' });
    next();
  });

  app.get('/api/health', (req, res) => res.json({ ok: true, app: 'homebase-v2' }));

  // ---------- profile (fictional persona; env vars override the stored values) ----------
  app.get('/api/profile', (req, res) => {
    const s = Object.fromEntries(db.prepare("SELECT key,value FROM app_settings WHERE key LIKE 'persona_%'").all().map((r) => [r.key.slice(8), r.value]));
    const name = process.env.HOMEBASE_PERSONA_NAME || s.name || 'Alex Rivera';
    res.json({ name, first_name: process.env.HOMEBASE_PERSONA_NAME ? name.split(' ')[0] : (s.first_name || name.split(' ')[0]), email: s.email || null, location: s.location || null });
  });

  // ---------- generic entity API (relational tables, JSON columns handled) ----------
  const meta = {};
  for (const [name, def] of Object.entries(ENTITIES)) meta[name] = { ...def, json: def.json || [], bool: def.bool || [], cols: new Set(columnsOf(db, def.table)) };
  const outRow = (m, r) => {
    const o = { ...r };
    for (const c of m.json) if (typeof o[c] === 'string') { try { o[c] = JSON.parse(o[c]); } catch { o[c] = []; } }
    for (const c of m.bool) o[c] = !!o[c];
    return o;
  };
  const inRow = (m, body) => {
    const o = {};
    for (const [k, v] of Object.entries(body || {})) {
      if (RESERVED.has(k) || !m.cols.has(k)) continue;
      if (m.json.includes(k)) o[k] = v == null ? null : JSON.stringify(v);
      else if (m.bool.includes(k)) o[k] = v ? 1 : 0;
      else if (v !== null && typeof v === 'object') o[k] = JSON.stringify(v);
      else o[k] = v === undefined ? null : v;
    }
    return o;
  };
  const ent = express.Router();
  ent.use('/:entity', (req, res, next) => (meta[req.params.entity] ? next() : res.status(404).json({ error: `Unknown entity: ${req.params.entity}` })));
  const insert = (m, body) => {
    const row = inRow(m, body);
    const t = nowIso();
    const id = body?.id && typeof body.id === 'string' ? body.id : newId();
    const cols = ['id', 'created_date', 'updated_date', ...Object.keys(row)];
    db.prepare(`INSERT INTO ${m.table} (${cols.join(',')}) VALUES (${cols.map((c) => '@' + c).join(',')})`).run({ id, created_date: t, updated_date: t, ...row });
    return outRow(m, db.prepare(`SELECT * FROM ${m.table} WHERE id=?`).get(id));
  };
  const orderBy = (m, sort) => {
    const parts = String(sort || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
      const f = s.replace(/^[-+]/, '');
      return m.cols.has(f) ? `${f} ${s.startsWith('-') ? 'DESC' : 'ASC'}` : null;
    }).filter(Boolean);
    return parts.length ? `${parts.join(', ')}, id` : 'created_date DESC, id';
  };
  ent.get('/:entity', (req, res) => {
    const m = meta[req.params.entity];
    let filter = {};
    if (req.query.q) { try { filter = JSON.parse(req.query.q); } catch { return res.status(400).json({ error: 'invalid q JSON' }); } }
    const where = [], params = [];
    for (const [k, v] of Object.entries(filter)) {
      if (!m.cols.has(k)) return res.status(400).json({ error: `unknown field: ${k}` });
      if (v === null) where.push(`${k} IS NULL`); else { where.push(`${k} = ?`); params.push(typeof v === 'boolean' ? +v : v); }
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10000, 1), 50000);
    const skip = Math.max(parseInt(req.query.skip, 10) || 0, 0);
    const rows = db.prepare(`SELECT * FROM ${m.table} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${orderBy(m, req.query.sort)} LIMIT ? OFFSET ?`).all(...params, limit, skip);
    res.json(rows.map((r) => outRow(m, r)));
  });
  const conflict = (res, e) => (e?.code?.startsWith('SQLITE_CONSTRAINT') ? res.status(409).json({ error: `Constraint failed: ${e.message}` }) : null);
  ent.post('/:entity/bulk', (req, res) => {
    if (!Array.isArray(req.body)) return res.status(400).json({ error: 'array body required' });
    const m = meta[req.params.entity];
    try { res.status(201).json(db.transaction(() => req.body.map((b) => insert(m, b)))()); } catch (e) { conflict(res, e) || res.status(500).json({ error: 'Internal error' }); }
  });
  ent.post('/:entity', (req, res) => {
    try { res.status(201).json(insert(meta[req.params.entity], req.body)); } catch (e) { conflict(res, e) || res.status(500).json({ error: 'Internal error' }); }
  });
  ent.get('/:entity/:id', (req, res) => {
    const m = meta[req.params.entity];
    const r = db.prepare(`SELECT * FROM ${m.table} WHERE id=?`).get(req.params.id);
    r ? res.json(outRow(m, r)) : res.status(404).json({ error: 'Not found' });
  });
  const update = (req, res) => {
    const m = meta[req.params.entity];
    if (!db.prepare(`SELECT 1 FROM ${m.table} WHERE id=?`).get(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const row = inRow(m, req.body);
    const keys = Object.keys(row);
    try {
      db.prepare(`UPDATE ${m.table} SET ${[...keys.map((k) => `${k}=@${k}`), 'updated_date=@updated_date'].join(', ')} WHERE id=@id`).run({ ...row, updated_date: nowIso(), id: req.params.id });
    } catch (e) { return conflict(res, e) || res.status(500).json({ error: 'Internal error' }); }
    res.json(outRow(m, db.prepare(`SELECT * FROM ${m.table} WHERE id=?`).get(req.params.id)));
  };
  ent.patch('/:entity/:id', update);
  ent.put('/:entity/:id', update);
  ent.delete('/:entity/:id', (req, res) => {
    const r = db.prepare(`DELETE FROM ${meta[req.params.entity].table} WHERE id=?`).run(req.params.id);
    r.changes ? res.json({ success: true }) : res.status(404).json({ error: 'Not found' });
  });
  app.use('/api/entities', ent);

  app.use('/api/radar', radarRouter(db));
  app.use('/api/labs', labsRouter({ uploadDir }));

  // ---------- optional Oura sync (needs OURA_ACCESS_TOKEN; see README) ----------
  const syncOura = createOuraSync({ db, env, ...(ouraFetch ? { fetchImpl: ouraFetch } : {}) });
  app.post('/api/oura/sync', async (req, res) => {
    const { status, body } = await syncOura();
    res.status(status).json(body);
  });

  // ---------- agents (sample usage data from the DB) ----------
  app.get('/api/agents', (req, res) => {
    const plans = db.prepare('SELECT key,name,description,monthly_cost AS cost,used_pct AS used,reset_note AS reset FROM agent_plans ORDER BY sort_order').all();
    const routines = db.prepare('SELECT name,route,runs_7d AS runs,share_pct AS share,cost_tier AS tier,status FROM agent_routines ORDER BY sort_order').all();
    const usage = db.prepare('SELECT date, primary_units AS "primary", offload_units AS "offload" FROM agent_usage_daily ORDER BY date').all();
    const setting = (k) => db.prepare('SELECT value FROM app_settings WHERE key=?').get(k)?.value ?? null;
    const spend = plans.reduce((a, p) => a + (Number(String(p.cost).replace(/[^0-9.]/g, '')) || 0), 0);
    res.json({
      plans, routines, usage,
      kpis: {
        monthly_spend: spend, plan_count: plans.length,
        weekly_usage_pct: plans.length ? Math.round(plans.reduce((a, p) => a + p.used, 0) / plans.length) : 0,
        active_bots: routines.filter((r) => r.status !== 'Idle').length, radar_routines: routines.filter((r) => /radar/i.test(r.route || '')).length,
        est_saved: setting('agents_est_saved'), est_saved_caption: setting('agents_est_saved_caption'),
      },
    });
  });

  // ---------- finance CSV import (deterministic parser; no AI) ----------
  app.post('/api/finance/parse-csv-snapshot', (req, res) => {
    const b = req.body || {};
    if (typeof b.csv !== 'string' || !b.csv.trim()) return res.status(400).json({ error: 'csv (string) required' });
    const ctx = { horizon: b.timeHorizon || 'daily', mode: b.startDate && b.endDate ? 'range' : 'single', date: b.date || b.endDate, startDate: b.startDate, endDate: b.endDate };
    res.json(parseCsvSnapshot(b.csv, b.previous || {}, ctx));
  });
  app.post('/api/integrations/core/InvokeLLM', (req, res) => {
    const prompt = req.body?.prompt;
    if (isCsvSnapshotPrompt(prompt)) {
      try { return res.json(parseSnapshotPrompt(prompt)); } catch (e) { return res.status(422).json({ error: 'Could not parse CSV snapshot: ' + e.message }); }
    }
    res.status(501).json({ error: 'No AI backend is bundled. Paste or upload a transaction CSV (columns: date, description, amount, category, account).' });
  });

  const upload = multer({
    storage: multer.diskStorage({ destination: uploadDir, filename: (req, file, cb) => cb(null, newId() + path.extname(file.originalname || '').replace(/[^.\w]/g, '').slice(0, 12)) }),
    limits: { fileSize: 50 * 1024 * 1024 },
  });
  app.post('/api/integrations/core/UploadFile', upload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'file field required' });
    res.json({ file_url: '/uploads/' + req.file.filename });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // ---------- frontend ----------
  app.get('/', (req, res) => res.redirect(302, '/v2'));
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir, { index: false }));
    const index = path.join(distDir, 'index.html');
    app.use(async (req, res, next) => { // SPA fallback (/v2/*) with the tab title stamped into the served HTML
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (!isV2Path(req.path)) return res.sendFile(index);
      try {
        const html = await fs.promises.readFile(index, 'utf8');
        res.type('html').send(html.replace(/<title>[^<]*<\/title>/, `<title>${titleForPath(req.path)}</title>`));
      } catch (e) { next(e); }
    });
  } else {
    app.get('/v2{/*splat}', (req, res) => res.status(503).type('text').send('Frontend not built. Run: npm run build'));
  }

  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    console.error('[error]', err.message);
    res.status(500).json({ error: 'Internal error' });
  });
  return app;
}
