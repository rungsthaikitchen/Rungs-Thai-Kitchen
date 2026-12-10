const test = require('node:test');
const assert = require('node:assert/strict');
const {create} = require('../customer-menu-availability.js');

test('unavailable dish remains visible, disables ordering and restores when available', async () => {
  let ids = ['rice'];
  const button = {disabled:false, textContent:'customise', dataset:{}, getAttribute(){return 'customise'}, setAttribute(){}};
  const classes = new Set();
  const card = {dataset:{id:'rice'}, classList:{toggle(name,on){
    if(on) classes.add(name); else classes.delete(name);
  }}, querySelector(){return button;}, dispatchEvent(){}};
  const service = create({fetch:async()=>({ok:true,json:async()=>({unavailable:ids})}),
    document:{querySelectorAll(){return [card];}}});
  assert.equal(service.canCustomise('rice'),false);
  await service.refresh();
  assert.equal(button.disabled,true);
  assert.equal(button.textContent,'Currently unavailable');
  assert.ok(classes.has('menu-item-unavailable'));
  assert.deepEqual(service.blockedItems([{itemId:'rice'},{itemId:'noodles'}]),[{itemId:'rice'}]);
  ids = [];
  await service.refresh();
  assert.equal(button.disabled,false);
  assert.equal(button.textContent,'customise');
  assert.equal(service.canCustomise('rice'),true);
  assert.equal(classes.has('menu-item-unavailable'),false);
});

test('failed refresh refuses customisation until a subsequent authoritative response', async () => {
  let ok = true;
  const service = create({fetch:async()=>({ok,json:async()=>({unavailable:[]})}),
    document:{querySelectorAll(){return [];}}});
  await service.refresh();
  assert.equal(service.canCustomise('rice'),true);
  ok=false;
  await assert.rejects(service.refresh());
  assert.equal(service.canCustomise('rice'),false);
  ok=true;
  await service.refresh();
  assert.equal(service.canCustomise('rice'),true);
});
