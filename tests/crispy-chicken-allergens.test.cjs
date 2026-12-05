const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../admin.html'),'utf8');
const start=html.indexOf('const ADMIN_ALLERGEN_LOOKUP ='),end=html.indexOf('function escapeHtmlSafe',start);
const resolve=vm.runInNewContext(html.slice(start,end)+'\ngetAllergensForOrderItem',{console:{log(){}}});
test('Crispy Chicken in curries declares wheat; Dave Style protein adds no new allergens',()=>{
 const normal=resolve({item_id:'green-curry',modifiers:[{id:'chicken',name:'Chicken'}]}).dishAllergens;
 const crispy=resolve({item_id:'green-curry',modifiers:[{id:'crispy-chicken-battered',name:'Crispy Chicken'}]}).dishAllergens;
 assert.equal(normal.includes('gluten'),false);assert.ok(crispy.includes('gluten'));
 const base=resolve({item_id:'stir-basil',modifiers:[{id:'chicken',name:'Chicken'}]}).dishAllergens;
 const stir=resolve({item_id:'stir-basil',modifiers:[{id:'crispy-chicken',name:'Crispy Chicken'}]}).dishAllergens;
 assert.deepEqual(Array.from(stir),Array.from(base));
 assert.ok(resolve({item_id:'green-curry',modifier:'Crispy Chicken'}).dishAllergens.includes('gluten'));
});