const {chromium,webkit}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
(async()=>{
 const browser=await (process.env.KITCHEN_BROWSER==='webkit'?webkit:chromium).launch();
 try{
 const page=await browser.newPage({viewport:{width:768,height:1024},timezoneId:'America/New_York',hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install({time:new Date('2026-12-19T18:00:00Z')});
 await page.setContent('<style>'+read('admin-order-kanban.css')+'</style><script>'+read('admin-agreed-time.js')+'</script>');
 await page.evaluate(()=>{
  window.payloads=[];window.refreshed=0;
  window.order={id:'00000000-0000-4000-8000-000000000021',order_ref:'RTK-900001',status:'customer_declined_time',is_test:false,capacity_scheduler:'LEGACY',order_type:'delivery',preferred_time:'2026-12-19T19:00:00Z',proposed_time:'2026-12-19T19:15:00Z'};
  window.send=async(_,opts)=>{const p=JSON.parse(opts.body);window.payloads.push(p);return {ok:true,json:async()=>({success:true,orderId:p.orderId,confirmed_time:p.agreedDate+'T'+p.agreedTime+':00Z',notification_status:'failed'})}};
  RTKAgreedTime.open(order,()=>window.refreshed++,document,send);
 });
 const dlg=page.getByRole('dialog');
 assert.equal(await dlg.isVisible(),true);
 assert.equal(await dlg.locator('[name=agreedTime]').inputValue(),'19:15');
 await dlg.getByRole('button',{name:'Confirm agreed time',exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>payloads),[]);
 await dlg.locator('[name=agreedDate]').fill('2026-12-23');
 await dlg.locator('[name=agreedTime]').fill('20:00');
 await dlg.locator('[name=reason]').selectOption('customer_changed_time');
 await dlg.locator('[name=capacityChecked]').check();
 await dlg.getByRole('button',{name:'Confirm agreed time',exact:true}).click();
 await dlg.getByText('Customer notification not confirmed',{exact:false}).waitFor();
 const payloads=await page.evaluate(()=>window.payloads);
 assert.equal(payloads.length,1);assert.equal(payloads[0].expectedStatus,'customer_declined_time');assert.equal(payloads[0].agreedDate,'2026-12-23');assert.equal(payloads[0].agreedTime,'20:00');assert.equal(payloads[0].capacityChecked,true);
 assert.equal(await page.evaluate(()=>refreshed),1);
 await dlg.getByRole('button',{name:'Done'}).click();
 assert.equal(await dlg.count(),0);assert.deepEqual(errors,[]);


 // Staff cancellation: touch-friendly form, no submit until explicit confirmation.
 await page.setContent('<style>'+read('admin-order-kanban.css')+'</style><script>'+read('admin-order-cancellation.js')+'</script>');
 await page.evaluate(()=>{
  window.sends=[];window.reloads=0;
  window.order={id:'00000000-0000-4000-8000-000000000021',order_ref:'RTK-900001',status:'confirmed',capacity_scheduler:'LEGACY',is_test:false,paid:false,loyalty_settled:false};
  window.send=async(_,opts)=>{window.sends.push(JSON.parse(opts.body));return {ok:true,json:async()=>({success:true,orderId:order.id,status:'cancelled',customer_notification:{state:'unverified',channel:'email'}})}};
  RTKOrderCancellation.open(order,()=>window.reloads++,document,send);
 });
 const cancel=page.getByRole('dialog');
 await cancel.getByRole('button',{name:'Keep order'}).click();
 await page.locator('[data-cancellation-dialog]').waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>sends),[]);
 await page.evaluate(()=>RTKOrderCancellation.open(order,()=>window.reloads++,document,send));
 await cancel.locator('[name=internalReason]').fill('Private');
 await cancel.locator('[name=customerMessage]').fill('Sorry!');
 await cancel.getByRole('button',{name:'Cancel order',exact:true}).click();
 await cancel.getByText('Customer notification not confirmed',{exact:false}).waitFor();
 assert.deepEqual(await page.evaluate(()=>sends),[{action:'cancel_order',orderId:'00000000-0000-4000-8000-000000000021',expectedStatus:'confirmed',internalReason:'Private',customerMessage:'Sorry!'}]);
 assert.equal(await page.evaluate(()=>reloads),1);
 assert.equal(await cancel.getByRole('button',{name:'Cancel order',exact:true}).count(),0);
 await cancel.getByRole('button',{name:'Done'}).click();
 await page.locator('[data-cancellation-dialog]').waitFor({state:'detached'});
 assert.deepEqual(errors,[]);

 // Reproduce the fixed four-column order action grid with its longest labels.
 // Read the production stylesheet; no live order or customer data is involved.
 for (const [viewport, gridWidth] of [[{width:1366,height:768},420],[{width:768,height:1024},350]]) {
  await page.setViewportSize(viewport);
  await page.setContent('<!doctype html><style>'+read('admin-order-layout.css')+'</style>'+
    '<div class="order-actions" style="width:'+gridWidth+'px">'+
    '<button class="btn-small">Details</button><button class="btn-small">Print</button>'+
    '<button class="btn-small">Allergens</button><button class="btn-small">Delivery trip</button>'+
    '<div class="order-actions__time"><input type="time" class="suggest-time-input"><button class="btn-small">Suggest</button></div>'+
    '<button class="btn-small btn-agreed-time">Confirm verbally agreed time</button><button class="btn-small">Cancel order</button>'+
    '<button class="btn-small">Completed</button><span class="legacy-payment-admin-control"><button class="btn-small">Record LEGACY payment</button></span>'+
    '<button class="btn-small">Record historical payment</button><button class="btn-small">Refunds</button></div>');
  const spill=await page.locator('.order-actions button').evaluateAll(buttons=>buttons.flatMap(button=>{
    const b=button.getBoundingClientRect(),range=document.createRange();
    range.selectNodeContents(button);
    const outside=[...range.getClientRects()].some(r=>r.left < b.left-1 || r.right > b.right+1 || r.top < b.top-1 || r.bottom > b.bottom+1);
    return outside||button.scrollWidth>button.clientWidth+1||button.scrollHeight>button.clientHeight+1?[button.textContent]:[];
  }));
  assert.deepEqual(spill,[], 'Action labels must fit their buttons at '+viewport.width+'px');
  assert.equal(await page.locator('.order-actions__time button').evaluate(el=>getComputedStyle(el).whiteSpace),'nowrap');
 }
 console.log('PASS: long action labels remain inside buttons on desktop and tablet');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
