// Tiny fetch client for the local HomeBase API (same-origin, no keys, no third-party calls).
async function json(res) {
  let body = null;
  try { body = await res.json(); } catch { /* empty / non-JSON */ }
  if (!res.ok) throw new Error(body?.error || `Request failed (HTTP ${res.status})`);
  return body;
}
const send = (method, url, data) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data ?? {}) }).then(json);

const entity = (name) => {
  const base = `/api/entities/${name}`;
  const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')).toString();
  return {
    list: (sort, limit) => fetch(`${base}?${qs({ sort, limit })}`).then(json),
    filter: (q, sort, limit) => fetch(`${base}?${qs({ q: JSON.stringify(q || {}), sort, limit })}`).then(json),
    create: (data) => send('POST', base, data),
    update: (id, data) => send('PATCH', `${base}/${encodeURIComponent(id)}`, data),
    delete: (id) => fetch(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(json),
  };
};

export const api = {
  entities: new Proxy({}, { get: (_, name) => entity(String(name)) }),
  integrations: { Core: { InvokeLLM: (body) => send('POST', '/api/integrations/core/InvokeLLM', body) } },
};
