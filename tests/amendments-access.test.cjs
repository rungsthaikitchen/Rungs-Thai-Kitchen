const {test}=require('node:test'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');const path=require('node:path');
const env={MASTER_WOK_PAYMENTS:'enabled',MASTER_WOK_REVIEW_ACCESS_DOMAIN:'https://rtk-test.cloudflareaccess.com',
 MASTER_WOK_REVIEW_ACCESS_AUD:'test-app',MASTER_WOK_REVIEW_ADMIN_EMAILS:'owner@example.invalid',
 RTK_PROXY_SECRET:'proxy',MASTER_WOK_REVIEW_ADMIN_SECRET:'x'.repeat(32),RTK_ORDER_BACKEND_URL:'https://staging.example.invalid'};
const context=(overrides={})=>({env,data:{},request:new Request('https://review.pages.dev/admin-api/amendments',{
 method:'POST',headers:{Origin:'https://review.pages.dev'},body:'{"action":"amend_read"}'}),...overrides});
const modulePromise=import(pathToFileURL(path.resolve(__dirname,'../functions/admin-api/amendments.js')));
test('missing configuration and nonstaff identity cannot forward payment requests',async()=>{
 const {createHandler}=await modulePromise;let calls=0;
 const handler=createHandler({fetch:async()=>{calls++;},validate:()=>async c=>{c.data.cloudflareAccess={JWT:{payload:{email:'customer@example.invalid'}}};return c.next();}});
 assert.equal((await handler(context({env:{}}))).status,503);
 assert.equal((await handler(context())).status,403);assert.equal(calls,0);
});
test('verified staff uses private upstream credentials; cross-origin action is rejected',async()=>{
 const {createHandler}=await modulePromise;let forwarded;
 const handler=createHandler({fetch:async(url,options)=>{forwarded={url:String(url),options};return Response.json({success:true,reviews:[]});},
 validate:()=>async c=>{c.data.cloudflareAccess={JWT:{payload:{email:'owner@example.invalid'}}};return c.next();}});
 const response=await handler(context());assert.equal(response.status,200);
 assert.equal(forwarded.url,'https://staging.example.invalid/admin-payments');
 assert.equal(forwarded.options.headers['x-rtk-review-admin-secret'],env.MASTER_WOK_REVIEW_ADMIN_SECRET);
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 forwarded=null;
 assert.equal((await handler(context({request:new Request('https://review.pages.dev/admin-api/amendments',{method:'POST',body:'{}'})}))).status,403);
 assert.equal(forwarded,null);
});
test('actual Access validator rejects missing or forged assertion before upstream fetch',async()=>{
 const {createHandler}=await modulePromise;let calls=0;
 const handler=createHandler({fetch:async()=>{calls++;}});
 for(const token of ['', 'e30.e30.fake']){
  const c=context();if(token)c.request.headers.set('Cf-Access-Jwt-Assertion',token);
  const response=await handler(c);assert.ok([302,403,503].includes(response.status));
 }
 assert.equal(calls,0);
});
test('payment actions bind the signed Access identity instead of a browser actor',async()=>{
 const {createHandler}=await modulePromise;let forwarded;
 const handler=createHandler({fetch:async(_url,options)=>{forwarded=options;return Response.json({success:true});},
  validate:()=>async c=>{c.data.cloudflareAccess={JWT:{payload:{email:'owner@example.invalid'}}};return c.next();}});
 const request=new Request('https://review.pages.dev/admin-api/amendments',{method:'POST',headers:{Origin:'https://review.pages.dev'},body:JSON.stringify({action:'amend_save',staffActor:'forged@example.invalid'})});
 assert.equal((await handler(context({request}))).status,200);
 assert.equal(JSON.parse(forwarded.body).staffActor,'owner@example.invalid');
 assert.equal(forwarded.headers['x-rtk-review-actor'],'owner@example.invalid');
});

test('amendment proxy rejects unrelated payment actions',async()=>{
 const {createHandler}=await modulePromise;let calls=0;
 const handler=createHandler({fetch:async()=>{calls++;},validate:()=>async c=>{c.data.cloudflareAccess={JWT:{payload:{email:'owner@example.invalid'}}};return c.next();}});
 const c=context({request:new Request('https://review.pages.dev/admin-api/amendments',{method:'POST',headers:{Origin:'https://review.pages.dev'},body:'{"action":"record"}'})});
 assert.equal((await handler(c)).status,400);assert.equal(calls,0);
});

test('staff time correction requires a signed allowed identity and ignores a forged actor',async()=>{
 const {createHandler}=await modulePromise;let identity='owner@example.invalid',forwarded,calls=0;
 const handler=createHandler({fetch:async(_url,options)=>{calls++;forwarded=JSON.parse(options.body);return Response.json({success:true});},validate:()=>async c=>{c.data.cloudflareAccess={JWT:{payload:{email:identity}}};return c.next();}});
 const make=()=>context({request:new Request('https://review.pages.dev/admin-api/amendments',{method:'POST',headers:{Origin:'https://review.pages.dev'},body:JSON.stringify({action:'amend_confirm_time',staffActor:'forged@example.invalid',reason:'Mistaken decline'})})});
 assert.equal((await handler(make())).status,200);assert.equal(forwarded.staffActor,'owner@example.invalid');assert.equal(forwarded.action,'amend_confirm_time');
 identity='customer@example.invalid';assert.equal((await handler(make())).status,403);assert.equal(calls,1);
});

test('LEGACY pricing routes only allowed actions through its own opt-in writer',async()=>{
 const {createHandler}=await modulePromise;
 let calls=0;
 const handler=createHandler({
  fetch:async(url,options)=>{
   calls++;
   assert.equal(String(url),'https://staging.example.invalid/admin-legacy-amendments');
   assert.equal(JSON.parse(options.body).staffActor,'owner@example.invalid');
   return Response.json({success:true});
  },
  validate:()=>async c=>{c.data.cloudflareAccess={JWT:{payload:{email:'owner@example.invalid'}}};return c.next();}
 });
 const make=(action,flags)=>context({env:flags,request:new Request('https://review.pages.dev/admin-api/amendments',{
  method:'POST',headers:{Origin:'https://review.pages.dev'},body:JSON.stringify({action,scheduler:'LEGACY',staffActor:'forged'})
 })});
 const flags={...env,MASTER_WOK_PAYMENTS:'disabled',LEGACY_AMENDMENTS:'enabled'};
 assert.equal((await handler(make('amend_save',env))).status,503);
 assert.equal((await handler(make('amend_confirm_time',flags))).status,400);
 assert.equal((await handler(make('amend_save',flags))).status,200);
 assert.equal(calls,1);
});

test('private order contacts require verified production staff access',async()=>{
 const {createHandler}=await modulePromise;
 let calls=0,identity='staff-not-allowed@example.invalid';
 const handler=createHandler({
  validate:()=>async context=>{
   context.data.cloudflareAccess={JWT:{payload:{email:identity}}};
   return context.next();
  },
  fetch:async(url,options)=>{
   calls++;
   assert.equal(new URL(url).pathname,'/admin-order-contacts');
   assert.equal(options.headers['x-rtk-review-actor'],identity);
   return Response.json({contacts:[]});
  }
 });
 const make=(origin)=>context({request:new Request(origin+'/admin-api/amendments',{
  method:'POST',headers:{Origin:origin},body:'{"action":"read_contacts","ids":["00000000-0000-4000-8000-000000000001"]}'
 })});
 assert.equal((await handler(make('https://rungsthaikitchen.co.uk'))).status,403);
 identity='owner@example.invalid';
 assert.equal((await handler(make('https://review.pages.dev'))).status,503);
 const result=await handler(make('https://rungsthaikitchen.co.uk'));
 assert.equal(result.status,200);
 assert.equal(result.headers.get('Cache-Control'),'no-store');
 assert.equal(calls,1);
});

test('contact review forwards a verified production staff actor', async () => {
 const {createHandler} = await modulePromise;
 const actor = 'owner@example.invalid';
 let forwarded;
 const handler = createHandler({
  validate: () => async c => {
   c.data.cloudflareAccess = {JWT: {payload: {email: actor}}};
   return c.next();
  },
  fetch: async (url, options) => {
   forwarded = {url, options};
   return Response.json({outcome: 'kept_separate'});
  }
 });
 const make = (host, origin = host) => context({request: new Request(host + '/admin-api/amendments', {
  method: 'POST', headers: {Origin: origin},
  body: JSON.stringify({action: 'keep_contact_separate', staffActor: 'forged@example.invalid'})
 })});
 const production = 'https://rungsthaikitchen.co.uk';
 assert.equal((await handler(make('https://review.pages.dev'))).status, 503);
 assert.equal((await handler(make(production, 'https://foreign.example.invalid'))).status, 403);
 assert.equal(forwarded, undefined);
 assert.equal((await handler(make(production))).status, 200);
 assert.equal(forwarded.url.pathname, '/admin-order-contacts');
 assert.equal(JSON.parse(forwarded.options.body).staffActor, actor);
 assert.equal(forwarded.options.headers['x-rtk-review-actor'], actor);
});
