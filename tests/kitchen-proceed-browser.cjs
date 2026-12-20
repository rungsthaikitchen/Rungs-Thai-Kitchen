const {chromium,webkit}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
const html=read('admin.html'),button=html.match(/<button id="orders-kanban-toggle"[^>]*>[\s\S]*?<\/button>/)[0],board=html.match(/<section id="orders-kanban"[\s\S]*?<\/section>/)[0];
const engine=process.env.KITCHEN_BROWSER==='webkit'?'webkit':'chromium';
const now=Date.parse('2026-12-19T18:00:00Z'),slot='2026-12-19T18:40:00Z';
const record={id:'synthetic',order_ref:'DEMO',status:'proposed',preferred_time:'2026-12-19T18:30:00Z',proposed_time:slot,created_at:'2026-12-19T17:00:00Z',order_type:'delivery'};
const initial={order_id:record.id,status:'proposed',agreed_time:slot,token:'a'.repeat(32),revision:0,cooked_at:null,had_cooked:false,proceed_authorised:false,decline_exception:false,items:[{name:'Curry',qty:1}]};
let current={...record}, state={...initial},writes=[];
function gateway(p){
 if(p.action==='list')return{success:true,orders:p.orderIds.includes(state.order_id)?[state]:[]};
 writes.push(p.action);
 if(p.expectedToken!==state.token||p.expectedRevision!==state.revision)return{success:false};
 state={...state,revision:state.revision+1};
 if(p.action==='proceed')state.proceed_authorised=true;
 else if(p.action==='withdraw_proceed')state.proceed_authorised=false;
 else if(p.action==='mark_cooked'){state.cooked_at='2026-12-19T18:05:00Z';state.had_cooked=true;}
 else if(p.action==='undo_cooked'){state.cooked_at=null;state.had_cooked=false;}
 else return{success:false};
 return{success:true,order:state};
}
async function setup(browser,touch=false){
 const ctx=await browser.newContext({viewport:{width:touch?1024:1280,height:800},isMobile:touch,hasTouch:touch,deviceScaleFactor:1});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>d.accept());
 await page.route('**/*',r=>r.abort());await page.exposeFunction('fixtureKitchen',gateway);
 await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+read('admin-order-kanban.css')+'</style>'+button+board+'<table class="orders-table"></table><div id="empty"></div><script>'+read('admin-order-kanban.js')+'\nwindow.fetch=async(url,o)=>{const data=await window.fixtureKitchen(JSON.parse(o.body));return {ok:data.success===true,json:async()=>data};};window.testBoard=RTKOrderKanban.mount({document,kitchen:RTKOrderKanban.createKitchenClient(window.fetch),now:()=>'+now+',tick:(fn,ms)=>{if(ms===10000)window.testPoll=fn;},onManage(){}});</script>');
 await page.evaluate(o=>window.testBoard.setOrders([o]),current);
 await page.locator('#orders-kanban-toggle').click();
 await page.locator('[data-lane=customer] [data-kanban-order=synthetic]').waitFor();
 return {page,ctx,errors};
}
const card=(p,l)=>p.locator('[data-lane='+l+'] [data-kanban-order=synthetic]');
async function refresh(p){await p.evaluate(o=>window.testBoard.setOrders([o]),current);}
async function drag(p){
 const s=await p.locator('[data-kitchen-drag=synthetic]').boundingBox(),d=await p.locator('[data-lane=ready]').boundingBox();
 await p.mouse.move(s.x+s.width/2,s.y+s.height/2);await p.mouse.down();await p.mouse.move(d.x+d.width/2,d.y+Math.min(65,d.height/2),{steps:10});await p.mouse.up();
}
(async()=>{
 const browser=await ({chromium,webkit}[engine]).launch({headless:true,...(engine==='chromium'?{args:['--no-sandbox','--disable-dev-shm-usage'],executablePath:process.env.MW_BROWSER_EXECUTABLE||undefined}:{})});
 try{
  const desktop=await setup(browser),tablet=await setup(browser,true),a=desktop.page,b=tablet.page;
  const approve=a.getByRole('button',{name:'Proceed without acknowledgement DEMO'});await approve.waitFor();
  if(engine==='chromium')await drag(a);else await approve.click();
  await card(a,'ready').waitFor();assert.equal(writes[0],'proceed');
  assert.match(await card(a,'ready').textContent(),/customer response outstanding/);
  await b.evaluate(()=>window.testPoll());await card(b,'ready').waitFor();
  // Withdraw on desktop, re-authorise on tablet, then enter kitchen mode.
  await a.getByRole('button',{name:'Withdraw staff approval'}).click();await card(a,'customer').waitFor();
  await b.evaluate(()=>window.testPoll());await card(b,'customer').waitFor();
  await b.getByRole('button',{name:'Proceed without acknowledgement DEMO'}).tap();await card(b,'ready').waitFor();
  await b.getByRole('button',{name:'Kitchen mode'}).tap();
  await b.getByRole('button',{name:'Mark as cooked DEMO'}).tap();await card(b,'delivery').waitFor();
  assert.match(await card(b,'delivery').textContent(),/customer response outstanding/);
  // Exact customer acceptance leaves the cooked marker (authoritative DB response).
  current={...current,status:'customer_accepted_time',confirmed_time:slot};state={...state,status:current.status,token:'b'.repeat(32),revision:state.revision+1,proceed_authorised:false};
  await refresh(b);await card(b,'delivery').waitFor();
  assert.doesNotMatch(await card(b,'delivery').textContent(),/customer response outstanding/);
  // Independent alternative: customer declines while staff-authorised/cooked.
  current={...record,status:'customer_declined_time'};state={...state,status:current.status,token:'c'.repeat(32),revision:state.revision+1,cooked_at:null,had_cooked:true,decline_exception:true,decline_alert_status:'sent'};
  await refresh(b);await card(b,'action').waitFor();assert.match(await card(b,'action').textContent(),/DO NOT DISPATCH/);
  assert.equal(await b.locator('[data-kitchen-drag=synthetic]').count(),0);
  await refresh(a);await card(a,'action').waitFor();assert.match(await card(a,'action').textContent(),/Urgent/);
  assert.deepEqual(writes,['proceed','withdraw_proceed','proceed','mark_cooked']);
  assert.deepEqual(desktop.errors,[]);assert.deepEqual(tablet.errors,[]);
  console.log('PASS '+engine+': staff decision drag/button, withdraw, two-device sync, exact acceptance, urgent declined cooked hold');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
