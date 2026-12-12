const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function reconstructCustomerInteractions(root=path.join(__dirname,'..')){
 const e=JSON.parse(fs.readFileSync(path.join(root,'CUSTOMER-INTERACTIONS-EXTRACTION-2026-11-25.json'),'utf8'));
 const module=fs.readFileSync(path.join(root,'customer-interactions.js'),'utf8');
 const extractionModule=module.replace(/ \{\r\n\t\t  e\.preventDefault\?\.\(\);\r\n\t\t  \(0, context\.closeModal\)\(\);\r\n\t\t\}/, ' (0, context.closeModal)();');
 assert.equal(hash(extractionModule),e.moduleSha256);
 let source=fs.readFileSync(path.join(root,'customer-menu-basket.js'),'utf8').replace(' window.RTKMenuEnhancements.install({document,items:window.ITEMS_BY_ID,modifiers:MODIFIERS,basket,renderOrder,refreshAppliedDiscountCode,formatCurrency});\n','');
 // Reverse the two intentional availability additions before validating historical extraction evidence.
 for (const [current, historical] of [
   ["function openCustomiseById(...args){\n  if (window.RTKMenuAvailability && !window.RTKMenuAvailability.canCustomise(args[0])) {\n    window.RTKMenuAvailability.refresh().catch(() => {});\n    alert('This dish is currently unavailable or availability is still being checked. Please try again.');\n    return;\n  }\n  return customisationDialog.openCustomiseById(...args);\n}", "function openCustomiseById(...args){return customisationDialog.openCustomiseById(...args);}"],
   ["\tbuildMenu();\n if (window.RTKMenuAvailability) {\n   const refreshMenuAvailability = () => window.RTKMenuAvailability.refresh().catch(() => {});\n   refreshMenuAvailability();\n   if (menuOverlay) new MutationObserver(() => {\n     if (menuOverlay.classList.contains('show')) refreshMenuAvailability();\n   }).observe(menuOverlay, {attributes:true, attributeFilter:['aria-hidden']});\n   document.addEventListener('visibilitychange', () => {\n     if (!document.hidden) refreshMenuAvailability();\n   });\n   setInterval(() => {\n     if (!document.hidden && menuOverlay?.classList.contains('show')) refreshMenuAvailability();\n   }, 30000);\n }\n", "\tbuildMenu();\r\n"]
 ]) {
   assert.equal(source.split(current).length, 2);
   source=source.replace(current,historical);
 }
 // Reverse only the reviewed delivery-only default changes for historical reconstruction.
 for(const [current,historical] of [["  return selected ? selected.value : \"delivery\";\r","  return selected ? selected.value : \"collection\";\r"],["  return selected ? selected.value : \"delivery\";\r","  return selected ? selected.value : \"collection\";\r"]]) { assert.equal(source.split(current).length,2); source=source.replace(current,historical); }
 for(const r of e.regions){let reversed=r.after;for(const fn of e.functions)reversed=reversed.replaceAll('(0, context.'+fn+')',fn);for(const dep of e.dependencies)reversed=reversed.replaceAll('context.'+dep,dep);assert.equal(reversed,r.before);assert.ok(extractionModule.includes(r.after));assert.equal(source.split(r.wrapper).length,2);source=source.replace(r.wrapper,r.before);}
 assert.equal(source.split(e.initialization).length,2);source=source.replace(e.initialization,'');assert.equal(hash(source),e.originalSha256);return source;
}
module.exports={reconstructCustomerInteractions};
