import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../assets/stocks.js',import.meta.url),'utf8');
const dashboardSource=readFileSync(new URL('../assets/stock-dashboard.js',import.meta.url),'utf8');
const owner='bbb002c4-cd7a-490d-b9c0-72aed5424261',shop='853b81a0-e0e2-4195-bc80-1cdc362af946';
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(withDashboard=false){
 const nodes=new Map(),requests=[],events={},timers=[];let sourceListener;
 const el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',innerHTML:'',hidden:false,disabled:false,dataset:{},attrs:{},events:{},children:[],style:{},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},replaceChildren(){this.innerHTML='';this.textContent=''},querySelectorAll(){return []},addEventListener(k,f){this.events[k]=f},contains(){return false},focus(){this.focused=true},scrollIntoView(){},getBoundingClientRect(){return {width:1200,bottom:80,right:1100}}});return nodes.get(id)};
 const api={connected:true,shopId:shop,subscribe:f=>sourceListener=f,cabinet(action,month,refresh,payload){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});requests.push({action,payload,resolve,reject});return promise;}};
 const dashboard={contexts:[],renders:[],resets:0,loading(){},reset(){this.resets++},render(value){this.renders.push(value)},setSelection(){},setContext(value){this.contexts.push(value)}};
 let dashboardCallbacks;
 const window={WBApi:api,innerWidth:1280,innerHeight:900,matchMedia:()=>({matches:true}),addEventListener(){},getSelection:()=>'',...(withDashboard===true?{WBStockDashboard:{create(callbacks){dashboardCallbacks=callbacks;return dashboard}}}:{})};
 const document={getElementById:el,hidden:false,body:{appendChild(){}},createElement:()=>el('dashboardTooltip'),querySelectorAll:()=>[],addEventListener(k,f){events[k]=f},dispatchEvent(){}};
 window.document=document;window.requestAnimationFrame=f=>f();
 if(withDashboard==='actual')vm.runInNewContext(dashboardSource,{window,Intl,Date,Map,Number});
 vm.runInNewContext(source,{window,document,CustomEvent:class{},requestAnimationFrame:f=>f(),setTimeout:f=>{timers.push(f);return timers.length},clearTimeout(){},Intl,Date,Map,Number});
 return {el,requests,api,events,timers,dashboard,filter:next=>dashboardCallbacks.onFilter(next),overview:on=>window.WBStock.setOverview(on),source:()=>sourceListener(),set:(userId=owner,shopId=shop,active=true,overview=false)=>window.WBStock.setContext({userId,shopId,active,overview})};
}
const result=()=>({status:'ready',fetched_at:'2026-12-06T06:00:00Z',stale:false,settings:{alert_days:14,target_days:30,revision:0,warehouse_rules:{}},inventory:{logistics:{warehouses:[{id:'wb:10',name:'Склад <b>',kind:'wb',tracked:true,alert_days:14,target_days:30}],totals:{quantity:10,attention:1,out:0,warehouses:1},locations:[{key:'wb:10|1',id:'wb:10',nm_id:'1',name:'Товар <b>',article:'SKU',warehouse:'Склад <b>',kind:'wb',region:'МСК',tracked:true,excluded:false,quantity:10,daily_orders:1,days_left:10,recommended:20,alert_days:14,target_days:30,status:'low',to_client:0,from_client:0,sizes:[],work:null}]}}});
{
 const f=fixture();f.set('other');f.set(owner,'invalid-shop');assert.equal(f.requests.length,0);assert.equal(f.el('stockBell').hidden,true);
 f.set();f.requests[0].resolve(result());await tick();assert.equal(f.el('stockResults').hidden,false);assert.equal(f.el('stockBellCount').textContent,'1');assert.match(f.el('stockRows').innerHTML,/Товар &lt;b&gt;/);assert.doesNotMatch(f.el('stockRows').innerHTML,/<b>/);
 assert.match(f.el('stockNotificationList').innerHTML,/Склад &lt;b&gt;/);assert.equal(f.el('stockWorkQuantity').value,'20');assert.equal(f.el('stockViewerSettings').hidden,true,'ordinary controller context never opens owner access controls');
 f.set(owner,shop,false);f.set();assert.equal(f.requests.length,1,'view navigation reuses stock data');
 f.el('stockSearch').value='нет такого';f.el('stockSearch').events.input();assert.equal(f.el('stockDetail').hidden,true);
 f.el('stockSearch').value='';f.el('stockSearch').events.input();
 f.el('stockWorkQuantity').value='25';f.el('stockWorkForm').events.submit({preventDefault(){}});assert.equal(f.requests[1].action,'stocks_work');assert.equal(f.requests[1].payload.quantity,25);assert.equal(f.requests[1].payload.warehouse_id,'wb:10');
 const working=result();working.inventory.logistics.locations[0].work={quantity:25,user_id:owner,updated_at:'2026-12-06T08:00:00Z'};f.requests[1].resolve(working);await tick();assert.equal(f.el('stockTakeWork').textContent,'Сохранить количество');assert.equal(f.el('stockReleaseWork').hidden,false);assert.equal(f.el('stockExport').disabled,false);assert.equal(f.el('stockBellCount').textContent,'1','taking work never hides real shortage');
 f.el('stockReleaseWork').events.click();assert.equal(f.requests[2].payload.release,true);f.set(owner,'another-shop');f.requests[2].resolve(result());await tick();assert.equal(f.el('stockResults').hidden,true,'late work changes cannot paint another shop');
}
{
 const f=fixture();f.set();f.set('other');f.requests[0].resolve(result());await tick();assert.equal(f.el('stockResults').hidden,true,'late reads cannot expose another user');
}
{
 const f=fixture();f.set();f.requests[0].resolve(result());await tick();f.el('stockRefresh').events.click();f.requests[1].reject(Error('Нет связи'));await tick();assert.equal(f.el('stockResults').hidden,false);assert.equal(f.el('stockWarning').hidden,false);assert.match(f.el('stockWarning').textContent,/снимок/);
 f.el('stockAlertDays').value='10';f.el('stockTargetDays').value='5';await f.el('stockSettingsForm').events.submit({preventDefault(){}});assert.equal(f.requests.length,2,'invalid thresholds do not write');
}
{
 const f=fixture();f.set();f.requests[0].resolve({...result(),status:'loading',inventory:null});await tick();assert.equal(f.el('stockResults').hidden,true);assert.equal(f.el('stockBellCount').hidden,true);assert.match(f.el('stockStatus').textContent,/сервере/);
}
{
 const f=fixture(),r=result();r.inventory.logistics.locations[0].work={user_id:'other',quantity:30};f.set();f.requests[0].resolve(r);await tick();assert.equal(f.el('stockTakeWork').disabled,true);assert.equal(f.el('stockWorkQuantity').disabled,true);assert.equal(f.el('stockReleaseWork').hidden,true);
}
{
 const f=fixture();f.set();f.requests[0].resolve(result());await tick();f.el('stockSettingsForm').events.input();f.el('stockAlertDays').value='21';
 const saving=f.el('stockSettingsForm').events.submit({preventDefault(){}});assert.equal(f.requests[1].payload.revision,0);assert.equal(f.requests[1].payload.alert_days,21);f.set(owner,'another-shop');f.requests[1].resolve(result());await saving;assert.equal(f.el('stockSettingsStatus').textContent,'','late rule saves cannot repaint another shop');
}
console.log('Stock logistics UI PASS: warehouse identity, safe labels, forecast quantities, work owner protection, shortage stays visible, cached view navigation, late read/work/settings isolation, loading/error and validation.');

{
 const f=fixture();f.set();f.requests[0].resolve(result());await tick();f.el('stockSettingsForm').events.input();f.el('stockAlertDays').value='10';
 f.el('stockWorkQuantity').value='25';f.el('stockWorkForm').events.submit({preventDefault(){}});const next=result();next.settings.revision=1;f.requests[1].resolve(next);await tick();
 assert.equal(f.el('stockAlertDays').value,'10','work mutations preserve the settings draft');assert.equal(f.el('stockSaveSettings').disabled,false);
 const save=f.el('stockSettingsForm').events.submit({preventDefault(){}});assert.equal(f.requests[2].payload.revision,0,'draft submits original revision despite a newer poll/mutation response');f.requests[2].resolve(next);await save;
}
{
 const f=fixture(),r=result();Object.assign(r.inventory.logistics.locations[0],{tracked:false,quantity:null,missing:true,status:'unknown',work:{quantity:12,user_id:owner}});f.set();f.requests[0].resolve(r);await tick();
 f.el('stockSegments').events.click({target:{closest:()=>({dataset:{stockSegment:'work'}})}});
 assert.match(f.el('stockRows').innerHTML,/нет в снимке/);assert.equal(f.el('stockTakeWork').disabled,false);assert.equal(f.el('stockExport').disabled,false);
 f.el('stockReleaseWork').events.click();assert.equal(f.requests[1].action,'stocks_work');assert.equal(f.requests[1].payload.release,true);f.requests[1].resolve(r);await tick();
}
console.log('Review regressions PASS: immutable draft revision, unrelated work preserves unsaved settings, missing/untracked shipments remain manageable/exportable');

{
 const f=fixture(true);f.set(owner,shop,false,true);f.requests[0].resolve(result());await tick();
 assert.deepEqual(JSON.parse(JSON.stringify(f.dashboard.contexts.at(-1))),{enabled:true,active:false,overview:true});
 assert.equal(f.dashboard.renders.length,1,'overview uses the same stock response');
 f.overview(false);assert.equal(f.dashboard.contexts.at(-1).overview,false,'Ozon scope hides WB stock summary immediately');
 f.overview(true);assert.equal(f.requests.length,1,'scope switches never request another stock snapshot');
 f.set(owner,shop,true);f.filter({segment:'out',warehouse:'wb:10'});assert.equal(f.el('stockWarehouse').value,'wb:10');assert.equal(f.el('stockSearch').value,'');assert.match(f.el('stockRows').innerHTML,/Нет позиций/);assert.equal(f.requests.length,1,'dashboard filters use cached rows');
 const resets=f.dashboard.resets;f.set('other');assert.ok(f.dashboard.resets>resets);assert.equal(f.dashboard.contexts.at(-1).enabled,false,'permission loss clears presentation');
}
{
 const f=fixture(true);f.set(owner,shop,false,true);f.set(owner,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false,true);const renders=f.dashboard.renders.length;f.requests[0].resolve(result());await tick();assert.equal(f.dashboard.renders.length,renders,'late previous-shop data cannot populate stock charts or overview');
}
console.log('Dashboard integration PASS: overview/scope eligibility, cached chart filters, permission reset and late cross-shop response isolation');

{
 const f=fixture('actual');f.set(owner,shop,false,true);assert.match(f.el('stockOverviewTitle').textContent,/Проверяем/);
 f.requests[0].reject(Error('Нет связи'));await tick();assert.equal(f.el('secStockOverview').hidden,false);assert.match(f.el('stockOverviewTitle').textContent,/Не удалось/);assert.equal(f.el('stockOverviewNotice').disabled,false);assert.equal(f.el('stockOverviewActionLabel').textContent,'Повторить');
 f.el('stockOverviewNotice').events.click();assert.equal(f.requests.length,2);assert.match(f.el('stockOverviewTitle').textContent,/Проверяем/);assert.equal(f.el('stockOverviewNotice').disabled,true,'in-flight retry cannot be repeated');
 f.requests[1].resolve(result());await tick();assert.match(f.el('stockOverviewTitle').textContent,/Нужно пополнить/);assert.equal(f.el('stockOverviewActionLabel').textContent,'Остатки');assert.equal(f.el('stockOverviewNotice').disabled,false);
 f.overview(false);assert.equal(f.el('secStockOverview').hidden,true);f.set('other');assert.equal(f.el('secStockOverview').hidden,true);
}
console.log('Real dashboard/controller cold-load regression PASS: failed request ends loading, retry action recovers, no repeated in-flight request, scope/access stay isolated');
