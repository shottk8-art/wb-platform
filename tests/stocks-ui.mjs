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
 vm.runInNewContext(readFileSync(new URL('../assets/stock-geography.js',import.meta.url),'utf8'),{window,Map});
 if(withDashboard==='actual')vm.runInNewContext(dashboardSource,{window,Intl,Date,Map,Number});
 vm.runInNewContext(source,{window,document,CustomEvent:class{},requestAnimationFrame:f=>f(),setTimeout:f=>{timers.push(f);return timers.length},clearTimeout(){},Intl,Date,Map,Number});
 return {el,requests,api,events,timers,dashboard,filter:next=>dashboardCallbacks.onFilter(next),overview:on=>window.WBStock.setOverview(on),source:()=>sourceListener(),set:(userId=owner,shopId=shop,active=true,overview=false)=>window.WBStock.setContext({userId,shopId,active,overview})};
}
const result=()=>({status:'ready',fetched_at:'2026-12-06T06:00:00Z',stale:false,settings:{alert_days:14,target_days:30,revision:0,warehouse_rules:{}},inventory:{logistics:{warehouses:[{id:'wb:10',name:'Склад <b>',kind:'wb',tracked:true,alert_days:14,target_days:30}],totals:{quantity:10,attention:1,out:0,warehouses:1},locations:[{key:'wb:10|1',id:'wb:10',nm_id:'1',name:'Товар <b>',article:'SKU',warehouse:'Склад <b>',kind:'wb',region:'МСК',tracked:true,excluded:false,quantity:10,daily_orders:1,days_left:10,recommended:20,alert_days:14,target_days:30,status:'low',to_client:0,from_client:0,sizes:[],work:null}]}}});
{
 const f=fixture(),r=result(),p=r.inventory.logistics.locations[0];Object.assign(p,{forecast_basis:'stock_change',forecast_state:'ready',forecast_reason:'Оценка по изменению остатков <b>',daily_orders:null,daily_rate:2,daily_depletion:2,days_left:5});
 f.set();f.requests[0].resolve(r);await tick();assert.match(f.el('stockRows').innerHTML,/≈ 5 дн\./);assert.match(f.el('stockRows').innerHTML,/Расход остатка/);assert.match(f.el('stockRows').innerHTML,/Как рассчитан оценочный прогноз/);assert.match(f.el('stockRecommendation').textContent,/изменению остатков/);assert.doesNotMatch(f.el('stockRows').innerHTML,/<b>/);assert.equal(f.requests.length,1,'estimates never trigger additional provider calls');
 const c=fixture(true),collecting=result();Object.assign(collecting.inventory.logistics.locations[0],{forecast_basis:'stock_change',forecast_state:'collecting',forecast_reason:'Собираем историю остатков',status:'unknown',daily_orders:null,daily_rate:null,days_left:null});c.set();c.requests[0].resolve(collecting);await tick();c.filter({segment:'unknown',warehouse:'all'});assert.match(c.el('stockRows').innerHTML,/Собираем историю/);assert.doesNotMatch(c.el('stockRows').innerHTML,/Нет заказов/);
}
{
 const f=fixture();f.set('other');f.set(owner,'invalid-shop');assert.equal(f.requests.length,0);assert.equal(f.el('stockBell').hidden,true);
 f.set();f.requests[0].resolve(result());await tick();assert.equal(f.el('stockResults').hidden,false);assert.equal(f.el('stockBellCount').textContent,'1');assert.match(f.el('stockRows').innerHTML,/Товар &lt;b&gt;/);assert.doesNotMatch(f.el('stockRows').innerHTML,/<b>/);assert.match(f.el('stockNotificationList').innerHTML,/Склад &lt;b&gt;/);assert.equal(f.el('stockViewerSettings').hidden,true);
 f.set(owner,shop,false);f.set();assert.equal(f.requests.length,1,'view navigation reuses stock data');
 f.el('stockSearch').value='нет такого';f.el('stockSearch').events.input();assert.equal(f.el('stockDetail').hidden,true);
 f.el('stockSearch').value='';f.el('stockSearch').events.input();
 f.el('stockTrackToggle').events.click();assert.equal(f.requests[1].action,'stocks_tracking');assert.equal(f.requests[1].payload.excluded,true);
 f.set(owner,'another-shop');f.requests[1].resolve(result());await tick();assert.equal(f.el('stockResults').hidden,true,'late tracking changes cannot paint another shop');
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
 const f=fixture();f.set();f.requests[0].resolve(result());await tick();f.el('stockSettingsForm').events.input();f.el('stockAlertDays').value='21';
 const saving=f.el('stockSettingsForm').events.submit({preventDefault(){}});assert.equal(f.requests[1].payload.revision,0);assert.equal(f.requests[1].payload.alert_days,21);f.set(owner,'another-shop');f.requests[1].resolve(result());await saving;assert.equal(f.el('stockSettingsStatus').textContent,'','late rule saves cannot repaint another shop');
}
{
 const f=fixture();f.set();f.requests[0].resolve(result());await tick();f.el('stockSettingsForm').events.input();f.el('stockAlertDays').value='10';
 f.el('stockRefresh').events.click();const next=result();next.settings.revision=1;f.requests[1].resolve(next);await tick();
 assert.equal(f.el('stockAlertDays').value,'10','poll preserves unsaved settings');assert.equal(f.el('stockSaveSettings').disabled,false);
 const save=f.el('stockSettingsForm').events.submit({preventDefault(){}});assert.equal(f.requests[2].payload.revision,0,'draft submits original revision despite a newer poll');f.requests[2].resolve(next);await save;
}
{
 const f=fixture('actual'),r=result(),live=r.inventory.logistics.locations[0];live.work={user_id:'other',quantity:30};
 r.inventory.logistics.locations.push({...live,key:'wb:99|ghost',id:'wb:99',name:'Legacy ghost',quantity:null,status:'unknown',missing:true});
 r.inventory.logistics.warehouses.push({id:'wb:99',name:'Legacy warehouse',kind:'wb',tracked:true,missing:true});
 f.set();f.requests[0].resolve(r);await tick();assert.doesNotMatch(f.el('stockRows').innerHTML,/Legacy|В работе/);assert.doesNotMatch(f.el('stockNotificationList').innerHTML,/в работе/);assert.doesNotMatch(f.el('stockWarehouseRules').innerHTML,/Legacy/);assert.equal(f.el('stockTrackToggle').disabled,false,'old ownership does not block stock monitoring');assert.equal(f.el('stockTotal').textContent,'10');assert.equal(f.el('stockUnknown').textContent,'0');
 const replenished=result();Object.assign(replenished.inventory.logistics.locations[0],{quantity:100,days_left:100,status:'ok',work:live.work});
 f.el('stockRefresh').events.click();f.requests[1].resolve(replenished);await tick();assert.equal(f.el('stockBellCount').textContent,'0');assert.equal(f.el('stockLow').textContent,'0','actual replenishment clears risk automatically');assert.equal(f.requests.length,2,'no start/complete work mutation is needed');
}
const html=readFileSync(new URL('../app.html',import.meta.url),'utf8');
assert.doesNotMatch(html,/id="stock(?:WorkForm|WorkQuantity|TakeWork|ReleaseWork|Export|InWork|CountWork)"|data-stock-(?:segment|kpi)="work"/);
assert.doesNotMatch(source,/stocks_work|stockWork|stockTakeWork|stockReleaseWork|stockExport|stock-work-badge/);
console.log('Stock monitoring PASS: safe labels, exclusions, drafts and late-response isolation; legacy tasks ignored; replenishment recalculates automatically without work actions');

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

// The picker is a product catalogue, not a warehouse-position list.
const productResult=()=>{const r=result(),first=r.inventory.logistics.locations[0];r.inventory.products=[{nm_id:'1',name:first.name,article:'SKU',excluded:false},{nm_id:'2',name:'Выведенный товар',article:'OLD',excluded:true,missing:true},{nm_id:'3',name:'Без остатка',article:'ZERO',excluded:false}];r.inventory.logistics.locations.push({...first,key:'seller:20|1',id:'seller:20',warehouse:'FBS Москва',kind:'seller'});return r;};
const productChange=(f,nm,checked)=>f.el('stockProductOptions').events.change({target:{dataset:{stockTracking:nm},checked,matches:()=>true}});
const productFilter=(f,key)=>f.el('stockProductFilters').events.click({target:{closest:()=>({dataset:{productFilter:key}})}});
{
 const f=fixture('actual');f.set();assert.equal(f.el('stockConfigureProducts').disabled,true);f.requests[0].resolve(productResult());await tick();
 assert.equal(f.el('stockConfigureProducts').disabled,false);assert.equal(f.el('stockProductSummary').textContent,'2 из 3');assert.equal((f.el('stockProductOptions').innerHTML.match(/data-stock-tracking="1"/g)||[]).length,1,'one checkbox for a product on two warehouses');assert.match(f.el('stockProductOptions').innerHTML,/Товар &lt;b&gt;/);assert.doesNotMatch(f.el('stockProductOptions').innerHTML,/<b>/);assert.match(f.el('stockProductOptions').innerHTML,/Без остатка/,'zero stock is not auto-excluded');
 productFilter(f,'excluded');assert.match(f.el('stockProductOptions').innerHTML,/Выведенный товар/,'a previously excluded product without a current stock row can be restored');assert.doesNotMatch(f.el('stockProductOptions').innerHTML,/Товар &lt;b&gt;/);
 f.el('stockProductSearch').value='old';f.el('stockProductSearch').events.input();assert.match(f.el('stockProductOptions').innerHTML,/Выведенный товар/);f.el('stockProductSearch').value='nothing';f.el('stockProductSearch').events.input();assert.match(f.el('stockProductOptions').innerHTML,/Товары не найдены/);assert.equal(f.requests.length,1,'catalogue filtering adds no API reads');
 productFilter(f,'all');f.el('stockProductSearch').value='';f.el('stockProductSearch').events.input();f.el('stockSettingsForm').events.input();f.el('stockAlertDays').value='21';
 productChange(f,'1',false);assert.equal(f.requests[1].action,'stocks_tracking');assert.deepEqual(JSON.parse(JSON.stringify(f.requests[1].payload)),{nm_id:'1',excluded:true});productChange(f,'3',false);assert.equal(f.requests.length,2,'only one save may be in flight');
 const excluded=productResult();excluded.inventory.products[0].excluded=true;excluded.inventory.logistics.locations.forEach(p=>p.excluded=true);f.requests[1].resolve(excluded);await tick();
 assert.equal(f.el('stockProductSummary').textContent,'1 из 3');assert.equal(f.el('stockTotal').textContent,'0');assert.equal(f.el('stockLow').textContent,'0');assert.equal(f.el('stockBellCount').hidden,true);assert.doesNotMatch(f.el('stockRows').innerHTML,/Товар &lt;b&gt;/);assert.match(f.el('stockHealthCaption').textContent,/Товаров: 0/);assert.equal(f.el('stockAlertDays').value,'21','product saves preserve warehouse settings draft');
 productChange(f,'1',true);assert.equal(f.requests[2].payload.excluded,false);f.requests[2].resolve(productResult());await tick();assert.equal(f.el('stockLow').textContent,'2');assert.equal(f.el('stockBellCount').textContent,'2');assert.equal(f.el('stockProductSummary').textContent,'2 из 3');assert.equal(f.requests.length,3,'exclusion and restore reuse cached data and never refresh WB');
 productChange(f,'2',true);f.requests[3].reject(Error('Не удалось сохранить. Повторите попытку.'));await tick();assert.match(f.el('stockActionStatus').textContent,/Повторите/);assert.match(f.el('stockProductOptions').innerHTML,/data-stock-tracking="2"\s+><span/,'failed save restores last confirmed unchecked value');
 productChange(f,'2',true);assert.equal(f.requests.length,5,'failure can be retried');f.set(owner,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');f.requests[4].resolve(productResult());await tick();assert.equal(f.el('stockProductSummary').textContent,'');assert.doesNotMatch(f.el('stockProductOptions').innerHTML,/Выведенный/,'late product save cannot repopulate another shop');assert.equal(f.el('stockProductSearch').value,'');
}
{
 const f=fixture();f.set();const r=result();r.inventory.products=Array.from({length:205},(_,i)=>({nm_id:String(i+1),name:`Товар ${i+1}`,article:`SKU-${i+1}`,excluded:false}));f.requests[0].resolve(r);await tick();assert.equal((f.el('stockProductOptions').innerHTML.match(/data-stock-tracking/g)||[]).length,100);assert.equal(f.el('stockProductMore').hidden,false);f.el('stockProductMore').events.click();assert.equal((f.el('stockProductOptions').innerHTML.match(/data-stock-tracking/g)||[]).length,200);f.el('stockProductSearch').value='SKU-205';f.el('stockProductSearch').events.input();assert.match(f.el('stockProductOptions').innerHTML,/SKU-205/,'search covers products beyond the rendered page');assert.equal(f.el('stockProductMore').hidden,true);assert.equal(f.requests.length,1);
}
console.log('Product selection PASS: full unique catalogue, reversible shared exclusion, zero-stock safety, bounded rendering, search, failed-save rollback, in-flight guard, draft preservation and cross-shop isolation');

{
 const f=fixture(),r=result(),p=r.inventory.logistics.locations[0];Object.assign(p,{kind:'seller',daily_orders:null,days_left:null,status:'unknown'});r.inventory.logistics.demand={from:'2026-11-09',to:'2026-12-06',days:28,wb:true,seller:false,seller_error:'Для прогноза по FBS-складам в ключе отсутствует категория «Маркетплейс».'};
 f.set();f.requests[0].resolve(r);await tick();assert.equal(f.el('stockWarning').hidden,false);assert.match(f.el('stockWarning').textContent,/Маркетплейс/);
 f.el('stockSegments').events.click({target:{closest:()=>({dataset:{stockSegment:'unknown'}})}});assert.match(f.el('stockRecommendation').textContent,/Срок окончания запаса пока не рассчитан.*Маркетплейс/);assert.equal(f.el('stockUnknown').textContent,'1');
 const ready=result();Object.assign(ready.inventory.logistics.locations[0],{kind:'seller',orders:0,daily_orders:0,days_left:null,status:'unknown'});ready.inventory.logistics.demand={days:28,wb:true,seller:true};f.el('stockRefresh').events.click();f.requests[1].resolve(ready);await tick();assert.equal(f.el('stockWarning').hidden,true);assert.match(f.el('stockRecommendation').textContent,/За 28 полных дней.*не было неотменённых заказов/,'true zero demand differs from denied history');
 assert.match(f.el('stockRows').innerHTML,/Нет заказов/,'a confirmed zero-order source must explain its reason in the visible row');assert.match(f.el('stockForecastReason').textContent,/Нет неотменённых заказов за 28 полных дней: 1/);assert.equal(f.el('stockForecastReason').hidden,false);
 const recovered=result();Object.assign(recovered.inventory.logistics.locations[0],{kind:'seller',orders:28,daily_orders:1,days_left:10,status:'low'});recovered.inventory.logistics.demand={days:28,wb:true,seller:true};f.el('stockRefresh').events.click();f.requests[2].resolve(recovered);await tick();f.el('stockSegments').events.click({target:{closest:()=>({dataset:{stockSegment:'all'}})}});assert.match(f.el('stockRecommendation').textContent,/Средний спрос этого склада: 1 шт.\/день.*10 дн/);assert.doesNotMatch(f.el('stockWarning').textContent,/Маркетплейс/);
}
console.log('FBS forecast explanation PASS: denied source is visible, genuine zero demand is explicit, successful data removes the warning and restores warehouse-specific coverage.');

{
 const f=fixture('actual'),r=result();r.inventory.wb_report={source:'warehouse_remains'};
 Object.assign(r.inventory.logistics.locations[0],{scope:'region',status:'unknown',daily_orders:null,days_left:null,forecast_reason:'WB не раскрывает историю заказов для этого округа.',sizes:[{id:'barcode:001',label:'M',quantity:4},{id:'barcode:002',label:'L',quantity:6}]});
 r.inventory.logistics.warehouses[0].scope='region';r.inventory.logistics.demand={days:28,wb:true,seller:true};
 f.set();f.requests[0].resolve(r);await tick();f.el('stockSegments').events.click({target:{closest:()=>({dataset:{stockSegment:'unknown'}})}});
 assert.match(f.el('stockRows').innerHTML,/Склад не уточнён/);assert.doesNotMatch(f.el('stockRows').innerHTML,/data-stock-row=/,'regional rows start in a separate collapsed group');f.el('stockRows').events.click({target:{closest:selector=>selector==='[data-stock-group-toggle]'?{dataset:{stockGroupToggle:'unallocated'}}:null}});assert.match(f.el('stockRows').innerHTML,/FBW · склад не указан/);assert.doesNotMatch(f.el('stockRows').innerHTML,/Нет заказов/);
 assert.match(f.el('stockRecommendation').textContent,/не раскрывает историю/);assert.match(f.el('stockWarehouseRules').innerHTML,/FBW · склад не указан/);assert.match(f.el('stockWarehouseChart').innerHTML,/FBW · склад не указан/);
 assert.match(f.el('stockLocations').innerHTML,/<dt>M<\/dt>/);assert.doesNotMatch(f.el('stockLocations').innerHTML,/ID barcode/);
 assert.equal(f.requests.length,1,'scope and reasons reuse the inventory response');
}
console.log('FBW presentation PASS: regional group label, honest unavailable forecast, readable sizes and no extra API requests.');

{
 const f=fixture('actual'),r=result(),base=r.inventory.logistics.locations[0];base.warehouse='Коледино';r.inventory.logistics.warehouses[0].name='Коледино';
 r.inventory.logistics.warehouses.unshift({...r.inventory.logistics.warehouses[0],id:'wb:region',name:'Склад WB РФ ЦФО',scope:'region'});
 r.inventory.logistics.locations.unshift({...base,key:'wb:region|1',id:'wb:region',warehouse:'Склад WB РФ ЦФО',scope:'region',quantity:7,status:'low'});
 f.set();f.requests[0].resolve(r);await tick();
 assert.equal(f.el('stockTotal').textContent,'17');assert.equal(f.el('stockLow').textContent,'2');assert.equal(f.el('stockBellCount').textContent,'2');assert.doesNotMatch(f.el('stockRows').innerHTML,/data-stock-row="wb:region/);
 const rules=f.el('stockWarehouseRules').innerHTML;assert.ok(rules.indexOf('data-stock-warehouse="wb:10"')<rules.indexOf('<details'));assert.ok(rules.indexOf('data-stock-warehouse="wb:region"')>rules.indexOf('<details'),'grouping preserves regional rules within the form');
 const opts=f.el('stockWarehouse').innerHTML;assert.ok(opts.indexOf('value="wb:10"')<opts.indexOf('value="wb:region"'),'specific warehouse options come before aggregates regardless of response order');
 f.el('stockRows').events.click({target:{closest:selector=>selector==='[data-stock-group-toggle]'?{dataset:{stockGroupToggle:'ЦФО'}}:null}});assert.match(f.el('stockRows').innerHTML,/data-stock-row="wb:region/);
 f.el('stockRows').events.click({target:{closest:selector=>selector==='[data-stock-group-toggle]'?{dataset:{stockGroupToggle:'ЦФО'}}:null}});assert.doesNotMatch(f.el('stockRows').innerHTML,/data-stock-row="wb:region/);assert.equal(f.el('stockTotal').textContent,'17','collapse never changes totals');
 f.el('stockNotificationList').events.click({target:{closest:()=>({dataset:{stockNotify:'wb:region|1'}})}});assert.match(f.el('stockRows').innerHTML,/data-stock-row="wb:region/);assert.match(f.el('stockDetailArticle').textContent,/ЦФО/,'a notification opens the regional position without misassigning its warehouse');
 f.el('stockWarehouse').value='wb:10';f.el('stockWarehouse').events.change();assert.doesNotMatch(f.el('stockRows').innerHTML,/data-stock-row="wb:region/);assert.match(f.el('stockRows').innerHTML,/Коледино/);assert.equal(f.el('stockTotal').textContent,'17');
 f.el('stockWarehouse').value='wb:region';f.el('stockWarehouse').events.change();assert.match(f.el('stockRows').innerHTML,/data-stock-row="wb:region/);
 f.el('stockWarehouse').value='all';f.el('stockWarehouse').events.change();f.el('stockSearch').value='ЦФО';f.el('stockSearch').events.input();assert.match(f.el('stockRows').innerHTML,/data-stock-row="wb:region/,'search includes collapsed regional data');
 f.set(owner,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');assert.doesNotMatch(f.el('stockRows').innerHTML,/ЦФО/);assert.equal(f.requests.length,1,'presentation never fetches WB; a new shop waits for its own connection');
}
console.log('FBW source separation PASS: totals, alerts and saved rules preserved; search, filters and notifications reveal the right source; shop reset clears groups.');

{
 const f=fixture('actual'),r=result(),base=r.inventory.logistics.locations[0];r.inventory.logistics.demand={days:28,seller:true,wb:false,wb_error:'Доступ запрещён'};
 r.inventory.logistics.locations=[{...base,key:'seller:1|1',id:'seller:1',kind:'seller',status:'unknown',orders:0,daily_orders:0,days_left:null},{...base,key:'wb:1|2',id:'wb:1',kind:'wb',status:'unknown',orders:null,daily_orders:null,days_left:null}];
 f.set();f.requests[0].resolve(r);await tick();f.el('stockSegments').events.click({target:{closest:()=>({dataset:{stockSegment:'unknown'}})}});
 assert.match(f.el('stockRows').innerHTML,/Нет заказов/);assert.match(f.el('stockRows').innerHTML,/Нет данных/);assert.match(f.el('stockForecastReason').textContent,/за 28 полных дней: 1.*Недостаточно данных: 1/);assert.match(f.el('stockForecastNotice').textContent,/Без заказов за 28 дней: 1.*Недостаточно данных: 1/);assert.equal(f.requests.length,1,'reason labels and filters never request fresh orders');
 f.el('stockSearch').value='no-match';f.el('stockSearch').events.input();assert.equal(f.el('stockForecastReason').hidden,true,'reason follows visible rows, not unrelated warehouses or search matches');
 f.set(owner,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');assert.equal(f.el('stockForecastReason').textContent,'');assert.equal(f.el('stockForecastReason').hidden,true,'old shop reasons disappear synchronously');
}
