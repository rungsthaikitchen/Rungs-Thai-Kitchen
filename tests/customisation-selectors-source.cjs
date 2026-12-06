const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function reconstructCustomisationSelectors(root=path.join(__dirname,'..')){
 const e=JSON.parse(fs.readFileSync(path.join(root,'CUSTOMISATION-SELECTORS-EXTRACTION-2026-11-24.json'),'utf8'));
 const module=require('node:child_process').execFileSync('git',['show','0f86a69c0ef9c3af388a51530571a1ff46c8cb73:customer-customisation-selectors.js'],{cwd:root,encoding:'utf8'});assert.equal(hash(module),e.moduleSha256);
 let source=require('./customisation-dialog-source.cjs').reconstructCustomisationDialog(root);
 for(const r of e.regions){let reversed=r.after;for(const dep of e.dependencies)reversed=reversed.replaceAll('context.'+dep,dep);
  for(const fn of ['formatCurrency','updateUnitPricePreview'])reversed=reversed.replaceAll('(0, context.'+fn+')',fn);
  assert.equal(reversed,r.before);assert.ok(module.includes(r.after));assert.equal(source.split(r.wrapper).length,2);source=source.replace(r.wrapper,r.before);
 }
 assert.equal(source.split(e.initialization).length,2);source=source.replace(e.initialization,'');assert.equal(hash(source),e.originalSha256);return source;
}
module.exports={reconstructCustomisationSelectors};
