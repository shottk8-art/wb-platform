(function(){
 const link=document.getElementById('ownerGoalsLink');
 if(!link)return;
 let epoch=0;
 async function verify(){
  const mark=++epoch;link.hidden=true;
  try{
   const session=await window.WBAuth?.getSession?.(),cfg=window.WB_CONFIG;
   if(mark!==epoch||!session?.access_token||!cfg?.SUPABASE_URL||!cfg.SUPABASE_ANON_KEY)return;
   const r=await fetch(cfg.SUPABASE_URL+'/functions/v1/owner-goals',{
     method:'POST',cache:'no-store',signal:AbortSignal.timeout(8000),
     headers:{Authorization:'Bearer '+session.access_token,apikey:cfg.SUPABASE_ANON_KEY,'Content-Type':'application/json'},
     body:JSON.stringify({action:'list'}),
   });
   if(mark===epoch&&r.ok)link.hidden=false;
   await r.body?.cancel();
  }catch{/* Optional navigation stays hidden when the owner check is unavailable. */}
 }
 window.supabaseClient?.auth?.onAuthStateChange?.((evt)=>{
   if(evt==='SIGNED_OUT'){epoch++;link.hidden=true;}
   if(evt==='SIGNED_IN')setTimeout(verify,0);
 });
 void verify();
})();
