const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {MENU_CATEGORIES}=require('../customer-menu-catalogue').create();
const html=fs.readFileSync(require.resolve('../admin.html'),'utf8');
const start=html.indexOf('const ADMIN_ALLERGEN_LOOKUP ='),end=html.indexOf('/**',start);
const receipt=vm.runInNewContext(html.slice(start,end)+'\nADMIN_ALLERGEN_LOOKUP');
const normalise=values=>[...values].map(v=>v==='shellfish'?'crustaceans':v).sort().join(',');
test('confirmed dishes agree across menu and allergen receipts',()=>{
 for(const id of ["veg-spring-rolls","chicken-spring-rolls","fish-cakes","fried-prawns","thai-sausage","massaman-curry","pad-see-ew","salt-chicken","salt-chickenchips","salt-chips"]){
  const item=MENU_CATEGORIES.flatMap(c=>c.items).find(x=>x.id===id);
  assert.ok(item&&receipt[id],id);assert.equal(normalise(item.allergens),normalise(receipt[id]),id);
 }
});
test('sweet chilli sauce retains its separate soya and mustard declaration',()=>{
 assert.match(html,/'sweet chilli sauce': \['soya','mustard'\]/);
 assert.ok(!receipt['fried-prawns'].includes('mustard'));assert.ok(!receipt['fish-cakes'].includes('mustard'));
});
test('Fish Cake wheat is precautionary and egg is no longer declared',()=>{assert.deepEqual(Array.from(receipt['fish-cakes']),['fish','soya','crustaceans']);assert.match(html,/Packaging warning:<\/strong> May contain wheat \(gluten\)/);const ui=fs.readFileSync(require.resolve('../customer-menu-enhancements.js'),'utf8');assert.match(ui,/May contain wheat \(gluten\) — packaging warning/);});
