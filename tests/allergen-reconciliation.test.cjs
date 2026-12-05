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