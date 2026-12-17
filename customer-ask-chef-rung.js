/* Optional guided dish finder. Uses the existing menu and customisation path. */
(function(root){
'use strict';
function install({document,window,engine,catalogue,availability}){
 if(!document.querySelector('.rtk-hero-copy')||!engine||!catalogue||!availability||typeof window.openCustomise!=='function')return false;
 const create=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el};
 const trigger=create('button','Not sure what to order? Ask Chef Rung','rtk-ask-entry');trigger.type='button';trigger.id='ask-chef-rung-open';
 const dialog=create('dialog',undefined,'rtk-ask-dialog');dialog.id='ask-chef-rung';dialog.setAttribute('aria-labelledby','ask-chef-title');
 dialog.innerHTML='<header class="rtk-ask-header"><div><span class="rtk-ask-eyebrow">YOUR PERSONAL GUIDE TO THAI FOOD</span><h2 id="ask-chef-title">Ask Chef Rung</h2><p>Tell us what you enjoy and discover dishes you might love.</p></div><button type="button" id="ask-chef-close" aria-label="Close Ask Chef Rung">Close</button></header><div class="rtk-ask-layout"><form id="ask-chef-preferences"></form><section aria-labelledby="ask-chef-results-title"><h3 id="ask-chef-results-title">Your recommendations</h3><div id="ask-chef-results" aria-live="polite"></div><p class="rtk-ask-note">For development review: flavour profiles are provisional. For complete allergen information, review the dish in our menu; contact the kitchen before ordering if you have allergies or intolerances.</p></section></div>';
 const form=dialog.querySelector('form'),results=dialog.querySelector('#ask-chef-results');
 const fields=[
 ['style','What are you in the mood for?',[['main','A main dish — surprise me'],['any','Anything on the menu'],['curry','Curry'],['stir-fry','Stir-fry'],['noodles','Noodles or fried rice'],['soup','Soup'],['salad','Salad'],['starters','Starter'],['sides','Side dish']]],
 ['spice','Default spice preference',[['any','No preference'],['0','No default chilli'],['1','Mild'],['2','Medium'],['3','Hot']]],
 ['protein','Preferred protein',[['any','No preference'],['chicken','Chicken'],['crispy-chicken','Crispy Chicken'],['batter-chicken','Battered Chicken'],['beef','Beef'],['pork','Pork'],['prawn','Prawns'],['tofu','Tofu'],['vegetable','Vegetables']]],
 ['taste','Which flavours appeal to you?',[['any','Surprise me'],['creamy','Rich and creamy'],['aromatic','Fragrant and aromatic'],['sweet','Sweet'],['tangy','Tangy'],['savoury','Savoury'],['crispy','Crispy'],['fresh','Fresh and vibrant']]],
 ['budget','Maximum price per dish',[['any','No limit'],['7','£7'],['9','£9'],['10','£10'],['12','£12']]]
 ];
 for(const [id,label,options] of fields){const l=create('label',label);l.htmlFor='ask-chef-'+id;const sel=create('select');sel.id=l.htmlFor;sel.name=id;for(const [v,t] of options){const opt=create('option',t);opt.value=v;sel.append(opt)}form.append(l,sel);if (id === 'spice') {
  const note = create('p', undefined, 'rtk-ask-empty');
  note.id = 'ask-chef-spice-help';
  note.append(
   create('strong', 'Most dishes can be made milder or hotter.'),
   ' This filter uses the dish’s usual spice level. Choose Customise to see the options for that dish.'
  );
  sel.setAttribute('aria-describedby', note.id);
  form.append(note);
 }}
 const allergyLabel=create('label',undefined,'rtk-ask-check');const allergy=create('input');allergy.type='checkbox';allergy.name='allergy';allergyLabel.append(allergy,document.createTextNode('I have a food allergy or intolerance'));form.append(allergyLabel);
 const find=create('button','Find my Thai favourites','rtk-ask-primary');find.type='submit';const reset=create('button','Reset preferences','rtk-ask-secondary');reset.type='reset';form.append(find,reset);
 let generation=0,opener=null;
 const clear=(message='Choose any preferences, then select Find my Thai favourites.')=>results.replaceChildren(create('p',message,'rtk-ask-empty'));
 const refer=()=>{const box=create('div',undefined,'rtk-ask-warning');box.append(create('strong','Please speak to Chef Rung before ordering.'),create('p','We cannot recommend dishes for an allergy or intolerance. Ingredients, sauces, extras and shared preparation may introduce allergens. Contact the kitchen directly to discuss your requirements.'));results.replaceChildren(box)};
 const read=()=>({...Object.fromEntries(new window.FormData(form)),allergy:allergy.checked});
 async function show(){
  const ticket=++generation,prefs=read();
  if(prefs.allergy){refer();return}
  clear('Checking current menu availability…');
  try{
   const blocked=await availability.refresh();
   if(ticket!==generation||!dialog.open)return;
   const result=engine.recommend(catalogue,prefs,blocked);
   if(result.status!=='matches'){clear('No exact match. Try broadening one of your preferences.');return}
   results.replaceChildren(create('p','Showing '+result.matches.length+' of '+result.count+' matching dishes.','rtk-ask-note'));
   for(const dish of result.matches){
    const card=create('article',undefined,'rtk-ask-dish'),image=create('img');image.src=dish.img;image.alt='';image.loading='lazy';
    const content=create('div');content.append(create('h4',dish.name),create('strong',(dish.from?'From ':'')+'£'+dish.price.toFixed(2),'rtk-ask-price'),create('p',dish.desc||''));
    const why=[prefs.style!=='any'&&prefs.style!=='main'?'your chosen dish style':null,prefs.taste!=='any'?'your '+prefs.taste+' flavour preference':null,dish.modifierName?'your '+dish.modifierName+' preference':null,prefs.spice!=='any'?'your stated default spice preference':null,prefs.budget!=='any'?'your per-dish budget':null].filter(Boolean);
    content.append(create('p',why.length?'Why this matches: '+why.join(', ')+'.':'Flavour profile: '+dish.flavours.join(' · ')+'.','rtk-ask-note'));
    if(dish.modifierName)content.append(create('p','Selected protein: '+dish.modifierName,'rtk-ask-note'));
    if(dish.heat!==null)content.append(create('p','Default spice: '+dish.heat+'/3','rtk-ask-note'));
    if(dish.spiceNote)content.append(create('p',dish.spiceNote,'rtk-ask-note'));
    if(['crispy-chicken-battered','batter-chicken'].includes(dish.modifierId))content.append(create('p','Selected protein contains wheat (gluten).','rtk-ask-note'));
    const custom=create('button','Customise '+dish.name,'rtk-ask-primary');custom.type='button';custom.addEventListener('click',()=>handoff(dish,custom));content.append(custom);card.append(image,content);results.append(card);
   }
  }catch(error){if(ticket===generation&&dialog.open)clear('We could not check menu availability. Please try again or browse the normal menu.')}
 }
 async function handoff(dish,button){
  const ticket=++generation;button.disabled=true;
  try{
   const blocked=await availability.refresh();
   if(ticket!==generation||!dialog.open)return;
   if(blocked.has(dish.id)||!availability.canCustomise(dish.id)){clear('This dish is currently unavailable. Please search again.');return}
   // Close the native guide, then open the existing menu and its guarded customisation.
   dialog.close();document.getElementById('hero-order-now').click();
   window.openCustomise(dish.id);
   // Select through the same chip control as a customer, not by mutating basket state.
   if(dish.modifierId){const chip=[...document.querySelectorAll('#mods button[data-id]')].find(el=>el.dataset.id===dish.modifierId&&!el.disabled);if(chip&&!chip.classList.contains('selected'))chip.click()}
  }catch(error){if(ticket===generation&&dialog.open)clear('We could not check menu availability. Please try again.')}
  finally{button.disabled=false}
 }
 form.addEventListener('submit',event=>{event.preventDefault();show()});
 form.addEventListener('change',()=>{++generation;if(allergy.checked)refer();else clear()});
 form.addEventListener('reset',()=>{++generation;clear()});
 dialog.querySelector('#ask-chef-close').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>{++generation;if(!document.getElementById('menu-overlay')?.classList.contains('show'))opener?.focus()});
 trigger.addEventListener('click',()=>{opener=trigger;dialog.showModal();dialog.querySelector('#ask-chef-close').focus()});
 document.querySelector('.rtk-hero-copy').append(trigger);document.body.append(dialog);clear();return true;
}
if(typeof module==='object'&&module.exports)module.exports={install};
if(root)root.document.addEventListener('DOMContentLoaded',()=>{try{install({document:root.document,window:root,engine:root.RTKAskChefRung,catalogue:root.RTKMenuCatalogue?.create(),availability:root.RTKMenuAvailability})}catch(error){root.console.warn('Optional dish finder unavailable',error)}});
})(typeof window==='undefined'?null:window);
