// Record external refunds only; no payment provider is contacted.
let capability;
const reasons={quality:'Food quality',late:'Late delivery',incorrect:'Missing or incorrect items',unfulfilled:'Not fulfilled',cancellation:'Customer cancellation',duplicate:'Duplicate payment',other:'Other'};
const messages={VERIFIED_PAYMENT_REQUIRED:'No verified payment record. Do not fabricate one; review the historical receipt.',REFUND_EXCEEDS_PAYMENT:'Refund exceeds remaining recorded payment.',REFUND_PRECEDES_PAYMENT:'Refund date is before the recorded payment.',REFUND_REFERENCE_ALREADY_RECORDED:'This external refund reference is already recorded.',REFUND_IDEMPOTENCY_CONFLICT:'Refund request conflicts with a previous record.'};
async function call(payload){
 const r=await fetch('/admin-api/legacy-refunds',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store',signal:AbortSignal.timeout(25000)});
 const d=await r.json();
 if(!r.ok||d.success!==true){const e=Error(messages[d.reason]||'Refund could not be confirmed. Retry the same request.');e.definitive=r.status>=400&&r.status<500&&!!d.reason;throw e;}
 return d;
}
function londonDate(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
export async function mountRefundControl({order,container}){
 if(!order||order.is_test!==false||order.capacity_scheduler!=='LEGACY')return;
 capability??=fetch('/admin-api/legacy-refunds',{cache:'no-store',signal:AbortSignal.timeout(6000)}).then(async r=>r.ok&&(await r.json()).enabled===true).catch(()=>false);
 if(!await capability)return;
 if(order.paid!==true){mountHistoricalPayment(order,container);return;}
 const button=document.createElement('button');button.type='button';button.className='btn-small';button.textContent='Refunds';container.append(button);
 button.onclick=async()=>{
  const dialog=document.createElement('dialog');dialog.style.cssText='max-width:520px;width:calc(100% - 32px);padding:20px';
  dialog.innerHTML='<h2>Refund history</h2><p>Record only money already returned. This does not issue a refund.</p><p role="status">Checking payment…</p><div data-history></div><form hidden><p><label>Bill refund (£) <input name="bill" type="number" min="0" step="0.01" required></label></p><p><label>Tip refund (£) <input name="tip" type="number" min="0" step="0.01" required></label></p><p><label>Refund date <input name="date" type="date" required></label></p><p><label>Method <select name="method"><option value="card">Card</option><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option></select></label></p><p><label>Reason <select name="reason" required></select></label></p><p><label>Loyalty points <select name="loyalty" required><option value="">Choose a decision</option><option value="keep">Keep existing loyalty points</option><option value="review">Review points for adjustment</option></select></label></p><p>Review does not deduct points automatically.</p><p><label>External refund reference (optional) <input name="reference" maxlength="120"></label></p><p><label>Notes (optional) <textarea name="notes" maxlength="500"></textarea></label></p><p><label><input name="issued" type="checkbox" required> I confirm this money has already been refunded.</label></p><button type="submit">Record refund</button></form><button type="button" data-close>Close</button>';
  const form=dialog.querySelector('form'),status=dialog.querySelector('[role=status]'),history=dialog.querySelector('[data-history]'),submit=form.querySelector('button');
  for(const [value,label] of Object.entries(reasons)){const opt=document.createElement('option');opt.value=value;opt.textContent=label;form.elements.reason.append(opt);}
  const key='rtk-refund-attempt:'+order.id;let pending=null,busy=false;
  function line(t){const p=document.createElement('p');p.textContent=t;history.append(p);}
  function freeze(on){for(const field of form.elements)if(field!==submit)field.disabled=on;}
  async function refresh(){
   const s=await call({action:'read',orderId:order.id});if(s.orderId!==order.id)throw Error('Payment evidence mismatch.');
   history.replaceChildren();line('Original bill £'+s.billPaid+' · Tip £'+s.tipPaid+' · Paid on '+s.paymentDate+(s.historicalPayment?' (historical evidence)':''));
   line('Remaining bill £'+s.billRemaining+' · Tip £'+s.tipRemaining);
   for(const r of s.refunds)line(r.refundedOn+' · '+r.method+' · Bill £'+r.billAmount+' · Tip £'+r.tipAmount+' · '+(reasons[r.reason]||r.reason)+' · '+(r.loyaltyDecision==='keep'?'Keep points':'Review points'));
   button.textContent=s.paymentStatus==='refunded'?'Refunded':s.paymentStatus==='partially_refunded'?'Partially refunded':'Refunds';
   if(s.loyaltyReviewRequired)line('Loyalty adjustment requires review.');
   if(!pending){form.elements.loyalty.value='';form.elements.issued.checked=false;form.elements.bill.value=s.billRemaining;form.elements.tip.value='0.00';form.elements.bill.max=s.billRemaining;form.elements.tip.max=s.tipRemaining;form.elements.date.value=londonDate();form.elements.date.max=londonDate();form.hidden=Number(s.billRemaining)+Number(s.tipRemaining)===0;}
   status.textContent='Payment verified.';
  }
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
  try{
   const saved=sessionStorage.getItem(key);if(saved)pending=JSON.parse(saved);
   await refresh();
   if(pending){form.hidden=false;freeze(true);submit.textContent='Retry same refund record';status.textContent='An earlier refund outcome is unconfirmed. Retry the same record, not a new one.';}
  }catch(e){status.textContent=e.message;return;}
  form.onsubmit=async event=>{
   event.preventDefault();if(busy)return;
   if(!pending){
    const f=form.elements;pending={action:'record',orderId:order.id,idempotencyKey:crypto.randomUUID(),billAmount:Number(f.bill.value).toFixed(2),tipAmount:Number(f.tip.value).toFixed(2),refundedOn:f.date.value,method:f.method.value,reason:f.reason.value,reference:f.reference.value,notes:f.notes.value,alreadyIssued:f.issued.checked,loyaltyDecision:f.loyalty.value};
    try{sessionStorage.setItem(key,JSON.stringify(pending));}catch{pending=null;status.textContent='Unable to retain retry key. Refund not submitted.';return;}
   }
   busy=true;freeze(true);submit.disabled=true;status.textContent='Recording refund…';
   try{const result=await call(pending);if(result.orderId!==order.id||!result.refundId)throw Error('Refund outcome could not be verified.');sessionStorage.removeItem(key);pending=null;form.hidden=true;status.textContent='Refund recorded. Refreshing history…';await refresh();status.textContent='Refund recorded successfully.';submit.textContent='Record refund';}
   catch(e){status.textContent=e.message;if(e.definitive){sessionStorage.removeItem(key);pending=null;submit.textContent='Record refund';}else submit.textContent='Retry same refund record';}
   finally{busy=false;submit.disabled=false;freeze(!!pending);}
  };
 };
}

function mountHistoricalPayment(order,container){
 const button=document.createElement('button');button.type='button';button.className='btn-small';button.textContent='Record historical payment';container.append(button);
 button.onclick=()=>{
  const dialog=document.createElement('dialog');dialog.style.cssText='max-width:520px;width:calc(100% - 32px);padding:20px';
  dialog.innerHTML='<h2>Record historical payment</h2><p>Only use for a payment already received outside RTK. No money is collected.</p><form><p><label>Original bill (£) <input name="bill" type="number" min="0" step="0.01" required></label></p><p><label>Tip (£) <input name="tip" type="number" min="0" step="0.01" required value="0.00"></label></p><p><label>Payment date <input name="date" type="date" required></label></p><p><label>Bill method <select name="method"><option value="card">Card</option><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option></select></label></p><p><label>Tip method (if tip paid) <select name="tipMethod"><option value="card">Card</option><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option></select></label></p><p><label>Original payment evidence reference <input name="reference" maxlength="120" required></label></p><p><label><input name="received" type="checkbox" required> I verified the payment and date.</label></p><button type="submit">Record historical payment</button></form><p role="status"></p><button type="button" data-close>Close</button>';
  const form=dialog.querySelector('form'),status=dialog.querySelector('[role=status]'),submit=form.querySelector('button'),f=form.elements;
  const key='rtk-historical-payment:'+order.id;let pending=null,busy=false;
  f.bill.value=Number(order.total).toFixed(2);f.bill.readOnly=true;f.date.max=londonDate();
  const freeze=on=>{for(const el of f)if(el!==submit)el.disabled=on;};
  try{const saved=sessionStorage.getItem(key);if(saved){pending=JSON.parse(saved);freeze(true);submit.textContent='Retry same payment record';status.textContent='Previous outcome unconfirmed. Retry the same record.';}}catch{status.textContent='Unable to load retry state.';submit.disabled=true;}
  form.onsubmit=async event=>{
   event.preventDefault();if(busy)return;
   if(!pending){pending={action:'historical_payment',orderId:order.id,idempotencyKey:crypto.randomUUID(),billAmount:Number(f.bill.value).toFixed(2),expectedTotal:Number(f.bill.value).toFixed(2),billMethod:f.method.value,tipAmount:Number(f.tip.value).toFixed(2),tipMethod:Number(f.tip.value)>0?f.tipMethod.value:null,paidOn:f.date.value,paymentReference:f.reference.value,alreadyReceived:f.received.checked};
    try{sessionStorage.setItem(key,JSON.stringify(pending));}catch{pending=null;status.textContent='Cannot retain retry key; not submitted.';return;}
   }
   busy=true;freeze(true);submit.disabled=true;status.textContent='Recording evidence…';
   try{const result=await call(pending);if(result.orderId!==order.id||!result.paymentId)throw Error('Payment outcome not verified.');sessionStorage.removeItem(key);pending=null;status.textContent='Historical payment recorded. Refresh Admin, then mark completed if fulfilled and record the refund separately.';form.hidden=true;button.disabled=true;}
   catch(e){status.textContent=e.message;if(e.definitive){sessionStorage.removeItem(key);pending=null;submit.textContent='Record historical payment';}else submit.textContent='Retry same payment record';}
   finally{busy=false;submit.disabled=false;freeze(!!pending);}
  };
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
 };
}
