const {test}=require('node:test');
const assert=require('node:assert/strict');
const {initFindUsMap}=require('../customer-find-us-map.js');
function fixture(key) {
  const container={style:{},setAttribute(){},removeAttribute(){}};
  const fallback={hidden:false};
  const events={};
  const map={setView(){return this},remove(){this.removed=true},invalidateSize(){}};
  let url, circle;
  const L={map:()=>map, tileLayer:u=>{url=u;return {on(n,f){events[n]=f;return this},addTo(){}}},divIcon:()=>({}),marker:()=>({addTo(){return this},bindPopup(){return this},openPopup(){return this}}),circle:(point,opts)=>{circle=opts;return {addTo(){}}}};
  return {container,fallback,events,map,get url(){return url},get circle(){return circle},args:{document:{getElementById:id=>id==='delivery-map'?container:fallback},L,fetch:async()=>({ok:true,json:async()=>({key})}),setTimeout:()=>1,clearTimeout(){}}};
}
test('missing key leaves usable fallback without requesting tiles',async()=>{const f=fixture('');await initFindUsMap(f.args);assert.equal(f.url,undefined);assert.equal(f.fallback.hidden,false);});
test('light tiles use configured key, retain delivery radius, and handle failures',async()=>{const f=fixture('test-key');await initFindUsMap(f.args);assert.match(f.url,/light_all.*key=test-key/);assert.equal(f.circle.radius,3*1609.34);f.events.load();assert.equal(f.fallback.hidden,true);f.events.tileerror();assert.equal(f.fallback.hidden,false);assert.equal(f.map.removed,true);});
