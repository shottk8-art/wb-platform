import {createClient} from 'jsr:@supabase/supabase-js@2';

const allowed='https://wb-platform.netlify.app';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
class ApiError extends Error {
 readonly code:number;
 constructor(code:number,message:string){super(message);this.code=code;}
}
const bad=(m:string)=>new ApiError(400,m);

export function credentialInfo(value:unknown){
 if(typeof value!=='string'||value.length<70||value.length>10000||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(value))throw bad('Вставь токен WB целиком.');
 let claims;
 try{
  const s=value.split('.')[1]; claims=JSON.parse(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')));
 }catch{throw bad('Не удалось прочитать формат токена WB.');}
 if(!Number.isSafeInteger(claims.exp)||claims.exp*1000<=Date.now()||claims.exp*1000>8.64e15)throw bad('Срок действия ключа истёк или не указан.');
 if(claims.acc!==3)throw bad('Выбери тип «Персональный».');
 if(!Number.isSafeInteger(claims.s)||claims.s<0)throw bad('WB не указал права токена.');
 const bits=BigInt(claims.s);
 if((bits&(1n<<30n))!==0n)throw bad('Этот токен только для чтения. Нужен токен с записью.');
 // A single category. Reject extra known and unknown scope bits rather than
 // enrolling a key able to access finances, media content, or other APIs.
 if(bits!==(1n<<6n))throw bad('Для этого подключения выбери только категорию «Продвижение».');
 return {key:value,expiresAt:new Date(claims.exp*1000).toISOString()};
}
Deno.serve(async(req)=>{
 const origin=req.headers.get('Origin');
 const headers={
  ...(origin===allowed?{'Access-Control-Allow-Origin':allowed}:{}),
  'Access-Control-Allow-Headers':'authorization, apikey, content-type',
  'Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin',
  'Content-Type':'application/json',
 };
 const send=(body:unknown,code=200)=>new Response(JSON.stringify(body),{status:code,headers});
 if(origin&&origin!==allowed)return send({error:'Недоступно'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return send({error:'Метод не поддерживается'},405);
 try {
  const auth=req.headers.get('Authorization')||'';
  if(!/^Bearer\s+\S+$/.test(auth))throw new ApiError(401,'Войди в платформу.');
  const server=Deno.env.get('SUPABASE_URL')!;
  const user=createClient(server,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:login,error:authError}=await user.auth.getUser();
  if(authError||!login.user)throw new ApiError(401,'Войди в платформу.');
  const reqBody=await req.text();if(reqBody.length>12000)throw bad('Слишком большой запрос.');
  let body;try{body=JSON.parse(reqBody);}catch{throw bad('Неверный запрос.');}
  if(!body||typeof body.shop_id!=='string'||!uuid.test(body.shop_id)||!['status','connect','disconnect'].includes(body.action))throw bad('Неверный запрос.');
  const shopId=body.shop_id,uid=login.user.id;
  const admin=createClient(server,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
  const [shop,access]=await Promise.all([
   admin.from('shops').select('id').eq('id',shopId).eq('owner_id',uid).eq('name','GREEN FLOW').maybeSingle(),
   admin.from('wb_operator_access').select('shop_id').eq('shop_id',shopId).eq('user_id',uid).maybeSingle(),
  ]);
  if(shop.error||access.error||shop.data?.id!==shopId||access.data?.shop_id!==shopId)throw new ApiError(403,'Подключение не открыто для этого аккаунта.');
  if(body.action==='connect'){
   const info=credentialInfo(body.api_key);
   const p=await admin.from('wb_api_connections').select('seller_id').eq('shop_id',shopId).maybeSingle();
   if(p.error||!p.data?.seller_id)throw new ApiError(409,'Сначала подключи обычную аналитику WB.');
   const wb=(url:string)=>fetch(url,{method:'GET',headers:{Authorization:'Bearer '+info.key},signal:AbortSignal.timeout(7000),redirect:'error'});
   const seller=await wb('https://common-api.wildberries.ru/api/v1/seller-info');
   if(!seller.ok){
    await seller.body?.cancel();
    throw new ApiError(seller.status===429?429:400,seller.status===429?'WB просит подождать. Повтори позже.':'WB не подтвердил токен.');
   }
   const identity=await seller.json();
   if(typeof identity?.sid!=='string'||identity.sid!==String(p.data.seller_id))throw bad('Токен принадлежит другому кабинету WB.');
   const promo=await wb('https://advert-api.wildberries.ru/ping');
   await promo.body?.cancel();
   if(!promo.ok)throw new ApiError(promo.status===429?429:400,'WB не подтвердил доступ к категории «Продвижение».');
   const saved=await admin.rpc('gf_promo_save_key',{p_shop_id:shopId,p_owner_id:uid,p_key:info.key,p_seller_id:identity.sid,p_exp:info.expiresAt});
   if(saved.error)throw new ApiError(500,'Не удалось безопасно сохранить ключ.');
  }
  if(body.action==='disconnect'){
   const cleared=await admin.rpc('gf_promo_remove_key',{p_shop_id:shopId,p_owner_id:uid});
   if(cleared.error)throw new ApiError(500,'Не удалось удалить ключ.');
  }
  const p=await admin.from('gf_promo_management').select('expires_at,connected_at,daily_ceiling_kopecks').eq('shop_id',shopId).eq('owner_id',uid).maybeSingle();
  if(p.error)throw new ApiError(500,'Не удалось проверить подключение.');
  const guard=await admin.rpc('gf_promo_guard_card',{p_shop_id:shopId,p_owner_id:uid});
  return send({connected:!!p.data&&Date.parse(p.data.expires_at)>Date.now(),expires_at:p.data?.expires_at||null,daily_ceiling:5000,automated_changes:false,guard:guard.error?null:guard.data});
 }catch(e){return send({error:e instanceof ApiError?e.message:'Не удалось завершить проверку подключения.'},e instanceof ApiError?e.code:500);}
});
