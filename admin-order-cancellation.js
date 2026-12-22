// Staff cancellation: one authenticated action, private reason separate from the message.
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.RTKOrderCancellation=api;
})(globalThis,function(){
 'use strict';
 const statuses=['pending','proposed','confirmed','accepted','customer_accepted_time','customer_declined_time'];
 function eligible(o){return Boolean(o&&o.capacity_scheduler==='LEGACY'&&o.is_test===false&&o.paid===false&&o.loyalty_settled===false&&statuses.includes(o.status));}
 function label(status){return status==='pending'?'Decline':'Cancel order';}
 function open(order,onSaved,doc=document,fetcher=globalThis.fetch.bind(globalThis)){
  if(!eligible(order)||doc.querySelector('[data-cancellation-dialog][open]'))return;
  // A native close event may be queued after the dialog is already hidden.
  doc.querySelectorAll('[data-cancellation-dialog]:not([open])').forEach(el=>el.remove());
  const node=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const dialog=node('dialog');dialog.className='agreed-time-dialog';dialog.dataset.cancellationDialog='';
  const title=node('h2',label(order.status));title.id='order-cancellation-title';dialog.setAttribute('aria-labelledby',title.id);
  const form=node('form');
  const makeField=(name,text,placeholder)=>{
   const box=node('textarea');box.name=name;box.maxLength=300;box.rows=3;box.placeholder=placeholder;
   box.style.cssText='box-sizing:border-box;width:100%;min-width:0;padding:8px;border:1px solid #aaa;border-radius:5px;font:inherit;font-size:16px;resize:vertical';
   const lbl=node('label');lbl.append(node('span',text),box);return {box,lbl};
  };
  const reason=makeField('internalReason','Internal reason (optional)','For staff records only');
  const customer=makeField('customerMessage','Customer message (optional)','E.g. Sorry, we are fully booked for your requested time.');
  const status=node('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const actions=node('div');actions.className='agreed-time-actions';
  const keep=node('button','Keep order');keep.type='button';
  const save=node('button',order.status==='pending'?'Decline order':'Cancel order');save.type='submit';save.className='btn-decline';
  actions.append(keep,save);
  form.append(node('p','Order '+(order.order_ref||order.id)),node('p','This cancels the order, invalidates previous proposal links and sends the standard cancellation notification. Only the optional customer message will be included; the internal reason stays private.'),
   reason.lbl,customer.lbl,status,actions);
  dialog.append(title,form);doc.body.append(dialog);
  let busy=false,finished=false;
  keep.addEventListener('click',()=>{dialog.close();dialog.remove();});
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(busy||finished||!form.reportValidity())return;
   const payload={action:'cancel_order',orderId:order.id,expectedStatus:order.status,
    internalReason:reason.box.value.trim(),customerMessage:customer.box.value.trim()};
   busy=true;save.disabled=keep.disabled=reason.box.disabled=customer.box.disabled=true;
   status.textContent='Cancelling order…';
   try{
    const response=await fetcher('/admin-api/time-proposal-notification',{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify(payload),cache:'no-store',signal:AbortSignal.timeout(50000)});
    const data=await response.json();
    finished=true;
    if(!response.ok||data.success!==true||data.orderId!==order.id||data.status!=='cancelled'){
     status.textContent=response.status===409?'Order changed or is not eligible. Close and refresh before retrying. Paid orders need separate refund handling.':'Cancellation could not be verified. Close and refresh before retrying.';
     return;
    }
    const outcome=data.customer_notification;
    status.textContent='Order cancelled. '+(outcome?.state==='accepted'&&['email','sms'].includes(outcome.channel)
      ? 'Notification accepted by '+outcome.channel.toUpperCase()+' provider.'
      : 'Customer notification not confirmed — contact the customer manually; do not repeat cancellation.');
    try{await onSaved?.();}catch{status.textContent+=' Refresh Admin to see the saved order.';}
   }catch{
    finished=true;status.textContent='Cancellation could not be verified. Close and refresh before retrying.';
   }finally{
    busy=false;keep.disabled=false;save.hidden=true;keep.textContent='Done';
   }
  });
  dialog.showModal();
 }
 return {eligible,label,open};
});
