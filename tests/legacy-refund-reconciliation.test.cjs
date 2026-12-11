const test=require('node:test');const assert=require('node:assert/strict');const api=require('../master-wok-reconciliation.js');
test('refunds on the selected date reduce net and cash independently of service date',()=>{
 const r=api.buildReport({date:'2026-12-11',orders:[],payments:[],countedCash:'0.00',refunds:[{method:'cash',billAmount:'7.00',tipAmount:'1.00',count:1},{method:'card',billAmount:'12.50',tipAmount:'0.00',count:1}]});
 assert.equal(r.received,0);assert.equal(r.totalRefunded,2050);assert.equal(r.netReceived,-2050);assert.equal(r.expectedCash,-800);assert.equal(r.cashDifference,800);assert.match(api.receiptHTML(r),/REFUNDS ISSUED ON DATE/);
});
test('malformed or duplicate summaries are refused',()=>{
 assert.throws(()=>api.buildReport({date:'2026-12-11',orders:[],payments:[],refunds:[{method:'card',billAmount:'10.001',tipAmount:'0.00',count:1}]}));
});
