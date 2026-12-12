const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {create}=require('../customer-checkout-time-eligibility'),e=require('../CHECKOUT-TIME-ELIGIBILITY-EXTRACTION-2026-11-25.json');
const date=(day,h,m=0)=>new Date(2026,10,day,h,m),iso=x=>x?.toISOString()??null;
function setup(extra={}){const context={OPEN_DAYS:[3,4,5,6],OPEN_WINDOW:{start:'17:00',end:'21:00'},CLOSED_DATES:[],CLOSED_RANGES:[],FULLY_BOOKED:[],KITCHEN_OVERRUN_MINUTES:60,checkoutAvailability:{hints:null},canBasketFitInSlot:()=>true,refreshKitchenSlotMap:async()=>{},...extra};return {context,actual:create(context),old:vm.runInNewContext(e.regions.map(r=>r.before).join('\n')+'\n({'+e.regions.map(r=>r.name).join(',')+'})',context)};}
test('time eligibility extraction reconstructs released bootstrap and registers without effects',()=>{require('./checkout-time-eligibility-source.cjs').reconstructTimeEligibility();const window={},blocked=new Proxy({},{get(){throw Error('dependency read at startup');}});vm.runInNewContext(fs.readFileSync(require.resolve('../customer-checkout-time-eligibility'),'utf8'),{window});create(blocked);assert.equal(typeof window.RTKCheckoutTimeEligibility.create,'function');});
test('opening, closure and fully booked boundaries with no alternative overrun',()=>{
 const {actual,old}=setup({CLOSED_DATES:['2026-11-26'],CLOSED_RANGES:[{start:date(25,18),end:date(25,18,30)}],FULLY_BOOKED:[{start:date(25,19),end:date(25,19,30)}]});
 for(const day of [25,26,27,29])for(const [h,m] of [[16,55],[17,0],[18,0],[18,25],[18,30],[19,0],[19,25],[19,30],[21,0],[21,5],[22,0],[22,5]])for(const fn of ['withinOpenHours','isClosedDate','isFullyBooked','isAllowed','isAllowedForAlternativeFulfilment']){const d=date(day,h,m),before=d.getTime();assert.equal(actual[fn](d),old[fn==='isAllowedForAlternativeFulfilment'?'isAllowed':fn](d),`${fn} ${d}`);assert.equal(d.getTime(),before);}
 assert.equal(actual.isClosedDate(date(25,18)),true);assert.equal(actual.isClosedDate(date(25,18,30)),false);assert.equal(actual.isFullyBooked(date(25,19,30)),false);assert.equal(actual.isAllowed(date(25,21,5)),false);assert.equal(actual.isAllowedForAlternativeFulfilment(date(25,22)),false);assert.equal(actual.isAllowedForAlternativeFulfilment(date(25,22,5)),false);
});
test('replacement closures override scheduler hints for both paths',()=>{
 const {context,actual}=setup();const t=date(25,18);assert.equal(actual.isAllowed(t),true);context.FULLY_BOOKED=[{start:t,end:date(25,19)}];assert.equal(actual.isAllowed(t),false);context.checkoutAvailability={hints:new Map([[iso(t),true],[iso(date(25,22)),true],[iso(date(25,18,5)),1]])};assert.equal(actual.isAllowed(t),false);assert.equal(actual.isAllowed(date(25,18,5)),false);assert.equal(actual.isAllowed(date(25,22)),false);assert.equal(actual.isAllowedForAlternativeFulfilment(date(25,22)),false);context.checkoutAvailability.hints=new Map();assert.equal(actual.isAllowed(t),false);context.checkoutAvailability.hints=null;context.FULLY_BOOKED=[];context.CLOSED_RANGES=[{start:t,end:date(25,19)}];assert.equal(actual.isAllowed(t),false);
});
test('rounding and next ordinary time retain five minute search and 30 day cap',()=>{
 for(const options of [{},{CLOSED_DATES:['2026-11-25']},{canBasketFitInSlot:d=>d.getMinutes()===20},{OPEN_DAYS:[]}]){const {actual,old}=setup(options);for(const from of [date(25,16,59),date(25,18,1),date(28,21,1)]){const before=from.getTime();assert.equal(iso(actual.nextAllowed(from)),iso(old.nextAllowed(from)));assert.equal(from.getTime(),before);}}
 const {actual}=setup();assert.equal(iso(actual.nextAllowed(date(25,18,1))),iso(date(25,18,5)));
});
test('alternative search reloads each date before checking capacity and preserves failure cap',async()=>{
 for(const options of [{},{CLOSED_DATES:['2026-11-25']},{OPEN_DAYS:[]}]){const aDates=[],bDates=[],a=setup({...options,refreshKitchenSlotMap:async d=>aDates.push(iso(d))}).actual,b=setup({...options,refreshKitchenSlotMap:async d=>bDates.push(iso(d))}).old,from=date(25,22,1),stamp=from.getTime();assert.equal(iso(await a.nextAlternativeFulfilment(from)),iso(await b.nextAlternativeFulfilment(from)));assert.deepEqual(aDates,bDates);assert.equal(from.getTime(),stamp);if(options.OPEN_DAYS)assert.equal(aDates.length,31);}
 let loaded=null;const {actual}=setup({refreshKitchenSlotMap:async d=>{loaded=d.getDate();},canBasketFitInSlot:d=>{assert.equal(loaded,d.getDate());return d.getDate()===26;}});assert.equal(iso(await actual.nextAlternativeFulfilment(date(25,21,55))),iso(date(26,17)));
});

test('positive scheduler hints cannot bypass permitted trading hours or early closure',()=>{
 const blocked=[date(25,16,55),date(25,21,5),date(29,18),date(28,19,5)];
 const allowed=[date(25,17),date(27,21)];
 const {actual}=setup({CLOSED_RANGES:[{start:date(28,19),end:date(28,23,59)}],checkoutAvailability:{hints:new Map([...blocked,...allowed].map(d=>[iso(d),true]))}});
 for(const fn of ['isAllowed','isAllowedForAlternativeFulfilment']){for(const d of blocked)assert.equal(actual[fn](d),false);for(const d of allowed)assert.equal(actual[fn](d),true);}
});
