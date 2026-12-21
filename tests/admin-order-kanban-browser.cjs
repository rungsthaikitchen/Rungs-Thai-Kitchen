// Synthetic orders only; no external requests or customer data.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
const admin=read('admin.html');
const button=admin.match(/<button id="orders-kanban-toggle"[^>]*>[\s\S]*?<\/button>/)[0];
const board=admin.match(/<section id="orders-kanban"[\s\S]*?<\/section>/)[0];
const wiring=admin.match(/  \/\/ Optional read-only board;[\s\S]*?\r?\n\t\/\/ Initial load/)[0].replace(/\r?\n\t\/\/ Initial load$/,'');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.MW_BROWSER_EXECUTABLE||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:800},timezoneId:'America/New_York'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const requests=[];await page.route('**/*',route=>{requests.push(route.request().url());return route.abort();});
  await page.clock.install({time:new Date('2026-12-19T20:00:00Z')});
  await page.setContent('<!doctype html><style>'+read('admin-order-kanban.css')+'</style>'+button+board+
    '<table class="orders-table"><tbody id="tbody"><tr data-order-id="accepted"><td><button data-action="toggle">Details</button></td></tr><tr hidden><td>Existing detail row</td></tr></tbody></table><div id="empty"></div><script>'+read('admin-order-kanban.js')+
    '\nlet showLegacyPaymentTest=false,orderKanban=null,showTodayOnly=true;const tbody=document.getElementById("tbody");'+
    'function render(){tbody.insertAdjacentHTML("beforeend",\'<tr data-order-id="old"><td><button data-action="toggle">Details old</button></td></tr><tr hidden><td>Old details</td></tr>\');}function getFilteredOrders(){return [];}function syncTodayOnlyCheckbox(){}'+
    'document.addEventListener("click",e=>{if(e.target.dataset.action==="toggle")e.target.closest("tr").nextElementSibling.hidden=false;});'+
    // setContent uses about:blank, so simulate storage only for this fixture.
    'Object.defineProperty(window,"localStorage",{value:{setItem(){}}});window.fetch=async()=>({ok:true,json:async()=>({success:true,orders:[]})});'+wiring+'\nwindow.testBoard=orderKanban;</script>');
  assert.equal(await page.locator('#orders-kanban').isVisible(),false);
  assert.equal(await page.locator('.orders-table').isVisible(),true);
  await page.locator('#orders-kanban-toggle').click();
  assert.match(await page.locator('[data-kanban-summary]').textContent(),/have not loaded|Waiting for orders/);
  const order=(id,status,time,extra={})=>({id,order_ref:'RTK-'+id,status,preferred_time:time,created_at:'2026-12-19T17:00:00Z',customers:{full_name:'Synthetic <img src=x>'},...extra});
  const data=[
    order('declined','customer_declined_time','2026-12-19T20:10:00Z'),
    order('accepted','customer_accepted_time',null,{confirmed_time:'2026-12-19T20:21:00Z'}),
    order('old','accepted','2026-12-18T20:00:00Z'),
    order('missing','pending',null),
    order('future','confirmed','2026-12-23T18:00:00Z')
  ];
  await page.evaluate(d=>window.testBoard.setOrders(d),data);
  assert.equal(await page.locator('[data-lane=ready] [data-kanban-order=accepted]').count(),1);
  assert.equal(await page.locator('[data-lane=action] [data-kanban-order=declined]').count(),1);
  assert.equal(await page.locator('[data-kanban-order=future]').count(),0);
  assert.equal(await page.locator('[data-kanban-order=missing]').getAttribute('data-urgency'),'exception');
  assert.equal(await page.locator('#orders-kanban img').count(),0);
  assert.match(await page.locator('[data-kanban-summary]').textContent(),/1 accepted \/ unfulfilled/);
  await page.clock.fastForward(2*60*1000);
  assert.equal(await page.locator('[data-kanban-order=accepted]').getAttribute('data-urgency'),'soon');
  await page.clock.fastForward(20*60*1000);
  assert.equal(await page.locator('[data-kanban-order=accepted]').getAttribute('data-urgency'),'overdue');
  await page.evaluate(()=>window.testBoard.markError());
  assert.match(await page.locator('[data-kanban-state]').textContent(),/Refresh failed/);
  await page.getByRole('button',{name:'Manage RTK-accepted'}).click();
  assert.equal(await page.locator('#orders-kanban').isVisible(),false);
  assert.equal(await page.locator('.orders-table').isVisible(),true);
  assert.equal(await page.locator('tr[data-order-id=accepted] + tr').isVisible(),true);
  await page.locator('#orders-kanban-toggle').click();
  await page.locator('[data-kanban-earlier] summary').click();
  await page.getByRole('button',{name:'Manage RTK-old'}).click();
  assert.equal(await page.locator('tr[data-order-id=old] + tr').isVisible(),true);
  await page.locator('#orders-kanban-toggle').click();
  await page.evaluate(()=>window.testBoard.setTodayOnly(false));
  assert.equal(await page.locator('[data-kanban-order=future]').count(),1);
  await page.evaluate(d=>window.testBoard.setOrders(d.map(o=>o.id==='accepted'?{...o,status:'completed'}:o)),data);
  assert.equal(await page.locator('[data-lane=closed] [data-kanban-order=accepted]').count(),1);
  assert.match(await page.locator('[data-kanban-summary]').textContent(),/0 accepted \/ unfulfilled/);
  await page.setViewportSize({width:390,height:800});
  assert.equal(await page.locator('#orders-kanban').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('PASS: incident separation, time transitions, stale warning, existing Manage routing, earlier and future visibility, mobile layout and safe text');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
