const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {classify,boardModel,instant,ukDay,reconcileKitchenView} = require('../admin-order-kanban.js');
const now = Date.parse('2026-12-19T20:00:00Z');
const iso = hm => '2026-12-19T'+hm+':00Z';
const order = (id,status,extra={}) => ({id,order_ref:'RTK-'+id,status,created_at:iso('17:00'),...extra});
test('incident: accepted proposal is ready, declined proposal awaits RTK, even if adjacent',()=>{
  const m=boardModel([
    order('1776','customer_declined_time',{proposed_time:iso('20:40')}),
    order('1777','customer_accepted_time',{preferred_time:null,proposed_time:iso('20:40'),confirmed_time:iso('20:40')})
  ],{now});
  assert.deepEqual(m.lanes.ready.map(x=>x.order.id),['1777']);
  assert.deepEqual(m.lanes.action.map(x=>x.order.id),['1776']);
  assert.equal(m.current.ready,1);
  assert.equal(m.current.exceptions,1);
});
test('direct acceptance and confirmed times use actual scheduled time, chronologically',()=>{
  const m=boardModel([
    order('3','accepted',{preferred_time:iso('20:30')}),
    order('2','confirmed',{preferred_time:iso('19:20'),confirmed_time:iso('20:15')}),
    order('1','customer_accepted_time',{preferred_time:iso('21:00'),proposed_time:iso('19:55')})
  ],{now});
  assert.deepEqual(m.lanes.ready.map(x=>x.order.id),['1','2','3']);
  assert.deepEqual(m.lanes.ready.map(x=>x.warning),['overdue','soon',null]);
});
test('unknown and missing-time orders stay visible instead of being treated as fulfilled',()=>{
  const m=boardModel([
    order('1','pending'),order('2','accepted'),
    order('3','customer_accepted_time',{preferred_time:iso('20:50')}),
    order('4','future_status',{preferred_time:iso('20:55')})
  ],{now});
  assert.equal(m.current.exceptions,4);
  assert.equal(m.lanes.action.length,2);
  assert.equal(m.lanes.ready.length,2);
  assert.equal(m.lanes.ready[1].time,null);
});
test('proposed is not confirmed; declined/cancelled/completed never count as overdue',()=>{
  const m=boardModel(['proposed','customer_declined_time','cancelled','completed','declined'].map((s,i)=>order(i,s,{preferred_time:iso('19:00'),proposed_time:iso('19:05')})),{now});
  assert.equal(m.lanes.customer.length,1);
  assert.equal(m.lanes.closed.length,3);
  assert.equal(m.lanes.action.length,1);
  assert.equal(m.current.overdue,0);
  assert.equal(m.current.ready,0);
});
test('previous-day active orders remain visible separately; future accepted appears in all view',()=>{
  const previous=order('1','accepted',{preferred_time:'2026-12-18T20:00:00Z'});
  const next=order('2','accepted',{preferred_time:'2026-12-23T18:00:00Z'});
  const oldClosed=order('3','completed',{preferred_time:'2026-12-18T20:00:00Z'});
  const m=boardModel([previous,next,oldClosed],{now});
  assert.equal(m.earlier.length,1);
  assert.equal(m.lanes.ready.length,0);
  assert.equal(m.lanes.closed.length,0);
  assert.equal(m.future,1);
  const all=boardModel([previous,next,oldClosed],{now,todayOnly:false});
  assert.equal(all.earlier.length,1);
  assert.equal(all.lanes.ready.length,1);
  assert.equal(all.lanes.closed.length,1);
  assert.equal(all.current.ready,0);
});
test('UK day boundaries work during BST and do not depend on device timezone',()=>{
  assert.equal(ukDay(Date.parse('2026-07-01T23:15:00Z')),'2026-07-02');
  const m=boardModel([order('1','confirmed',{confirmed_time:'2026-07-01T23:30:00Z'})],
    {now:Date.parse('2026-07-01T23:15:00Z')});
  assert.equal(m.lanes.ready.length,1);
  assert.equal(m.lanes.ready[0].warning,'soon');
  assert.equal(instant('2026-12-19T20:00:00'),null);
  assert.equal(instant('nonsense'),null);
});
test('time warnings progress without status changes; test orders never enter board',()=>{
  const o=order('1','accepted',{preferred_time:iso('20:25')});
  assert.equal(classify(o,now).warning,null);
  assert.equal(classify(o,now+6*60000).warning,'soon');
  assert.equal(classify(o,now+25*60000).warning,'overdue');
  assert.equal(boardModel([{...o,is_test:true}],{now}).lanes.ready.length,0);
});
test('preorders placed earlier are grouped by actual agreed date, not created date',()=>{
  const o=order('1','customer_accepted_time',{created_at:'2026-12-10T18:00:00Z',preferred_time:'2026-12-18T19:00:00Z',proposed_time:iso('20:40')});
  assert.equal(boardModel([o],{now}).lanes.ready.length,1);
});
test('Admin retains default list, real existing action routing, and preview/test protections',()=>{
  const html=fs.readFileSync(require('node:path').join(__dirname,'../admin.html'),'utf8');
  assert.match(html,/id="orders-kanban-toggle"[^>]*hidden/);
  assert.match(html,/id="orders-kanban"[^>]*hidden/);
  assert.match(html,/if \(!showLegacyPaymentTest && window\.RTKOrderKanban\)/);
  assert.match(html,/orderKanban\?\.setOrders\(orders\)/);
  assert.match(html,/orderKanban\?\.markError\(\)/);
  assert.match(html,/render\(getFilteredOrders\(\)\);\s*row = locate\(\)/);
  assert.match(html,/row\.querySelector\('\[data-action="toggle"\]'\)/);
  assert.match(html,/window\.MasterWokAdminClient\.loadOrders/);
  // Check all inline JavaScript still parses in the real Admin document.
  for (const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
    if (m[1].trim()) assert.doesNotThrow(()=>new Function(m[1]));
  }
});
test('cooking progress is separate from lifecycle and stale markers cannot create delivery-ready cards',()=>{
  const o=order('1','customer_accepted_time',{proposed_time:iso('20:40')});
  const p={order_id:o.id,status:o.status,agreed_time:iso('20:40'),cooked_at:iso('19:55'),revision:1,token:'a'.repeat(32),items:[{name:'Synthetic curry',qty:1}]};
  assert.equal(classify({...o,kitchenProgress:p},now).lane,'delivery');
  assert.equal(boardModel([{...o,kitchenProgress:p}],{now}).current.cooked,1);
  assert.equal(boardModel([{...o,kitchenProgress:p}],{now}).current.ready,1);
  assert.equal(classify({...o,status:'completed',kitchenProgress:p},now).lane,'closed');
  assert.equal(classify({...o,proposed_time:iso('20:45'),kitchenProgress:p},now).lane,'ready');
  const amended=classify({...o,kitchenProgress:{...p,cooked_at:null,review_required:true}},now);
  assert.equal(amended.lane,'ready');
  assert.equal(amended.warning,'exception');
});

test('staff-authorised proposal stays pending in lifecycle but promotes to ready using proposed time',()=>{
 const o=order('p','proposed',{preferred_time:iso('20:30'),proposed_time:iso('20:40')});
 const progress={order_id:o.id,status:'proposed',agreed_time:iso('20:40'),proceed_authorised:true,revision:1,token:'a'.repeat(32),items:[{name:'Curry',qty:1}]};
 assert.equal(classify(o,now).lane,'customer');
 const authorised=classify({...o,kitchenProgress:progress},now);
 assert.equal(authorised.lane,'ready');assert.equal(authorised.status,'proposed');assert.equal(authorised.time,Date.parse(iso('20:40')));
 assert.equal(authorised.authorised,true);
 assert.equal(classify({...o,kitchenProgress:{...progress,cooked_at:iso('19:55')}},now).lane,'delivery');
 assert.equal(classify({...o,proposed_time:iso('20:45'),kitchenProgress:progress},now).lane,'customer');
});
test('declined staff-authorised proposal is urgent, whether food was cooked or not',()=>{
 const o=order('p','customer_declined_time',{proposed_time:iso('20:40')});
 assert.equal(classify(o,now).lane,'action');
 for(const cooked of [false,true]){
  const progress={order_id:o.id,status:o.status,agreed_time:iso('20:40'),decline_exception:true,had_cooked:cooked,revision:2,token:'a'.repeat(32)};
  const item=classify({...o,kitchenProgress:progress},now);
  assert.equal(item.lane,'action');assert.equal(item.warning,'exception');assert.equal(item.declineException,true);
  assert.equal(boardModel([{...o,kitchenProgress:progress}],{now}).current.exceptions,1);
  assert.equal(classify({...o,status:'completed',kitchenProgress:progress},now).lane,'closed');
 }
});

test('decline hold works when either independent data channel is delayed; completed raw order wins',()=>{
 const o=order('p','proposed',{proposed_time:iso('20:40')});
 const p={order_id:o.id,status:'proposed',agreed_time:o.proposed_time,proceed_authorised:true,cooked_at:iso('19:55')};
 const declined={...p,status:'customer_declined_time',decline_exception:true,had_cooked:true,cooked_at:null};
 assert.equal(classify(reconcileKitchenView(o,declined,true),now).lane,'action');
 assert.equal(classify(reconcileKitchenView({...o,status:'customer_declined_time'},p,false),now).lane,'action');
 assert.equal(classify(reconcileKitchenView({...o,status:'completed'},declined,true),now).lane,'closed');
 assert.equal(classify(reconcileKitchenView({...o,proposed_time:iso('20:45')},declined,true),now).lane,'customer');
});
