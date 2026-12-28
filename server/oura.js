// Optional Oura Cloud API v2 sync (POST /api/oura/sync). Off by default: the demo works fully offline.
// Credentials come from env vars first (OURA_ACCESS_TOKEN, optional OURA_REFRESH_TOKEN + OURA_CLIENT_ID +
// OURA_CLIENT_SECRET for token refresh), then from app_settings rows (oura_access_token, oura_refresh_token,
// oura_client_id, oura_client_secret). Nothing is hardcoded and tokens are never logged or returned.

const DAY_MS = 86_400_000;
const dateAt = (ms) => new Date(ms).toISOString().slice(0, 10);
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d));
const pick = (rec, keys) => Object.fromEntries(keys.filter((k) => rec?.[k] !== undefined && rec[k] !== null).map((k) => [k, rec[k]]));
const newId = () => `oura_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export const NOT_CONFIGURED_MESSAGE = 'Oura is not configured. Set OURA_ACCESS_TOKEN (an Oura personal access token) in the environment and restart the server to enable sync. The demo works offline without it.';
const AUTH_EXPIRED_MESSAGE = 'Oura authorization was rejected or has expired. Provide a fresh OURA_ACCESS_TOKEN (or OURA_REFRESH_TOKEN with OURA_CLIENT_ID and OURA_CLIENT_SECRET) and try again.';

class OuraError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const expired = () => new OuraError(401, 'auth_expired', AUTH_EXPIRED_MESSAGE);

export function createOuraSync({ db, env = process.env, fetchImpl = (...a) => fetch(...a), now = () => Date.now() }) {
  let pending;
  const setting = (k) => db.prepare('SELECT value FROM app_settings WHERE key=?').get(k)?.value || null;
  const saveSetting = (k, v) => db.prepare('INSERT INTO app_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
  const cred = (envKey, settingKey) => (env[envKey] || '').trim() || setting(settingKey) || null;
  const request = (url, options) => fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15_000) });

  function client() {
    const base = (env.OURA_API_BASE || 'https://api.ouraring.com').replace(/\/+$/, '');
    let accessToken = cred('OURA_ACCESS_TOKEN', 'oura_access_token');
    if (!accessToken) return null;
    // A stored refresh token (rotated by a previous refresh) beats the env one, which goes stale after rotation.
    let refreshToken = setting('oura_refresh_token') || (env.OURA_REFRESH_TOKEN || '').trim() || null;
    const clientId = cred('OURA_CLIENT_ID', 'oura_client_id');
    const clientSecret = cred('OURA_CLIENT_SECRET', 'oura_client_secret');
    let refresh;
    // All collections share a single refresh even when several return 401 together.
    const refreshAccess = () => (refresh ??= (async () => {
      if (!refreshToken || !clientId || !clientSecret) throw expired();
      const res = await request(`${base}/oauth/token`, {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret }),
      });
      if ([400, 401, 403].includes(res.status)) throw expired();
      if (!res.ok) throw new Error('refresh failed');
      const t = await res.json();
      if (typeof t.access_token !== 'string' || !t.access_token) throw new Error('invalid token response');
      accessToken = t.access_token;
      saveSetting('oura_access_token', accessToken); // rotating refresh tokens must survive a restart
      if (typeof t.refresh_token === 'string' && t.refresh_token) { refreshToken = t.refresh_token; saveSetting('oura_refresh_token', refreshToken); }
    })());
    async function collection(name, start, end, optional = false) {
      const url = new URL(`${base}/v2/usercollection/${name}`);
      url.search = new URLSearchParams({ start_date: start, end_date: end });
      const rows = [];
      const seen = new Set();
      for (;;) {
        const get = () => request(url, { headers: { Authorization: `Bearer ${accessToken}` } });
        let res = await get();
        if (res.status === 401) { await refreshAccess(); res = await get(); }
        if (res.status === 401) throw expired();
        if (optional && [403, 404].includes(res.status)) return [];
        if (!res.ok) throw new Error('collection request failed');
        const page = await res.json();
        if (!Array.isArray(page.data)) throw new Error('invalid collection response');
        rows.push(...page.data.filter((r) => isDate(r?.day)));
        if (!page.next_token) break;
        if (typeof page.next_token !== 'string' || seen.has(page.next_token)) throw new Error('invalid pagination');
        seen.add(page.next_token);
        url.searchParams.set('next_token', page.next_token);
      }
      return rows;
    }
    return { collection };
  }

  // Best sleep session per Oura "day"; the record is dated to the night it started (day - 1).
  function sleepRecords(sessions, summaries) {
    const valid = (s) => s.average_heart_rate > 0 && s.average_hrv != null;
    const byDay = new Map();
    for (const s of sessions) {
      const cur = byDay.get(s.day);
      if (!cur || Number(valid(s)) > Number(valid(cur)) ||
        (valid(s) === valid(cur) && (s.total_sleep_duration || 0) > (cur.total_sleep_duration || 0))) byDay.set(s.day, s);
    }
    const summaryByDay = new Map(summaries.map((d) => [d.day, d]));
    return [...byDay.values()].map((s) => ({
      date: dateAt(Date.parse(s.day) - DAY_MS),
      ...pick({ ...s, score: summaryByDay.get(s.day)?.score ?? s.score },
        ['score', 'efficiency', 'total_sleep_duration', 'deep_sleep_duration', 'rem_sleep_duration', 'average_hrv', 'average_heart_rate']),
    }));
  }

  function upsert(table, rows) {
    const find = db.prepare(`SELECT id FROM ${table} WHERE date=?`);
    const t = new Date(now()).toISOString();
    let n = 0;
    for (const row of new Map(rows.map((r) => [r.date, r])).values()) {
      const existing = find.get(row.date);
      const cols = Object.keys(row);
      if (existing) {
        db.prepare(`UPDATE ${table} SET ${[...cols.map((c) => `${c}=@${c}`), 'updated_date=@updated_date'].join(', ')} WHERE id=@id`).run({ ...row, updated_date: t, id: existing.id });
      } else {
        const all = ['id', 'created_date', 'updated_date', ...cols];
        db.prepare(`INSERT INTO ${table} (${all.join(',')}) VALUES (${all.map((c) => '@' + c).join(',')})`).run({ id: newId(), created_date: t, updated_date: t, ...row });
      }
      n++;
    }
    return n;
  }

  async function sync() {
    try {
      const c = client();
      if (!c) return { status: 200, body: { success: false, configured: false, code: 'not_configured', message: NOT_CONFIGURED_MESSAGE } };
      const t = now();
      const start = dateAt(t - 13 * DAY_MS), end = dateAt(t), sleepEnd = dateAt(t + DAY_MS);
      const results = await Promise.allSettled([
        c.collection('sleep', start, sleepEnd),
        c.collection('daily_sleep', start, sleepEnd, true),
        c.collection('daily_readiness', start, end),
        c.collection('daily_activity', start, end),
      ]);
      const failed = results.filter((r) => r.status === 'rejected');
      if (failed.length) throw (failed.find((r) => r.reason instanceof OuraError) || failed[0]).reason;
      const [sessions, summaries, readinessDays, activityDays] = results.map((r) => r.value);
      const sleep = sleepRecords(sessions, summaries);
      const readiness = readinessDays.map((d) => ({
        date: d.day, ...pick(d, ['score']),
        ...(d.contributors?.resting_heart_rate !== undefined ? { resting_heart_rate: d.contributors.resting_heart_rate } : {}),
        ...pick(d, ['temperature_deviation']),
      }));
      const activity = activityDays.map((d) => ({ date: d.day, ...pick(d, ['score', 'steps', 'active_calories']) }));
      const saved = db.transaction(() => ({
        sleep: upsert('oura_sleep', sleep), readiness: upsert('oura_readiness', readiness), activity: upsert('oura_activity', activity),
      }))();
      const latest = [...sleep, ...readiness, ...activity].reduce((l, r) => (!l || r.date > l ? r.date : l), null);
      return { status: 200, body: { success: true, configured: true, saved_records: saved, latest_date: latest } };
    } catch (err) {
      // Provider responses and exception details can contain credentials: only fixed messages leave here.
      const e = err instanceof OuraError ? err : new OuraError(502, 'error', 'Oura sync failed. Try again in a moment.');
      return { status: e.status, body: { success: false, configured: true, code: e.code, message: e.message, error: e.message } };
    }
  }

  return () => (pending ??= sync().finally(() => { pending = undefined; }));
}
