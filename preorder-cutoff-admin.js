(function(root){
'use strict';
function londonToday(){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}
function londonDateTime(instant){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(instant)).map(x=>[x.type,x.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute};
}
function mount(panel,request,confirm){
 const date=panel.querySelector('[name="service-date"]');
 const deadlineDate=panel.querySelector('[name="deadline-date"]');
 const deadlineTime=panel.querySelector('[name="deadline-time"]');
 const message=panel.querySelector('[name="deadline-message"]');
 const save=panel.querySelector('[data-save-cutoff]');
 const clear=panel.querySelector('[data-clear-cutoff]');
 const refresh=panel.querySelector('[data-refresh-cutoff]');
 const status=panel.querySelector('[role="status"]');
 const list=panel.querySelector('[data-cutoff-list]');
 const today=londonToday();
 date.min=today;date.value=today;deadlineDate.value=today;deadlineTime.value='15:00';
 let rows=[],pending=false,loaded=false;
 function setStatus(text){status.textContent=text;}
 function selected(){return rows.find(r=>r.service_date===date.value);}
 function buttons(){
   save.disabled=pending||!loaded||!date.value||!!selected()?.closed;
   clear.disabled=pending||!loaded||!selected()?.cutoff_at;
   refresh.disabled=pending;
   date.disabled=pending;deadlineDate.disabled=pending;deadlineTime.disabled=pending;message.disabled=pending;
 }
 function selectDate(){
   const row=selected();
   const cutoff=row?.cutoff_at?londonDateTime(row.cutoff_at):{date:date.value,time:'15:00'};
   deadlineDate.value=cutoff.date;deadlineTime.value=cutoff.time;message.value=row?.customer_message||'';
   buttons();
 }
 function render(){
   list.replaceChildren();
   if(!rows.length){list.textContent='No date-specific rules configured.';return;}
   for(const r of rows){
     const b=panel.ownerDocument.createElement('button');b.type='button';b.className='btn';b.style.margin='4px';
     const deadline=r.cutoff_at?londonDateTime(r.cutoff_at):null;
     const description=r.closed?'Closed':deadline?'Cut-off '+deadline.date+' '+deadline.time:'No cut-off';
     // textContent: customer messages and database fields never become markup.
     b.textContent=r.service_date+' — '+description;
     b.addEventListener('click',()=>{if(pending)return;date.value=r.service_date;selectDate();});
     list.append(b);
   }
 }
 async function load(){
   try{
     pending=true;buttons();setStatus('Loading date rules…');
     const data=await request({action:'list_service_date_rules'});
     rows=data.rules||[];loaded=true;render();selectDate();
     setStatus('Cut-off times use UK local time.');
   }catch(e){loaded=false;setStatus('Unable to load date rules: '+e.message);}
   finally{pending=false;buttons();}
 }
 async function change(action){
   if(pending||!loaded||!date.value)return;
   const ref=date.value;
   if(action==='set_preorder_cutoff'&&(!deadlineDate.value||!deadlineTime.value)){setStatus('Enter a deadline date and time.');return;}
   if(action==='clear_preorder_cutoff'&&!confirm('Remove the pre-order deadline for '+ref+'? Normal hours and existing capacity restrictions still apply.'))return;
   try{
     pending=true;buttons();setStatus('Saving…');
     const payload={action,service_date:ref};
     if(action==='set_preorder_cutoff')Object.assign(payload,{deadline_date:deadlineDate.value,deadline_time:deadlineTime.value,customer_message:message.value.trim()});
     await request(payload);
     await load();
     if(loaded)setStatus(action==='clear_preorder_cutoff'?'Deadline removed. Existing restrictions still apply.':'Pre-order deadline saved.');
   }catch(e){setStatus('Unable to confirm update: '+e.message+' Refresh before retrying.');}
   finally{pending=false;buttons();}
 }
 date.addEventListener('change',selectDate);
 save.addEventListener('click',()=>change('set_preorder_cutoff'));
 clear.addEventListener('click',()=>change('clear_preorder_cutoff'));
 refresh.addEventListener('click',load);
 buttons();
 panel.addEventListener('toggle',()=>{if(panel.open&&!loaded&&!pending)load();});
 return {load};
}
if(typeof module==='object'&&module.exports)module.exports={mount,londonDateTime};
if(root)root.addEventListener('DOMContentLoaded',()=>{
 const panel=root.document.getElementById('preorder-cutoff-control');
 if(!panel)return;
 mount(panel,async payload=>{
   const response=await root.fetch('/admin-api/service-control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   const data=await response.json();
   if(!response.ok||!data.ok)throw Error(data.error||'Service unavailable');
   return data;
 },message=>root.confirm(message));
},{once:true});
})(typeof window==='undefined'?null:window);
