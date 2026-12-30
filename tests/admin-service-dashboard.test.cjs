const {readFileSync}=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const vm=require('node:vm');
const html=readFileSync(path.join(__dirname,'../admin.html'),'utf8');
const between=(from,to)=>{
  const a=html.indexOf(from),b=html.indexOf(to,a+from.length);
  assert.ok(a>=0&&b>a,`Unable to find ${from}`);
  return html.slice(a,b);
};
const script=[
  between('function isTodayUk(', 'function fmtWholeNumber('),
  between('function getBookingDate(', 'function isFutureUkDay('),
  between('function dashboardMoneyPence(', 'function renderCustomerLoyaltyPanel(')
].join('\n');
function run(orders,now){
  const ctx=vm.createContext({orders,now,parseUkDateTime:()=>null});
  vm.runInContext(script,ctx);
  return JSON.parse(vm.runInContext('JSON.stringify(summariseServiceDashboard(orders,new Date(now)))',ctx));
}
const order=(changes={})=>({
  id:'fixture',order_ref:'RTK-900000',is_test:false,status:'confirmed',created_at:'2026-12-20T14:00:00Z',
  preferred_time:'2026-12-24T17:00:00Z',confirmed_time:null,proposed_time:null,
  subtotal:'20.00',delivery_fee:'2.00',total:'22.00',discount:'0',
  loyalty_settled:false,loyalty_points_earned_pending:20,loyalty_points_redeem_pending:0,...changes
});
const dec24='2026-12-24T15:00:00Z',dec25='2026-12-25T15:00:00Z',dec31='2026-12-31T15:00:00Z';

test('Christmas Eve: preorders belong to service date, not creation date; exclusions and actual order values',()=>{
  // Synthetic amounts reproduce the observed 9 / £412.95 service-day reconciliation.
  const totals=[114,25,37,36,54,49,34,35,28.95];
  const rows=totals.map((total,i)=>order({id:String(i),status:'completed',
    created_at:i<6?'2026-12-10T15:00:00Z':'2026-12-24T12:00:00Z',
    subtotal:total+(i===0?5:i===8?3.05:0),delivery_fee:0,total,
    loyalty_settled:i>1,loyalty_points_earned_pending:[114,25,37,36,54,49,34,35,25][i],
    loyalty_points_redeem_pending:i===2?100:0,loyalty_reward_applied:i===2}));
  rows.push(order({id:'future',created_at:'2026-12-25T14:00:00Z',preferred_time:'2026-12-31T17:00:00Z',subtotal:36.5,delivery_fee:0,total:36.5,loyalty_points_earned_pending:36}));
  for(const status of ['cancelled','declined','rejected','refunded','invalid']) rows.push(order({status,loyalty_settled:true}));
  rows.push(order({is_test:true}),order({is_test:null}));
  const result=run(rows,dec24);
  assert.equal(result.ordersToday,9);assert.equal(result.revenueToday,412.95);assert.equal(result.discountsToday,8.05);
  assert.equal(result.pointsIssuedToday,270);assert.equal(result.pointsRedeemedToday,100);assert.equal(result.rewardsToday,1);
  const xmas=run(rows,dec25);assert.equal(xmas.ordersToday,0);assert.equal(xmas.revenueToday,0);assert.equal(xmas.pointsIssuedToday,0);
  const nye=run(rows,dec31);assert.equal(nye.ordersToday,1);assert.equal(nye.revenueToday,36.5);assert.equal(nye.pointsIssuedToday,0);
});

test('shared booking-date precedence and no creation-date fallback',()=>{
  const rows=[
    order({id:'confirmed',preferred_time:'2026-12-25T17:00:00Z',confirmed_time:'2026-12-24T17:00:00Z'}),
    order({id:'moved',preferred_time:'2026-12-24T17:00:00Z',confirmed_time:'2026-12-25T17:00:00Z'}),
    order({id:'proposed',status:'proposed',preferred_time:'2026-12-25T17:00:00Z',proposed_time:'2026-12-24T17:00:00Z'}),
    order({id:'time-declined',status:'customer_declined_time',preferred_time:'2026-12-25T17:00:00Z',proposed_time:'2026-12-24T17:00:00Z'}),
    order({id:'undated',status:'pending',created_at:'2026-12-24T12:00:00Z',preferred_time:null}),
  ];
  assert.equal(run(rows,dec24).ordersToday,3);
  assert.equal(run(rows,dec25).ordersToday,1);
});
test('UK midnight in BST, independent of browser locale',()=>{
  const rows=[order({preferred_time:'2026-07-01T23:30:00Z'}),order({preferred_time:'2026-07-01T22:55:00Z'})];
  const s=run(rows,'2026-07-01T23:15:00Z');assert.equal(s.ordersToday,1);assert.equal(s.revenueToday,22);
});
test('missing stored total is unavailable, zero is valid, discounts reflect order total',()=>{
  const s=run([order({subtotal:5,delivery_fee:0,total:0,loyalty_reward_applied:true})],dec24);
  assert.equal(s.revenueToday,0);assert.equal(s.discountsToday,5);assert.equal(s.rewardsToday,0);
  for(const total of [null,'',undefined,'invalid']){const bad=run([order({total})],dec24);assert.equal(bad.ordersToday,1);assert.equal(bad.revenueToday,null);assert.equal(bad.discountsToday,null);}
});
test('renderer never describes held and pending points as issued/redeemed',()=>{
  const ids=['loyaltyDashboard','dashOrdersToday','dashRevenueToday','dashDiscountsToday','dashRewardsToday','dashPointsIssuedToday','dashPointsRedeemedToday','dashLoyaltyTable'];
  const elements=Object.fromEntries(ids.map(id=>[id,{textContent:'',innerHTML:'',style:{}}]));
  const orders=[
    order({order_ref:'HELD',status:'completed',loyalty_points_earned_pending:114,customers:{full_name:'<script>'}}),
    order({order_ref:'PENDING',loyalty_points_earned_pending:36,loyalty_points_redeem_pending:100}),
    order({order_ref:'SETTLED',status:'completed',loyalty_settled:true,loyalty_points_earned_pending:25,loyalty_points_redeem_pending:100}),
    order({order_ref:'CANCELLED',status:'cancelled',loyalty_settled:true})
  ];
  const ctx=vm.createContext({orders,document:{getElementById:id=>elements[id]},fmtWholeNumber:n=>String(n),fmtMoney:n=>`£${n.toFixed(2)}`,escapeHtmlForDash:s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;'),parseUkDateTime:()=>null});
  vm.runInContext(script,ctx);
  // The rendered recent table is independent of the current service day.
  vm.runInContext('renderLoyaltyDashboard(orders)',ctx);
  const table=elements.dashLoyaltyTable.innerHTML;
  assert.match(table,/HELD[\s\S]*?—[\s\S]*?—[\s\S]*?Held – review/);
  assert.match(table,/PENDING[\s\S]*?—[\s\S]*?—[\s\S]*?Pending/);
  assert.match(table,/SETTLED[\s\S]*?25[\s\S]*?100[\s\S]*?Reward used/);
  assert.doesNotMatch(table,/CANCELLED|<script>/);
});
