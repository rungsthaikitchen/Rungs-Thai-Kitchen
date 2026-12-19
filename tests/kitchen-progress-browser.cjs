// Real browser events against a shared in-memory fake gateway. No external calls.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
const html=read('admin.html');
const button=html.match(/<button id="orders-kanban-toggle"[^>]*>[\s\S]*?<\/button>/)[0];
const board=html.match(/<section id="orders-kanban"[\s\S]*?<\/section>/)[0];
const engine=process.env.KITCHEN_BROWSER==='webkit'?'webkit':'chromium';
const fixed=Date.parse('2026-12-19T18:00:00Z');
const record={id:'synthetic',order_ref:'RTK-SYNTHETIC',status:'customer_accepted_time',
 proposed_time:'2026-12-19T18:40:00Z',created_at:'2026-12-19T17:00:00Z',order_type:'delivery',customers:{full_name:'Synthetic Customer'}};
const snapshot={order_id:record.id,status:record.status,agreed_time:record.proposed_time,token:'a'.repeat(32),revision:0,cooked_at:null,
 items:[{name:'Curry <img src=x>',qty:2,modifiers:[{name:'Chicken'}],spice:1,item_note:'No onion'}],notes:'Synthetic notes'};
let state={...snapshot},writes=0,failNext=false;
async function waitForWrites(expected){
 const deadline=Date.now()+5000;
 while(writes<expected && Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25));
 assert.equal(writes,expected,'Expected the asynchronous gateway write to arrive');
}
function gateway(p){
 if(p.action==='list')return{success:true,orders:p.orderIds.includes(state.order_id)?[state]:[]};
 writes++;
 if(failNext){failNext=false;return{success:false,error:'fixture failure'};}
 if(p.orderId!==state.order_id||p.expectedRevision!==state.revision||p.expectedToken!==state.token)return{success:false,error:'conflict'};
 state={...state,revision:state.revision+1,cooked_at:p.action==='mark_cooked'?'2026-12-19T18:01:00Z':null};
 return{success:true,order:state};
}
async function setup(browser,{touch=false}={}){
 const ctx=await browser.newContext({viewport:{width:touch?1024:1280,height:800},hasTouch:touch,isMobile:touch,deviceScaleFactor:1,timezoneId:'Europe/London'});
 const page=await ctx.newPage(),errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{requests.push(route.request().url());return route.abort();});
 await page.exposeFunction('fixtureKitchen',gateway);
 await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+read('admin-order-kanban.css')+'</style>'+
 button+'<div id="liveDashboard">Financial dashboard</div>'+board+'<table class="orders-table"><tr><td>List</td></tr></table><div id="empty"></div><script>'+
 read('admin-order-kanban.js')+
 '\nwindow.fetch=async(url,o)=>{if(url!=="/admin-api/kitchen-progress")throw Error("unexpected endpoint");const data=await window.fixtureKitchen(JSON.parse(o.body));return {ok:data.success===true,json:async()=>data};};'+
  'window.testEvents=[];for(const type of ["pointerdown","pointerup","pointercancel","touchstart","touchend","click"])document.addEventListener(type,e=>window.testEvents.push([type,e.target.getAttribute("aria-label"),e.target.tagName]),true);'+
 'window.testBoard=RTKOrderKanban.mount({document,kitchen:RTKOrderKanban.createKitchenClient(window.fetch),now:()=>'+fixed+',tick:(fn,ms)=>{if(ms===10000)window.testPoll=fn;},onManage(){}});</script>');
 await page.evaluate(o=>window.testBoard.setOrders([o]),record);
 await page.locator('#orders-kanban-toggle').click();
 await page.getByRole('button',{name:'Mark as cooked RTK-SYNTHETIC'}).waitFor();
 return {page,ctx,errors,requests};
}
async function drag(page,target,touch,ctx){
 const handle=page.locator('[data-kitchen-drag=synthetic]');
 await handle.waitFor();
 const source=await handle.boundingBox(), dest=await page.locator('[data-lane='+target+']').boundingBox();
 const sx=source.x+source.width/2,sy=source.y+source.height/2,dx=dest.x+dest.width/2,dy=dest.y+Math.min(65,dest.height/2);
 if(touch){
  const client=await ctx.newCDPSession(page);
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:sx,y:sy}]});
  for(let i=1;i<=8;i++)await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:sx+(dx-sx)*i/8,y:sy+(dy-sy)*i/8}]});
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await client.detach();
 }else{
  await page.mouse.move(sx,sy);await page.mouse.down();await page.mouse.move(dx,dy,{steps:8});await page.mouse.up();
 }
}
(async()=>{
 const browser=await ({chromium,webkit}[engine]).launch({headless:true,...(engine==='chromium'?{args:['--no-sandbox','--disable-dev-shm-usage'],executablePath:process.env.MW_BROWSER_EXECUTABLE||undefined}:{})});
 try{
  const desktop=await setup(browser),tablet=await setup(browser,{touch:true});
  const a=desktop.page,b=tablet.page;
  await b.getByRole('button',{name:'Kitchen mode'}).tap();
  assert.equal(await b.locator('[data-lane]').count(),2);assert.equal(await b.locator('#liveDashboard').isVisible(),false);
  assert.equal(await b.locator('#orders-kanban img').count(),0);
  assert.match(await b.locator('[data-kanban-order=synthetic]').textContent(),/2 × Curry <img src=x>.*Chicken.*No onion/);
  assert.equal(await b.locator('[data-kanban-order=synthetic] [data-kanban-manage]').count(),0);
  // Invalid lane drops cannot complete the order.
  if(engine==='chromium') {
   await drag(a,'closed',false,desktop.ctx);assert.equal(writes,0);
   await drag(b,'delivery',true,tablet.ctx);
  }else await b.getByRole('button',{name:'Mark as cooked RTK-SYNTHETIC'}).tap();
  await b.locator('[data-lane=delivery] [data-kanban-order=synthetic]').waitFor();
  assert.equal(writes,1);
  // Independent desktop session gets persisted state on its next poll.
  await a.evaluate(()=>window.testPoll());
  await a.locator('[data-lane=delivery] [data-kanban-order=synthetic]').waitFor();
  assert.match(await a.locator('[data-lane=delivery] [data-kanban-order=synthetic]').textContent(),/Cooked at 18:01/);
  const undo=a.getByRole('button',{name:'Undo cooked RTK-SYNTHETIC'});await undo.waitFor();
  if(engine==='chromium')await drag(a,'ready',false,desktop.ctx);else await undo.click();
  await a.locator('[data-lane=ready] [data-kanban-order=synthetic]').waitFor();
  await b.evaluate(()=>window.testPoll());
  await b.locator('[data-lane=ready] [data-kanban-order=synthetic]').waitFor();
  assert.equal(writes,2);
  // A failed write never moves the card optimistically.
  // A tap may finish before the exposed asynchronous gateway function runs.
  failNext=true;await b.getByRole('button',{name:'Mark as cooked RTK-SYNTHETIC'}).tap();
  try{await waitForWrites(3);}catch(e){console.error('Touch event trace',await b.evaluate(()=>window.testEvents));throw e;}
  await b.getByRole('button',{name:'Mark as cooked RTK-SYNTHETIC'}).waitFor();
  assert.equal(await b.locator('[data-lane=delivery] [data-kanban-order=synthetic]').count(),0);
  assert.equal(writes,3);
  // An order completion still comes from lifecycle only.
  await a.evaluate(o=>window.testBoard.setOrders([{...o,status:'completed'}]),record);
  await a.locator('[data-lane=closed] [data-kanban-order=synthetic]').waitFor();
  assert.equal(await a.locator('[data-kitchen-drag=synthetic]').count(),0);
  assert.equal(await b.locator('#orders-kanban').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  for(const x of [desktop,tablet]){assert.deepEqual(x.errors,[]);assert.deepEqual(x.requests,[]);}
  console.log('PASS '+engine+': separate sessions, lifecycle, tap, drag (Chromium mouse/touch), undo, failure, kitchen mode and safe text');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
