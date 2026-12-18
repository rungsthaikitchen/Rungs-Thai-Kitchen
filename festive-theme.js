(function(root){
'use strict';
function londonDate(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}
function isFestive(now=new Date()){
 const date=londonDate(now);
 return date>='2026-12-18'&&date<='2027-01-02';
}
function mount(win,doc){
 const notice=doc.getElementById('festive-notice');
 if(!notice||!isFestive())return;
 notice.hidden=false;
 const dialog=doc.getElementById('festive-hours-dialog');
 const link=doc.getElementById('festive-hours-link');
 const close=doc.getElementById('festive-hours-close');
 if(dialog&&link&&typeof dialog.showModal==='function'){
  link.addEventListener('click',e=>{e.preventDefault();dialog.showModal();close.focus();});
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>link.focus());
 }
 const canvas=doc.getElementById('festive-snow');
 const button=doc.getElementById('festive-snow-toggle');
 const motion=win.matchMedia('(prefers-reduced-motion: reduce)');
 if(!canvas||!button||!canvas.getContext)return;
 const ctx=canvas.getContext('2d');
 if(!ctx)return;
 let enabled=true, frame=null, flakes=[],w=0,h=0, previous=0;
 try{enabled=win.sessionStorage.getItem('rtk-festive-snow')!=='off';}catch(_){}
 function resize(){
  const ratio=Math.min(win.devicePixelRatio||1,1.5);
  w=win.innerWidth;h=win.innerHeight;
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  ctx.setTransform(ratio,0,0,ratio,0,0);
  flakes=Array.from({length:Math.min(86,Math.max(22,Math.floor(w/14)))},()=>({
    x:Math.random()*w,y:Math.random()*h,r:0.8+Math.random()*2.1,s:22+Math.random()*44,d:7+Math.random()*12
  }));
 }
 function paused(){
  return !enabled||motion.matches||doc.hidden||doc.body.classList.contains('menu-open')||
    doc.getElementById('checkout-modal')?.style.display==='flex'||dialog?.open;
 }
 function stop(){
  if(frame!==null)win.cancelAnimationFrame(frame);
  frame=null;previous=0;canvas.hidden=true;ctx.clearRect(0,0,w,h);
 }
 function tick(now){
  frame=null;
  if(paused()){stop();return;}
  const dt=previous?Math.min((now-previous)/1000,0.05):0;
  previous=now;ctx.clearRect(0,0,w,h);
  ctx.fillStyle='rgba(255,255,255,.87)';
  for(const f of flakes){
   f.y+=f.s*dt;f.x+=Math.sin(f.y/45)*f.d*dt;
   if(f.y>h+5){f.y=-5;f.x=Math.random()*w;}
   if(f.x>w+5)f.x=-5;
   if(f.x< -5)f.x=w+5;
   ctx.beginPath();ctx.arc(f.x,f.y,f.r,0,Math.PI*2);ctx.fill();
  }
  frame=win.requestAnimationFrame(tick);
 }
 function sync(){
  button.hidden=motion.matches;
  button.setAttribute('aria-pressed',String(enabled&&!motion.matches));
  button.textContent=enabled?'❄ Snow: On':'❄ Snow: Off';
  if(paused()){stop();return;}
  canvas.hidden=false;
  if(frame===null)frame=win.requestAnimationFrame(tick);
 }
 button.addEventListener('click',()=>{
  enabled=!enabled;
  try{win.sessionStorage.setItem('rtk-festive-snow',enabled?'on':'off');}catch(_){}
  sync();
 });
 win.addEventListener('resize',resize,{passive:true});
 doc.addEventListener('visibilitychange',sync);
 motion.addEventListener?.('change',sync);
 dialog?.addEventListener('close',sync);
 link?.addEventListener('click',sync);
 const observer=new win.MutationObserver(sync);
 observer.observe(doc.body,{attributes:true,attributeFilter:['class']});
 const checkout=doc.getElementById('checkout-modal');
 if(checkout)observer.observe(checkout,{attributes:true,attributeFilter:['style']});
 resize();sync();
}
if(typeof module==='object'&&module.exports)module.exports={isFestive,londonDate,mount};
if(root)root.addEventListener('DOMContentLoaded',()=>mount(root,root.document),{once:true});
})(typeof window==='undefined'?null:window);
