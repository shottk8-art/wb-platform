import {createClient} from 'jsr:@supabase/supabase-js@2';

const url='https://advert-api.wildberries.ru';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day=(d:number)=>new Date(d+3*3600_000).toISOString().slice(0,10);
const okNumber=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const num=(v:unknown)=>okNumber(v)?v:null;
class Incomplete extends Error {}
Deno.serve(async req=>{
 if(req.method!=='POST'||req.headers.has('Origin'))return new Response('Forbidden',{status:403});
 const token=req.headers.get('X-GF-Read-Lease')||'';
 if(!uuid.test(token))return new Response('Forbidden',{status:403});
 const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
 const claim=await admin.rpc('gf_promo_accept_preflight',{p_lease:token});
 if(claim.error||!Array.isArray(claim.data)||claim.data.length!==1)return new Response('Forbidden',{status:403});
 const {id,shop_id}=claim.data[0];
 const snapshot:any={taken_at:new Date().toISOString(),local_day:day(Date.now()),mode:'read_only'};
 let stage='key';
 try{
  const res=await admin.rpc('wb_api_read_key',{p_shop_id:shop_id});
  if(res.error||typeof res.data!=='string')throw new Incomplete('stored_key_unavailable');
  const key=res.data;
  const fragment=key.split('.')[1];
  if(!fragment)throw new Incomplete('key_format');
  const claims=JSON.parse(atob(fragment.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(fragment.length/4)*4,'=')));
  if(!okNumber(claims.s))throw new Incomplete('scope_unknown');
  snapshot.key_read_only=(BigInt(claims.s)&(1n<<30n))!==0n;
  snapshot.key_promotion=(BigInt(claims.s)&(1n<<6n))!==0n;
  if(!snapshot.key_promotion)throw new Incomplete('missing_promotion_scope');
  const read=async(path:string)=>{
   let r;
   try{r=await fetch(url+path,{method:'GET',headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(8000)});}
   catch{throw new Incomplete('wb_unreachable');}
   if(!r.ok){await r.body?.cancel();throw new Incomplete('wb_http_'+r.status);}
   return await r.json();
  };
  // Spend accounting and campaign inventory are independent. Stop on 429;
  // no raw WB responses or access tokens are returned or retained.
  stage='spend';
  const charges=await read('/adv/v1/upd?'+new URLSearchParams({from:day(Date.now()-86400_000),to:snapshot.local_day}));
  if(!Array.isArray(charges)||charges.length>5000)throw new Incomplete('invalid_spend_response');
  const today=new Map<number,number>();
  let cash=0,bonus=0,uncertain=0;
  for(const ch of charges){
   if(typeof ch.updTime!=='string'||!Number.isFinite(Date.parse(ch.updTime))){uncertain++;continue;}
   if(day(Date.parse(ch.updTime))!==snapshot.local_day)continue;
   const type=typeof ch.paymentType==='string'?ch.paymentType.trim().toLowerCase().replace(/ё/g,'е'):'';
   const cents=typeof ch.updSum==='number'?Math.round(ch.updSum*100):NaN;
   if(!Number.isSafeInteger(cents)||cents<0||!okNumber(ch.advertId)||!ch.advertId){uncertain++;continue;}
   if(['баланс','счет'].includes(type))cash+=cents;
   else if(['бонусы','промобонусы','кэшбэк','кешбэк'].includes(type))bonus+=cents;
   else {if(cents)uncertain++;continue;}
   today.set(ch.advertId,(today.get(ch.advertId)||0)+cents);
  }
  snapshot.known_cash_today=cash/100;
  snapshot.known_bonus_today=bonus/100;
  snapshot.uncertain_charges=uncertain;
  stage='inventory';
  const index=await read('/adv/v1/promotion/count');
  if(!Array.isArray(index?.adverts))throw new Incomplete('invalid_campaign_list');
  const scheduled=new Set<number>(),active=new Set<number>();
  const settings=await admin.from('wb_operator_settings').select('campaigns').eq('shop_id',shop_id).maybeSingle();
  if(settings.error)throw new Incomplete('campaign_settings_unavailable');
  const targets=new Set<number>((settings.data?.campaigns||[]).map((x:any)=>Number(x.id)).filter((id:number)=>okNumber(id)&&id>0));
  for(const g of index.adverts){
    if(!Array.isArray(g.advert_list)||!Number.isSafeInteger(g.status))throw new Incomplete('partial_campaign_list');
    for(const a of g.advert_list){
      if(!okNumber(a.advertId)||!a.advertId)throw new Incomplete('invalid_campaign_id');
      if(g.status===9){active.add(a.advertId);targets.add(a.advertId);}
      if(g.status===4)scheduled.add(a.advertId);
    }
  }
  snapshot.active_ids=[...active].sort((a,b)=>a-b);
  snapshot.ready_ids=[...scheduled].sort((a,b)=>a-b);
  if(targets.size>50)throw new Incomplete('campaign_limit_requires_pagination');
  stage='campaigns';
  const response=await read('/api/advert/v3/adverts?advertIds='+[...targets].join(','));
  if(!Array.isArray(response?.adverts)||response.next)throw new Incomplete('partial_campaign_details');
  const cards=response.adverts.map((a:any)=>{
    const s=a.settings||{};
    return {id:num(a.id??a.advertId),status:num(a.status),payment_type:s.paymentType??s.payment_type??null,
      nm_ids:Array.isArray(a.nms??a.nm_settings)?(a.nms??a.nm_settings).map((n:any)=>num(n.nmId??n.nm_id)).filter((id:any)=>id!==null):[],
      charges_today:(today.get(a.id??a.advertId)||0)/100};
  });
  snapshot.campaigns=cards;
  if([...active].some(id=>!cards.some((a:any)=>a.id===id&&a.status===9)))throw new Incomplete('active_campaign_mismatch');
  stage='limits';
  const cpc=cards.filter((a:any)=>a.status===9&&a.payment_type==='cpc').map((a:any)=>a.id);
  if(cpc.length){
   const lr=await read('/api/advert/v0/daily-limits?advertIds='+cpc.join(','));
   if(!Array.isArray(lr?.adverts))throw new Incomplete('invalid_daily_limits');
   snapshot.cpc_limits=lr.adverts.map((x:any)=>({id:num(x.advertId),enabled:x.enabled===true,
     limit_kopecks:num(x.dailyLimit),spent_kopecks:num(x.spentToday),carry_over:x.carryOverEnabled===true,
     required_kopecks:num(x.requiredLimit),valid:x.valid===true,currency:x.currency==='RUB'?'RUB':null}));
   if(cpc.some((id:number)=>!snapshot.cpc_limits.some((x:any)=>x.id===id)))throw new Incomplete('missing_cpc_limit');
  } else snapshot.cpc_limits=[];
  snapshot.status='complete';
 }catch(e){snapshot.status='blocked';snapshot.stage=stage;snapshot.reason=e instanceof Incomplete?e.message:'unexpected_shape';}
 const saved=await admin.from('gf_promo_preflight').update({phase:'done',result:snapshot,finished_at:new Date().toISOString()}).eq('id',id).eq('phase','reading');
 return new Response(null,{status:saved.error?500:204});
});
