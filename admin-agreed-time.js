// Staff verbal confirmation is a separate audited action, not a customer response.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.RTKAgreedTime=api;
})(globalThis,function(){
  'use strict';
  const ukFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function ukParts(value){
    if(typeof value!=='string'||!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)||!Number.isFinite(Date.parse(value)))return null;
    const p=Object.fromEntries(ukFormat.formatToParts(new Date(value)).map(x=>[x.type,x.value]));
    return {date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute};
  }
  function eligible(o){
    return Boolean(o&&o.is_test===false&&o.capacity_scheduler==='LEGACY'&&o.order_type==='delivery'&&o.loyalty_settled!==true&&
      ['proposed','customer_declined_time'].includes(o.status)&&ukParts(o.proposed_time));
  }
  function label(value){
    const p=ukParts(value);
    return p?p.date.split('-').reverse().join('/')+' '+p.time+' UK':'Not recorded';
  }
  function open(order,onSaved,doc=document,fetcher=globalThis.fetch.bind(globalThis)){
    if(!eligible(order)||doc.querySelector('[data-agreed-time-dialog]'))return;
    const node=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
    const dialog=node('dialog');dialog.className='agreed-time-dialog';dialog.dataset.agreedTimeDialog='';
    const title=node('h2','Confirm verbally agreed time');title.id='agreed-time-title';dialog.setAttribute('aria-labelledby',title.id);
    const form=node('form');
    const original=node('p','Order '+(order.order_ref||order.id)+' · Originally requested: '+label(order.preferred_time));
    const proposal=node('p',(order.status==='customer_declined_time'?'Declined proposal: ':'Outstanding proposal: ')+label(order.proposed_time));
    const fields=node('div');fields.className='agreed-time-fields';
    const makeField=(text,input)=>{const l=node('label');l.append(node('span',text),input);return l;};
    const date=node('input');date.type='date';date.required=true;date.name='agreedDate';date.min=ukParts(new Date().toISOString()).date;
    const time=node('input');time.type='time';time.required=true;time.name='agreedTime';time.min='17:00';time.max='21:00';time.step='60';
    const p=ukParts(order.proposed_time);date.value=p.date>=date.min?p.date:date.min;time.value=p.time;
    fields.append(makeField('Agreed delivery date (UK)',date),makeField('Agreed delivery time (UK)',time));
    const reason=node('select');reason.name='reason';reason.required=true;
    for(const [value,text] of [['','Choose a reason'],['customer_changed_time','Customer requested a different time'],['accidental_decline','Customer declined by mistake'],['confirmed_by_phone','Customer confirmed the proposed time by phone']]){
      const option=node('option',text);option.value=value;reason.append(option);
    }
    const checked=node('input');checked.type='checkbox';checked.required=true;checked.name='capacityChecked';
    const checkLabel=node('label');checkLabel.className='agreed-time-check';
    checkLabel.append(checked,node('span','The customer explicitly agreed to this date and time, and I checked cooking and delivery capacity.'));
    const info=node('p','This confirms the order, invalidates the old response link and sends a confirmation to the customer. Any previous cooking approval must be checked again.');
    const status=node('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const actions=node('div');actions.className='agreed-time-actions';
    const cancel=node('button','Cancel');cancel.type='button';
    const save=node('button','Confirm agreed time');save.type='submit';save.className='btn-accept';
    actions.append(cancel,save);form.append(original,proposal,fields,makeField('Reason',reason),checkLabel,info,status,actions);
    dialog.append(title,form);doc.body.append(dialog);
    let busy=false,finished=false;
    cancel.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(busy||finished||!form.reportValidity())return;
      const payload={action:'confirm',orderId:order.id,expectedStatus:order.status,expectedProposedTime:order.proposed_time,
        agreedDate:date.value,agreedTime:time.value,reason:reason.value,capacityChecked:checked.checked};
      busy=true;save.disabled=cancel.disabled=true;status.textContent='Saving agreement…';
      for(const input of [date,time,reason,checked])input.disabled=true;
      try{
        const response=await fetcher('/admin-api/agreed-time',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(payload),cache:'no-store',signal:AbortSignal.timeout(50000)});
        const data=await response.json();
        const actual=ukParts(data.confirmed_time);
        if(!response.ok||data.success!==true||data.orderId!==order.id||!actual||actual.date!==payload.agreedDate||actual.time!==payload.agreedTime){
          if(response.status===422){status.textContent='Choose a future time within permitted service hours.';return;}
          finished=true;status.textContent='Confirmation could not be verified. Close and refresh the order before retrying.';return;
        }
        finished=true;
        const notification=['sms','email'].includes(data.notification_status)
          ? ' Confirmation submitted by '+data.notification_status.toUpperCase()+'.'
          : ' Customer notification not confirmed — contact the customer manually; do not repeat this action.';
        status.textContent='Order confirmed for '+label(data.confirmed_time)+'.'+notification;
        try{await onSaved?.();}catch{status.textContent+=' Refresh Admin to see the saved order.';}
      }catch{
        finished=true;status.textContent='Confirmation could not be verified. Close and refresh the order before retrying.';
      }finally{
        busy=false;cancel.disabled=false;
        if(finished){save.hidden=true;cancel.textContent='Done';}
        else{save.disabled=false;for(const input of [date,time,reason,checked])input.disabled=false;}
      }
    });
    dialog.showModal();
  }
  return {eligible,ukParts,open};
});
