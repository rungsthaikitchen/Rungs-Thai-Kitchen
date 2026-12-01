import test from 'node:test';
import assert from 'node:assert/strict';
import {createLegacyPaymentDialog} from '../legacy-payment-admin-dialog.mjs';

class Element{
 constructor(tag){this.tag=tag;this.children=[];this.handlers={};this.value='';this.disabled=false;}
 append(...children){this.children.push(...children)}
 prepend(...children){this.children.unshift(...children)}
 setAttribute(name,value){this[name]=value}
 addEventListener(name,fn){this.handlers[name]=fn}
 showModal(){this.open=true}
 close(){this.open=false}
}
function fixture(fetch,onComplete,combinedCompletion=false){
 const body=new Element('body');
 const document={body,createElement:tag=>new Element(tag)};
 const dialog=createLegacyPaymentDialog({document,fetch,onComplete,combinedCompletion,crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000002'},
  order:{id:'00000000-0000-4000-8000-000000000001',order_ref:'RTK-TEST',total:'32.50'}});
 const form=dialog.dialog.children[0];
 const find=name=>{
  const scan=node=>node.name===name?node:node.children?.map(scan).find(Boolean);
  return scan(form);
 };
 const submit=(submitter)=>form.handlers.submit({preventDefault(){},submitter});
 return {dialog,form,find,submit};
}
test('selects payment method and sends trusted payment fields',async()=>{
 let payload;
 const ui=fixture(async(_url,options)=>{
  payload=JSON.parse(options.body);
  return Response.json({success:true,committed:true});
 });
 ui.find('billMethod').value='card';
 ui.find('tipAmount').value='2.00';
 ui.find('tipMethod').value='cash';
 await ui.submit();
 assert.equal(payload.billAmount,'32.50');
 assert.equal(payload.billMethod,'card');
 assert.equal(payload.tipAmount,'2.00');
 assert.equal(payload.tipMethod,'cash');
 assert.equal(payload.staffActor,undefined);
});
test('invalid money or missing method never calls API',async()=>{
 let calls=0;
 const ui=fixture(async()=>{calls++;return Response.json({success:true})});
 ui.find('billAmount').value='32.501';
 await ui.submit();
 assert.equal(calls,0);
 ui.find('billAmount').value='32.50';
 await ui.submit();
 assert.equal(calls,0);
});
test('network uncertainty retains identical payload and idempotency key',async()=>{
 const sent=[];let count=0;
 const ui=fixture(async(_url,options)=>{
  sent.push(options.body);
  if(++count===1)throw Error('network lost');
  return Response.json({success:true,replayed:true,committed:false});
 });
 ui.find('billMethod').value='cash';
 await ui.submit();
 assert.equal(ui.find('billAmount').disabled,true);
 await ui.submit();
 assert.equal(sent.length,2);
 assert.equal(sent[0],sent[1]);
});
test('a definitive conflict blocks another submission',async()=>{
 let count=0;
 const ui=fixture(async()=>{count++;return Response.json({success:false,reason:'PAYMENT_ALREADY_RECORDED'},{status:409})});
 ui.find('billMethod').value='card';
 await ui.submit();
 assert.equal(count,1);
 const button=ui.form.children.find(n=>n.tag==='button'&&n.type==='submit');
 assert.equal(button.disabled,true);
});

test('confirmed payment remains confirmed if Admin refresh callback fails',async()=>{
 const body=new Element('body');
 const document={body,createElement:tag=>new Element(tag)};
 const dialog=createLegacyPaymentDialog({
  document,fetch:async()=>Response.json({success:true,committed:true}),
  crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000002'},
  order:{id:'00000000-0000-4000-8000-000000000001',total:'32.50'},
  onRecorded:async()=>{throw Error('Admin refresh failed')}
 });
 const form=dialog.dialog.children[0];
 const scan=(node,name)=>node.name===name?node:node.children.map(n=>scan(n,name)).find(Boolean);
 scan(form,'billMethod').value='card';
 await form.handlers.submit({preventDefault(){}});
 const status=form.children.find(n=>n.role==='status');
 const button=form.children.find(n=>n.type==='submit');
 assert.match(status.textContent,/Payment recorded successfully\. Admin refresh failed/);
 assert.equal(button.disabled,true);
});

test('stale order total rejection tells staff to refresh rather than retry',async()=>{
 const ui=fixture(async()=>Response.json({success:false,reason:'INVALID_PAYMENT_DETAILS'},{status:400}));
 ui.find('billMethod').value='card';
 await ui.submit();
 const status=ui.form.children.find(n=>n.role==='status');
 const submit=ui.form.children.find(n=>n.tag==='button'&&n.type==='submit');
 assert.match(status.textContent,/Reload the order and run a fresh preflight/);
 assert.equal(submit.disabled,true);
});

test('partial or excess bill payment is blocked before contacting backend',async()=>{
 let calls=0;
 const ui=fixture(async()=>{calls++;return Response.json({success:true})});
 ui.find('billMethod').value='card';
 for(const amount of ['30.00','35.00']){
  ui.find('billAmount').value=amount;
  await ui.submit();
 }
 assert.equal(calls,0);
 const status=ui.form.children.find(n=>n.role==='status');
 assert.match(status.textContent,/bill must be paid in full/i);
 assert.equal(ui.find('differenceReason'),undefined);
});
test('full cash bill and separate card tip remains supported',async()=>{
 let payload;
 const ui=fixture(async(_url,options)=>{
  payload=JSON.parse(options.body);
  return Response.json({success:true,committed:true});
 });
 ui.find('billMethod').value='cash';
 ui.find('tipAmount').value='3.00';
 ui.find('tipMethod').value='card';
 await ui.submit();
 assert.equal(payload.billAmount,'32.50');
 assert.equal(payload.billMethod,'cash');
 assert.equal(payload.tipAmount,'3.00');
 assert.equal(payload.tipMethod,'card');
 assert.equal(payload.differenceReason,null);
});

test('optional completion runs only after payment is confirmed',async()=>{
 const steps=[];
 const ui=fixture(async()=>{
  steps.push('payment');
  return Response.json({success:true});
 },async()=>{steps.push('complete');});
 ui.find('billMethod').value='card';

 assert.notEqual(ui.find('completeOrder').checked,true);
 ui.find('completeOrder').checked=true;
 await ui.submit();
 assert.deepEqual(steps,['payment','complete']);
 assert.match(ui.form.children.at(-1).textContent,/payment recorded and order completed/i);
});

test('payment stays recorded when optional completion fails',async()=>{
 const ui=fixture(async()=>Response.json({success:true}),async()=>{throw Error('timeout');});
 ui.find('billMethod').value='card';
 ui.find('completeOrder').checked=true;
 await ui.submit();
 assert.match(ui.form.children.at(-1).textContent,/payment recorded\. completion could not be confirmed/i);
});

test('leaving completion unchecked records payment alone',async()=>{
 let completed=false;
 const ui=fixture(async()=>Response.json({success:true}),async()=>{completed=true;});
 ui.find('billMethod').value='card';
 await ui.submit();
 assert.equal(completed,false);
});


function combinedFixture(fetch,onComplete){
 const ui=fixture(fetch,onComplete,true);
 ui.find('billMethod').value='card';
 const buttons=ui.form.children.filter(
  n=>n.tag==='button'&&n.type==='submit'
 );
 assert.equal(buttons.length,2);
 assert.equal(ui.find('completeOrder'),undefined);
 return {
  ...ui,
  primary:buttons[0],
  secondary:buttons[1],
  status:ui.form.children.at(-1)
 };
}

test('combined primary action records and completes atomically',async()=>{
 let payload,legacyCalls=0;
 const ui=combinedFixture(async(_url,options)=>{
  payload=JSON.parse(options.body);
  return Response.json({
   success:true,completed:true,status:'completed',
   loyaltySettled:true,loyaltyHeld:false
  });
 },async()=>{legacyCalls++});

 assert.equal(ui.primary.textContent,'Record payment & complete order');
 await ui.submit(ui.primary);

 assert.equal(payload.action,'record_and_complete');
 assert.equal(legacyCalls,0);
 assert.match(ui.status.textContent,/payment recorded and order completed/i);
 assert.equal(ui.primary.disabled,true);
 assert.equal(ui.secondary.disabled,true);
});

test('secondary action records payment without completing',async()=>{
 let payload,legacyCalls=0;
 const ui=combinedFixture(async(_url,options)=>{
  payload=JSON.parse(options.body);
  return Response.json({success:true});
 },async()=>{legacyCalls++});

 await ui.submit(ui.secondary);

 assert.equal(payload.action,'record');
 assert.equal(legacyCalls,0);
 assert.equal(ui.primary.disabled,true);
 assert.equal(ui.secondary.disabled,true);
});

test('combined payment reports held loyalty without treating payment as failed',async()=>{
 const ui=combinedFixture(async()=>Response.json({
  success:true,completed:true,status:'completed',
  loyaltySettled:false,loyaltyHeld:true
 }));

 await ui.submit(ui.primary);

 assert.match(ui.status.textContent,/loyalty held for customer identity review/i);
 assert.equal(ui.primary.disabled,true);
 assert.equal(ui.secondary.disabled,true);
});

test('combined retry preserves action and payment key after HTTP 503',async()=>{
 const sent=[];
 const ui=combinedFixture(async(_url,options)=>{
  sent.push(options.body);
  if(sent.length===1)return Response.json({
   success:false,
   reason:'PAYMENT_OUTCOME_UNKNOWN_RETRY_SAME_KEY'
  },{status:503});
  return Response.json({
   success:true,replayed:true,completed:true,
   status:'completed',loyaltySettled:true,loyaltyHeld:false
  });
 });

 await ui.submit(ui.primary);

 assert.equal(ui.primary.disabled,false);
 assert.equal(ui.secondary.disabled,true);
 assert.equal(ui.find('billAmount').disabled,true);

 await ui.submit(ui.primary);

 assert.equal(sent.length,2);
 assert.equal(sent[0],sent[1]);
 assert.equal(JSON.parse(sent[1]).action,'record_and_complete');
});

test('payment-only retry cannot change into combined completion',async()=>{
 const sent=[];
 const ui=combinedFixture(async(_url,options)=>{
  sent.push(options.body);
  if(sent.length===1)throw Error('network lost');
  return Response.json({success:true,replayed:true});
 });

 await ui.submit(ui.secondary);

 assert.equal(ui.primary.disabled,true);
 assert.equal(ui.secondary.disabled,false);
 assert.equal(ui.secondary.textContent,'Retry payment only');

 await ui.submit(ui.secondary);

 assert.equal(sent.length,2);
 assert.equal(sent[0],sent[1]);
 assert.equal(JSON.parse(sent[1]).action,'record');
});

test('definitive combined rejection disables both payment actions',async()=>{
 let calls=0;
 const ui=combinedFixture(async()=>{
  calls++;
  return Response.json({
   success:false,reason:'ORDER_NOT_COMPLETABLE'
  },{status:409});
 });

 await ui.submit(ui.primary);

 assert.equal(ui.primary.disabled,true);
 assert.equal(ui.secondary.disabled,true);

 await ui.submit(ui.secondary);
 assert.equal(calls,1);
});

test('confirmed combined payment cannot be submitted again',async()=>{
 let calls=0;
 const ui=combinedFixture(async()=>{
  calls++;
  return Response.json({
   success:true,completed:true,status:'completed',
   loyaltySettled:true,loyaltyHeld:false
  });
 });

 await ui.submit(ui.primary);
 await ui.submit(ui.primary);
 await ui.submit(ui.secondary);

 assert.equal(calls,1);
});
