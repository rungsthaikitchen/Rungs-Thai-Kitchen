const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const test=require('node:test');
const path=require('node:path');
const source=readFileSync(path.join(__dirname,'../functions/admin-api/agreed-time.js'),'utf8')
 .replace(/^import cloudflareAccessPlugin[^;]+;/,'const cloudflareAccessPlugin=()=>{throw Error("test must inject validator")};');
const mod=import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const url='https://www.rungsthaikitchen.co.uk/admin-api/agreed-time';
const env={MASTER_WOK_REVIEW_ADMIN_EMAILS:'chef@example.invalid',MASTER_WOK_REVIEW_ACCESS_DOMAIN:'https://example.cloudflareaccess.com',MASTER_WOK_REVIEW_ACCESS_AUD:'fixture',RTK_PROXY_SECRET:'fixture-proxy',MASTER_WOK_REVIEW_ADMIN_SECRET:'x'.repeat(32)};
async function call({host=url,origin=new URL(host).origin,actor='chef@example.invalid',payload={action:'confirm',orderId:'00000000-0000-4000-8000-000000000001'},overrides={},status=200,method='POST'}={}){
 const {createHandler}=await mod;
 const sent=[];
 const data={};
 const validate=()=>async context=>{data.cloudflareAccess={JWT:{payload:{email:actor}}};return context.next()};
 const handler=createHandler({validate,fetch:async (url,opts)=>{sent.push({url:String(url),opts});return new Response('{}',{status});}});
 const request=new Request(host,{method,headers:{origin,'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify(payload)}:{})});
 return {response:await handler({request,env:{...env,...overrides},data}),sent};
}
test('signed allowed actor, same origin and secrets reach only scoped backend',async()=>{
 const {response,sent}=await call();
 assert.equal(response.status,200);assert.equal(sent.length,1);
 assert.match(sent[0].url,/\/admin-agreed-time$/);
 assert.equal(sent[0].opts.headers['x-rtk-review-actor'],'chef@example.invalid');
 assert.equal(sent[0].opts.redirect,'manual');
});
test('denies unauthorized actor, cross-origin, missing configuration, preview production fallback, wrong action',async()=>{
 for(const options of [
  {actor:'unauthorized@example.invalid'}, {origin:'https://evil.invalid'},
  {overrides:{MASTER_WOK_REVIEW_ADMIN_SECRET:''}}, {host:'https://preview.pages.dev/admin-api/agreed-time'},
  {host:'https://preview.pages.dev/admin-api/agreed-time',overrides:{RTK_ORDER_BACKEND_URL:'https://order-backend-production.up.railway.app'}},
  {payload:{action:'complete'}},{method:'GET'}]){
  const r=await call(options);assert.ok(r.response.status>=400);assert.equal(r.sent.length,0);
 }
});
test('isolated preview endpoint works and redirects fail closed',async()=>{
 const options={host:'https://preview.pages.dev/admin-api/agreed-time',overrides:{RTK_ORDER_BACKEND_URL:'https://staging.example.invalid'}};
 assert.equal((await call(options)).response.status,200);
 assert.equal((await call({...options,status:302})).response.status,503);
});
