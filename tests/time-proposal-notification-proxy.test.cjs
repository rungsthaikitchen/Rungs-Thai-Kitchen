const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const test=require('node:test');
const path=require('node:path');
const source=readFileSync(path.join(__dirname,'../functions/admin-api/time-proposal-notification.js'),'utf8')
 .replace(/^import cloudflareAccessPlugin[^;]+;/,'const cloudflareAccessPlugin=()=>{throw Error("test must inject validator")};');
const mod=import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const url='https://www.rungsthaikitchen.co.uk/admin-api/time-proposal-notification';
const env={MASTER_WOK_REVIEW_ADMIN_EMAILS:'chef@example.invalid',MASTER_WOK_REVIEW_ACCESS_DOMAIN:'https://example.cloudflareaccess.com',MASTER_WOK_REVIEW_ACCESS_AUD:'fixture',RTK_PROXY_SECRET:'fixture-proxy',MASTER_WOK_REVIEW_ADMIN_SECRET:'x'.repeat(32)};
async function call({host=url,origin=new URL(host).origin,actor='chef@example.invalid',payload={action:'notify',proposedTime:'2030-12-24T18:00:00Z',orderId:'00000000-0000-4000-8000-000000000001'},overrides={},status=200,method='POST'}={}){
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
 assert.match(sent[0].url,/\/admin-time-proposal-notification$/);
 assert.equal(sent[0].opts.headers['x-rtk-review-actor'],'chef@example.invalid');
 assert.equal(sent[0].opts.redirect,'manual');
});
test('denies unauthorized actor, cross-origin, missing configuration, preview production fallback, wrong action',async()=>{
 for(const options of [
  {actor:'unauthorized@example.invalid'}, {origin:'https://evil.invalid'},
  {overrides:{MASTER_WOK_REVIEW_ADMIN_SECRET:''}}, {host:'https://preview.pages.dev/admin-api/time-proposal-notification'},
  {host:'https://preview.pages.dev/admin-api/time-proposal-notification',overrides:{RTK_ORDER_BACKEND_URL:'https://order-backend-production.up.railway.app'}},
  {payload:{action:'notify',proposedTime:'2030-12-24T18:00:00Z',orderId:'00000000-0000-4000-8000-000000000001',email:'fake@example.invalid'}}, {payload:{action:'complete'}},{method:'GET'}]){
  const r=await call(options);assert.ok(r.response.status>=400);assert.equal(r.sent.length,0);
 }
});
test('isolated preview endpoint works and redirects fail closed',async()=>{
 const options={host:'https://preview.pages.dev/admin-api/time-proposal-notification',overrides:{RTK_ORDER_BACKEND_URL:'https://staging.example.invalid'}};
 assert.equal((await call(options)).response.status,200);
 assert.equal((await call({...options,status:302})).response.status,503);
});

test('retired confirmation page is static and cannot mutate a proposal',()=>{
 const html=readFileSync(path.join(__dirname,'../order-confirm.html'),'utf8');
 assert.match(html,/No changes have been made/);
 assert.doesNotMatch(html,/<script|fetch\(|supabase|<form/i);
});
test('Admin checks the protected notification result instead of blindly reporting success',async()=>{
 const html=readFileSync(path.join(__dirname,'../admin.html'),'utf8');
 const source=html.match(/async function notifyTimeProposal\(orderId, proposedTime\) \{[\s\S]*?^\}/m)[0];
 const calls=[];
 const run=(ok,body)=>new Function('fetch',source+'; return notifyTimeProposal')(
   async (url,opts)=>{calls.push({url,opts});return {ok,json:async()=>body};})('fixture','2030-12-24T18:00:00Z');
 assert.equal(await run(true,{success:true,channel:'email'}),'email');
 assert.equal(await run(false,{success:true,channel:'sms'}),null);
 assert.equal(await run(true,{success:false}),null);
 assert.equal(calls[0].url,'/admin-api/time-proposal-notification');
 assert.deepEqual(JSON.parse(calls[0].opts.body),{action:'notify',orderId:'fixture',proposedTime:'2030-12-24T18:00:00Z'});
 assert.match(html,/notification was not confirmed/);
});
test('direct confirmation/cancellation allow only order id and action',async()=>{
 const orderId='00000000-0000-4000-8000-000000000001';
 for(const action of ['confirmed','declined']){
   const payload={action,orderId};
   const r=await call({payload});
   assert.equal(r.response.status,200);
   assert.deepEqual(JSON.parse(r.sent[0].opts.body),payload);
   const bad=await call({payload:{...payload,email:'untrusted@example.invalid'}});
   assert.equal(bad.response.status,400);assert.equal(bad.sent.length,0);
 }
});
test('Kanban shows uncertain provider outcomes but not accepted or historical orders',()=>{
 const {notificationAttention}=require('../admin-order-kanban.js');
 assert.equal(notificationAttention({}),null);
 for(const state of ['rejected','unverified','pending']){
   assert.match(notificationAttention({customerNotification:{event:'time_suggested',state}}),/Proposed time notification not/);
 }
 assert.equal(notificationAttention({customerNotification:{event:'time_suggested',state:'accepted'}}),null);
 assert.equal(notificationAttention({is_test:true,customerNotification:{event:'time_suggested',state:'rejected'}}),null);
});
test('receipt uncertainty is handled after order placement without a second submit',()=>{
 const source=readFileSync(path.join(__dirname,'../customer-checkout-submission.js'),'utf8');
 assert.match(source,/receiptNotificationUnconfirmed = !response.ok \|\| outcome.customer_notification\?\.state !== 'accepted'/);
 assert.ok(source.indexOf('Please do not place another order.')>source.indexOf('(0, context.showOrderSuccess)('));
});

test('staff cancellation requires exact separate internal and customer fields',async()=>{
 const payload={action:'cancel_order',orderId:'00000000-0000-4000-8000-000000000001',expectedStatus:'confirmed',internalReason:'Staff only',customerMessage:'Sorry!'};
 const r=await call({payload});assert.equal(r.response.status,200);assert.deepEqual(JSON.parse(r.sent[0].opts.body),payload);
 for(const options of [{payload:{...payload,recipient:'bad@example.invalid'}},{payload:{...payload,expectedStatus:'completed'}},{payload:{...payload,customerMessage:null}},{payload:{...payload,internalReason:'x'.repeat(301)}},{payload,actor:'bad@example.invalid'}]){
  const bad=await call(options);assert.ok(bad.response.status>=400);assert.equal(bad.sent.length,0);
 }
});
test('cancellation eligibility limits actions to genuine unpaid active LEGACY orders',()=>{
 const c=require('../admin-order-cancellation.js');
 const order={capacity_scheduler:'LEGACY',is_test:false,paid:false,loyalty_settled:false,status:'pending'};
 assert.equal(c.eligible(order),true);assert.equal(c.label('pending'),'Decline');assert.equal(c.label('confirmed'),'Cancel order');
 for(const changes of [{paid:true},{is_test:true},{loyalty_settled:true},{capacity_scheduler:'MASTER_WOK'},{status:'completed'},{status:'cancelled'}])assert.equal(c.eligible({...order,...changes}),false);
});
