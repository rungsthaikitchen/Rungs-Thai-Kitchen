(function(root){
'use strict';
const icons={
 'Peanuts':'peanut','Tree Nuts':'treenuts','Gluten (Cereals)':'gluten','Crustaceans (Shellfish)':'crustaceans','Molluscs':'molluscs','Milk / Dairy':'milk','Egg':'egg','Fish':'fish','Celery':'celery','Lupin':'lupin','Mustard':'mustard','Sesame Seeds':'sesame','Soya':'soybean','Sulphur Dioxide / Sulphites':'so2'
};
function decorateAllergens(container){
 if(!container)return;
 for(const span of container.querySelectorAll('.allergen-icon')){
  const label=span.getAttribute('aria-label')||span.closest('.allergen-badge')?.getAttribute('aria-label');
  const file=icons[label];if(!file)continue;
  const image=container.ownerDocument.createElement('img');
  image.src='/images/allergens/'+file+'.png';image.alt=label;image.title=label;image.className='rtk-dish-allergen';span.replaceChildren(image);
 }
}
// These sauce names and declared allergens mirror the existing ticket and allergen receipt mappings.
const condimentAllergens={
 'Peanut sauce':['Peanuts'],
 'Sweet chilli sauce':['Soya','Mustard'],
 'Dumpling sauce':['Gluten (Cereals)','Soya'],
 'Vinegar sauce':[],
 'Jaew sauce':[]
};
const starterCondiments={
 'chicken-satay':['Peanut sauce','Vinegar sauce'],
 'prawn-crackers':['Sweet chilli sauce'],
 'veg-spring-rolls':['Sweet chilli sauce'],
 'chicken-spring-rolls':['Sweet chilli sauce'],
 'pork-dumplings':['Dumpling sauce'],
 'fried-tofu':['Sweet chilli sauce'],
 'fish-cakes':['Sweet chilli sauce'],
 'moo-ping':['Jaew sauce'],
 'fried-prawns':['Sweet chilli sauce']
};
function addCondimentNotice(container,itemId){
 if(!container)return;
 container.querySelector('.rtk-condiment-notice')?.remove();
 container.querySelector('.rtk-precaution-notice')?.remove();
 if(itemId==='fish-cakes'){
  const notice=container.ownerDocument.createElement('p');notice.className='rtk-precaution-notice';
  const icon=container.ownerDocument.createElement('img');icon.src='/images/allergens/gluten.png';icon.alt='Gluten (may contain wheat)';icon.className='rtk-dish-allergen';
  notice.append(icon,container.ownerDocument.createTextNode(' May contain wheat (gluten).'));container.append(notice);
 }
 const sauces=starterCondiments[itemId];
 if(!sauces)return;
 const notice=container.ownerDocument.createElement('div');notice.className='rtk-condiment-notice';
 for(const sauce of sauces){
  const labels=condimentAllergens[sauce];
  const line=container.ownerDocument.createElement('div');
  for(const label of labels){const image=container.ownerDocument.createElement('img');image.src='/images/allergens/'+icons[label]+'.png';image.alt=label;image.className='rtk-dish-allergen';line.append(image);}
  line.append(container.ownerDocument.createTextNode(' '+sauce+' (served separately)'+(labels.length?' contains '+labels.map(x=>x.toLowerCase()).join(', '):'')+'.'));
  notice.append(line);
 }
 container.append(notice);
}
// Explicit protein choice; no automatic paid extras or spice changes.
function quickLine(item,modifierId,qty,modifiers){
 const allowed=Array.isArray(item.allowedModifiers)?item.allowedModifiers:[];
 if(item.modifiersMulti||Number(item.modifierMax)>1)return null;
 if(allowed.length&&!item.modifierRequired)return null;
 const modifier=modifierId&&allowed.includes(modifierId)?modifiers.find(m=>m.id===modifierId):null;
 if((item.modifierRequired&&!modifier)||(modifierId&&!modifier))return null;
 if(!Number.isInteger(qty)||qty<1||qty>99)return null;
 const spice=item.spiceEnabled?Math.max(Math.min(3,Number(item.spiceMin)||0),Math.min(3,Math.max(0,Number(item.spiceDefault)||0))):null;
 return {name:item.name,itemId:item.id,mods:modifier?[modifier]:[],unitPrice:Math.round((item.price+(modifier?.delta||0))*100)/100,qty,img:item.img||'',spice};
}
function install({document,items,modifiers,basket,renderOrder,refreshAppliedDiscountCode,formatCurrency}){
 const menu=document.getElementById('menu-list');if(!menu)return;
 for(const card of menu.querySelectorAll('.menu-item-card')){
  const item=items.get(card.dataset.id);if(!item)continue;
  const main=card.querySelector('.menu-card-main'),bottom=card.querySelector('.menu-card-bottom');
  decorateAllergens(main);
  addCondimentNotice(main,item.id);
  if(!bottom||card.querySelector('.rtk-quick-add'))continue;
  const price=bottom.querySelector('.price');
  const title=main.querySelector('.menu-card-title');
  if(price&&title){price.classList.add('rtk-card-price');main.prepend(price);}
  const customise=bottom.querySelector('button');
  if(customise){customise.classList.add('rtk-card-customise');customise.textContent=item.spiceFixed?'+ Special instructions':'+ Customise';customise.setAttribute('aria-label','customise');}
  const allowed=Array.isArray(item.allowedModifiers)?item.allowedModifiers:[];
  if(item.modifiersMulti||Number(item.modifierMax)>1||(allowed.length&&!item.modifierRequired)||(item.modifierRequired&&!allowed.length))continue;
  const controls=document.createElement('div');controls.className='rtk-quick-add';
  // The existing card-level customisation delegate must not see clicks on quick controls.
  controls.addEventListener('click',event=>event.stopPropagation());
  let select;
  const quantity=document.createElement('input');quantity.type='number';quantity.min='1';quantity.max='99';quantity.step='1';quantity.value='1';quantity.setAttribute('aria-label','Quantity of '+item.name);
  const button=document.createElement('button');button.type='button';button.className='btn rtk-quick-add-button';button.textContent='Add';button.setAttribute('aria-label','Add '+item.name);
  if(allowed.length){
    select=document.createElement('select');select.setAttribute('aria-label','Protein or vegetable for '+item.name);
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose protein / veg';select.append(placeholder);
    for(const id of allowed){const mod=modifiers.find(m=>m.id===id);if(!mod)continue;const option=document.createElement('option');option.value=id;option.textContent=mod.name+(mod.delta?' (+'+formatCurrency(mod.delta)+')':'')+(id==='prawn'?' · Crustaceans':id==='tofu'?' · Soya':id==='crispy-chicken-battered'?' · Wheat (gluten)':'');select.append(option);}
    controls.append(select);
  }
  const qtyGroup=document.createElement('div');qtyGroup.className='rtk-quick-quantity';
  for(const [delta,label] of [[-1,'Decrease'],[1,'Increase']]){
    const step=document.createElement('button');step.type='button';step.textContent=delta<0?'−':'+';step.setAttribute('aria-label',label+' quantity of '+item.name);step.className='btn btn-ghost';
    step.addEventListener('click',()=>{quantity.value=String(Math.min(99,Math.max(1,(Number(quantity.value)||1)+delta)));update();});
    if(delta<0)qtyGroup.append(step,quantity);else qtyGroup.append(step);
  }
  controls.append(qtyGroup,button);
  const status=document.createElement('span');status.className='rtk-quick-status';status.setAttribute('role','status');controls.append(status);
  const update=()=>{const line=quickLine(item,select?.value||'',Number(quantity.value),modifiers);const blocked=card.classList.contains('menu-item-unavailable');button.disabled=blocked||!line;if(price)price.textContent=formatCurrency(line?.unitPrice??item.price);};
  select?.addEventListener('change',update);quantity.addEventListener('input',update);
  card.addEventListener('rtk-menu-availability',update);
  button.addEventListener('click',()=>{if(root?.RTKMenuAvailability&&!root.RTKMenuAvailability.canCustomise(item.id)){status.textContent='Currently unavailable or availability is being checked.';return;}const line=quickLine(item,select?.value||'',Number(quantity.value),modifiers);if(!line)return;basket.push(line);renderOrder();refreshAppliedDiscountCode();status.textContent='Added '+line.qty+' × '+item.name;});
  bottom.before(controls);update();
 }
}
const api={decorateAllergens,addCondimentNotice,quickLine,install};if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.RTKMenuEnhancements=api;
})(typeof window==='undefined'?null:window);
