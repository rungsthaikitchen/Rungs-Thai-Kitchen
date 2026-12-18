/* Date-specific rules complement (never replace) the normal scheduler. */
(function(root){
'use strict';
const FESTIVE_DATES = Object.freeze({
  '2026-12-24': {closed:false, closing_time:'20:00', cutoff_at:'2026-12-24T15:00:00Z'},
  '2026-12-25': {closed:true, closing_time:'21:00', cutoff_at:null},
  '2026-12-26': {closed:true, closing_time:'21:00', cutoff_at:null},
  '2026-12-31': {closed:false, closing_time:'20:00', cutoff_at:'2026-12-31T15:00:00Z'},
  '2027-01-01': {closed:true, closing_time:'21:00', cutoff_at:null},
  '2027-01-02': {closed:true, closing_time:'21:00', cutoff_at:null}
});
function londonParts(instant){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
    timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }).formatToParts(instant).map(x=>[x.type,x.value]));
  return {date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute};
}
function create(getClient, logger=console){
  const cache=new Map(), revisions=new Map();
  function rule(date){return cache.get(date)||FESTIVE_DATES[date]||null;}
  async function refresh(date){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return;
    const rev=(revisions.get(date)||0)+1; revisions.set(date,rev);
    try{
      let request=getClient().from('rtk_service_date_rules')
        .select('service_date,closed,closing_time,cutoff_at,customer_message').eq('service_date',date);
      if(typeof request.abortSignal==='function'&&typeof AbortSignal.timeout==='function')
        request=request.abortSignal(AbortSignal.timeout(3500));
      const {data,error}=await request;
      if(error)throw new Error(error.message||'Date rule lookup failed');
      if(revisions.get(date)!==rev)return;
      const row=Array.isArray(data)?data.find(r=>r.service_date===date):null;
      if(row)cache.set(date,row); else cache.delete(date);
    }catch(error){
      // The published holiday schedule remains the conservative fallback.
      // Final order creation is independently guarded by the database clock.
      if(revisions.get(date)===rev)cache.delete(date);
      logger.warn('[service-date-rules] Unable to refresh date rule:',error.message);
    }
  }
  function dateMessage(date,now=new Date()){
    const r=rule(date);
    if(!r)return '';
    if(r.closed)return 'We’re closed on this date. Please choose another delivery date. Your basket is saved.';
    const parts=londonParts(now);
    if(parts.date===date&&parts.time>=r.closing_time.slice(0,5))
      return 'Ordering has finished for this date. Please choose another delivery date. Your basket is saved.';
    if(r.cutoff_at&&now.getTime()>=Date.parse(r.cutoff_at))
      return r.customer_message||'Pre-ordering has closed for this date. Please choose another delivery date. Your basket is saved.';
    return '';
  }
  function closingTime(date){return rule(date)?.closing_time?.slice(0,5)||null;}
  function slotAllowed(instant,now=new Date()){
    if(!Number.isFinite(+instant))return false;
    const {date,time}=londonParts(instant), r=rule(date);
    return !dateMessage(date,now)&&(!r||time<=r.closing_time.slice(0,5));
  }
  return {refresh,dateMessage,closingTime,slotAllowed};
}
const api={create,londonParts,FESTIVE_DATES};
if(typeof module==='object'&&module.exports)module.exports=api;
if(root)root.RTKServiceDateRules=create(()=>root.sb);
})(typeof window==='undefined'?null:window);
