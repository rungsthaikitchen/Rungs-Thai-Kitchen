const ids=['aa000000-0000-4000-8000-000000000011','aa000000-0000-4000-8000-000000000012'];
const status=document.getElementById('status');
const rows=document.getElementById('orders');
document.getElementById('check').addEventListener('click',async()=>{
 rows.replaceChildren();
 status.textContent='Checking order contacts…';
 try{
  const response=await fetch('/admin-api/amendments',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({action:'read_contacts',ids})});
  if(!response.ok)throw Error('Gateway returned HTTP '+response.status);
  const {contacts}=await response.json();
  if(contacts.length!==2||!ids.every(id=>contacts.some(contact=>contact.order_id===id)))
   throw Error('Two distinct order snapshots were expected');
  ids.forEach((id,i)=>{
   const contact=contacts.find(row=>row.order_id===id);
   const row=rows.insertRow();
   for(const value of ['RTK-CONTACT-'+(i+1),contact.full_name,contact.phone])
    row.insertCell().textContent=value;
  });
  status.textContent='Two protected order snapshots loaded.';
 }catch(error){status.textContent=error.message;}
});