const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {create}=require('../customer-menu-overlay'),e=require('../MENU-OVERLAY-EXTRACTION-2026-11-25.json');
function element(){const el={style:{},attrs:{},classes:[],listeners:{},focus(){},addEventListener(k,fn){(this.listeners[k]??=[]).push(fn);},setAttribute(k,v){this.attrs[k]=v;}};el.classList={add(k){if(!el.classes.includes(k))el.classes.push(k);},remove(k){el.classes=el.classes.filter(x=>x!==k);},contains:k=>el.classes.includes(k)};return el;}
function fixture(missing=[]){const f={basket:[],calls:[],document:element(),window:element()};f.document.body=element();f.window.scrollY=0;for(const k of e.dependencies.filter(k=>k!=='basket'))f[k]=missing.includes(k)?null:element();f.alert=x=>f.calls.push(['alert',x]);f.openCheckout=n=>f.calls.push(['checkout',n,f.menuOverlay?.classes.slice(),f.document.body.style.overflow]);return f;}
function old(f){return vm.runInNewContext(e.regions.map(r=>r.name.startsWith('bind')?'function '+r.name+'(){'+r.before+'}':r.before).join('\n')+'\n({openMenuOverlay,closeMenuOverlay,bindEarly,bindLate})',f);}
const plain=x=>JSON.parse(JSON.stringify(x));
function state(f){return plain({body:f.document.body,overlay:f.menuOverlay && {...f.menuOverlay,attrs:Object.fromEntries(
 Object.entries(f.menuOverlay.attrs).filter(([name])=>name!=='aria-hidden')
 )},fab:f.menuFab && {...f.menuFab,classes:[]},calls:f.calls,counts:Object.fromEntries(['menuLink','menuClose','menuOverlay','menuCheckoutBtn','menuFab','document','window'].map(k=>[k,f[k]?Object.fromEntries(Object.entries(f[k].listeners).filter(([key])=>k!=='window'||key==='scroll').map(([key,a])=>[key,a.length])):null]))});}
function fire(el,type,event={}){for(const fn of el?.listeners[type]||[])fn(event);}
function pair(missing=[]){const a=fixture(missing),b=fixture(missing),x=create(a),y=old(b);x.bindEarly();y.bindEarly();x.bindLate();y.bindLate();assert.deepEqual(state(a),state(b));return {a,b,x,y};}
test('overlay extraction reconstructs released bootstrap and factory defers DOM work',()=>{require('./menu-overlay-source.cjs').reconstructMenuOverlay();const window={};vm.runInNewContext(fs.readFileSync(require.resolve('../customer-menu-overlay'),'utf8'),{window});create({document:new Proxy({},{get(){throw Error('startup access');}})});assert.equal(typeof window.RTKMenuOverlay.create,'function');});
test('actual controls preserve opening, closing, Escape, backdrop and duplicate listener counts',()=>{
 const {a,b,x,y}=pair();assert.equal(a.menuLink.listeners.click.length,2);assert.equal(a.document.listeners.keydown.length,2);
 for(const control of ['menuLink','menuFab']){fire(a[control],'click',{preventDefault(){}});fire(b[control],'click',{preventDefault(){}});assert.deepEqual(state(a),state(b));assert.ok(a.menuOverlay.classList.contains('show'));assert.equal(a.document.body.style.overflow,'hidden');fire(a.document,'keydown',{key:'Escape'});fire(b.document,'keydown',{key:'Escape'});assert.deepEqual(state(a),state(b));assert.equal(a.document.body.style.overflow,'');}
 x.openMenuOverlay();y.openMenuOverlay();fire(a.menuOverlay,'click',{target:a.menuLink});fire(b.menuOverlay,'click',{target:b.menuLink});assert.ok(a.menuOverlay.classList.contains('show'));fire(a.menuOverlay,'click',{target:a.menuOverlay});fire(b.menuOverlay,'click',{target:b.menuOverlay});assert.deepEqual(state(a),state(b));x.openMenuOverlay();y.openMenuOverlay();fire(a.menuClose,'click');fire(b.menuClose,'click');assert.deepEqual(state(a),state(b));
});
test('checkout reads the current basket, refuses empty and closes menu before subtotal handoff',()=>{
 const {a,b,x,y}=pair();x.openMenuOverlay();y.openMenuOverlay();fire(a.menuCheckoutBtn,'click');fire(b.menuCheckoutBtn,'click');assert.deepEqual(state(a),state(b));assert.ok(a.menuOverlay.classList.contains('show'));assert.equal(a.calls[0][0],'alert');
 a.basket=[{unitPrice:9,qty:3},{unitPrice:2,qty:2}];b.basket=[{unitPrice:9,qty:3},{unitPrice:2,qty:2}];fire(a.menuCheckoutBtn,'click');fire(b.menuCheckoutBtn,'click');assert.deepEqual(state(a),state(b));assert.deepEqual(a.calls[1],['checkout',31,[],'']);
});
test('optional controls preserve released overlay behaviour',()=>{
 for(const missing of [[],['menuFab'],['menuLink','menuClose','menuCheckoutBtn'],['menuOverlay']]){const {a,b,x,y}=pair(missing);for(const n of [0,300,301,200]){a.window.scrollY=b.window.scrollY=n;fire(a.window,'scroll');fire(b.window,'scroll');assert.deepEqual(state(a),state(b));}x.openMenuOverlay();y.openMenuOverlay();x.closeMenuOverlay();y.closeMenuOverlay();assert.deepEqual(state(a),state(b));}
});

test('menu visibility is exposed to assistive technology through every close path', () => {
 const f = fixture();
 const {openMenuOverlay, bindEarly, bindLate} = create(f);
 bindEarly();
 bindLate();
 const menuMarkup = fs.readFileSync(require.resolve('../index.html'), 'utf8');
 assert.match(menuMarkup, /<div id="menu-overlay"[^>]*aria-hidden="true"/);
 const expectHidden = hidden => {
  assert.equal(f.menuOverlay.attrs['aria-hidden'], String(hidden));
  assert.equal(f.menuOverlay.classList.contains('show'), !hidden);
 };

 fire(f.menuLink, 'click', {preventDefault() {}});
 expectHidden(false);
 fire(f.document, 'keydown', {key: 'Escape'});
 expectHidden(true);

 fire(f.menuFab, 'click', {preventDefault() {}});
 expectHidden(false);
 fire(f.menuClose, 'click');
 expectHidden(true);

 openMenuOverlay();
 fire(f.menuOverlay, 'click', {target: f.menuOverlay});
 expectHidden(true);

 openMenuOverlay();
 fire(f.menuCheckoutBtn, 'click');
 expectHidden(false);
 f.basket.push({unitPrice: 5.5, qty: 1});
 f.openCheckout = subtotal => {
  expectHidden(true);
  f.calls.push(['checkout', subtotal]);
 };
 fire(f.menuCheckoutBtn, 'click');
 assert.deepEqual(f.calls.at(-1), ['checkout', 5.5]);
});

test('menu takes focus and returns it to whichever control opened it', () => {
 const f = fixture();
 const menu = create(f);
 menu.bindEarly();
 menu.bindLate();

 for (const control of [f.menuLink, f.menuFab, f.menuClose]) {
  control.focus = () => { f.document.activeElement = control; };
 }

 for (const opener of [f.menuLink, f.menuFab]) {
  fire(opener, 'click', {currentTarget: opener, preventDefault() {}});
  assert.equal(f.document.activeElement, f.menuClose);
  fire(f.document, 'keydown', {key: 'Escape'});
  assert.equal(f.document.activeElement, opener);
 }

 f.menuLink.focus();
 menu.openMenuOverlay();
 fire(f.menuClose, 'click');
 assert.equal(f.document.activeElement, f.menuLink);
});

test('floating menu starts hidden and follows the actual nav position and restored scroll',()=>{const f=fixture();let bottom=160;f.menuLink.closest=()=>({getBoundingClientRect:()=>({bottom})});create(f).bindEarly();assert.ok(f.menuFab.classList.contains('hidden'));f.window.scrollY=400;bottom=-10;fire(f.window,'scroll');assert.equal(f.menuFab.classList.contains('hidden'),false);bottom=30;fire(f.window,'resize');assert.ok(f.menuFab.classList.contains('hidden'));bottom=-20;fire(f.window,'pageshow');assert.equal(f.menuFab.classList.contains('hidden'),false);f.window.scrollY=0;bottom=160;fire(f.window,'scroll');assert.ok(f.menuFab.classList.contains('hidden'));});
