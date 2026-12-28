// Browser tab title for /v2 routes. Shared by the server (served HTML) and the client (document.title).
export const V2_TITLE = 'Homebase v2';

export function isV2Path(pathname) {
  return pathname === '/v2' || String(pathname).startsWith('/v2/');
}

// Every route this app serves is /v2 (anything else redirects there), so the title is constant.
export const titleForPath = () => V2_TITLE;
