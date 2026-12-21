// Orders retain their existing lifecycle; the authenticated kitchen gateway only
// records cooking progress. All other actions remain in the existing Admin list.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RTKOrderKanban = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const CLOSED = new Set(['completed', 'cancelled', 'declined', 'rejected', 'refunded']);
  const READY = new Set(['accepted', 'confirmed', 'customer_accepted_time', 'preparing', 'ready', 'out_for_delivery']);
  const LABELS = {
    pending:'New order', proposed:'Awaiting customer response', accepted:'Accepted by RTK',
    confirmed:'Confirmed', customer_accepted_time:'Accepted by customer',
    preparing:'Preparing', ready:'Ready', out_for_delivery:'Out for delivery',
    completed:'Completed', cancelled:'Cancelled', declined:'Declined by RTK',
    rejected:'Rejected', customer_declined_time:'Customer declined time — follow up', refunded:'Refunded'
  };
  const LANES = [
    ['action','Awaiting RTK'], ['customer','Awaiting customer'], ['ready','Ready to cook'], ['delivery','Ready for delivery'], ['closed','Closed']
  ];
  const dateFmt = new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/London', year:'numeric', month:'2-digit', day:'2-digit'});
  const timeFmt = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/London', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
  const dayFmt = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/London', weekday:'short', day:'numeric', month:'short', year:'numeric'});
  function instant(value) {
    // DB values are timestamptz. Never guess a zone for a malformed value.
    if (typeof value !== 'string' || !/(?:Z|[+-]\d\d(?::?\d\d)?)$/i.test(value)) return null;
    const n = Date.parse(value);
    return Number.isFinite(n) ? n : null;
  }
  function ukDay(value) {
    if (!Number.isFinite(value)) return null;
    const p = Object.fromEntries(dateFmt.formatToParts(value).map(x=>[x.type,x.value]));
    return p.year+'-'+p.month+'-'+p.day;
  }
  function firstTime(order, fields) {
    for (const field of fields) {
      const value = instant(order[field]);
      if (value !== null) return value;
    }
    return null;
  }
  function matchingProgress(order,status,time) {
    const progress = order.kitchenProgress;
    return progress && progress.status===status && instant(progress.agreed_time)===time
      && String(progress.order_id)===String(order.id) ? progress : null;
  }
  function reconcileKitchenView(order,progress,healthy) {
    // Orders and cooking progress arrive on independent channels. A verified,
    // exact-proposal decision from the kitchen RPC must not wait for realtime.
    // Never overlay a terminal raw status or different proposal.
    if(!progress||String(progress.order_id)!==String(order.id)||
       instant(order.proposed_time)===null||instant(order.proposed_time)!==instant(progress.agreed_time))
      return {...order,kitchenProgress:progress};
    if(healthy&&order.status==='proposed'&&
       (progress.status==='customer_accepted_time'||(progress.status==='customer_declined_time'&&progress.decline_exception===true))){
      return {...order,status:progress.status,confirmed_time:progress.status==='customer_accepted_time'?progress.agreed_time:order.confirmed_time,kitchenProgress:progress};
    }
    // An independently observed decline plus an exact cached staff approval
    // warrants an immediate conservative hold, even while the next RPC loads.
    if(order.status==='customer_declined_time'&&progress.status==='proposed'&&progress.proceed_authorised===true){
      return {...order,kitchenProgress:{...progress,status:'customer_declined_time',
        cooked_at:null,decline_exception:true,decline_alert_status:'pending',
        had_cooked:progress.had_cooked===true||instant(progress.cooked_at)!==null}};
    }
    return {...order,kitchenProgress:progress};
  }
  function notificationAttention(order) {
    const entry=order.customerNotification;
    if (!entry || order.is_test===true) return null;
    const mode={order_created:'Order receipt',time_suggested:'Proposed time',
      time_confirmed:'Time confirmation',time_declined:'Cancellation',agreed_time:'Agreed time'}[entry.event];
    if (!mode) return null;
    if (entry.state==='rejected'||entry.state==='unverified') return mode+' notification not confirmed — contact customer';
    if (entry.state==='pending') return mode+' notification not yet confirmed — check before resending';
    return null;
  }
  function classify(order, now = Date.now()) {
    const status = String(order.status || 'pending').toLowerCase();
    let lane = CLOSED.has(status) ? 'closed' : READY.has(status) ? 'ready'
      : status === 'proposed' ? 'customer' : 'action';
    const fields = status === 'customer_accepted_time' ? ['confirmed_time','proposed_time']
      : status === 'proposed' ? ['proposed_time']
      : status === 'customer_declined_time' ? ['proposed_time','confirmed_time','preferred_time']
      : lane === 'ready' ? ['confirmed_time','preferred_time']
      : lane === 'closed' ? ['confirmed_time','proposed_time','preferred_time']
      : ['preferred_time'];
    const time = firstTime(order,fields);
    // If the agreed time is missing, retain any other supplied date for review,
    // but never present it as a confirmed time. Created date is a grouping fallback only.
    const groupingTime = time ?? firstTime(order,['confirmed_time','proposed_time','preferred_time','created_at']);
    const day = ukDay(groupingTime);
    const today = ukDay(now);
    const unknownStatus = !Object.prototype.hasOwnProperty.call(LABELS,status);
    const missingTime = lane !== 'closed' && time === null;
    // A staff decision is not a customer acknowledgement. Only a matching
    // authoritative kitchen snapshot can promote an outstanding proposal.
    const proposalTime=firstTime(order,['proposed_time']);
    const progress=(lane==='ready'||status==='proposed'||status==='customer_declined_time')
      ? matchingProgress(order,status,status==='customer_declined_time'?proposalTime:time) : null;
    const authorised=status==='proposed'&&progress?.proceed_authorised===true;
    const declineException=status==='customer_declined_time'&&progress?.decline_exception===true;
    if(authorised)lane='ready';
    if(declineException)lane='action';
    if(lane==='ready'&&progress&&!progress.review_required&&instant(progress.cooked_at)!==null)lane='delivery';
    let warning = null;
    if (lane !== 'closed') {
      if (status === 'customer_declined_time' || missingTime || unknownStatus || progress?.review_required) warning = 'exception';
      else if (['ready','delivery'].includes(lane) && time <= now) warning = 'overdue';
      else if (['ready','delivery'].includes(lane) && time - now <= 20*60*1000) warning = 'soon';
    }
    return {order,status,lane,time,day,warning,missingTime,unknownStatus,progress,authorised,declineException,
      earlier:day !== null && day < today, future:day !== null && day > today,
      label:LABELS[status] || 'Unrecognised status: '+status};
  }
  function boardModel(orders,{todayOnly=true,now=Date.now()}={}) {
    const lanes = Object.fromEntries(LANES.map(([key])=>[key,[]]));
    const earlier = [];
    const current = {ready:0,cooked:0,overdue:0,exceptions:0,awaiting:0};
    let future = 0;
    for (const order of orders || []) {
      if (order.is_test === true) continue;
      const item = classify(order,now);
      if (item.lane !== 'closed') {
        if (item.future) future++;
        if (!item.earlier && !item.future) {
          if (item.lane === 'ready' || item.lane === 'delivery') current.ready++;
          else current.awaiting++;
          if (item.lane === 'delivery') current.cooked++;
          if (item.warning === 'overdue') current.overdue++;
          if (item.warning === 'exception') current.exceptions++;
        }
        if (item.earlier) { earlier.push(item); continue; }
      }
      if (todayOnly && (item.future || item.earlier)) continue;
      lanes[item.lane].push(item);
    }
    const sort = (a,b) => (a.time ?? -Infinity) - (b.time ?? -Infinity) ||
      String(a.order.order_ref || a.order.id).localeCompare(String(b.order.order_ref || b.order.id),undefined,{numeric:true});
    for (const list of Object.values(lanes)) list.sort(sort);
    earlier.sort(sort);
    return {lanes,earlier,current,future};
  }

  function createKitchenClient(fetcher) {
    const send = async payload => {
      const response=await fetcher('/admin-api/kitchen-progress',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload),cache:'no-store',signal:AbortSignal.timeout(20000)});
      const data=await response.json();
      if(!response.ok || data.success!==true) throw Error('Kitchen progress could not be confirmed. Refresh and check the order.');
      return data;
    };
    return {
      async list(ids) {
        const rows=[];
        // Even an empty board checks that the gateway is available.
        for(let i=0;i<Math.max(1,ids.length);i+=80) {
          const data=await send({action:'list',orderIds:ids.slice(i,i+80)});
          if(!Array.isArray(data.orders))throw Error('Kitchen progress unavailable');
          rows.push(...data.orders);
        }
        return rows;
      },
      async move(payload) { return (await send(payload)).order; }
    };
  }

  function mount({document, onManage, canConfirmAgreedTime=()=>false, onConfirmAgreedTime, kitchen, now=()=>Date.now(), tick=globalThis.setInterval?.bind(globalThis)}={}) {
    const board = document.getElementById('orders-kanban');
    const table = document.querySelector('.orders-table');
    const empty = document.getElementById('empty');
    const toggle = document.getElementById('orders-kanban-toggle');
    if (!board || !table || !toggle) return null;
    const summary = board.querySelector('[data-kanban-summary]');
    const state = board.querySelector('[data-kanban-state]');
    const laneHost = board.querySelector('[data-kanban-lanes]');
    const earlier = board.querySelector('[data-kanban-earlier]');
    const earlierLabel = earlier.querySelector('summary');
    const earlierHost = earlier.querySelector('[data-earlier-cards]');
    const kitchenToggle=board.querySelector('[data-kitchen-toggle]');
    const kitchenState=board.querySelector('[data-kitchen-state]');
    let orders = [], todayOnly = true, active = false, loadedAt = null, error = false, loading = false;
    let kitchenMode=false, progress=new Map(), kitchenHealthy=false, kitchenError='', busy=false;
    let loadingKitchen=false, generation=0, drag=null, drawDeferred=false, tapPointer=null, settlingDrag=false;
    const visibleOrders=()=>orders.map(o=>reconcileKitchenView(o,progress.get(String(o.id)),kitchenHealthy));
    const currentIds=()=>orders.filter(o=>{
      const i=classify(o,now());
      return o.is_test!==true&&((!i.earlier&&!i.future&&i.time!==null&&['ready','customer'].includes(i.lane))||i.status==='customer_declined_time');
    }).map(o=>String(o.id));
    function progressMatchesOrder(o,p) {
      const i=classify(o,now());
      return p && matchingProgress({...o,kitchenProgress:p},i.status,i.time)===p;
    }
    function canMove(item) {
      return !!(active && kitchen && kitchenHealthy && !settlingDrag && !busy && !error && !loading && !item.earlier && !item.future &&
        ['customer','ready','delivery'].includes(item.lane) && item.progress && Array.isArray(item.progress.items) &&
        item.progress.items.length && progressMatchesOrder(item.order,item.progress));
    }
    async function pollKitchen() {
      if(!active||!kitchen||loadingKitchen||busy||loadedAt===null)return;
      loadingKitchen=true;
      const version=generation;
      try{
        const ids=currentIds(), allowed=new Set(ids);
        const rows=await kitchen.list(ids);
        if(version!==generation||busy||!active)return;
        if(!Array.isArray(rows)||rows.some(p=>!p||!allowed.has(String(p.order_id))||
          !Number.isInteger(p.revision)||p.revision<0||typeof p.token!=='string'||
          !/^[a-f0-9]{32}$/.test(p.token)||!Array.isArray(p.items)))
          throw Error('Invalid kitchen response');
        progress=new Map(rows.map(p=>[String(p.order_id),p]));
        kitchenHealthy=true;kitchenError='';
      }catch(_){
        if(version===generation){kitchenHealthy=false;kitchenError='Kitchen sync unavailable — verify orders and refresh before moving cards.';}
      }finally{
        loadingKitchen=false;
        draw();
        if(version!==generation&&!busy&&active)void pollKitchen();
      }
    }
    function targetFor(item) {return item.lane==='customer'?'ready':item.lane==='ready'?'delivery':'ready';}
    async function moveOrder(id,target,expectedToken,expectedRevision,withdraw=false) {
      const o=visibleOrders().find(x=>String(x.id)===String(id));
      if(!o)return;
      const item=classify(o,now()), p=item.progress;
      if(!canMove(item)||p.token!==expectedToken||p.revision!==expectedRevision)return;
      const action=withdraw&&item.lane==='ready'&&item.authorised&&!p.had_cooked?'withdraw_proceed'
        : !withdraw&&target===targetFor(item)?(item.lane==='customer'?'proceed':target==='delivery'?'mark_cooked':'undo_cooked'):null;
      if(!action)return;
      if(action==='proceed'&&!globalThis.confirm('Proceed with the proposed delivery time without customer acknowledgement? A later decline will put this order on hold.'))return;
      busy=true;generation++;kitchenHealthy=false;kitchenError='Saving cooking progress…';draw();
      try{
        const result=await kitchen.move({action,orderId:id,expectedRevision:p.revision,expectedToken:p.token});
        if(!result||String(result.order_id)!==String(id)||result.token!==p.token||
          result.status!==p.status||instant(result.agreed_time)!==item.time||
          !Number.isInteger(result.revision)||result.revision<p.revision||
          (action==='proceed' ? result.proceed_authorised!==true :
            action==='withdraw_proceed' ? result.proceed_authorised!==false :
            action==='mark_cooked' ? instant(result.cooked_at)===null : result.cooked_at!==null))
          throw Error('Unverified kitchen response');
        progress.set(String(id),result);kitchenError='';
      }catch(_){kitchenError='Cooking update not confirmed. Check the latest order before trying again.';}
      finally{busy=false;draw();void pollKitchen();}
    }
    function setKitchenMode(value) {
      kitchenMode=!!value;
      document.body.classList.toggle('rtk-kitchen-mode',kitchenMode&&active);
      if(kitchenToggle){kitchenToggle.textContent=kitchenMode?'Full board':'Kitchen mode';kitchenToggle.setAttribute('aria-pressed',String(kitchenMode));}
      draw();
    }
    function startDrag(event,item,handle) {
      if(event.button!==0||!canMove(item)||(item.progress.review_required&&item.lane!=='customer')||drag)return;
      const p=item.progress;
      drag={id:item.order.id,token:p.token,revision:p.revision,from:item.lane,pointer:event.pointerId,
        x:event.clientX,y:event.clientY,moved:false,handle,target:null};
      try{handle.setPointerCapture(event.pointerId);}catch(_){drag=null;return;}
    }
    function dragMove(event) {
      if(!drag||event.pointerId!==drag.pointer)return;
      if(!drag.moved&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<8)return;
      if(!drag.moved){
        drag.moved=true;drag.handle.closest('[data-kanban-order]')?.classList.add('kanban-dragging');
        drag.ghost=node('div','Move order','kanban-drag-ghost');
        document.body.append(drag.ghost);
      }
      event.preventDefault();
      drag.ghost.style.transform='translate('+(event.clientX+12)+'px,'+(event.clientY+12)+'px)';
      const lane=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-lane]');
      const intended=drag.from==='ready'?'delivery':'ready';
      drag.target=lane?.dataset.lane===intended?intended:null;
      laneHost.querySelectorAll('[data-lane]').forEach(el=>el.classList.toggle('kanban-drop-target',el.dataset.lane===drag.target));
    }
    function endDrag(event,cancel=false) {
      if(!drag||event.pointerId!==drag.pointer)return;
      if(!cancel&&drag.moved)dragMove(event);
      const d=drag;drag=null;settlingDrag=true;
      d.ghost?.remove();d.handle.closest('[data-kanban-order]')?.classList.remove('kanban-dragging');
      laneHost.querySelectorAll('.kanban-drop-target').forEach(el=>el.classList.remove('kanban-drop-target'));
      try{if(d.handle.hasPointerCapture(d.pointer))d.handle.releasePointerCapture(d.pointer);}catch(_){}
      // Let the native touchend/click sequence finish before replacing the drag source.
      // Detaching the pressed node inside pointerup can suppress subsequent touch clicks.
      globalThis.setTimeout(()=>{
        settlingDrag=false;
        if(!cancel&&d.moved&&d.target)void moveOrder(d.id,d.target,d.token,d.revision);
        if(drawDeferred){drawDeferred=false;draw();}
      },50);
    }
    const node = (tag, text, cls) => {
      const el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      if (cls) el.className = cls;
      return el;
    };
    function makeCard(item, at) {
      const o = item.order;
      const card = node('article',undefined,'kanban-card');
      card.dataset.kanbanOrder = String(o.id);
      if (item.warning) card.dataset.urgency = item.warning;
      const head = node('div',undefined,'kanban-card-head');
      head.append(node('strong',String(o.order_ref || 'RTK-'+String(o.id).slice(0,8))),node('span',String(o.order_type || '').toUpperCase(),'kanban-type'));
      card.append(head);
      if(!kitchenMode)card.append(node('div',o.customers?.full_name || 'Customer unavailable','kanban-customer'));
      const timing = item.time === null ? 'Time not recorded' : timeFmt.format(item.time);
      card.append(node('div',timing,'kanban-time'));
      if (item.time !== null && (item.earlier || item.future || !todayOnly)) card.append(node('div',dayFmt.format(item.time),'kanban-date'));
      card.append(node('div',item.label,'kanban-status'));
      const notificationWarning=notificationAttention(o);
      if(!kitchenMode&&notificationWarning)card.append(node('div',notificationWarning,'kanban-warning'));
      if(item.authorised)card.append(node('div','Staff authorised — customer response outstanding','kanban-pending-ack'));
      if(item.authorised&&instant(o.preferred_time)!==null)card.append(node('div','Originally requested '+timeFmt.format(instant(o.preferred_time)),'kanban-date'));
      if(item.declineException)card.append(node('div',item.progress.had_cooked?'STOP — CUSTOMER DECLINED AFTER COOKING. DO NOT DISPATCH.':'STOP — CUSTOMER DECLINED. DO NOT COOK.','kanban-hold'));
      if(item.declineException&&item.progress.decline_alert_status!=='sent')card.append(node('div','Staff alert not confirmed — contact Admin now','kanban-warning'));
      if(item.lane==='delivery'&&item.progress)card.append(node('div','Cooked at '+timeFmt.format(instant(item.progress.cooked_at)),'kanban-cooked'));
      if(kitchenMode||['ready','delivery'].includes(item.lane)){
        const rows=item.progress?.items||o.order_items||[];
        if(rows.length){
          const list=node('ul',undefined,'kanban-dishes');
          for(const dish of rows){
            const li=node('li',String(dish.qty??'')+' × '+String(dish.name||dish.item_id||'Dish'));
            const modifiers=Array.isArray(dish.modifiers)?dish.modifiers.map(m=>typeof m==='string'?m:(m?.label||m?.name||'')).filter(Boolean).join(', '):'';
            const details=[modifiers,dish.spice!=null?'Spice '+dish.spice:null,dish.item_note].filter(Boolean).join(' · ');
            if(details)li.append(node('div',details,'kanban-dish-detail'));
            list.append(li);
          }
          card.append(list);
        }
        const notes=item.progress?item.progress.notes:o.notes;
        if(notes)card.append(node('p','Order notes: '+String(notes),'kanban-dish-detail'));
      }
      if (item.warning) {
        const mins = item.time === null ? null : Math.ceil((item.time-at)/60000);
        const warning = item.warning === 'exception' ? (item.declineException ? 'Urgent — resolve customer response in Admin' : item.status==='customer_declined_time' ? 'Contact customer — arrange another time or cancel order' : item.missingTime ? 'Check missing date / time' : item.progress?.review_required ? 'Order changed — recheck cooking' : 'Check order status')
          : item.warning === 'overdue' ? (item.earlier ? 'Earlier unresolved — verify fulfilment' : 'Overdue · '+Math.max(0,Math.floor((at-item.time)/60000))+' min')
          : 'Due in '+Math.max(0,mins)+' min';
        card.append(node('div',warning,'kanban-warning'));
      }
      if(canMove(item)){
        const p=item.progress, target=targetFor(item);
        const actions=node('div',undefined,'kanban-kitchen-actions');
        const move=node('button',item.lane==='customer'?'Proceed without acknowledgement':target==='delivery'?(p.review_required?'Confirm cooked after change':'Mark as cooked'):'Undo cooked','btn-small kanban-cook');
        move.type='button';move.dataset.kitchenMove=String(o.id);
        let touchPress=null,touchActivated=false;
        const activate=()=>{
          tapPointer=null;drawDeferred=false;
          void moveOrder(o.id,target,p.token,p.revision);
          draw();
        };
        move.addEventListener('pointerdown',e=>{
          if(e.button!==0)return;
          tapPointer=e.pointerId;
          touchActivated=e.pointerType==='touch';
          if(touchActivated){
            touchPress={id:e.pointerId,x:e.clientX,y:e.clientY,at:Date.now(),moved:false};
          }
          // A refresh must not remove the button before the touch gesture is delivered.
        });
        move.addEventListener('pointermove',e=>{
          if(touchPress?.id===e.pointerId&&Math.hypot(e.clientX-touchPress.x,e.clientY-touchPress.y)>10)touchPress.moved=true;
        });
        move.addEventListener('pointercancel',()=>{touchPress=null;});
        move.addEventListener('pointerup',e=>{
          const press=touchPress;touchPress=null;
          if(e.pointerType!=='touch'||!press||press.id!==e.pointerId||press.moved||
             Math.hypot(e.clientX-press.x,e.clientY-press.y)>10||Date.now()-press.at>1000||
             document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-kitchen-move]')!==move)return;
          // Handle a deliberate touch release, including browsers that suppress
          // their native click after dragging. Suppress the duplicate click.
          touchActivated=true;
          globalThis.setTimeout(activate,50);
        });
        move.setAttribute('aria-label',move.textContent+' '+(o.order_ref||o.id));
        move.addEventListener('click',e=>{if(!touchActivated||e.detail===0)activate();});
        actions.append(move);
        if(item.authorised&&item.lane==='ready'&&!p.had_cooked&&!kitchenMode){
          const withdraw=node('button','Withdraw staff approval','btn-small');
          withdraw.type='button';
          withdraw.addEventListener('click',()=>void moveOrder(o.id,'customer',p.token,p.revision,true));
          actions.append(withdraw);
        }
        if(!p.review_required||item.lane==='customer'){
          const handle=node('button','⋮⋮','kanban-drag-handle');
          handle.type='button';handle.tabIndex=-1;handle.setAttribute('aria-label','Drag '+(o.order_ref||o.id)+' to '+(target==='delivery'?'Ready for delivery':'Ready to cook'));
          handle.title='Hold and drag';handle.dataset.kitchenDrag=String(o.id);
          handle.addEventListener('pointerdown',e=>startDrag(e,item,handle));
          handle.addEventListener('pointermove',dragMove);
          handle.addEventListener('pointerup',e=>endDrag(e));
          handle.addEventListener('pointercancel',e=>endDrag(e,true));
          handle.addEventListener('lostpointercapture',e=>endDrag(e,true));
          actions.append(handle);
        }
        card.append(actions);
      }else if(['ready','delivery'].includes(item.lane)&&!item.earlier&&!item.future&&kitchen){
        card.append(node('p','Cooking action unavailable — check sync, order and time.','kanban-dish-detail'));
      }
      if(kitchenMode)return card;
      if(onConfirmAgreedTime && canConfirmAgreedTime(o)){
        const confirm=node('button','Confirm verbally agreed time','btn-small kanban-agreed-time');
        confirm.type='button';confirm.setAttribute('aria-label','Confirm verbally agreed time '+(o.order_ref||o.id));
        confirm.addEventListener('click',()=>onConfirmAgreedTime(o));
        card.append(confirm);
      }
      const button = node('button','Manage order','btn-small kanban-manage');
      button.type = 'button';
      button.dataset.kanbanManage = String(o.id);
      button.setAttribute('aria-label','Manage '+(o.order_ref || String(o.id)));
      button.addEventListener('click',()=>{showList();onManage(o.id);});
      card.append(button);
      return card;
    }
    function draw() {
      if (!active) return;
      if(drag||settlingDrag||tapPointer!==null){drawDeferred=true;return;}
      const at = now();
      const focused = document.activeElement?.dataset?.kanbanManage;
      const focusedCook=document.activeElement?.dataset?.kitchenMove;
      const model = boardModel(visibleOrders(),{todayOnly:kitchenMode||todayOnly,now:at});
      const {current:c} = model;
      state.textContent = (error ? 'Refresh failed — showing last loaded orders. ' : loading ? 'Refreshing orders… ' : '')
        + (loadedAt === null ? 'Orders have not loaded yet.' : 'Last successful refresh: '+dayFmt.format(loadedAt)+' '+timeFmt.format(loadedAt)+' UK.')
        + (orders.length >= 1000 ? ' The loaded list may be capped; earlier order history could be incomplete.' : '');
      state.dataset.stale = String(error || loadedAt === null);
      if(kitchenState){
        const message=kitchenError||(!kitchen?'Cooking controls unavailable':kitchenHealthy?'Cooking progress synced · refreshes every 10 seconds':'Checking cooking progress…');
        if(kitchenState.textContent!==message)kitchenState.textContent=message;
        kitchenState.dataset.stale=String(!kitchenHealthy);
      }
      summary.textContent = loadedAt === null ? 'Waiting for orders. Do not use this view to confirm service is complete.'
        : 'Today’s service check: '+c.ready+' accepted / unfulfilled · '+c.cooked+' cooked · '+c.overdue+' overdue · '+c.exceptions+' exceptions · '+c.awaiting+' awaiting action. '
          + (model.future ? model.future+' future active order(s). ' : '')
          + 'Refresh and reconcile outstanding orders before ending service.';
      summary.dataset.alert = String(c.overdue > 0 || c.exceptions > 0 || error);
      const fragment = document.createDocumentFragment();
      for(const [key,label] of LANES) {
        const displayed=kitchenMode&&key==='action'?model.lanes[key].filter(i=>i.declineException):model.lanes[key];
        if(kitchenMode&&!['ready','delivery'].includes(key)&&!(key==='action'&&displayed.length))continue;
        const section = node('section',undefined,'kanban-lane');
        section.dataset.lane = key;
        section.append(node('h3',label+' ('+displayed.length+')'));
        const cards = node('div',undefined,'kanban-cards');
        for(const item of displayed) cards.append(makeCard(item,at));
        if (!displayed.length) cards.append(node('p',loadedAt === null ? 'Not loaded' : 'No orders in this lane','kanban-empty'));
        section.append(cards);
        fragment.append(section);
      }
      laneHost.replaceChildren(fragment);
      earlierLabel.textContent = 'Earlier unresolved orders ('+model.earlier.length+') — verify historical fulfilment';
      earlier.hidden = kitchenMode || model.earlier.length === 0;
      earlierHost.replaceChildren(...model.earlier.map(item=>makeCard(item,at)));
      if (focused) Array.from(board.querySelectorAll('[data-kanban-manage]'))
        .find(el=>el.dataset.kanbanManage===focused)?.focus({preventScroll:true});
      if(focusedCook)Array.from(board.querySelectorAll('[data-kitchen-move]')).find(el=>el.dataset.kitchenMove===focusedCook)?.focus({preventScroll:true});
    }
    function showList() {
      active = false;tapPointer=null;drawDeferred=false;setKitchenMode(false);generation++;kitchenHealthy=false;
      board.hidden = true;
      table.hidden = false;
      if (empty) empty.hidden = false;
      toggle.textContent = 'Kanban view';
      toggle.setAttribute('aria-pressed','false');
    }
    function showBoard() {
      active = true;
      board.hidden = false;
      table.hidden = true;
      if (empty) empty.hidden = true;
      toggle.textContent = 'List view';
      toggle.setAttribute('aria-pressed','true');
      draw();void pollKitchen();
    }
    document.addEventListener('pointerup',e=>{
      if(tapPointer!==e.pointerId)return;
      globalThis.setTimeout(()=>{if(tapPointer===e.pointerId){tapPointer=null;if(drawDeferred){drawDeferred=false;draw();}}},450);
    },true);
    document.addEventListener('pointercancel',e=>{
      if(tapPointer!==e.pointerId)return;
      tapPointer=null;if(drawDeferred){drawDeferred=false;draw();}
    },true);
    kitchenToggle?.addEventListener('click',()=>setKitchenMode(!kitchenMode));
    toggle.hidden = false;
    toggle.addEventListener('click',()=>active ? showList() : showBoard());
    tick?.(draw,30000);
    tick?.(pollKitchen,10000);
    return {
      showList, showBoard,
      setOrders(value) { orders = value || []; loadedAt = now(); loading = false; error = false; generation++; kitchenHealthy=false; draw(); void pollKitchen(); },
      setTodayOnly(value) { todayOnly = !!value; draw(); },
      markLoading() { loading = true; draw(); },
      markError() { loading = false; error = true; kitchenHealthy=false; draw(); }
    };
  }
  return {instant,ukDay,classify,boardModel,mount,createKitchenClient,reconcileKitchenView,notificationAttention};
});
