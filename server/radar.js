// Radar: upsert logic and Express routes for the AI/dev-ecosystem intelligence feed. Only touches radar_items / radar_meta.
import express from 'express';

export const DECISIONS = ['Action required', 'Worth testing', 'Watch'];
const JSON_META = ['groups', 'scans', 'landscape', 'my_stack'];

// Tables are created by server/db.js (ensureSchema); kept as a no-op for callers that expect it.
export function ensureRadarTables() {}

export const TAKEAWAY_MAX_ITEMS = 4;
export const TAKEAWAY_MAX_CHARS = 240;

// Returns string[] (cleaned, <= 4 bullets) or null when the value is not an array.
export function sanitizeTakeaways(v) {
  if (!Array.isArray(v)) return null;
  const out = [];
  for (const t of v) {
    if (typeof t !== 'string') continue;
    const s = t.trim().replace(/^(?:[-*•]+\s*)+/, '').trim().slice(0, TAKEAWAY_MAX_CHARS).trim();
    if (!s) continue;
    out.push(s);
    if (out.length === TAKEAWAY_MAX_ITEMS) break;
  }
  return out;
}

// Parses the stored JSON text; anything unreadable yields [].
const parseStoredTakeaways = (raw) => {
  if (!raw) return [];
  try { return sanitizeTakeaways(JSON.parse(raw)) ?? []; } catch { return []; }
};

const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

// Returns { item } or { error }
export function normalizeItem(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { error: 'item must be an object' };
  const id = str(x.id), title = str(x.title), vendor = str(x.vendor);
  if (!id) return { error: 'item.id required' };
  if (!title) return { error: `item ${id}: title required` };
  if (!vendor) return { error: `item ${id}: vendor required` };
  if (!DECISIONS.includes(x.decision)) return { error: `item ${id}: decision must be one of ${DECISIONS.join(' | ')}` };
  if (!isDay(x.date)) return { error: `item ${id}: date must be YYYY-MM-DD` };
  let urls = x.source_urls;
  if (urls == null) urls = x.source_url ? [x.source_url] : [];
  if (!Array.isArray(urls) || urls.some((u) => typeof u !== 'string')) return { error: `item ${id}: source_urls must be string[]` };
  // null = "no takeaways supplied" (keeps any existing value on upsert); invalid input is treated the same way.
  const tk = sanitizeTakeaways(x.takeaways);
  return {
    item: {
      id, date: x.date, vendor, title, decision: x.decision,
      category: str(x.area_label) || str(x.category) || str(x.section),
      summary: str(x.summary), evidence: str(x.evidence), find_it: str(x.find_it), next_action: str(x.next_action),
      source_url: urls[0] || null, source_urls: JSON.stringify(urls),
      section: str(x.section), release_date: str(x.release_date), area: str(x.area), area_label: str(x.area_label),
      status: str(x.status), kind: str(x.kind), raw_json: JSON.stringify(x.raw ?? x),
      takeaways: tk?.length ? JSON.stringify(tk) : null,
    },
  };
}

// Upsert by id; never writes reviewed / reviewed_at on conflict.
// takeaways: a non-empty incoming value replaces the stored one; null (omitted / empty) keeps it.
export function upsertItems(db, items) {
  const stmt = db.prepare(`
    INSERT INTO radar_items (id,date,vendor,category,title,summary,decision,evidence,find_it,next_action,source_url,raw_json,
      reviewed,reviewed_at,created_at,updated_at,section,release_date,area,area_label,status,kind,source_urls,takeaways)
    VALUES (@id,@date,@vendor,@category,@title,@summary,@decision,@evidence,@find_it,@next_action,@source_url,@raw_json,
      0,NULL,@now,@now,@section,@release_date,@area,@area_label,@status,@kind,@source_urls,@takeaways)
    ON CONFLICT(id) DO UPDATE SET date=excluded.date, vendor=excluded.vendor, category=excluded.category, title=excluded.title,
      summary=excluded.summary, decision=excluded.decision, evidence=excluded.evidence, find_it=excluded.find_it,
      next_action=excluded.next_action, source_url=excluded.source_url, raw_json=excluded.raw_json, section=excluded.section,
      release_date=excluded.release_date, area=excluded.area, area_label=excluded.area_label,
      status=excluded.status, kind=excluded.kind, source_urls=excluded.source_urls, updated_at=excluded.updated_at,
      takeaways=COALESCE(excluded.takeaways, radar_items.takeaways)`);
  let inserted = 0, updated = 0;
  const now = new Date().toISOString();
  db.transaction(() => {
    for (const it of items) {
      const existed = db.prepare('SELECT 1 FROM radar_items WHERE id=?').get(it.id);
      stmt.run({ ...it, now });
      existed ? updated++ : inserted++;
    }
  })();
  return { inserted, updated };
}

export function setMeta(db, key, value) {
  db.prepare(`INSERT INTO radar_meta (key,value,updated_at) VALUES (?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
    .run(key, typeof value === 'string' ? value : JSON.stringify(value), new Date().toISOString());
}

export function importSeed(db, seed) {
  ensureRadarTables(db);
  const items = [];
  for (const raw of seed.items || []) {
    const r = normalizeItem(raw);
    if (r.error) throw new Error(r.error);
    items.push(r.item);
  }
  const res = upsertItems(db, items);
  if (seed.meta?.last_scan_date) setMeta(db, 'last_scan_date', seed.meta.last_scan_date);
  if (seed.meta?.source) setMeta(db, 'source', seed.meta.source);
  setMeta(db, 'seed_meta', seed.meta || {});
  for (const k of JSON_META) if (seed[k] !== undefined) setMeta(db, k, seed[k]);
  return { ...res, total: db.prepare('SELECT COUNT(*) c FROM radar_items').get().c };
}

const shape = (r) => {
  let source_urls = [];
  try { source_urls = JSON.parse(r.source_urls || '[]'); } catch { /* ignore */ }
  if (!source_urls.length && r.source_url) source_urls = [r.source_url];
  const { raw_json, source_urls: _s, takeaways: _t, ...rest } = r;
  return { ...rest, reviewed: r.reviewed ? 1 : 0, source_urls, takeaways: parseStoredTakeaways(r.takeaways) };
};

function readMeta(db) {
  const out = {};
  for (const r of db.prepare('SELECT key,value FROM radar_meta').all()) {
    try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
  }
  return out;
}

// Normalise a stored timestamp to ISO-8601 UTC, or null if absent / unparseable.
const toIso = (v) => {
  if (v == null || v === '') return null;
  const t = Date.parse(String(v));
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

// "Unseen" = a scan has run since the user last opened the Radar tab.
export function unseenScan(lastScanAt, lastSeenScanAt) {
  return Boolean(lastScanAt && (!lastSeenScanAt || lastScanAt > lastSeenScanAt));
}

export function radarRouter(db) {
  ensureRadarTables(db);
  const r = express.Router();

  r.get('/', (req, res) => {
    const items = db.prepare('SELECT * FROM radar_items ORDER BY date DESC, rowid ASC').all().map(shape);
    const m = readMeta(db);
    const by = (f) => items.reduce((a, i) => ((a[i[f]] = (a[i[f]] || 0) + 1), a), {});
    const newest = items[0]?.date || null;
    const lastScanAt = toIso(m.last_scan_at);
    const lastSeenScanAt = toIso(m.last_seen_scan_at);
    res.json({
      items,
      meta: {
        ...m,
        last_scan_date: m.last_scan_date || newest, newest_item_date: newest,
        last_scan_at: lastScanAt, last_seen_scan_at: lastSeenScanAt,
        has_unseen_scan: unseenScan(lastScanAt, lastSeenScanAt),
      },
      stats: {
        total: items.length, reviewed: items.filter((i) => i.reviewed).length,
        by_decision: by('decision'), by_vendor: by('vendor'), by_section: by('section'),
        open_action_required: items.filter((i) => i.decision === 'Action required' && !i.reviewed).length,
      },
    });
  });

  r.patch('/:id', (req, res) => {
    const row = db.prepare('SELECT reviewed FROM radar_items WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Unknown radar item' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const hasTakeaways = body.takeaways !== undefined;
    let takeaways = null;
    if (hasTakeaways) {
      takeaways = sanitizeTakeaways(body.takeaways);
      if (takeaways === null) return res.status(400).json({ error: 'takeaways must be an array of strings' });
    }
    // A takeaways-only PATCH must not flip reviewed; with neither field, keep the old toggle behaviour.
    const touchReviewed = body.reviewed !== undefined || !hasTakeaways;
    let next = row.reviewed ? 1 : 0;
    if (touchReviewed) {
      if (body.reviewed === undefined) next = row.reviewed ? 0 : 1;
      else if (body.reviewed === 0 || body.reviewed === 1) next = body.reviewed;
      else if (body.reviewed === true || body.reviewed === false) next = body.reviewed ? 1 : 0;
      else return res.status(400).json({ error: 'reviewed must be 0 or 1' });
    }
    const ts = new Date().toISOString();
    const sets = ['updated_at=?'];
    const args = [ts];
    if (touchReviewed) { sets.push('reviewed=?', 'reviewed_at=?'); args.push(next, next ? ts : null); }
    if (hasTakeaways) { sets.push('takeaways=?'); args.push(JSON.stringify(takeaways)); }
    db.prepare(`UPDATE radar_items SET ${sets.join(', ')} WHERE id=?`).run(...args, req.params.id);
    res.json(shape(db.prepare('SELECT * FROM radar_items WHERE id=?').get(req.params.id)));
  });

  r.post('/ingest', (req, res) => {
    const b = req.body;
    if (!b || !Array.isArray(b.items)) return res.status(400).json({ error: 'body.items array required' });
    if (b.items.length > 5000) return res.status(400).json({ error: 'too many items (max 5000)' });
    if (b.scan_date !== undefined && b.scan_date !== null && !isDay(b.scan_date)) return res.status(400).json({ error: 'scan_date must be YYYY-MM-DD' });
    const items = [];
    for (const x of b.items) {
      const n = normalizeItem(x);
      if (n.error) return res.status(400).json({ error: n.error });
      items.push(n.item);
    }
    const out = upsertItems(db, items);
    if (b.scan_date) setMeta(db, 'last_scan_date', b.scan_date);
    const scanAt = new Date().toISOString();
    setMeta(db, 'last_scan_at', scanAt);
    res.json({
      ...out, last_scan_date: readMeta(db).last_scan_date ?? null, last_scan_at: scanAt,
      total: db.prepare('SELECT COUNT(*) c FROM radar_items').get().c,
    });
  });

  // Registered before any /:id route so it is never shadowed.
  r.post('/seen', (req, res) => {
    const m = readMeta(db);
    const seenAt = toIso(m.last_scan_at) || new Date().toISOString();
    setMeta(db, 'last_seen_scan_at', seenAt);
    res.json({ ok: true, last_seen_scan_at: seenAt, has_unseen_scan: false });
  });

  return r;
}
