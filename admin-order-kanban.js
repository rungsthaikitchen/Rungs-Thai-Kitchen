// A read-only operational view of the same orders already loaded by Admin.
// Order actions remain in the existing list and use the existing guarded flows.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RTKOrderKanban = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const CLOSED = new Set(['completed', 'cancelled', 'declined', 'rejected', 'customer_declined_time', 'refunded']);
  const READY = new Set(['accepted', 'confirmed', 'customer_accepted_time', 'preparing', 'ready', 'out_for_delivery']);
  const LABELS = {
    pending:'New order', proposed:'Awaiting customer response', accepted:'Accepted by RTK',
    confirmed:'Confirmed', customer_accepted_time:'Accepted by customer',
    preparing:'Preparing', ready:'Ready', out_for_delivery:'Out for delivery',
    completed:'Completed', cancelled:'Cancelled', declined:'Declined by RTK',
    rejected:'Rejected', customer_declined_time:'Customer declined time', refunded:'Refunded'
  };
  const LANES = [
    ['action','Awaiting RTK'], ['customer','Awaiting customer'], ['ready','Ready to cook / fulfil'], ['closed','Closed']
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
  function classify(order, now = Date.now()) {
    const status = String(order.status || 'pending').toLowerCase();
    const lane = CLOSED.has(status) ? 'closed' : READY.has(status) ? 'ready'
      : status === 'proposed' ? 'customer' : 'action';
    const fields = status === 'customer_accepted_time' ? ['confirmed_time','proposed_time']
      : status === 'proposed' ? ['proposed_time']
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
    let warning = null;
    if (lane !== 'closed') {
      if (missingTime || unknownStatus) warning = 'exception';
      else if (lane === 'ready' && time <= now) warning = 'overdue';
      else if (lane === 'ready' && time - now <= 20*60*1000) warning = 'soon';
    }
    return {order,status,lane,time,day,warning,missingTime,unknownStatus,
      earlier:day !== null && day < today, future:day !== null && day > today,
      label:LABELS[status] || 'Unrecognised status: '+status};
  }
  function boardModel(orders,{todayOnly=true,now=Date.now()}={}) {
    const lanes = Object.fromEntries(LANES.map(([key])=>[key,[]]));
    const earlier = [];
    const current = {ready:0,overdue:0,exceptions:0,awaiting:0};
    let future = 0;
    for (const order of orders || []) {
      if (order.is_test === true) continue;
      const item = classify(order,now);
      if (item.lane !== 'closed') {
        if (item.future) future++;
        if (!item.earlier && !item.future) {
          if (item.lane === 'ready') current.ready++;
          else current.awaiting++;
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

  function mount({document, onManage, now=()=>Date.now(), tick=globalThis.setInterval?.bind(globalThis)}={}) {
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
    let orders = [], todayOnly = true, active = false, loadedAt = null, error = false, loading = false;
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
      card.append(head,node('div',o.customers?.full_name || 'Customer unavailable','kanban-customer'));
      const timing = item.time === null ? 'Time not recorded' : timeFmt.format(item.time);
      card.append(node('div',timing,'kanban-time'));
      if (item.time !== null && (item.earlier || item.future || !todayOnly)) card.append(node('div',dayFmt.format(item.time),'kanban-date'));
      card.append(node('div',item.label,'kanban-status'));
      if (item.warning) {
        const mins = item.time === null ? null : Math.ceil((item.time-at)/60000);
        const warning = item.warning === 'exception' ? (item.missingTime ? 'Check missing date / time' : 'Check order status')
          : item.warning === 'overdue' ? (item.earlier ? 'Earlier unresolved — verify fulfilment' : 'Overdue · '+Math.max(0,Math.floor((at-item.time)/60000))+' min')
          : 'Due in '+Math.max(0,mins)+' min';
        card.append(node('div',warning,'kanban-warning'));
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
      const at = now();
      const focused = document.activeElement?.dataset?.kanbanManage;
      const model = boardModel(orders,{todayOnly,now:at});
      const {current:c} = model;
      state.textContent = (error ? 'Refresh failed — showing last loaded orders. ' : loading ? 'Refreshing orders… ' : '')
        + (loadedAt === null ? 'Orders have not loaded yet.' : 'Last successful refresh: '+dayFmt.format(loadedAt)+' '+timeFmt.format(loadedAt)+' UK.')
        + (orders.length >= 1000 ? ' The loaded list may be capped; earlier order history could be incomplete.' : '');
      state.dataset.stale = String(error || loadedAt === null);
      summary.textContent = loadedAt === null ? 'Waiting for orders. Do not use this view to confirm service is complete.'
        : 'Today’s service check: '+c.ready+' accepted / unfulfilled · '+c.overdue+' overdue · '+c.exceptions+' exceptions · '+c.awaiting+' awaiting action. '
          + (model.future ? model.future+' future active order(s). ' : '')
          + 'Refresh and reconcile outstanding orders before ending service.';
      summary.dataset.alert = String(c.overdue > 0 || c.exceptions > 0 || error);
      const fragment = document.createDocumentFragment();
      for(const [key,label] of LANES) {
        const section = node('section',undefined,'kanban-lane');
        section.dataset.lane = key;
        section.append(node('h3',label+' ('+model.lanes[key].length+')'));
        const cards = node('div',undefined,'kanban-cards');
        for(const item of model.lanes[key]) cards.append(makeCard(item,at));
        if (!model.lanes[key].length) cards.append(node('p',loadedAt === null ? 'Not loaded' : 'No orders in this lane','kanban-empty'));
        section.append(cards);
        fragment.append(section);
      }
      laneHost.replaceChildren(fragment);
      earlierLabel.textContent = 'Earlier unresolved orders ('+model.earlier.length+') — verify historical fulfilment';
      earlier.hidden = model.earlier.length === 0;
      earlierHost.replaceChildren(...model.earlier.map(item=>makeCard(item,at)));
      if (focused) Array.from(board.querySelectorAll('[data-kanban-manage]'))
        .find(el=>el.dataset.kanbanManage===focused)?.focus({preventScroll:true});
    }
    function showList() {
      active = false;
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
      draw();
    }
    toggle.hidden = false;
    toggle.addEventListener('click',()=>active ? showList() : showBoard());
    tick?.(draw,30000);
    return {
      showList, showBoard,
      setOrders(value) { orders = value || []; loadedAt = now(); loading = false; error = false; draw(); },
      setTodayOnly(value) { todayOnly = !!value; draw(); },
      markLoading() { loading = true; draw(); },
      markError() { loading = false; error = true; draw(); }
    };
  }
  return {instant,ukDay,classify,boardModel,mount};
});
