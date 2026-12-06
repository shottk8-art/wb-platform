type User = { id:string; is_anonymous?:boolean; role?:string };
type RpcOutcome = { data:unknown; error?: { code?:string; message?:string } | null };
type Dependencies = {
  user: (token:string)=>Promise<User|null>;
  rpc: (name:string,args:Record<string,unknown>)=>Promise<RpcOutcome>;
};

const origin = 'https://wb-platform.netlify.app';
const maxBody = 8192;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const control = /[\u0000-\u001f\u007f-\u009f]/;
const bounded = (value:unknown,limit:number,multiline = false) => {
  if (typeof value!=='string') return null;
  const text=value.trim();
  if (!text || text.length>limit || control.test(multiline?text.replace(/[\t\r\n]/g,''):text)) return null;
  return text;
};

class InputError extends Error {
  status:number;
  constructor(status:number,message:string){super(message);this.status=status;}
}
async function readJson(req:Request) {
  if ((req.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()!=='application/json')
    throw new InputError(415,'Нужен запрос в формате JSON.');
  const claimed = Number(req.headers.get('content-length'));
  if(claimed>maxBody)throw new InputError(413,'Слишком большой запрос.');
  if(!req.body)throw new InputError(400,'Запрос пустой.');
  const chunks:Uint8Array[]=[]; let size=0;
  const reader=req.body.getReader();
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>maxBody){void reader.cancel().catch(()=>{});throw new InputError(413,'Слишком большой запрос.');}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const bytes=new Uint8Array(size); let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{
    const result=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(!result||typeof result!=='object'||Array.isArray(result))throw new Error();
    return result as Record<string,unknown>;
  }catch{throw new InputError(400,'Не удалось прочитать запрос.');}
}

function fromDb(error:RpcOutcome['error']):never {
  if(error?.code==='42501'&&error.message==='owner_goal_read_only')
    throw new InputError(403,'Этот план только для просмотра. Запуск доступен только для согласуемого теста GREEN FLOW.');
  if(error?.code==='P0001'&&error.message==='owner_goal_proposal_stale')
    throw new InputError(409,'План изменился, отклонён или истёк. Обнови список и проверь актуальную версию.');
  if(error?.code==='42501')throw new InputError(403,'Пульт целей доступен только подтверждённому владельцу магазина.');
  if(error?.code==='P0002')throw new InputError(404,'Цель не найдена.');
  if(error?.code==='22023')throw new InputError(400,'Проверь поля цели.');
  if(error?.code==='P0001'&&error.message==='owner_goals_limit')
    throw new InputError(409,'Уже есть 50 активных целей. Сначала отправь одну из них в архив.');
  throw new InputError(500,'Не удалось сохранить или загрузить цели. Попробуй ещё раз.');
}

export function ownerGoalsHandler(deps:Dependencies) {
  return async (req:Request):Promise<Response> => {
    const callerOrigin=req.headers.get('Origin');
    const headers={
      ...(callerOrigin===origin?{'Access-Control-Allow-Origin':origin}:{}),
      'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Cache-Control':'no-store',
      'Content-Type':'application/json; charset=utf-8',
      'Vary':'Origin',
      'X-Content-Type-Options':'nosniff',
    };
    const send=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
    if(callerOrigin&&callerOrigin!==origin)return send({error:'Этот источник не допущен.'},403);
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(req.method!=='POST')return send({error:'Метод не поддерживается.'},405);
    try{
      const m=(req.headers.get('Authorization')||'').match(/^Bearer ([A-Za-z0-9._-]{16,8192})$/i);
      if(!m)throw new InputError(401,'Войди в Панель продавца.');
      const caller=await deps.user(m[1]);
      if(!caller||!uuid.test(caller.id)||caller.is_anonymous===true||caller.role!=='authenticated')
        throw new InputError(401,'Войди в Панель продавца.');
      const payload=await readJson(req);
      const invoke=async(name:string, args:Record<string,unknown>={})=>{
        const r=await deps.rpc(name,{...args,p_owner:caller.id});
        if(r.error)fromDb(r.error);
        return r.data;
      };
      const list=()=>invoke('owner_goals_list');
      if(payload.action==='list')return send(await list());
      if(payload.action==='create'){
        const title=bounded(payload.title,80),objective=bounded(payload.objective,1200,true),article=bounded(payload.article,64);
        if(!title||!objective||!article)throw new InputError(400,'Заполни название, цель и артикул. Допустимо 80, 1200 и 64 символа.');
        if(payload.shop!=='GREEN FLOW'&&payload.shop!=='O2')throw new InputError(400,'Выбери GREEN FLOW или O2.');
        await invoke('owner_goals_create',{p_shop:payload.shop,p_title:title,p_objective:objective,p_article:article});
        return send(await list());
      }
      if(payload.action==='archive'){
        if(typeof payload.goal_id!=='string'||!uuid.test(payload.goal_id))throw new InputError(400,'Проверь номер цели.');
        await invoke('owner_goals_archive',{p_goal:payload.goal_id});
        return send(await list());
      }
      if(payload.action==='approve'||payload.action==='reject'){
        if(typeof payload.proposal_id!=='string'||!uuid.test(payload.proposal_id)||
           typeof payload.version!=='number'||!Number.isSafeInteger(payload.version)||payload.version<1||payload.version>2147483647)
          throw new InputError(400,'Не найдена точная версия плана. Обнови список.');
        await invoke('owner_goals_decide_proposal',{
          p_proposal:payload.proposal_id,p_version:payload.version,p_decision:payload.action,
        });
        return send(await list());
      }
      throw new InputError(400,'Неизвестное действие.');
    }catch(e){
      if(e instanceof InputError)return send({error:e.message},e.status);
      return send({error:'Не удалось выполнить запрос. Попробуй ещё раз.'},500);
    }
  };
}
