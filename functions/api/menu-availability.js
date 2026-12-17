export async function onRequestGet({env, request}) {
  const url = new URL(request.url);
  const host = url.hostname;
  const production = ['rungsthaikitchen.co.uk','www.rungsthaikitchen.co.uk'].includes(host);
  const rehearsal = host.endsWith('.rungsthaikitchen.pages.dev') &&
    url.searchParams.get('ask-chef-stock') === 'rehearsal';
  const backend = (rehearsal && env.RTK_ASK_CHEF_STOCK_REHEARSAL_URL) || env.RTK_ORDER_BACKEND_URL;
  if (!production && !backend)
    return Response.json({error:'Preview backend not configured'}, {status:503});
  try {
    const response = await fetch(new URL('/menu-availability',
      backend || 'https://order-backend-production.up.railway.app'), {
      redirect:'manual', signal:AbortSignal.timeout(15000)
    });
    // Cloudflare Workers requires manual redirects. Never forward an upstream redirect.
    if (response.status >= 300 && response.status < 400) throw Error('UPSTREAM_REDIRECT_REFUSED');
    return new Response(await response.text(), {status:response.status, headers:{
      'Content-Type':'application/json', 'Cache-Control':'no-store'
    }});
  } catch {
    return Response.json({error:'Menu availability could not be checked'}, {status:503});
  }
}
