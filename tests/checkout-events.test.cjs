const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {create}=require('../customer-checkout-events');
function target(){return {handlers:{},addEventListener(type,fn){(this.handlers[type]??=[]).push(fn);}};}
function fixture(){const calls=[],document=target(),address=target(),date={value:'2026-11-27'},window={basket:[],RTKBookingClient:{cancelAvailability:()=>calls.push('cancel')}},f={calls,document,window,address,date,type:'delivery',key:'initial',checkoutAvailability:{generation:0,hints:new Map(),unverifiedTimes:new Set(['old']),driverBusyTimes:new Set(['old'])},checkoutClose:target(),checkoutCancel:target(),checkoutModal:target(),openCheckoutBtn:target(),orderMsg:{textContent:'old',style:{color:'red'}},closeCheckout:()=>calls.push('close'),openCheckout:x=>calls.push(['open',x]),updateAddressRequirement:()=>calls.push('address'),updateCheckoutSubmitButton:()=>calls.push('button'),updateCheckoutOrderSummary:()=>calls.push('summary'),availabilityContextKey:()=>f.key,clearPreferredTimeSelect:x=>calls.push(['clear',x]),refreshCheckoutPricingAndRender:async()=>calls.push('pricing'),populatePreferredTimeSelect:async x=>calls.push(['populate',x]),geocodeCustomerAddress:async x=>calls.push(['geocode',x])};document.getElementById=id=>id==='cust-address'?address:id==='cust-preferred-date'?date:null;document.querySelector=()=>({value:f.type});return f;}
const change={target:{matches:()=>true}};
test('event extraction reconstructs released bootstrap and factory does not register early',()=>{require('./checkout-events-source.cjs').reconstructCheckoutEvents();const window={},blocked=new Proxy({},{get(){throw Error('early access');}});vm.runInNewContext(fs.readFileSync(require.resolve('../customer-checkout-events'),'utf8'),{window});create(blocked);assert.equal(typeof window.RTKCheckoutEvents.create,'function');});
test('order-type listener clears stale slots before pricing and rejects superseded results',async()=>{
 const f=fixture(),releases=[];f.type='collection';f.refreshCheckoutPricingAndRender=()=>new Promise(r=>releases.push(r));create(f).bind();const first=f.document.handlers.change[0](change);assert.equal(f.checkoutAvailability.generation,1);assert.equal(f.checkoutAvailability.hints,null);assert.equal(f.checkoutAvailability.unverifiedTimes.size,0);assert.equal(f.checkoutAvailability.driverBusyTimes.size,0);assert.deepEqual(f.calls.slice(0,4),['address','button','summary','cancel']);assert.ok(f.calls[4][1].startsWith('Checking'));
 const second=f.document.handlers.change[0](change);releases[0]();await first;assert.equal(f.calls.some(x=>Array.isArray(x)&&x[0]==='populate'),false);releases[1]();await second;assert.deepEqual(f.calls.at(-1),['populate','2026-11-27']);
 const third=f.document.handlers.change[0](change);f.key='changed';releases[2]();await third;assert.equal(f.calls.filter(x=>Array.isArray(x)&&x[0]==='populate').length,1);
});
test('delivery address is checked on blur without toggling order type and typing clears stale coordinates',async()=>{
 const f=fixture();
 f.window.customerLat=53;f.window.customerLng=-1;
 create(f).bind();
 f.document.handlers.DOMContentLoaded[0]();
 f.address.value='30 Topcliffe Mews';
 f.document.handlers.input[0]({target:{id:'cust-address'}});
 assert.equal(f.window.customerLat,undefined);
 assert.equal(f.window.RTKDeliveryAddressStatus,'pending');
 assert.equal(f.checkoutAvailability.hints,null);
 f.geocodeCustomerAddress=async address=>{
  f.calls.push(['geocode',address]);
  f.window.RTKDeliveryAddressStatus='verified';
 };
 await f.address.handlers.blur[0]();
 assert.ok(f.calls.some(call=>Array.isArray(call)&&call[0]==='geocode'));
 assert.deepEqual(f.calls.at(-1),['populate','2026-11-27']);
 f.address.value='';
 f.document.handlers.input[0]({target:{id:'cust-address'}});
 assert.equal(f.window.RTKDeliveryAddressStatus,'empty');
});
test('open and close listeners retain empty basket guard, subtotal and backdrop target check',()=>{const f=fixture();create(f).bind();f.openCheckoutBtn.handlers.click[0]();assert.equal(f.orderMsg.textContent,'Your basket is empty.');assert.equal(f.calls.length,0);f.window.basket=[{qty:2,unitPrice:9},{qty:1,unitPrice:2}];f.openCheckoutBtn.handlers.click[0]();assert.deepEqual(f.calls,[['open',20]]);assert.equal(f.orderMsg.textContent,'');f.checkoutModal.handlers.click[0]({target:{}});assert.equal(f.calls.length,1);f.checkoutModal.handlers.click[0]({target:f.checkoutModal});f.checkoutClose.handlers.click[0]();f.checkoutCancel.handlers.click[0]();assert.equal(f.calls.filter(x=>x==='close').length,3);assert.deepEqual(Object.fromEntries(Object.entries(f.document.handlers).map(([k,v])=>[k,v.length])),{change:1,DOMContentLoaded:1,input:1});});
