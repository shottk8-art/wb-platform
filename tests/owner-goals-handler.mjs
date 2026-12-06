import assert from 'node:assert/strict';
import {ownerGoalsHandler} from '../supabase/functions/owner-goals/handler.ts';

const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const goal='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const calls=[];
let fault;
let mockUser={id:a,role:'authenticated',is_anonymous:false};
const empty={goals:[],events:[],reports:[]};
const handler=ownerGoalsHandler({
  async user(token){return token==='valid-token-fixture'?mockUser:null;},
  async rpc(name,args){
    calls.push({name,args});
    return fault ? {error:fault} : {data:name.endsWith('_list')?empty:goal};
  },
});
const request=(body, extras={})=>{
  const {headerOverrides, raw, method='POST'}=extras;
  return new Request('https://example.invalid/owner-goals',{
    method,headers:{Authorization:'Bearer valid-token-fixture',Origin:'https://wb-platform.netlify.app','Content-Type':'application/json',...headerOverrides},
    ...(method==='POST'?{body:raw??JSON.stringify(body)}:{}),
  });
};
const send=async(body,o,expected)=>{
  const r=await handler(request(body,o));
  assert.equal(r.status,expected);
  assert.equal(r.headers.get('Cache-Control'),'no-store');
  return r;
};
assert.deepEqual(await (await send({action:'list'},null??{},200)).json(),empty);
assert.equal(calls.at(-1).args.p_owner,a);
await send({action:'list'},{headerOverrides:{Authorization:'Bearer invalid-token-fixture'}},401);
await send({action:'list'},{headerOverrides:{Origin:'https://unrelated.invalid'}},403);
await send({action:'list'},{method:'GET'},405);
let opt=await send(null,{method:'OPTIONS'},204);
assert.equal(opt.headers.get('Access-Control-Allow-Origin'),'https://wb-platform.netlify.app');

const valid={action:'create',title:' Цель ',objective:' Строка 1\nСтрока 2 ',article:' 001 ',shop:'O2'};
assert.deepEqual(await (await send({...valid,owner_id:b,p_owner:b},{},200)).json(),empty);
assert.deepEqual(calls.slice(-2),[
  {name:'owner_goals_create',args:{p_owner:a,p_shop:'O2',p_title:'Цель',p_objective:'Строка 1\nСтрока 2',p_article:'001'}},
  {name:'owner_goals_list',args:{p_owner:a}},
]);
for(const bad of [
  {...valid,title:'A'.repeat(81)},{...valid,objective:'A'.repeat(1201)},{...valid,article:'A'.repeat(65)},
  {...valid,article:'a\u0000b'},{...valid,title:'a\nb'},{...valid,shop:'not-allowed'},
  {...valid,article:55},null,[],{action:'append_event'},{action:'archive',goal_id:'bad'},
]) await send(bad,{},400);
await send(valid,{headerOverrides:{'Content-Type':'application/jsonp'}},415);
await send(valid,{raw:JSON.stringify({padding:'a'.repeat(9000)})},413);
await send(valid,{raw:'[]'},400);
await send(valid,{raw:'{'},400);
await send({action:'archive',goal_id:goal},{},200);
assert.equal(calls.at(-2).args.p_goal,goal);
mockUser={id:a,role:'authenticated',is_anonymous:true};
await send({action:'list'},{},401);
mockUser={id:a,role:'anon'};
await send({action:'list'},{},401);
mockUser={id:a,role:'authenticated'};
fault={code:'42501',message:'private data'};
const denied=await send({action:'list'},{},403);
assert(!JSON.stringify(await denied.json()).includes('private data'));
fault={code:'P0002',message:'private data'};
await send({action:'archive',goal_id:goal},{},404);
fault={code:'P0001',message:'owner_goals_limit'};
await send(valid,{},409);
fault={code:'unknown',message:'sensitive raw error'};
const failed=await send(valid,{},500);
assert(!JSON.stringify(await failed.json()).includes('sensitive'));
console.log('owner-goals HTTP owner binding, validation, limits, CORS, and non-leaky errors PASS');
