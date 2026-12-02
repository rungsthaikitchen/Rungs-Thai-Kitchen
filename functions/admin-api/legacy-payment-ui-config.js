export function onRequestGet({ env, request }) {
  const { hostname } = new URL(request.url);
  const enabled = (hostname === 'rungsthaikitchen.co.uk' || hostname === 'www.rungsthaikitchen.co.uk') &&
    env.LEGACY_PAYMENT_PREFLIGHT === 'enabled' &&
    env.LEGACY_PAYMENT_RECORDING === 'enabled';

  const completionEnabled = enabled &&
    env.LEGACY_PAYMENT_COMPLETION === 'enabled';

  const rehearsalId = enabled && env.LEGACY_PAYMENT_COMPLETION_TEST_ORDER === 'c702f36b-83a5-44bd-a32b-9583cc800001'
    ? env.LEGACY_PAYMENT_COMPLETION_TEST_ORDER : null;

  return new Response(
    `window.RTK_LEGACY_PAYMENT_ADMIN_UI_ENABLED = ${enabled};\n` +
    `window.RTK_LEGACY_PAYMENT_COMPLETION_ENABLED = ${completionEnabled};\n` +
    `window.RTK_LEGACY_PAYMENT_COMPLETION_TEST_ORDER = ${JSON.stringify(rehearsalId)};`, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
