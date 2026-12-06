import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

class Elem {
 constructor(name) { this.nodeName=name; this.children=[]; this.dataset={}; this.attrs={}; this.hidden=false; this.value=''; this.textContent=''; }
 append(...nodes) { this.children.push(...nodes); }
 insertBefore(n,before) {const i=this.children.indexOf(before);if(i<0)this.append(n);else this.children.splice(i,0,n);}
 replaceChildren(...ns) { this.children=[...ns]; }
 querySelector(name) { return this.children.find(n=>n.nodeName===name); }
 setAttribute(k,v) { this.attrs[k]=v; }
 addEventListener() {}
 focus() {}
}
const text=n=>[n.textContent,...n.children.map(text)].join(' ');
const all=(n,cls)=>[...(n.className===cls?[n]:[]),...n.children.flatMap(x=>all(x,cls))];
const controls={};
const doc={
 getElementById:id=>controls[id]??=new Elem(id),
 createElement:name=>new Elem(name),
 createTextNode:s=>Object.assign(new Elem('#text'),{textContent:s}),
};
const operator=doc.getElementById('wbOperator');operator.append(new Elem('summary'));
const subscribers=[],requests=[];
let scope='GREEN FLOW',response,currentShop='gf',proceed;
const api={ get shopId(){return currentShop;}, get canManage(){return scope!=='none';},
  subscribeContext(fn){ subscribers.push(fn); },async cabinet(){return {};},
};
const section=()=>all(operator,'gf-promo')[0];
const base={connected:true,expires_at:'2027-06-07T00:00:00Z',daily_ceiling:5000};
response=base;
const sample={...base,guard:{state:'verified',day:'2026-12-06',checked_at:'2026-12-06T14:20:10Z',ceiling_rub:5000,
 spent_rub:389.21,headroom_rub:4610.79,campaign_limit_rub:2500,campaigns:[
   {id:10001101,type:'cpc',status:9,nms:[1000010001]},
   {id:10001103,type:'cpc',status:11,nms:[]},
   {id:10001102,type:'cpc',status:9,nms:[]}
 ],limits:[{advertId:10001101,dailyLimit:250000,spentToday:34850,currency:'RUB',enabled:true,valid:true,carryOverEnabled:false}],
 actions:[{action:'pause',id:10001102,state:'verified'},{action:'pause',id:10001103,state:'sending'}]}};
const context={document:doc,Intl,Date,AbortSignal,
 confirm:()=>true,
 window:{WBApi:api,WB_CONFIG:{SUPABASE_URL:'https://fixture.invalid',SUPABASE_ANON_KEY:'test'},WBAuth:{getSession:async()=>({access_token:'session'})}},
 fetch:async(_url,opts)=>{
  const body=JSON.parse(opts.body);requests.push(body);
  if(proceed)await proceed;
  if (scope!=='GREEN FLOW') return {status:403,ok:false,json:async()=>({error:'deny'})};
  return {status:200,ok:true,json:async()=>response};
 },
};
vm.runInNewContext(fs.readFileSync(new URL('../assets/wb-operator.js',import.meta.url),'utf8'),context);
const next=()=>new Promise(setImmediate);
await next();
assert.equal(section().hidden,false);
assert.match(text(section()),/Подтверждённого среза расходов ещё нет/);
assert(!text(section()).includes('До потолка'));
const refresh=section().children[0].children[1];
response=sample;
await refresh.onclick();
const cards=all(section(),'gf-promo__campaign');
assert.equal(cards.length,3);
assert.match(text(cards[0]),/Активна на момент проверки/);
assert.match(text(cards[0]),/2\s500/);
assert.match(text(cards[0]),/348,5/);
assert.match(text(cards[1]),/Статус не подтверждён/);
assert.doesNotMatch(text(cards[1]),/Пауза подтверждена/);
assert.match(text(cards[2]),/Пауза подтверждена/);
assert.match(text(section()),/5\s000/);
assert.match(text(section()),/389,21/);
assert.match(text(section()),/4\s610,79/);
assert.match(text(section()),/17:20/);
response={...base,guard:{state:'blocked',reason:'wb_429',headroom_rub:null,spent_rub:null,campaign_limit_rub:null}};
await refresh.onclick();
assert.match(text(section()),/WB временно ограничил запросы/);
assert.doesNotMatch(text(section()),/До потолка|Лимиты проверены в WB|^0 ₽$/);
let resume;proceed=new Promise(r=>{resume=r;});
const pending=refresh.onclick();await next();
scope='O2';currentShop='o2';subscribers.forEach(fn=>fn());
assert.equal(section().hidden,true);
resume();await pending;await next();
assert.equal(section().hidden,true);
assert.doesNotMatch(text(section()),/WB временно ограничил запросы/);
assert(requests.every(r=>r.action==='status'&&!('api_key' in r)));
console.log('GREEN FLOW rendering, missing dates/values, verified pauses, refresh and shop isolation PASS');
