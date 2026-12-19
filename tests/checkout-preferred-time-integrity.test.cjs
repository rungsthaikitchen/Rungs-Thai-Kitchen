const {test}=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../customer-checkout-submission');
const event={preventDefault(){}};
// Never allow any regression failure to send a real checkout notification.
globalThis.fetch=async()=>{throw Error('Unexpected external request in checkout test');};

function fixture({route='LEGACY',rpcError=null}={}){
  const fields=Object.fromEntries(Object.entries({
    'cust-preferred-date':'2026-12-23',
    'cust-preferred-time-select':'18:30',
    'cust-preferred-time':'2026-12-23T18:30',
    'cust-name':'Synthetic Customer','cust-email':'fixture@example.invalid',
    'cust-phone':'07000000000','cust-address':'Synthetic address','cust-notes':''
  }).map(([key,value])=>[key,{value,focus(){this.focused=true;}}]));
  const writes=[],bookingCalls=[],notifications=[],success=[],button={disabled:false};
  const totals={subtotal:10,total:13,delivery_fee:3,delivery_route_miles:1,
    loyalty_discount:0,discount_amount:0};
  const quote={eligible:true,loading:false,fee:3,routeMiles:1};
  const context={
    window:{deliveryQuoteState:quote,isLateDeliverySlot:()=>false,
      RTKMenuAvailability:{refresh:async()=>{},blockedItems:()=>[]},
      ITEMS_BY_ID:new Map(),
      RTKBookingClient:{submit:async payload=>{
        bookingCalls.push(payload);
        return route==='MASTER_WOK'?{route,order:{
          orderId:'synthetic-order',orderRef:'RTK-SYNTHETIC',customerId:'synthetic-customer',totals
        }}:{route};
      }}
    },
    document:{getElementById:id=>fields[id],querySelector:selector=>selector.includes('order-type')?{value:'delivery'}:null},
    console:{log(){},warn(){},error(){}},checkoutMsg:{style:{}},
    SERVICE_STATE:{mode:'normal'},OPEN_WINDOW:{end:'21:00'},
    loadServiceState:async()=>{},refreshKitchenSlotMap:async()=>{},
    isAllowed:()=>true,isAllowedForAlternativeFulfilment:()=>true,
    toYMD:d=>d.toISOString().slice(0,10),validatePreferredTime:()=>true,
    checkoutForm:{querySelector:()=>button},checkoutModal:{style:{}},
    getSelectedOrderType:()=> 'delivery',deliveryQuoteState:quote,
    DELIVERY_FREE_THRESHOLD:30,checkoutBaseSubtotal:10,
    applyWedThuDiscount:subtotal=>({discountedSubtotal:subtotal,discount:0}),
    basket:[{itemId:'fixture-item',name:'Synthetic dish',unitPrice:10,qty:1,mods:[]}],
    recomputeCheckoutTotals:()=>({...totals}),
    getOrCreateCustomer:async()=>({id:'synthetic-customer'}),getNextOrderRef:async()=> 'RTK-SYNTHETIC',
    sb:{rpc:async(name,payload)=>{writes.push({name,payload});return rpcError?{error:{message:rpcError}}:{data:'synthetic-order',error:null};}},
    renderOrder(){},showOrderSuccess:(...args)=>success.push(args),resetCheckoutForNextOrder(){},
  };
  return {context,fields,writes,bookingCalls,notifications,success,button,run:create(context)};
}
const clear=f=>{f.fields['cust-preferred-time'].value='';};
const changed=f=>{
  f.fields['cust-preferred-time-select'].value='19:00';
  f.fields['cust-preferred-time'].value='2026-12-23T19:00';
};
function assertBlocked(f){
  assert.equal(f.writes.length,0);
  assert.equal(f.success.length,0);
  assert.equal(f.context.basket.length,1);
  assert.match(f.context.checkoutMsg.textContent,/choose an available time|select an available time/i);
  assert.equal(f.button.disabled,false);
}
for(const [name,edit] of [
  ['missing time',f=>clear(f)],
  ['inconsistent hidden and visible times',f=>{f.fields['cust-preferred-time'].value='2026-12-23T19:00';}],
  ['invalid timestamp',f=>{f.fields['cust-preferred-date'].value='invalid';f.fields['cust-preferred-time'].value='invalidT18:30';}]
]){
  test('rejects '+name+' before any booking writer',async()=>{
    const f=fixture();edit(f);await f.run(event);assertBlocked(f);assert.equal(f.bookingCalls.length,0);
  });
}
test('time cleared while service state refreshes cannot reach a writer',async()=>{
  const f=fixture();f.context.loadServiceState=async()=>{clear(f);};
  await f.run(event);assertBlocked(f);assert.equal(f.bookingCalls.length,0);
});
test('time changed while kitchen commitments refresh cannot reach a writer',async()=>{
  const f=fixture();f.context.refreshKitchenSlotMap=async()=>{changed(f);};
  await f.run(event);assertBlocked(f);assert.equal(f.bookingCalls.length,0);
});
test('time cleared during festive date-rule lookup cannot reach a writer',async()=>{
  const f=fixture();f.context.window.RTKServiceDateRules={refresh:async()=>clear(f),dateMessage:()=>null,slotAllowed:()=>true};
  await f.run(event);assertBlocked(f);assert.equal(f.bookingCalls.length,0);
});
test('time cleared during menu availability refresh cannot reach a writer',async()=>{
  const f=fixture();f.context.window.RTKMenuAvailability.refresh=async()=>clear(f);
  await f.run(event);assertBlocked(f);assert.equal(f.bookingCalls.length,0);
});
test('time cleared during customer lookup cannot reach the LEGACY database writer',async()=>{
  const f=fixture();f.context.getOrCreateCustomer=async()=>{clear(f);return {id:'synthetic-customer'};};
  await f.run(event);assertBlocked(f);assert.equal(f.bookingCalls.length,1);
});
test('time changed after obtaining order reference cannot reach the LEGACY database writer',async()=>{
  const f=fixture();f.context.getNextOrderRef=async()=>{changed(f);return 'RTK-SYNTHETIC';};
  await f.run(event);assertBlocked(f);assert.equal(f.bookingCalls.length,1);
});
test('unchanged valid time reaches both legacy checkout and notification consistently',async(t)=>{
  const f=fixture();
  t.mock.method(globalThis,'fetch',async(_url,options)=>{f.notifications.push(JSON.parse(options.body));return {ok:true};});
  await f.run(event);
  assert.equal(f.bookingCalls.length,1);assert.equal(f.writes.length,1);
  assert.equal(f.writes[0].name,'submit_available_legacy_order');
  const expected=new Date('2026-12-23T18:30').toISOString();
  assert.equal(f.bookingCalls[0].preferredTime,expected);
  assert.equal(f.writes[0].payload.order_data.preferred_time,expected);
  assert.equal(new Date(f.notifications[0].preferred_time).toISOString(),expected);
  assert.equal(f.success.length,1);
  assert.equal(f.context.basket.length,0);
});
test('unchanged valid slot reaches Master Wok without going through LEGACY RPC',async()=>{
  const f=fixture({route:'MASTER_WOK'});await f.run(event);
  assert.equal(f.bookingCalls.length,1);
  assert.equal(f.bookingCalls[0].preferredTime,new Date('2026-12-23T18:30').toISOString());
  assert.equal(f.writes.length,0);assert.equal(f.success.length,1);
});
test('database missing-time rejection gives a recoverable customer message without clearing basket',async()=>{
  const f=fixture({rpcError:'RTK_PREFERRED_TIME_REQUIRED: Please select a time.'});
  await f.run(event);assert.equal(f.writes.length,1);assert.equal(f.success.length,0);
  assert.equal(f.context.basket.length,1);assert.match(f.context.checkoutMsg.textContent,/choose an available delivery time/);
});
