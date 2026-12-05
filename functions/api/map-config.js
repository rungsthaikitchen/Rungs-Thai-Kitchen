// CARTO browser key is origin-restricted, not a private backend credential.
export function onRequestGet({env}) {
  const key = typeof env.CARTO_BASEMAP_KEY === 'string' ? env.CARTO_BASEMAP_KEY.trim() : '';
  return new Response(JSON.stringify({key}), {
    status: key ? 200 : 503,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
