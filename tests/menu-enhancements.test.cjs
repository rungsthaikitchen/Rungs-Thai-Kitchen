const {test}=require('node:test'),assert=require('node:assert/strict');
const {quickLine}=require('../customer-menu-enhancements');
const {create}=require('../customer-menu-catalogue');
const {MENU_CATEGORIES,MODIFIERS}=create();
const find=id=>MENU_CATEGORIES.flatMap(c=>c.items).find(i=>i.id===id);
test('simple dish quick-add retains price and quantity',()=>{const line=quickLine(find('jasmine-rice'),'',2,MODIFIERS);assert.equal(line.unitPrice,2);assert.equal(line.qty,2);assert.equal(line.spice,null);});
test('required protein has no implicit choice or unsupported modifier',()=>{const item=find('green-curry');assert.equal(quickLine(item,'',1,MODIFIERS),null);assert.equal(quickLine(item,'invalid',1,MODIFIERS),null);const line=quickLine(item,'chicken',1,MODIFIERS);assert.equal(line.unitPrice,9);assert.deepEqual(line.mods.map(m=>m.id),['chicken']);assert.equal(line.spice,2);});
test('quick add respects minimum spice and invalid quantity',()=>{const item=find('salt-chicken');assert.equal(quickLine({...item,spiceDefault:0},'',1,MODIFIERS).spice,1);assert.equal(quickLine(item,'',0,MODIFIERS),null);assert.equal(quickLine(item,'',1.5,MODIFIERS),null);});

test('Thai Fish Cakes retain fixed default spice on quick add',()=>{const item=find('fish-cakes');assert.equal(item.spiceFixed,true);assert.equal(quickLine(item,'',1,MODIFIERS).spice,1);});

test('Laab requires chicken or pork, with the existing modifier pricing',()=>{const item=find('laab');assert.equal(quickLine(item,'',1,MODIFIERS),null);for(const id of ['chicken','pork']){const line=quickLine(item,id,1,MODIFIERS);assert.equal(line.unitPrice,item.price+MODIFIERS.find(m=>m.id===id).delta);assert.equal(line.mods[0].id,id);assert.equal(line.spice,2);}assert.equal(quickLine(item,'beef',1,MODIFIERS),null);});
