const assert=require('node:assert/strict'),test=require('node:test');
const c=require('../customer-menu-catalogue').create(),{profiles,recommend}=require('../ask-chef-rung');
const items=c.MENU_CATEGORIES.flatMap(x=>x.items);
test('every current menu item has a draft profile',()=>assert.deepEqual(Object.keys(profiles).sort(),items.map(x=>x.id).sort()));
test('allergy route always stops recommendations',()=>assert.deepEqual(recommend(c,{allergy:true,protein:'chicken'}),{status:'contact-kitchen',matches:[]}));
test('Crispy Chicken curry uses exact modifier and price',()=>{const {matches}=recommend(c,{style:'curry',protein:'crispy-chicken',spice:'0'});assert.equal(matches[0].modifierId,'crispy-chicken-battered');assert.equal(matches[0].price,9.5)});
test('exclusions cannot suggest crispy chicken on soups',()=>assert.equal(recommend(c,{style:'soup',protein:'crispy-chicken'}).status,'no-match'));
test('unavailable dish is excluded',()=>assert.ok(!recommend(c,{style:'curry'},new Set(['massaman-curry'])).matches.some(x=>x.id==='massaman-curry')));
test('budget includes protein supplement',()=>assert.equal(recommend(c,{style:'curry',protein:'crispy-chicken',budget:'9'}).status,'no-match'));
test('no default chilli cannot return fixed minimum chilli dishes',()=>{const r=recommend(c,{style:'stir-fry',spice:'0'});assert.ok(r.matches.every(x=>x.heat===0));assert.ok(!r.matches.some(x=>x.id==='stir-basil'))});
test('no preference quotes required-protein dishes from minimum permitted price',()=>{const r=recommend(c,{style:'curry',spice:'0'});assert.equal(r.matches[0].price,8);assert.equal(r.matches[0].from,true)});
test('no match never silently relaxes preferences',()=>assert.equal(recommend(c,{style:'sides',protein:'beef'}).status,'no-match'));

