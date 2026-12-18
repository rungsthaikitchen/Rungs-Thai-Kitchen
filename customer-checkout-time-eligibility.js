(function(root){
'use strict';
function create(context){
function toYMD(d){
  const pad = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}

function parseHm(dateRef, hm){ // "HH:MM" -> Date on same Y/M/D
  const [h,m] = hm.split(':').map(Number);
  const d = new Date(dateRef);
  d.setHours(h, m, 0, 0);
  return d;
}

function roundTo5Min(d){
  const ms = 5 * 60 * 1000;
  return new Date(Math.ceil(d.getTime() / ms) * ms);
}

function withinOpenHours(d){
  // day
  if (!context.OPEN_DAYS.includes(d.getDay())) return false;
  // time
  const start = parseHm(d, context.OPEN_WINDOW.start);
  const end   = parseHm(d, context.OPEN_WINDOW.end);
  return d >= start && d <= end;
}

function isClosedDate(d){
  const ymd = toYMD(d);

  if (context.CLOSED_DATES.includes(ymd)) return true;

  for (const r of context.CLOSED_RANGES){
    const rs = new Date(r.start);
    const re = new Date(r.end);

    // Blackout end times are exclusive:
    // 18:00–18:30 closes 18:00 through 18:25.
    if (d >= rs && d < re) return true;
  }

  return false;
}

function isFullyBooked(d) {
  return context.FULLY_BOOKED.some(win =>
    d >= win.start && d < win.end
  );
}

function isAllowed(dt){
  // BEGIN festive-service-date-rules
  if (root?.RTKServiceDateRules && !root.RTKServiceDateRules.slotAllowed(dt)) return false;
  // END festive-service-date-rules
  if (!withinOpenHours(dt) || isClosedDate(dt) || isFullyBooked(dt)) return false;
  if(context.checkoutAvailability.hints)return context.checkoutAvailability.hints.get(dt.toISOString())===true;
  return context.canBasketFitInSlot(dt);
}

function isAllowedForAlternativeFulfilment(dt) {
  return isAllowed(dt);
}

function nextAllowed(from) {
  // walk forward in 5-minute steps until we find an allowed slot (cap at +30 days)
  const cap = new Date(from);
  cap.setDate(cap.getDate() + 30);

  let t = new Date(from);
  t = roundTo5Min(t);

  while (t <= cap) {
    if (isAllowed(t)) return t;
    t = new Date(t.getTime() + 5 * 60 * 1000);
  }

  return null;
}

async function nextAlternativeFulfilment(from) {
  const cap = new Date(from);
  cap.setDate(cap.getDate() + 30);

  let t = roundTo5Min(new Date(from));

  let loadedDateKey = null;

  while (t <= cap) {
    const dateKey = toYMD(t);

    // The kitchen production map is date-specific.
    // Reload it whenever the search crosses onto another day.
    if (dateKey !== loadedDateKey) {
      await context.refreshKitchenSlotMap(t);
      loadedDateKey = dateKey;
    }

    if (isAllowedForAlternativeFulfilment(t)) {
      return t;
    }

    t = new Date(
      t.getTime() + 5 * 60 * 1000
    );
  }

  return null;
}
return {toYMD,parseHm,roundTo5Min,withinOpenHours,isClosedDate,isFullyBooked,isAllowed,isAllowedForAlternativeFulfilment,nextAllowed,nextAlternativeFulfilment};
}
if(typeof module==='object'&&module.exports)module.exports={create};
if(root)root.RTKCheckoutTimeEligibility={create};
})(typeof window!=='undefined'?window:null);
