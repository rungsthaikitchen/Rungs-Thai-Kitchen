const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {createGeocoder}=require('../customer-delivery-quotes'),e=require('../CHECKOUT-GEOCODER-EXTRACTION-2026-11-26.json');
function fixture(result){const calls=[],f={calls,window:{customerLat:1,customerLng:2,refreshCheckoutPricingAndRender:async()=>calls.push(['pricing'])},console:{warn:(...x)=>calls.push(['warn',...x]),log:(...x)=>calls.push(['log',...x]),error:(...x)=>calls.push(['error',...x])},sb:{functions:{invoke:async(...args)=>{calls.push(['invoke',...args]);return result;}}}};return f;}
const plain=x=>JSON.parse(JSON.stringify(x));
test('geocoder extraction reconstructs released checkout and delivery module',()=>{const proof=require('./checkout-geocoder-source.cjs');proof.reconstructGeocoder();proof.reconstructDeliveryModule();const blocked=new Proxy({},{get(){throw Error('startup side effect');}});assert.equal(typeof createGeocoder({sb:blocked,window:blocked,console:blocked}).geocodeCustomerAddress,'function');});
test('valid geocoding refreshes pricing and failure clears prior coordinates',async()=>{
 for(const result of [{data:{ok:true,customer_lat:53.7,customer_lng:-1.6},error:null},{data:{ok:false},error:null},{data:null,error:{message:'failed'}}]){
  const f=fixture(result);
  await createGeocoder(f).geocodeCustomerAddress('test address');
  assert.deepEqual(f.calls[0],['invoke','geocode-address',{body:{customer_address:'test address'}}]);
  assert.equal(f.window.RTKDeliveryAddressStatus,result.data?.ok?'verified':'failed');
  assert.equal(f.window.customerLat,result.data?.ok?53.7:undefined);
  assert.deepEqual(f.calls.at(-1),['pricing']);
 }
});
test('an edited address invalidates a late response from the previous address',async()=>{
 const f=fixture(null);let resolve;
 f.sb.functions.invoke=()=>new Promise(r=>resolve=r);
 const pending=createGeocoder(f).geocodeCustomerAddress('first address');
 ++f.window.RTKDeliveryAddressRequest;
 f.window.RTKDeliveryAddressStatus='pending';
 resolve({data:{ok:true,customer_lat:53.7,customer_lng:-1.6}});
 await pending;
 assert.equal(f.window.customerLat,undefined);
 assert.equal(f.window.RTKDeliveryAddressStatus,'pending');
 assert.equal(f.calls.length,0);
});
test('coordinates are assigned before awaited pricing and current window callback is used',async()=>{const f=fixture({data:{ok:true,customer_lat:0,customer_lng:0}});let finish,started;const began=new Promise(r=>started=r);f.window.refreshCheckoutPricingAndRender=()=>{assert.equal(f.window.customerLat,0);assert.equal(f.window.customerLng,0);started();return new Promise(r=>finish=r);};const controller=createGeocoder(f);let complete=false;const pending=controller.geocodeCustomerAddress('address').then(()=>complete=true);await began;assert.equal(complete,false);finish();await pending;assert.equal(complete,true);f.window.refreshCheckoutPricingAndRender=async()=>f.calls.push(['replacement']);await controller.geocodeCustomerAddress('address');assert.deepEqual(f.calls.at(-1),['replacement']);});
test('invoke and pricing exceptions keep delivery unavailable',async()=>{
 for(const stage of ['invoke','pricing']){
  const f=fixture({data:{ok:true,customer_lat:53,customer_lng:-1}}),error=Error(stage);
  if(stage==='invoke') f.sb.functions.invoke=async()=>{throw error;};
  else f.window.refreshCheckoutPricingAndRender=async()=>{throw error;};
  assert.equal(await createGeocoder(f).geocodeCustomerAddress('address'),undefined);
  assert.equal(f.window.RTKDeliveryAddressStatus,'failed');
  assert.equal(f.window.customerLat,undefined);
  assert.ok(f.calls.some(call=>call[0]==='error'&&call[2]===error));
 }
});
