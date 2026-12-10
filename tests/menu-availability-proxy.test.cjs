const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname,'../functions/api/menu-availability.js'),'utf8');
test('Cloudflare-compatible read-only availability proxy refuses redirects and unconfigured previews', async () => {
 const {onRequestGet} = await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const saved = global.fetch;
 const context = {env:{},request:new Request('https://www.rungsthaikitchen.co.uk/api/menu-availability')};
 try {
  let status=200, calls=0;
  global.fetch=async (url,opts)=>{calls++;assert.equal(url.pathname,'/menu-availability');assert.equal(opts.redirect,'manual');assert.equal(opts.method,undefined);return new Response(JSON.stringify({unavailable:[]}),{status});};
  const ok=await onRequestGet(context);assert.equal(ok.status,200);assert.deepEqual(await ok.json(),{unavailable:[]});assert.equal(ok.headers.get('Cache-Control'),'no-store');
  status=302;assert.equal((await onRequestGet(context)).status,503);
  assert.equal((await onRequestGet({env:{},request:new Request('https://preview.pages.dev/api/menu-availability')})).status,503);
  assert.equal(calls,2);
 } finally {global.fetch=saved;}
});
