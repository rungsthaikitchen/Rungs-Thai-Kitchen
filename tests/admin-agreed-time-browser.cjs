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
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
