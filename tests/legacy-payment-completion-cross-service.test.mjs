import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../functions/admin-api/legacy-payment-record.js';

const base='http://127.0.0.1:18767';

const env={
 LEGACY_PAYMENT_RECORDING:'enabled',
 LEGACY_PAYMENT_COMPLETION:'enabled',
 MASTER_WOK_REVIEW_ADMIN_EMAILS:'staff@example.invalid',
 MASTER_WOK_REVIEW_ACCESS_DOMAIN:'https://team.cloudflareaccess.com',
 MASTER_WOK_REVIEW_ACCESS_AUD:'contract-test',
 MASTER_WOK_REVIEW_ADMIN_SECRET:'s'.repeat(40),
 RTK_PROXY_SECRET:'p'.repeat(40),
 RTK_ORDER_BACKEND_URL:base
};

const validate=()=>async context=>{
 context.data.cloudflareAccess={
  JWT:{payload:{email:'staff@example.invalid'}}
 };
 return context.next();
};

const handler=createHandler({validate});

async function fixtureRequest(path,options){
 const response=await fetch(base+path,options);
 assert.equal(response.status,200,await response.clone().text());
 return response.json();
}

async function createOrder(options={}){
 const payment=await fixtureRequest('/fixture-order',{
  method:'POST',
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify(options)
 });
 return {...payment,action:'record_and_complete'};
}

async function state(payment){
 return fixtureRequest('/fixture-state/'+payment.orderId);
}

async function submit(payment,overrides={}){
 return handler({
  data:{},
  env:{...env,...overrides},
  request:new Request(
   'https://rungsthaikitchen.co.uk/admin-api/legacy-payment-record',
   {
    method:'POST',
    headers:{origin:'https://rungsthaikitchen.co.uk'},
    body:JSON.stringify(payment)
   }
  )
 });
}

function expected(status,paid,settled,balance,lifetime,count){
 return {
  status,paid,loyaltySettled:settled,
  pointsBalance:balance,lifetimePoints:lifetime,
  payments:count,events:count
 };
}

test('combined completion commits payment, status, loyalty and audit',async()=>{
 const payment=await createOrder();
 const response=await submit(payment);

 assert.equal(response.status,200,await response.clone().text());
 const result=await response.json();

 assert.equal(result.completed,true);
 assert.equal(result.loyaltySettled,true);
 assert.equal(result.committed,true);

 assert.deepEqual(
  await state(payment),
  expected('completed',true,true,50,230,1)
 );

 const retry=await submit(payment);
 assert.equal(retry.status,200);
 const replay=await retry.json();

 assert.equal(replay.replayed,true);
 assert.equal(replay.paymentId,result.paymentId);

 assert.deepEqual(
  await state(payment),
  expected('completed',true,true,50,230,1)
 );
});

test('different payment key cannot duplicate payment or loyalty',async()=>{
 const payment=await createOrder();

 assert.equal((await submit(payment)).status,200);

 const duplicate=await submit({
  ...payment,idempotencyKey:crypto.randomUUID()
 });

 assert.equal(duplicate.status,409);

 assert.deepEqual(
  await state(payment),
  expected('completed',true,true,50,230,1)
 );
});

test('payment only leaves order open and loyalty unchanged',async()=>{
 const payment=await createOrder();

 const response=await submit({...payment,action:'record'});

 assert.equal(response.status,200,await response.clone().text());

 assert.deepEqual(
  await state(payment),
  expected('accepted',true,false,120,200,1)
 );
});

test('customer accepted revised time completes successfully',async()=>{
 const payment=await createOrder({
  status:'customer_accepted_time'
 });

 const response=await submit(payment);

 assert.equal(response.status,200,await response.clone().text());

 assert.deepEqual(
  await state(payment),
  expected('completed',true,true,50,230,1)
 );
});

test('unresolved customer identity holds loyalty safely',async()=>{
 const payment=await createOrder({matched:false});

 const response=await submit(payment);

 assert.equal(response.status,200,await response.clone().text());

 const result=await response.json();
 assert.equal(result.completed,true);
 assert.equal(result.loyaltyHeld,true);
 assert.equal(result.loyaltySettled,false);

 assert.deepEqual(
  await state(payment),
  expected('completed',true,false,120,200,1)
 );
});

test('disabled Cloudflare completion flag prevents all writes',async()=>{
 const payment=await createOrder();

 const response=await submit(payment,{
  LEGACY_PAYMENT_COMPLETION:'disabled'
 });

 assert.equal(response.status,409);
 assert.equal(
  (await response.json()).reason,
  'COMBINED_COMPLETION_NOT_ENABLED'
 );

 assert.deepEqual(
  await state(payment),
  expected('accepted',false,false,120,200,0)
 );
});

test('cancelled order cannot be paid and completed',async()=>{
 const payment=await createOrder({status:'cancelled'});

 const response=await submit(payment);

 assert.equal(response.status,409);

 assert.deepEqual(
  await state(payment),
  expected('cancelled',false,false,120,200,0)
 );
});

test('audit failure rolls back payment, completion and loyalty',async()=>{
 const payment=await createOrder();

 const setFailure=enabled=>fixtureRequest('/fixture-audit-failure',{
  method:'POST',
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify({enabled})
 });

 await setFailure(true);

 try{
  const response=await submit(payment);

  assert.equal(response.status,503);

  assert.deepEqual(
   await state(payment),
   expected('accepted',false,false,120,200,0)
  );
 }finally{
  await setFailure(false);
 }

 const retry=await submit(payment);

 assert.equal(retry.status,200,await retry.clone().text());

 assert.deepEqual(
  await state(payment),
  expected('completed',true,true,50,230,1)
 );
});
