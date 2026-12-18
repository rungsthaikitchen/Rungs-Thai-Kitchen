// Isolated real-browser check of the new components, using exact production markup.
// All inputs and requests are synthetic. No live site or database is contacted.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const homepage=read('index.html'),admin=read('admin.html');
const notice=homepage.match(/<div id="festive-notice" hidden>[\s\S]*?<\/div>/)[0];
const dialog=homepage.match(/<canvas id="festive-snow"[\s\S]*?<\/dialog>/)[0];
const panel=admin.match(/<details id="preorder-cutoff-control"[\s\S]*?<\/details>/)[0];
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.MW_BROWSER_EXECUTABLE||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:360,height:800},timezoneId:'Europe/London'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-18T10:00:00Z'));
  const css=read('festive-theme.css'),script=read('festive-theme.js');
  // iframe srcdoc avoids external network and keeps the real opening-hours page.
  const escaped=read('christmas-hours.html').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const html='<!doctype html><style>'+css+'</style><main>'+notice+'<button id="checkout-modal" style="display:none">Checkout</button><button id="menu">Menu</button></main>'+dialog.replace('src="/christmas-hours.html"','srcdoc="'+escaped+'"')+'<script>'+script+'</script>';
  await page.setContent(html);
  await page.locator('#festive-notice').waitFor({state:'visible'});
  assert.equal(await page.locator('#festive-snow').isVisible(),true);
  assert.equal(await page.locator('#festive-snow-toggle').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#festive-snow').evaluate(el=>getComputedStyle(el).pointerEvents),'none');
  await page.locator('#festive-snow-toggle').click();
  assert.equal(await page.locator('#festive-snow').isVisible(),false);
  await page.locator('#festive-snow-toggle').click();
  assert.equal(await page.locator('#festive-snow').isVisible(),true);
  await page.locator('#festive-hours-link').click();
  await page.locator('#festive-hours-dialog').waitFor({state:'visible'});
  assert.equal(await page.locator('#festive-snow').isVisible(),false);
  assert.equal(await page.locator('#festive-hours-close').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#festive-hours-dialog').isVisible(),false);
  assert.equal(await page.locator('#festive-hours-link').evaluate(el=>el===document.activeElement),true);
  await page.emulateMedia({reducedMotion:'reduce'});
  // CSS is also a reduced-motion fallback. Assert the actual rendered state,
  // not the implementation detail of whether a MediaQueryList event fired.
  await page.locator('#festive-snow-toggle').waitFor({state:'hidden'});
  await page.locator('#festive-snow').waitFor({state:'hidden'});
  const reduced=await browser.newPage({viewport:{width:360,height:800},timezoneId:'Europe/London',reducedMotion:'reduce'});
  reduced.on('pageerror',e=>errors.push(e.message));
  await reduced.clock.setFixedTime(new Date('2026-12-18T10:00:00Z'));
  await reduced.setContent(html);
  await reduced.locator('#festive-notice').waitFor({state:'visible'});
  assert.equal(await reduced.locator('#festive-snow-toggle').evaluate(el=>el.hidden),true);
  assert.equal(await reduced.locator('#festive-snow').isVisible(),false);
  await reduced.close();
  const adminPage=await browser.newPage({timezoneId:'Europe/London'});
  adminPage.on('pageerror',e=>errors.push(e.message));
  await adminPage.clock.setFixedTime(new Date('2026-12-18T10:00:00Z'));
  await adminPage.setContent('<!doctype html>'+panel+'<script>'+read('preorder-cutoff-admin.js')+'</script>');
  await adminPage.evaluate(()=>{
   let data=[{service_date:'2026-12-24',closed:false,closing_time:'20:00:00',cutoff_at:'2026-12-24T15:00:00Z',customer_message:null}];
   window.fetch=async (_url,opts)=>{
    const body=JSON.parse(opts.body);
    if(body.action==='clear_preorder_cutoff')data=[{...data[0],cutoff_at:null}];
    if(body.action==='set_preorder_cutoff')data=[{...data[0],cutoff_at:body.deadline_date+'T'+body.deadline_time+':00Z'}];
    return {ok:true,json:async()=>({ok:true,rules:data})};
   };
   window.confirm=()=>true;
  });
  await adminPage.locator('#preorder-cutoff-control summary').click();
  await adminPage.getByRole('button',{name:/2026-12-24 — Cut-off/}).click();
  assert.equal(await adminPage.locator('[name=deadline-time]').inputValue(),'15:00');
  await adminPage.locator('[data-clear-cutoff]').click();
  await adminPage.getByRole('button',{name:/2026-12-24 — No cut-off/}).waitFor();
  assert.equal(await adminPage.locator('[data-clear-cutoff]').isDisabled(),true);
  await adminPage.locator('[name=deadline-time]').fill('16:00');
  await adminPage.locator('[data-save-cutoff]').click();
  await adminPage.getByRole('button',{name:/2026-12-24 — Cut-off 2026-12-24 16:00/}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Festive notice, snow, reduced motion, dialog, and Admin override browser checks passed');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
