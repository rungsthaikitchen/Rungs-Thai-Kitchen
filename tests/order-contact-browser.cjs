// Real DOM/checkout event test with all external providers intercepted. This
// checks browser integration; it is not deployed Cloudflare/Railway certification.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const fixtureOrigin='http://127.0.0.1:55508';
const confirmationRequests=[],loyaltyRequests=[];
let unavailableMenu=[], failAvailability=false;
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname==='/admin'){
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(fs.readFileSync(path.join(root,'admin.html')));return;
 }
 if(u.pathname==='/admin-api/amendments'&&req.method==='POST'){
  let body='';for await(const chunk of req)body+=chunk;
  const {ids}=JSON.parse(body);
  const {contacts}=await fetch(fixtureOrigin+'/fixture-contact').then(response=>response.json());
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({contacts:contacts.filter(contact=>ids.includes(contact.order_id))}));return;
 }
 if(u.pathname==='/admin-api/legacy-payment-ui-config'){
  res.setHeader('Content-Type','text/javascript');res.end('');return;
 }
 if(u.pathname.startsWith('/master-wok-')||u.pathname.startsWith('/new-customer-')||u.pathname.startsWith('/customer-review-')){
  const file=path.join(root,path.basename(u.pathname));
  if(fs.existsSync(file)){
   res.setHeader('Content-Type','text/javascript');res.end(fs.readFileSync(file));return;
  }
 }
 if(u.pathname==='/fixture-contact'){
  let body='';for await(const chunk of req)body+=chunk;
  const response=await fetch(fixtureOrigin+u.pathname,{method:req.method,...(body?{body}:{}),
   headers:{'Content-Type':'application/json'}});
  res.writeHead(response.status,{'Content-Type':'application/json'});res.end(await response.text());return;
 }
 if(u.pathname==='/api/menu-availability'){res.writeHead(failAvailability?503:200,{'Content-Type':'application/json'});res.end(JSON.stringify(failAvailability?{error:'fixture unavailable'}:{unavailable:unavailableMenu}));return;}
 if(u.pathname==='/customer-ask-chef-rung.css'){res.setHeader('Content-Type','text/css');res.end(fs.readFileSync(path.join(root,'customer-ask-chef-rung.css')));return;}
 if(u.pathname==='/api/booking-mode'){
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({mode:'LEGACY'}));return;
 }
 if(u.pathname==='/api/booking'||u.pathname==='/api/booking-availability'){
  res.writeHead(500);res.end('Unexpected Master Wok request');return;
 }
 if(u.pathname==='/api/service-state'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({effective_service_state:{mode:'normal',capacity_throttle:0}}));return;}
 if(['/ask-chef-rung.js','/customer-ask-chef-rung.js','/customer-menu-availability.js','/customer-checkout-loyalty-phone.js','/customer-checkout-events.js','/customer-checkout-time-eligibility.js','/customer-legacy-kitchen-schedule.js','/customer-legacy-kitchen-allocator.js','/customer-interactions.js','/customer-checkout-reset.js','/customer-delivery-quotes.js','/customer-page-controls.js','/customer-menu-overlay.js','/customer-order-success-compat.js','/customer-customisation-dialog.js','/customer-customisation-selectors.js','/customer-customisation-pricing.js','/customer-basket-controls.js','/customer-menu-rendering.js','/customer-menu-catalogue.js','/customer-menu-enhancements.js','/customer-find-us-map.js','/customer-menu-basket.js','/customer-checkout-availability.js','/customer-checkout-dialog.js','/customer-checkout-submission.js','/customer-checkout-pricing.js','/customer-checkout-confirmation.js','/customer-checkout-customer-data.js','/customer-checkout-display.js','/customer-checkout-service.js','/customer-checkout.js'].includes(u.pathname)){res.setHeader('Content-Type','text/javascript');res.end(fs.readFileSync(path.join(root,u.pathname.slice(1))));return;}
 if(u.pathname==='/master-wok-checkout-client.js'){res.setHeader('Content-Type','text/javascript');res.end(fs.readFileSync(path.join(root,'master-wok-checkout-client.js')));return;}
 if(u.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
 res.setHeader('Content-Type','image/svg+xml');res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'];
 if(process.env.MW_BROWSER_PACKAGE)args=(await import(process.env.MW_BROWSER_PACKAGE)).default.args;
 const browser=await chromium.launch({headless:true,executablePath:process.env.MW_BROWSER_EXECUTABLE||undefined,args});
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'Europe/London'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',dialog=>dialog.dismiss());
 await page.addInitScript(()=>{
  const chain=()=>new Proxy(function(){return chain();},{get:(_t,key)=>key==='then'?undefined:()=>chain()});
  window.L=new Proxy({},{get:()=>()=>chain()});
  window.__sbWrites=[];
  const query=table=>{
   let action='read', matchColumn;
   const value=single=>{
    if(table==='customers'&&action==='read'&&single&&matchColumn==='phone'&&document.getElementById('cust-phone').value==='07700900124')
     return {data:{id:'00000000-0000-4000-8000-000000000002',email:'different@example.invalid'},error:null};
    return {data:action==='read'?(single?null:[]):single?{id:'00000000-0000-4000-8000-000000000002'}:[],error:null};};
   const proxy=new Proxy({}, {get(_target,key){
    if(key==='then')return (resolve,reject)=>Promise.resolve(value(false)).then(resolve,reject);
    if(key==='single'||key==='maybeSingle')return async()=>value(true);
    return (...args)=>{if(key==='eq')matchColumn=args[0];if(['insert','update','upsert','delete'].includes(key)){action=key;window.__sbWrites.push({table,action,payload:args[0]});}return proxy;};
   }});return proxy;
  };
  window.supabase={createClient:()=>({from:query,functions:{invoke:async(name)=>name==='geocode-address'?{data:{ok:true,customer_lat:53.7445,customer_lng:-1.5766},error:null}:{data:null,error:null}},rpc:async (name,payload)=>{
   if(name!=='submit_legacy_order_with_contact'&&name!=='submit_available_legacy_order')return {data:{assigned:123},error:null};
   // Contact fixture exercises the real contact SQL; capture the guarded RPC's
   // item payload separately, since its atomic writer has its own SQL tests.
   window.__sbWrites.push({rpc:name,payload});
   const response=await fetch('/fixture-contact',{method:'POST',body:JSON.stringify(payload)});
   return response.json();
  }})};
 });
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.hostname==='127.0.0.1')return route.continue();
  if(url.pathname.includes('get-delivery-route-quote'))return route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,routeMiles:1})});
  if(url.pathname.includes('send-order-confirmation'))confirmationRequests.push(route.request().postDataJSON());
  if(url.pathname.includes('loyalty-balance')){loyaltyRequests.push(route.request().postDataJSON());return route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,loyalty:{points_balance:0,reward_available:0}})});}
  if(url.pathname.includes('supabase.js')||url.pathname.includes('jspdf'))return route.fulfill({contentType:'text/javascript',body:''});
  if(route.request().resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'});
  return route.fulfill({contentType:'application/json',body:JSON.stringify({data:[],success:true,ok:true})});
 });
 try{
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00Z'));
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
  const fab=page.locator('#menu-fab');
  assert.ok(!await fab.isVisible(),'Floating button must be hidden on load');
  await page.evaluate(()=>window.scrollTo({top:document.querySelector('.main-nav').getBoundingClientRect().bottom+window.scrollY+40,behavior:'instant'}));
  await page.waitForFunction(()=>!document.getElementById('menu-fab').classList.contains('hidden'));
  const centered=await fab.evaluate(el=>{const r=el.getBoundingClientRect();return Math.abs((r.left+r.right)/2-window.innerWidth/2)<2;});
  assert.ok(centered,'Mobile floating button must be centred');
  assert.equal(await page.locator('#backToTop').isVisible(),false);
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.waitForFunction(()=>document.getElementById('menu-fab').classList.contains('hidden'));
  await page.reload({waitUntil:'networkidle'});
  assert.equal(await fab.isVisible(),false,'Floating button must remain hidden after refresh at top');
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.waitForFunction(()=>window.scrollY===0&&document.getElementById('menu-fab').classList.contains('hidden'));
  await page.reload({waitUntil:'networkidle'});
  assert.equal(await fab.isVisible(),false,'Desktop floating button must start hidden');
  await page.evaluate(()=>window.scrollTo({top:document.querySelector('.main-nav').getBoundingClientRect().bottom+window.scrollY+40,behavior:'instant'}));
  await page.waitForFunction(()=>!document.getElementById('menu-fab').classList.contains('hidden'));
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.waitForFunction(()=>document.getElementById('menu-fab').classList.contains('hidden'));
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.reload({waitUntil:'networkidle'});
  const checkout = page.getByRole('dialog', {name: 'Checkout', exact: true});
  const checkoutClose = checkout.getByRole('button', {name: 'Close', exact: true});
  const pageCheckout = page.locator('#open-checkout');
  const menuLink = page.locator('#menu-link');

  const hero = page.getByRole('button', {name: 'View Menu & Place Order', exact: true});
  assert.ok(await page.getByRole('heading', {name: 'Authentic Thai takeaway in Morley'}).isVisible());
  assert.ok(await hero.isVisible());
  assert.equal(await page.locator('.site-header img').getAttribute('src'), 'images/hero.png');
  const gaps=await page.evaluate(()=>{
   const food=document.querySelector('#our-food').getBoundingClientRect(),reviews=document.querySelector('#reviews').getBoundingClientRect(),allergens=document.querySelector('#allergens').getBoundingClientRect();
   return [reviews.top-food.bottom,allergens.top-reviews.bottom];
  });
  assert.ok(gaps.every(gap=>gap>=0&&gap<=40),'Homepage sections should have compact gaps: '+gaps);
  const headerLayout = await page.evaluate(() => {
   const logo = document.querySelector('.rtk-logo-link').getBoundingClientRect();
   const nav = document.querySelector('.rtk-main-nav').getBoundingClientRect();
   const header = document.querySelector('.site-header').getBoundingClientRect();
   return {sideBySide: logo.right <= nav.left, height: header.height};
  });
  assert.ok(headerLayout.sideBySide, 'Header logo should sit to the left of navigation');
  assert.ok(headerLayout.height <= 165, 'Mobile header is too tall: ' + headerLayout.height);
  const deliveryNotice = page.locator('#delivery-only-notice');
  assert.ok(await deliveryNotice.isVisible(), 'Delivery-only notice must be visible');
  const bannerLayout = await page.evaluate(() => {
   const header = document.querySelector('.site-header').getBoundingClientRect();
   const notice = document.querySelector('#delivery-only-notice').getBoundingClientRect();
   const hero = document.querySelector('.rtk-hero').getBoundingClientRect();
   return {before: notice.top-header.bottom, after: hero.top-notice.bottom, height: notice.height, width: notice.width, heroWidth: hero.width};
  });
  assert.ok(bannerLayout.before >= 0 && bannerLayout.after >= 0, 'Delivery notice must sit between header and hero without overlap');
  assert.ok(bannerLayout.before + bannerLayout.after <= 36, 'Unexpected empty space around delivery notice: '+JSON.stringify(bannerLayout));
  assert.ok(bannerLayout.height <= 100 && Math.abs(bannerLayout.width-bannerLayout.heroWidth) <= 2, 'Delivery notice must remain compact and full width: '+JSON.stringify(bannerLayout));
  assert.equal(await page.locator('#rtk-hero-video').getAttribute('src'), 'Videos/stirfry-hero-portrait.mp4');
  // Ask Chef Rung must use real availability and existing customisation controls.
  const ask=page.getByRole('button',{name:'Not sure what to order? Ask Chef Rung'});
  await ask.click();const guide=page.getByRole('dialog',{name:'Ask Chef Rung'});
  await guide.waitFor({state:'visible'});
  await guide.locator('#ask-chef-style').selectOption('curry');
  await guide.locator('#ask-chef-spice').selectOption('0');
  await guide.locator('#ask-chef-protein').selectOption('crispy-chicken');
  unavailableMenu=['massaman-curry'];
  await guide.getByRole('button',{name:'Find my Thai favourites'}).click();
  await guide.getByText('No exact match.',{exact:false}).waitFor();
  unavailableMenu=[];failAvailability=true;
  await guide.getByRole('button',{name:'Find my Thai favourites'}).click();
  await guide.getByText('We could not check menu availability.',{exact:false}).waitFor();
  failAvailability=false;
  await guide.getByRole('button',{name:'Find my Thai favourites'}).click();
  await guide.getByRole('button',{name:'Customise Massaman Curry'}).waitFor();
  await guide.getByLabel('I have a food allergy or intolerance').check();
  await guide.getByText('Please speak to Chef Rung before ordering.').waitFor();
  assert.equal(await guide.getByRole('button',{name:'Customise Massaman Curry'}).count(),0);
  await guide.getByLabel('I have a food allergy or intolerance').uncheck();
  await guide.getByRole('button',{name:'Find my Thai favourites'}).click();
  await guide.getByRole('button',{name:'Customise Massaman Curry'}).click();
  await guide.waitFor({state:'hidden'});
  await page.locator('#modal').waitFor({state:'visible'});
  assert.equal(await page.locator('#mods button.selected').getAttribute('data-id'),'crispy-chicken-battered');
  await page.locator('#modal-add').click();
  assert.deepEqual(await page.evaluate(()=>window.basket.map(x=>[x.itemId,x.mods[0].id,x.unitPrice])),[['massaman-curry','crispy-chicken-battered',9.5]]);
  await page.evaluate(()=>{window.basket.length=0;renderOrder();});
  await page.keyboard.press('Escape');
  await page.locator('#menu-overlay').waitFor({state:'hidden'});
  console.log('Ask Chef Rung: availability failure, blocked dish, allergy referral and exact protein basket handoff passed.');
  await hero.press('Enter');
  await page.locator('#menu-overlay').waitFor({state: 'visible'});
  assert.equal(await page.locator(':focus').getAttribute('id'), 'menu-overlay-close');
  await page.keyboard.press('Escape');
  await page.locator('#menu-overlay').waitFor({state: 'hidden'});
  assert.ok(await hero.evaluate(button => button === document.activeElement));

  await menuLink.press('Enter');
  const menu = page.locator('#menu-overlay');
  await menu.waitFor({state: 'visible'});
  assert.equal(await menu.getAttribute('aria-hidden'), 'false');
  assert.equal(await page.locator(':focus').getAttribute('id'), 'menu-overlay-close');

  const categories = menu.getByRole('navigation', {name: 'Menu categories'});
  await categories.getByRole('link', {name: 'Curries', exact: true}).press('Enter');
  assert.equal(await page.locator(':focus').textContent(), 'Curry');
  assert.equal(await categories.getByRole('link',{name:'Curries',exact:true}).getAttribute('aria-current'),'location');

  const search = menu.locator('#menu-search-input');
  await search.fill('jasmine rice');
  assert.equal(await categories.getByRole('link', {name: 'Curries', exact: true}).count(), 0);
  await search.fill('');
  await categories.getByRole('link', {name: 'Curries', exact: true}).waitFor();

  const riceCard=menu.locator('.menu-item-card[data-id="jasmine-rice"]');
  await riceCard.getByRole('button',{name:/Add Jasmine Rice/}).click();
  await page.waitForFunction(()=>window.basket.length===1);
  assert.equal(await page.locator('#modal').isVisible(),false,'Quick add must not open the customise dialogue');
  assert.equal(await page.evaluate(()=>window.basket[0].itemId),'jasmine-rice');
  await page.evaluate(()=>{window.basket.length=0;renderOrder();});
  const greenCard=menu.locator('.menu-item-card[data-id="green-curry"]');
  assert.ok(await greenCard.getByRole('button',{name:/Add Green Curry/}).isDisabled());
  await greenCard.locator('select').selectOption('chicken');
  assert.ok(await greenCard.getByRole('button',{name:/Add Green Curry/}).isEnabled());
  assert.ok(await menu.locator('.menu-item-card[data-id="chicken-satay"]').getByText(/Peanut sauce.*contains peanuts/).isVisible());
  assert.ok(await menu.locator('.menu-item-card[data-id="fish-cakes"]').getByText(/Sweet chilli sauce.*contains soya, mustard/).isVisible());
  assert.ok(await menu.locator('.menu-item-card[data-id="pork-dumplings"]').getByText(/Dumpling sauce.*contains gluten/).isVisible());
  const laab=menu.locator('.menu-item-card[data-id="laab"]');
  const laabAdd=laab.getByRole('button',{name:/Add Laab/});
  assert.ok(await laabAdd.isDisabled());
  await laab.locator('select').selectOption('pork');
  assert.ok(await laabAdd.isEnabled());
  await laabAdd.click();
  assert.equal(await page.evaluate(()=>window.basket[0].mods[0].id),'pork');
  await page.evaluate(()=>{window.basket.length=0;renderOrder();});
  assert.equal(await menu.getByText(/Default spice:/).count(),0);
  assert.equal(await menu.getByText(/Vinegar sauce.*ask us about allergens/).count(),0);
  const fish=menu.locator('.menu-item-card[data-id="fish-cakes"]');
  await fish.getByRole('button',{name:'customise',exact:true}).click();
  assert.equal(await page.locator('#spice-wrap').isVisible(),false);
  assert.ok(await page.locator('#fixed-spice-note').isVisible());
  await page.locator('#modal-add').click();
  assert.equal(await page.evaluate(()=>window.basket[0].spice),1);
  await page.evaluate(()=>{window.basket.length=0;renderOrder();});
  const customise = menu.getByRole('button', {name: 'customise', exact: true}).first();
  await customise.press('Enter');
  const dishDialog = page.locator('#modal');
  await dishDialog.waitFor({state: 'visible'});
  assert.equal(await page.locator(':focus').getAttribute('id'), 'modal-close');

  await page.keyboard.press('Escape');
  await dishDialog.waitFor({state: 'hidden'});
  assert.ok(await menu.isVisible(), 'The first Escape should leave the menu open');
  assert.ok(await customise.evaluate(button => button === document.activeElement),
   'The first Escape should restore focus to Customise');

  // Add a real dish, amend its quantity from the new basket and remove it.
  await customise.press('Enter');
  await page.locator('#item-note').fill('No onions <please>');
  await page.locator('#modal-add').press('Enter');
  assert.equal(await page.evaluate(()=>window.basket[0].item_note),'No onions <please>');
  await dishDialog.waitFor({state: 'hidden'});
  const basket = menu.getByRole('complementary', {name: 'Your basket'});
  await basket.locator('summary').press('Enter');
  const basketTotal = basket.locator('#menu-basket-total');
  assert.ok(await basket.getByText('Special instructions: No onions <please>',{exact:true}).isVisible());
  await page.setViewportSize({width:1440,height:900});
  const desktopMenu=await page.evaluate(()=>{
    const sheet=document.querySelector('#menu-overlay .menu-sheet');
    const grid=document.querySelector('#menu-list .popup-items-grid');
    const card=document.querySelector('#menu-list .menu-item-card');
    const price=card.querySelector('.rtk-card-price').getBoundingClientRect(),title=card.querySelector('.menu-card-title').getBoundingClientRect();
    return {width:sheet.getBoundingClientRect().width,viewport:window.innerWidth,columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,priceAtTop:price.top<=title.top+2};
  });
  assert.ok(desktopMenu.width>=desktopMenu.viewport*.9,'Menu should occupy most of the desktop viewport');
  assert.equal(desktopMenu.columns,2);
  assert.ok(desktopMenu.priceAtTop);
  assert.equal(await basket.locator('.rtk-basket-unit').first().isVisible(),false);
  assert.ok(await basket.locator('#menu-basket-subtotal-row').isVisible());
  assert.ok(await basket.getByText('Special instructions: No onions <please>',{exact:true}).isVisible());
  await page.setViewportSize({width:390,height:844});
  const unit = await basketTotal.textContent();
  assert.notEqual(unit, '£0.00');
  await basket.getByRole('button', {name: /Increase quantity of/}).press('Enter');
  await page.waitForFunction(() => document.getElementById('menu-basket-count').textContent === '(2 items)');
  assert.equal(await basketTotal.textContent(), '£' + (Number(unit.slice(1)) * 2).toFixed(2));
  await basket.getByRole('button', {name: /Decrease quantity of/}).press('Enter');
  await page.waitForFunction(() => document.getElementById('menu-basket-count').textContent === '(1 item)');
  assert.equal(await basketTotal.textContent(), unit);
  await basket.getByRole('button', {name: /^Remove /}).press('Enter');
  await page.waitForFunction(() => document.getElementById('menu-basket-count').textContent === '(0 items)');
  assert.equal(await basketTotal.textContent(), '£0.00');
  await basket.locator('summary').press('Enter');

  await page.keyboard.press('Escape');
  await menu.waitFor({state: 'hidden'});
  assert.equal(await menu.getAttribute('aria-hidden'), 'true');
  assert.ok(await menuLink.evaluate(link => link === document.activeElement),
   'The second Escape should restore focus to Menu');

  const journeys = [
   {name: 'Online fixture', phone: '07700900123', trigger: pageCheckout, returnTo: pageCheckout, crispy: true},
   {name: 'Telephone fixture', phone: '07700900124', trigger: page.locator('#menu-checkout-btn'), returnTo: menuLink},
  ];
  for(const {name, phone, trigger, returnTo, crispy} of journeys){
  const foodTotal=crispy?18.5:9;
  const expectedTotal=foodTotal+2;
  if(crispy){
   await menuLink.press('Enter');
   await menu.waitFor({state:'visible'});
   await greenCard.locator('select').selectOption('crispy-chicken-battered');
   await greenCard.getByRole('button',{name:/Add Green Curry/}).click();
   const pepper=menu.locator('.menu-item-card[data-id="stir-pepper"]');
   await pepper.locator('select').selectOption('crispy-chicken');
   await pepper.getByRole('button',{name:/Add Stir Fried Black Pepper/}).click();
   await page.waitForFunction(()=>window.basket.length===2);
   await page.evaluate(()=>{window.basket[0].item_note='No onions <please>';renderOrder();});
   await page.keyboard.press('Escape');
   await menu.waitFor({state:'hidden'});
  }else await page.evaluate(()=>{
   window.basket.push({name:'Green Curry',itemId:'green-curry',mods:[{id:'chicken',name:'Chicken',delta:1}],unitPrice:9,qty:1,img:'',spice:1,item_note:'No onions <please>'});
   renderOrder();
  });
  if(returnTo === menuLink) await menuLink.press('Enter');
  await trigger.waitFor({state: 'visible', timeout: 10000});
  await trigger.press('Enter');
  await checkout.waitFor({state: 'visible', timeout: 10000});
  for (const title of ['Delivery', 'Your details', 'Choose a date and time', 'Order notes and updates', 'Price breakdown']) {
   assert.ok(await checkout.getByRole('heading', {name: title, exact: true}).isVisible(), title);
  }
  assert.ok(await checkout.locator('#order-type-delivery').isChecked());
  assert.ok(await checkout.locator('#order-type-collection').isDisabled());
  assert.ok(!await checkout.locator('#order-type-collection').isVisible());
  assert.ok(await checkoutClose.evaluate(button => button === document.activeElement),
   'Checkout should focus Close when it opens');
  await checkout.getByRole('button', {name: 'Cancel', exact: true}).press('Enter');
  await checkout.waitFor({state: 'hidden', timeout: 10000});
  assert.ok(await returnTo.evaluate(button => button === document.activeElement),
   'Cancelling checkout should restore focus to the entry point');
  await pageCheckout.press('Enter');
  await checkout.waitFor({state: 'visible', timeout: 10000});
  const delivery = checkout.locator('#order-type-delivery');
  const collection = checkout.locator('#order-type-collection');
  const address = checkout.locator('#cust-address');
  const note = checkout.locator('#delivery-note');
  assert.ok(await delivery.isChecked());
  await page.waitForFunction(() => document.getElementById('delivery-note').textContent.includes('Enter your full delivery address'));
  assert.equal(await note.getAttribute('class'), 'muted small');
  assert.ok(await checkout.locator('#checkout-submit').isDisabled());
  await address.fill('30 Topcliffe Mews, Morley, LS27 8UL');
  await page.waitForFunction(() => document.getElementById('delivery-note').textContent.includes('Delivery £'));
  assert.ok(await checkout.locator('#checkout-submit').isEnabled());
  assert.ok(await collection.isDisabled());
  assert.equal(await checkout.locator('#checkout-total').textContent(), '£'+expectedTotal.toFixed(2));
  await page.locator('#cust-name').fill(name);
  await page.locator('#cust-email').fill(process.env.MW_BROWSER_EMAIL||'browser@example.invalid');
  await page.locator('#cust-phone').fill(phone);
  await page.locator('#cust-preferred-date').fill('2026-11-04');
  await page.locator('#cust-preferred-date').dispatchEvent('change');
  await page.waitForFunction(()=>document.getElementById('cust-preferred-time-select').options.length>1);
  const choices=await page.locator('#cust-preferred-time-select').evaluate(el=>[...el.options].filter(o=>!o.disabled&&o.value).map(o=>({value:o.value,text:o.textContent})));
  assert.ok(choices.length,'No available time options');
  await page.locator('#cust-preferred-time-select').selectOption(choices.find(o=>o.text.includes('17:30'))?.value||choices[0].value);
  await page.locator('#checkout-submit').click();
  await page.waitForFunction(()=>window.basket.length===0||document.getElementById('checkout-msg').textContent.includes('failed'),null,{timeout:30000});
  const result=await page.evaluate(()=>({basketCount:window.basket.length,message:document.getElementById('checkout-msg').textContent,writes:window.__sbWrites,totals:window.__lastOrderTotals}));
  assert.equal(result.basketCount,0,JSON.stringify({result,errors}));
  const guardedWrite=result.writes.filter(write=>write.rpc==='submit_available_legacy_order').at(-1);
  assert.ok(guardedWrite,'Expected guarded checkout RPC');
  assert.equal(guardedWrite.payload.items_data[0].item_note,'No onions <please>');
  assert.ok(!result.writes.some(write=>write.table==='order_items'&&write.action==='insert'),'Guarded checkout must not insert lines separately');
  assert.equal(result.totals.total,expectedTotal);
  assert.equal(confirmationRequests.at(-1).order_type,'delivery');
  if(crispy){
   const items=guardedWrite.payload.items_data;
   assert.deepEqual(items.map(i=>[i.item_id,i.modifiers[0].id,i.unit_price,i.kitchen_load]),[
    ['green-curry','crispy-chicken-battered',9.5,1],
    ['stir-pepper','crispy-chicken',9,1]
   ]);
   console.log('LEGACY guarded checkout submitted both Crispy Chicken preparations at £18.50 with unchanged kitchen load.');
  }
  }
  assert.deepEqual(errors,[]);
  assert.equal(confirmationRequests.length,2);
  const [first,second]=confirmationRequests;
  assert.notEqual(first.checkout_id,second.checkout_id);
  for(const request of confirmationRequests){
   assert.ok(loyaltyRequests.some(lookup=>lookup.checkout_id===request.checkout_id&&lookup.phone===request.phone));
  }
  const {contacts}=await fetch(fixtureOrigin+'/fixture-contact').then(response=>response.json());
  assert.deepEqual(contacts.map(x=>[x.full_name,x.phone]),[['Online fixture','07700900123'],['Telephone fixture','07700900124']]);
  assert.ok(contacts[0].customer_id);
  assert.equal(contacts[1].customer_id,null);
  assert.equal(contacts[1].contact_conflict,true);
  assert.equal(contacts[1].match_method,'phone');
  assert.deepEqual(contacts.map(x=>x.checkout_id),confirmationRequests.map(x=>x.checkout_id));
  const adminErrors=[];
  const admin=await browser.newPage({viewport:{width:1365,height:900},timezoneId:'Europe/London'});
  admin.on('pageerror',error=>adminErrors.push(error.message));
  await admin.clock.setFixedTime(new Date('2026-11-04T12:00:00Z'));
  await admin.addInitScript(orders=>{
   window.supabase={createClient:()=>({channel:()=>({on(){return this;},subscribe(){return this;}}),from(table){
    const proxy=new Proxy({}, {get(_target,key){
     if(key==='then')return resolve=>resolve({data:table==='orders'?orders:[],error:null});
     return ()=>proxy;
    }});
    return proxy;
   }})};
  }, contacts.map((contact,i)=>({id:contact.order_id,customer_id:contact.customer_id,has_order_contact:true,
   order_ref:'RTK-FIXTURE-'+(i+1),status:'pending',capacity_scheduler:'LEGACY',total:9,subtotal:9,
   created_at:'2026-11-04T11:00:00Z',preferred_time:'2026-11-04T18:00:00Z',order_type:'collection',
   customers:{full_name:'Shared overwritten profile',phone:'07700900999'},order_items:[{item_id:'green-curry',name:'Green Curry',qty:1,unit_price:9,item_note:'No onions <please>',modifiers:[]}]})));
  await admin.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.fulfill({
   contentType:'text/javascript',body:''
  }));
  await admin.goto('http://127.0.0.1:'+server.address().port+'/admin');
  const table=admin.locator('#tbody');
  for(const [i,contact] of contacts.entries()){
   const row=table.getByRole('row').filter({hasText:'RTK-FIXTURE-'+(i+1)});
   await row.getByText(contact.full_name,{exact:true}).waitFor({timeout:10000});
   assert.equal(await row.getAttribute('data-phone'),contact.phone);
  }
  assert.equal(await table.getByText('Shared overwritten profile',{exact:true}).count(),0);
  await table.getByText('Customer match needs review. Loyalty on hold.',{exact:true}).waitFor();
  const receipt = await admin.evaluate(()=>{
   const order={id:'fixture',order_ref:'RTK-FIXTURE-NOTE',order_items:[{item_id:'green-curry',name:'Green Curry',qty:1,unit_price:9,item_note:'No onions <please>',modifiers:[]}],customers:{},subtotal:9,total:9};
   const detail=buildDetailsHTML(order);
   const original=window.open;let printed='';
   window.open=()=>({document:{open(){},write(html){printed+=html},close(){}},focus(){},print(){},close(){},addEventListener(){}});
   try{printTicket(order)}finally{window.open=original}
   return {detail,printed};
  });
  assert.match(receipt.detail,/Special instructions: No onions &lt;please&gt;/);
  assert.match(receipt.printed,/- Note: No onions &lt;please&gt;/);
  assert.deepEqual(adminErrors,[]);
  console.log('Conflicting match stayed unlinked, retained order contact, and showed the Admin review flag.');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e.stack);server.close();process.exitCode=1;});
