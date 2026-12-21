const test=require('node:test'),assert=require('node:assert/strict');
const {eligible,ukParts}=require('../admin-agreed-time.js');
const {classify,boardModel}=require('../admin-order-kanban.js');
const o={id:'fixture',status:'customer_declined_time',is_test:false,capacity_scheduler:'LEGACY',order_type:'delivery',loyalty_settled:false,preferred_time:'2026-12-19T19:00:00Z',proposed_time:'2026-12-19T19:15:00Z'};
test('verbal confirmation only for genuine legacy delivery proposals with exact timestamp',()=>{
 assert.equal(eligible(o),true);
 assert.equal(eligible({...o,status:'proposed'}),true);
 for(const patch of [{is_test:true},{is_test:undefined},{capacity_scheduler:'MASTER_WOK'},{order_type:'collection'},{status:'completed'},{loyalty_settled:true},{proposed_time:null},{proposed_time:'2026-12-19T19:15:00'}])assert.equal(eligible({...o,...patch}),false);
});
test('UK dates and BST, independent of browser timezone',()=>{
 assert.deepEqual(ukParts('2027-06-23T17:30:00Z'),{date:'2027-06-23',time:'18:30'});
 assert.deepEqual(ukParts('2026-12-23T19:30:00+00:00'),{date:'2026-12-23',time:'19:30'});
});
test('decline requires follow-up, new confirmed time drives new service date',()=>{
 const now=Date.parse('2026-12-19T18:00:00Z');
 assert.equal(classify(o,now).lane,'action');
 assert.equal(classify(o,now).warning,'exception');
 const m=boardModel([{...o,status:'confirmed',confirmed_time:'2026-12-23T20:00:00Z'}],{now,todayOnly:false});
 assert.equal(m.lanes.ready[0].day,'2026-12-23');
 assert.equal(m.lanes.ready[0].time,Date.parse('2026-12-23T20:00:00Z'));
});
