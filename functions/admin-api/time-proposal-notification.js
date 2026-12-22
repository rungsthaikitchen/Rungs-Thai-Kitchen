import cloudflareAccessPlugin from '../../_vendor/cloudflare-access/index.mjs';

// Like the existing amendments/payment gateways: signed Access JWT,
// explicit staff allowlist, same-origin POST, no client-provided identity,
// and no preview fallback to production.
export function createHandler({validate=cloudflareAccessPlugin,fetch=globalThis.fetch}={}) {
 return async context=>{
  const {env,request}=context;
  const json=(body,status)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  if(request.method!=='POST')return json({error:'Method not allowed'},405);
  const origin=new URL(request.url).origin;
  const production=['rungsthaikitchen.co.uk','www.rungsthaikitchen.co.uk'].includes(new URL(request.url).hostname);
  const allowed=(env.MASTER_WOK_REVIEW_ADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.MASTER_WOK_REVIEW_ACCESS_DOMAIN||'')||
     !env.MASTER_WOK_REVIEW_ACCESS_AUD||!allowed.length||!env.RTK_PROXY_SECRET||
     (env.MASTER_WOK_REVIEW_ADMIN_SECRET||'').length<32)
   return json({error:'Admin access is not configured'},503);
  if(request.headers.get('origin')!==origin)return json({error:'Invalid origin'},403);
  if(!production&&!env.RTK_ORDER_BACKEND_URL)return json({error:'Preview proposal notification backend is not configured'},503);
  let target;
  try {
   target=new URL('/admin-time-proposal-notification',env.RTK_ORDER_BACKEND_URL||'https://order-backend-production.up.railway.app');
   if(target.protocol!=='https:'||target.username||target.password||
     (!production&&target.hostname==='order-backend-production.up.railway.app'))
    return json({error:'Preview proposal notification backend must be isolated'},503);
  }catch(_){return json({error:'Proposal notification backend unavailable'},503);}
  try{return await validate({domain:env.MASTER_WOK_REVIEW_ACCESS_DOMAIN,aud:env.MASTER_WOK_REVIEW_ACCESS_AUD})({
   ...context,next:async()=>{
    const email=context.data?.cloudflareAccess?.JWT?.payload?.email;
    if(typeof email!=='string'||!allowed.includes(email.toLowerCase()))return json({error:'Forbidden'},403);
    const raw=await request.text();
    if(new TextEncoder().encode(raw).length>4096)return json({error:'Request too large'},413);
    let payload;
    try{payload=JSON.parse(raw);}catch(_){return json({error:'Invalid JSON'},400);}
    if(!payload||!['notify','confirmed','declined','cancel_order'].includes(payload.action))
      return json({error:'Invalid notification'},400);
    const fields=payload.action==='notify'?'action,orderId,proposedTime':
      payload.action==='cancel_order'?'action,customerMessage,expectedStatus,internalReason,orderId':'action,orderId';
    if(Object.keys(payload).sort().join(',')!==fields)
      return json({error:'Invalid notification'},400);
    if(payload.action==='cancel_order'&&(
      !['pending','proposed','confirmed','accepted','customer_accepted_time','customer_declined_time'].includes(payload.expectedStatus)||
      [payload.internalReason,payload.customerMessage].some(v=>typeof v!=='string'||[...v].length>300||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v))))
      return json({error:'Invalid cancellation details'},400);
    const response=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json',
     'x-rtk-proxy-secret':env.RTK_PROXY_SECRET,'x-rtk-review-admin-secret':env.MASTER_WOK_REVIEW_ADMIN_SECRET,
     'x-rtk-review-actor':email.toLowerCase()},body:JSON.stringify(payload),redirect:'manual',signal:AbortSignal.timeout(45000)});
    if(response.status>=300&&response.status<400)throw Error('REDIRECT_REFUSED');
    return new Response(await response.text(),{status:response.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
   }
  });}catch(_){return json({error:'Proposal notification unavailable. Contact the customer before retrying.'},503);}
 };
}
export const onRequest=createHandler();
