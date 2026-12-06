import {ApiError,validateShopId} from './core.ts';

const cfgColumns='enabled,target_margin,campaigns,updated_at';
const runColumns='id,window_end,created_at,cards';
const number=(v:unknown,min:number,max:number,integer=false)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max&&(!integer||Number.isSafeInteger(v));
const id=(v:unknown)=>typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v);
const day=(v:unknown)=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export function operatorSettings(body:any){
 const invalid=()=>new ApiError(400,'Проверь настройки: до 20 уникальных кампаний, корректные ID, маржа 0–50% и единый набор исходной экономики.');
 if(typeof body.enabled!=='boolean'||!number(body.target_margin,0,.5)||!Array.isArray(body.campaigns)||
    body.campaigns.length>20||(body.enabled&&body.campaigns.length===0))throw invalid();
 const seen=new Set<string>();
 const campaigns=body.campaigns.map((r:any)=>{
   if(!r||!id(r.id)||!id(r.nm_id)||seen.has(r.id)||typeof r.composition_verified!=='boolean')throw invalid();
   seen.add(r.id);
   const row={id:r.id,nm_id:r.nm_id,composition_verified:r.composition_verified};
   if([r.revenue,r.before_ads,r.cohort_orders,r.cohort_buyouts,r.economics_date].every(v=>v==null))return row;
   if(!number(r.revenue,0.01,1e8)||!number(r.before_ads,-1e8,1e8)||
      !number(r.cohort_orders,1,1e7,true)||!number(r.cohort_buyouts,0,r.cohort_orders,true)||!day(r.economics_date))throw invalid();
   return {...row,revenue:r.revenue,before_ads:r.before_ads,cohort_orders:r.cohort_orders,cohort_buyouts:r.cohort_buyouts,economics_date:r.economics_date};
 }).sort((a:any,b:any)=>a.id.localeCompare(b.id));
 return {enabled:body.enabled,target_margin:body.target_margin,campaigns};
}
export async function operatorAction(admin:any,shop:any,userId:string,body:any){
 if(shop.owner_id!==userId)throw new ApiError(403,'Теневой режим доступен только владельцу магазина');
 const shopId=shop.id;
 const access=await admin.from('wb_operator_access').select('shop_id').eq('shop_id',shopId).eq('user_id',userId).maybeSingle();
 if(access.error||access.data?.shop_id!==shopId)throw new ApiError(403,'Теневой режим не открыт для этого аккаунта и магазина');
 const error=()=>new ApiError(500,'Не удалось прочитать или сохранить журнал рекомендаций');
 const latest=async()=>{
  const {data,error:e}=await admin.from('wb_operator_runs').select(runColumns)
   .eq('shop_id',shopId).eq('owner_id',userId).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(e)throw error();return data;
 };
 if(body.action==='operator_config'){
  const value=operatorSettings(body);
  if(value.enabled){
   const [{data:connected,error:c},{data:eligible,error:q}]=await Promise.all([
    admin.from('wb_api_connections').select('expires_at').eq('shop_id',shopId).maybeSingle(),
    admin.rpc('app_shop_section_enabled',{p_shop_id:shopId,p_section:'daily'}),
   ]);
   if(c||q)throw error();
   if(!connected||connected.expires_at&&new Date(connected.expires_at)<=new Date())throw new ApiError(409,'Нужен действующий API WB');
   if(eligible!==true)throw new ApiError(409,'Для магазина не включён источник дневных данных WB');
  }
  const {error:e}=await admin.from('wb_operator_settings').upsert({shop_id:shopId,owner_id:userId,...value,updated_at:new Date().toISOString()},{onConflict:'shop_id'});
  if(e)throw error();
 }
 if(body.action==='operator_run'){
  const {data,error:e}=await admin.rpc('wb_operator_build',{p_shop:shopId,p_owner:userId});
  if(e)throw error();
  if(data?.status!=='complete')return {state:data?.status||'unavailable'};
 }
 if(body.action==='operator_review'){
  const run=await latest(),run_id=validateShopId(body.run_id);
  if(!id(body.campaign)||!['keep','investigate','reject'].includes(body.verdict)
    ||typeof body.note!=='string'||body.note.length>500)throw new ApiError(400,'Некорректная запись решения');
  if(!run||run.id!==run_id||!run.cards?.some((r:any)=>r.campaign===body.campaign))throw new ApiError(409,'Срез изменился, обнови журнал');
  // Immutable first review. A duplicate is never silently substituted.
  const {error:e}=await admin.from('wb_operator_reviews').insert({run_id,campaign_id:body.campaign,owner_id:userId,verdict:body.verdict,note:body.note.trim()});
  if(e?.code==='23505')throw new ApiError(409,'Решение уже записано, обнови журнал');
  if(e)throw error();
 }
 const historyId=body.action==='operator_history'?validateShopId(body.run_id):null;
 const selected=async()=>{
  if(!historyId)return latest();
  const {data,error:e}=await admin.from('wb_operator_runs').select(runColumns)
   .eq('shop_id',shopId).eq('owner_id',userId).eq('id',historyId).maybeSingle();
  if(e)throw error();
  if(!data)throw new ApiError(404,'Срез не найден');
  return data;
 };
 const [settings,run]=await Promise.all([
  admin.from('wb_operator_settings').select(cfgColumns).eq('shop_id',shopId).eq('owner_id',userId).maybeSingle(),
  selected(),
 ]);
 if(settings.error)throw error();
 let reviews=[],history=[];
 if(run){
  const [result,trail]=await Promise.all([
   admin.from('wb_operator_reviews').select('campaign_id,verdict,note,created_at').eq('run_id',run.id).eq('owner_id',userId),
   admin.from('wb_operator_runs').select('id,window_end,created_at').eq('shop_id',shopId).eq('owner_id',userId)
    .order('created_at',{ascending:false}).limit(14),
  ]);
  if(result.error||trail.error)throw error();
  reviews=result.data||[];history=trail.data||[];
 }
 return {settings:settings.data||{enabled:false,target_margin:.10,campaigns:[]},run,reviews,history,archived:!!historyId};
}
