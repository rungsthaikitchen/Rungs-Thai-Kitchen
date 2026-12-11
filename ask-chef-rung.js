/* Phase 0: draft taste profiles for Chef Rung's review. No ordering or network calls. */
(function(root){
'use strict';
const profiles={
 'veg-spring-rolls':[['crispy','savoury'],['vegetable']],
 'chicken-satay':[['aromatic','savoury'],['chicken']],
 'prawn-crackers':[['crispy','savoury'],['prawn']],
 'moo-ping':[['sweet','savoury'],['pork']],
 'chicken-spring-rolls':[['crispy','savoury'],['chicken']],
 'fried-tofu':[['crispy','sweet'],['tofu']],
 'fish-cakes':[['tangy','savoury'],[]],
 'pork-dumplings':[['savoury'],['pork']],
 'fried-prawns':[['crispy','sweet'],['prawn']],
 'thai-sausage':[['tangy','aromatic'],['pork']],
 'salt-chicken':[['crispy','savoury'],['crispy-chicken']],
 'spare-ribs':[['sweet','savoury'],['pork']],
 'tom-yum':[['tangy','aromatic']],
 'tom-kha':[['creamy','aromatic']],
 'papaya-salad':[['fresh','sweet','savoury'],[]],
 'beef-salad':[['fresh','tangy'],['beef']],
 'laab':[['fresh','tangy','savoury']],
 'rung-curry':[['creamy','aromatic']],
 'green-curry':[['creamy','aromatic','fresh']],
 'red-curry':[['creamy','savoury']],
 'massaman-curry':[['creamy','aromatic','sweet']],
 'panang-curry':[['creamy','aromatic']],
 'stir-crispy':[['crispy','savoury','aromatic'],['crispy-chicken']],
 'stir-basil':[['savoury','aromatic']],
 'stir-ginger':[['aromatic','fresh']],
 'stir-cashew':[['crispy','savoury']],
 'stir-sweetsour':[['sweet','tangy','fresh']],
 'stir-yellow':[['savoury','creamy']],
 'stir-chilli':[['savoury','aromatic']],
 'stir-pepper':[['savoury','aromatic']],
 'salt-chickenchips':[['crispy','savoury'],['crispy-chicken']],
 'pad-thai':[['sweet','tangy','savoury']],
 'chef-pad-thai':[['sweet','tangy','savoury']],
 'pad-kee-mao':[['aromatic','savoury']],
 'pad-see-ew':[['sweet','savoury']],
 'fried-rice':[['savoury']],
 'jasmine-rice':[['aromatic'],[]],
 'egg-rice':[['savoury'],[]],
 'sticky-rice':[['savoury'],[]],
 'coconut-rice':[['creamy'],[]],
 'chips':[['crispy'],[]],
 'fried-egg':[['crispy','savoury'],[]],
 'salt-chips':[['crispy','savoury'],[]]
};
const primaryIds={'crispy-chicken':['crispy-chicken','crispy-chicken-battered'],'batter-chicken':['batter-chicken']};
function recommend(catalogue, preferences={}, unavailable=new Set()){
 if(preferences.allergy) return {status:'contact-kitchen',matches:[]};
 const {style='main',spice='any',protein='any',taste='any',budget='any'}=preferences;
 const modifiers=new Map(catalogue.MODIFIERS.map(m=>[m.id,m]));
 const limit=budget==='any'?Infinity:Number(budget);
 if(!(limit>=0)) return {status:'no-match',matches:[]};
 const matches=[];
 for(const cat of catalogue.MENU_CATEGORIES){
  if(style==='main'&&['starters','sides'].includes(cat.id))continue;
  if(!['main','any'].includes(style)&&cat.id!==style)continue;
  for(const item of cat.items){
   const profile=profiles[item.id];
   if(!profile||unavailable.has(item.id))continue;
   const [flavours,fixed=[]]=profile;
   if(taste!=='any'&&!flavours.includes(taste))continue;
   // Only explicit catalogue defaults are interpreted as spice levels.
   const heat=Number.isInteger(item.spiceDefault)?item.spiceDefault:null;
   if(spice!=='any'&&(heat===null||heat!==Number(spice)))continue;
   const options=(item.allowedModifiers||[]).map(id=>modifiers.get(id)).filter(Boolean);
   let candidates=options;
   if(protein!=='any'){
    const ids=primaryIds[protein]||[protein];
    candidates=options.filter(m=>ids.includes(m.id));
    if(!candidates.length&&!fixed.some(x=>ids.includes(x)))continue;
   }
   const requiresChoice=!!item.modifierRequired;
   if(requiresChoice&&!candidates.length)continue;
   const chosen=protein!=='any'?candidates[0]:null;
   const delta=chosen?chosen.delta:requiresChoice?Math.min(...candidates.map(m=>m.delta)):0;
   const price=Math.round((item.price+delta)*100)/100;
   if(price>limit)continue;
   matches.push({id:item.id,name:item.name,category:cat.title,desc:item.desc,img:item.img,flavours,heat,price,from:requiresChoice&&!chosen,modifierId:chosen?.id||null,modifierName:chosen?.name||null,spiceNote:item.spiceNote||'',score:(taste==='any'?0:2)+(item.badge==='popular'?1:0)});
  }
 }
 matches.sort((a,b)=>b.score-a.score||a.price-b.price||a.name.localeCompare(b.name));
 return {status:matches.length?'matches':'no-match',matches:matches.slice(0,3),count:matches.length};
}
const api={profiles,recommend};
if(typeof module==='object'&&module.exports)module.exports=api;
if(root)root.RTKAskChefRung=api;
})(typeof window==='undefined'?null:window);

