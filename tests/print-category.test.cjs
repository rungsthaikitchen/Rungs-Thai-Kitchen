const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {MENU_CATEGORIES}=require('../customer-menu-catalogue').create();
test('every active menu dish prints under its matching kitchen ticket category',()=>{
 const html=fs.readFileSync(require.resolve('../admin.html'),'utf8');
 const start=html.indexOf('const PRINT_CATEGORY_LOOKUP ='),end=html.indexOf('const CONDIMENT_LOOKUP',start);
 const category=vm.runInNewContext(html.slice(start,end)+'\ngetPrintCategory');
 for(const group of MENU_CATEGORIES)for(const dish of group.items)assert.equal(category({item_id:dish.id}),group.title.toUpperCase(),dish.id);
 assert.equal(category({item_id:'not-on-menu'}),'OTHER');
});