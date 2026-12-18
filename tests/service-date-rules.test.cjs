const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {create,londonParts,FESTIVE_DATES}=require('../customer-service-date-rules');
const {isFestive}=require('../festive-theme');
const at=s=>new Date(s);
function client(row,error=null){
 return {from(table){assert.equal(table,'rtk_service_date_rules');return {select(){return this;},eq(){return Promise.resolve({data:row?[row]:[],error});}};}};
}
test('published holiday rules are bounded and 15:00 cutoff is inclusive for both eves',()=>{
 const rules=create(()=>client(null));
 for(const date of ['2026-12-24','2026-12-31']){
  assert.equal(rules.dateMessage(date,at(date+'T14:59:59Z')),'');
  assert.match(rules.dateMessage(date,at(date+'T15:00:00Z')),/Pre-ordering has closed/);
  assert.equal(rules.slotAllowed(at(date+'T20:00:00Z'),at(date+'T14:00:00Z')),true);
  assert.equal(rules.slotAllowed(at(date+'T20:05:00Z'),at(date+'T14:00:00Z')),false);
 }
 for(const date of ['2026-12-25','2026-12-26','2027-01-01','2027-01-02'])assert.match(rules.dateMessage(date,at('2026-12-18T10:00:00Z')),/closed on this date/);
 for(const date of ['2026-12-23','2026-12-30','2027-01-06'])assert.equal(rules.slotAllowed(at(date+'T21:00:00Z'),at('2026-12-18T10:00:00Z')),true);
});
test('manual override clears or extends the deadline without changing reduced hours',async()=>{
 let value={service_date:'2026-12-24',...FESTIVE_DATES['2026-12-24'],cutoff_at:null};
 const rules=create(()=>client(value));
 await rules.refresh(value.service_date);
 assert.equal(rules.dateMessage(value.service_date,at('2026-12-24T15:01:00Z')),'');
 assert.equal(rules.slotAllowed(at('2026-12-24T20:05:00Z'),at('2026-12-24T15:01:00Z')),false);
 value={...value,cutoff_at:'2026-12-24T17:00:00Z'};
 await rules.refresh(value.service_date);
 assert.equal(rules.dateMessage(value.service_date,at('2026-12-24T16:59:59Z')),'');
 assert.notEqual(rules.dateMessage(value.service_date,at('2026-12-24T17:00:00Z')),'');
});
test('lookup failure retains published holiday fallback and normal dates remain unaffected',async()=>{
 const rules=create(()=>client(null,{message:'offline'}),{warn(){}});
 await rules.refresh('2026-12-24');
 assert.match(rules.dateMessage('2026-12-24',at('2026-12-24T15:00:00Z')),/closed/);
 await rules.refresh('2026-12-23');
 assert.equal(rules.dateMessage('2026-12-23',at('2026-12-23T15:00:00Z')),'');
});
test('a delayed rule response cannot undo a newer verified override',async()=>{
 const pending=[];
 const rules=create(()=>({from:()=>({select(){return this;},eq(){return new Promise(resolve=>pending.push(resolve));}})}));
 const a=rules.refresh('2026-12-24'),b=rules.refresh('2026-12-24');
 pending[1]({data:[{service_date:'2026-12-24',...FESTIVE_DATES['2026-12-24'],cutoff_at:null}]});await b;
 pending[0]({data:[{service_date:'2026-12-24',...FESTIVE_DATES['2026-12-24']}]});await a;
 assert.equal(rules.dateMessage('2026-12-24',at('2026-12-24T15:01:00Z')),'');
});
test('the live eligibility controller rejects positive scheduler hints after holiday close and cut-off',()=>{
 const window={RTKServiceDateRules:{slotAllowed:instant=>create(()=>client(null)).slotAllowed(instant,at('2026-12-24T14:00:00Z'))}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../customer-checkout-time-eligibility'),'utf8'),{window,Date});
 const times=['2026-12-24T20:00:00Z','2026-12-24T20:05:00Z','2026-12-25T17:00:00Z'].map(at);
 const eligibility=window.RTKCheckoutTimeEligibility.create({OPEN_DAYS:[3,4,5,6],OPEN_WINDOW:{start:'17:00',end:'21:00'},CLOSED_DATES:[],CLOSED_RANGES:[],FULLY_BOOKED:[],checkoutAvailability:{hints:new Map(times.map(t=>[t.toISOString(),true]))}});
 assert.deepEqual(times.map(t=>eligibility.isAllowed(t)),[true,false,false]);
 window.RTKServiceDateRules.slotAllowed=instant=>create(()=>client(null)).slotAllowed(instant,at('2026-12-24T15:00:00Z'));
 assert.equal(eligibility.isAllowed(times[0]),false);
});
test('UK clock and festive notice expiry are date-specific',()=>{
 assert.deepEqual(londonParts(at('2027-07-01T14:00:00Z')),{date:'2027-07-01',time:'15:00'});
 assert.equal(isFestive(at('2026-12-17T23:59:59Z')),false);
 assert.equal(isFestive(at('2026-12-18T00:00:00Z')),true);
 assert.equal(isFestive(at('2027-01-02T23:59:59Z')),true);
 assert.equal(isFestive(at('2027-01-03T00:00:00Z')),false);
});
test('published schedule lists the agreed dates and deadlines',()=>{
 const html=fs.readFileSync(require.resolve('../christmas-hours.html'),'utf8');
 assert.match(html,/Thu 24 Dec[\s\S]*17:00–20:00/);
 assert.match(html,/Sat 2 Jan<\/td><td>Closed/);
 assert.match(html,/Thu 31 Dec[\s\S]*17:00–20:00/);
 assert.match(html,/15:00 on the day/);
});
