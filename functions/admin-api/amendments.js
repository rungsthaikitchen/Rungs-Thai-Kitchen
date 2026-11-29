import cloudflareAccessPlugin from '../../_vendor/cloudflare-access/index.mjs';

export function createHandler({validate=cloudflareAccessPlugin,fetch=globalThis.fetch}={}){
 return async context=>{
  const {env,request}=context;
  const json=(body,status)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  const host=new URL(request.url).hostname;
  const production=['rungsthaikitchen.co.uk','www.rungsthaikitchen.co.uk'].includes(host);
  const legacyEnabled=env.LEGACY_AMENDMENTS==='enabled'&&(production||!!env.RTK_ORDER_BACKEND_URL);
  if(request.method==='GET')return json({legacyEnabled},200);
  const allowed=(env.MASTER_WOK_REVIEW_ADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.MASTER_WOK_REVIEW_ACCESS_DOMAIN||'')||
   !env.MASTER_WOK_REVIEW_ACCESS_AUD||!allowed.length||!env.RTK_PROXY_SECRET||
   (env.MASTER_WOK_REVIEW_ADMIN_SECRET||'').length<32)
   return json({error:'Review access is not configured'},503);
  if(request.method!=='POST')return json({error:'Method not allowed'},405);
  // A browser-supplied identity header is insufficient. Validate its signed
  // Access assertion for this specific application before forwarding any PII.
  try{return await validate({domain:env.MASTER_WOK_REVIEW_ACCESS_DOMAIN,aud:env.MASTER_WOK_REVIEW_ACCESS_AUD})({
   ...context,next:async()=>{
    const email=context.data?.cloudflareAccess?.JWT?.payload?.email;
    if(typeof email!=='string'||!allowed.includes(email.toLowerCase()))return json({error:'Forbidden'},403);
    if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Invalid origin'},403);
    if(!production&&!env.RTK_ORDER_BACKEND_URL)
     return json({error:'Preview review backend is not configured'},503);
    let raw=await request.text();
    if(new TextEncoder().encode(raw).length>4096)return json({error:'Request too large'},413);
    const payload=JSON.parse(raw);
    const readingContacts=payload?.action==='read_contacts';
    const isolatedContactRehearsal=host==='rtk-legacy-amendments-staging.pages.dev' &&
      env.RTK_ORDER_BACKEND_URL?.replace(/\/$/,'')==='https://legacy-amendments-hosted-rehearsal-master-wok-staging.up.railway.app';
    const legacy=payload?.scheduler==='LEGACY';
    if(readingContacts?!(production||isolatedContactRehearsal):(legacy?!legacyEnabled:env.MASTER_WOK_PAYMENTS!=='enabled'))return json({error:'Order amendments are disabled'},503);
    const actions=legacy?['amend_read','amend_preview','amend_save']:['amend_read','amend_preview','amend_save','amend_confirm_time'];
    if(!readingContacts&&!actions.includes(payload?.action))return json({error:'Invalid amendment action'},400);
    const {scheduler,...fields}=payload;
    raw=JSON.stringify({...fields,staffActor:email});
    const response=await fetch(new URL(readingContacts?'/admin-order-contacts':legacy?'/admin-legacy-amendments':'/admin-payments',env.RTK_ORDER_BACKEND_URL||'https://order-backend-production.up.railway.app'),{
     method:'POST',headers:{'Content-Type':'application/json','x-rtk-proxy-secret':env.RTK_PROXY_SECRET,
      'x-rtk-review-admin-secret':env.MASTER_WOK_REVIEW_ADMIN_SECRET, 'x-rtk-review-actor':email},
     body:raw,redirect:'manual',signal:AbortSignal.timeout(25000)});
    if(response.status>=300&&response.status<400)throw Error('REDIRECT_REFUSED');
    return new Response(await response.text(),{status:response.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
   }
  });}catch(_){return json({error:'Order amendments are unavailable. Please refresh.'},503);}
 };
}
export const onRequest=createHandler();
