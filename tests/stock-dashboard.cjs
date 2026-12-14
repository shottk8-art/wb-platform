const assert=require('node:assert/strict');
const {summarize,state,isGrouped}=require('../assets/stock-dashboard.js');
const row=(id,nm_id,status,quantity,other={})=>({id,nm_id,status,quantity,warehouse:id.startsWith('seller:')?id:'Склад WB РФ ЦФО',kind:id.startsWith('seller:')?'seller':'wb',tracked:true,excluded:false,...other});
assert.equal(summarize(null),null);
const locations=[row('wb:1','1','out',0),row('wb:1','2','low',3,{days_left:1.5}),row('wb:2','1','ok',100,{days_left:50}),row('seller:2','3','unknown',8),row('seller:2','4','out',0,{excluded:true}),row('wb:3','5','low',4,{tracked:false,work:{quantity:20}})];
const model=summarize({locations,warehouses:[]});
assert.deepEqual(model.counts,{out:1,low:1,ok:1,unknown:1});assert.equal(model.total,4);assert.equal(model.products,3,'a product at two warehouses is two positions, one product');assert.equal(model.quantity,111);assert.equal(model.attention,2);assert.equal(model.riskWarehouses,1);assert.equal(model.work,undefined,'monitoring has no work counter');assert.equal(model.warehouses[0].id,'wb:1');assert.equal(model.warehouses[0].quantity,3);assert.equal(model.warehouses[0].days,1.5);assert.equal(model.tone,'out');
assert.equal(summarize({locations:[row('wb:1','1','ok',8),row('wb:2','2','unknown',null)],warehouses:[]}).quantity,null,'missing stock never creates a zero or complete total');
assert.equal(summarize({locations:[row('wb:1','1','unknown',8)],warehouses:[]}).tone,'unknown','no known deficit is not a green all-clear with incomplete forecasts');
assert.equal(summarize({locations:[row('wb:1','1','ok',8)],warehouses:[]}).tone,'ok');
assert.equal(summarize({locations:[],warehouses:[]}).tone,'empty');assert.equal(state({quantity:null,status:'out'}),'unknown');
const before=JSON.stringify(locations);summarize({locations,warehouses:[]});assert.equal(JSON.stringify(locations),before,'presentation never changes inventory classifications');
const explained=summarize({locations:[row('seller:1','1','unknown',8,{kind:'seller',daily_orders:0}),row('wb:1','2','unknown',8,{daily_orders:null}),row('seller:1','3','unknown',null,{kind:'seller',daily_orders:0})],warehouses:[],demand:{days:28,seller:true,wb:false}});
assert.equal(explained.noOrders,1,'only known stock plus a complete zero-order warehouse feed is zero demand');assert.equal(explained.unavailable,2,'denied history and missing quantities remain missing data');assert.equal(explained.counts.unknown,3,'reason labels do not change coverage or risk totals');
const fs=require('node:fs');const source=fs.readFileSync('assets/stock-dashboard.js','utf8');assert.doesNotMatch(source,/fetch\(|\.cabinet\(|supabase|XMLHttpRequest/,'charts never trigger provider or database requests');
console.log('Stock dashboard PASS: exact warehouse/position counts, shared-product distinction, unknown/null safety, legacy task independence, warehouse priority, no model mutation or extra API calls');

// The controller's overview eligibility must survive data, scope and permission changes.
const vm=require('node:vm'),nodes=new Map();
const element=id=>{if(!nodes.has(id))nodes.set(id,{id,hidden:false,disabled:false,textContent:'',innerHTML:'',dataset:{},children:[],events:{},setAttribute(){},removeAttribute(){},replaceChildren(){this.innerHTML=''},querySelectorAll(){return []},addEventListener(k,f){this.events[k]=f}});return nodes.get(id)};
const doc={getElementById:element,createElement:()=>element('tooltip'),body:{appendChild(){}},querySelectorAll:()=>[],addEventListener(){},hidden:false};
const browser={document:doc,matchMedia:()=>({matches:true,addEventListener(){}}),addEventListener(){},requestAnimationFrame:f=>f()};
vm.runInNewContext(fs.readFileSync('assets/stock-geography.js','utf8'),{window:browser,Map});vm.runInNewContext(source,{window:browser,Intl,Date,Map,Number});
const chart=browser.WBStockDashboard.create({onFilter(){},onHelp(){}}),overview=element('secStockOverview');
chart.setContext({enabled:true,active:false,overview:true});chart.loading();assert.equal(overview.hidden,false);assert.match(element('stockOverviewTitle').textContent,/Проверяем/);assert.equal(element('stockOverviewNotice').disabled,true);
chart.render({status:'ready',fetched_at:'2026-12-06T06:00:00Z',inventory:{logistics:{locations,warehouses:[]}}});assert.equal(overview.hidden,false);assert.match(element('stockOverviewTitle').textContent,/Нужно пополнить: 2/);assert.equal(element('stockOverviewNotice').disabled,false);
chart.setContext({enabled:true,active:false,overview:false});assert.equal(overview.hidden,true,'Ozon or non-overview scope hides WB signal');
chart.setContext({enabled:true,active:false,overview:true});assert.equal(overview.hidden,false,'WB scope reuses model');
chart.render({status:'ready',inventory:{logistics:{locations:[row('wb:1','1','unknown',8)],warehouses:[]}}});assert.match(element('stockOverviewTitle').textContent,/Нет прогноза/);assert.doesNotMatch(element('stockOverviewTitle').textContent,/дефицита нет/);
chart.setContext({enabled:false,active:false,overview:true});assert.equal(overview.hidden,true,'permission loss hides and resets model');chart.setContext({enabled:true,active:false,overview:true});assert.equal(overview.hidden,true,'a fresh shop cannot display previous model');
console.log('Stock overview state PASS: loading, cached WB/Ozon eligibility, honest unknown forecasts, permission and shop reset');

const withoutGhosts=summarize({locations:[row('wb:1','1','ok',8),row('wb:99','2','unknown',null,{missing:true,work:{quantity:10}})],warehouses:[{id:'wb:99',name:'Old task',tracked:true,missing:true}]});assert.equal(withoutGhosts.total,1);assert.equal(withoutGhosts.quantity,8);assert.equal(withoutGhosts.counts.unknown,0);assert.equal(withoutGhosts.warehouses.length,1,'old queue-only warehouse never appears in monitoring');

const mixedRows=[row('wb:1','1','low',12),row('wb:damaged','1','out',1000,{warehouse:'Коледино'}),row('wb:country','2','out',2000,{scope:'country',warehouse:'Склад WB РФ'}),row('seller:1','2','ok',6,{kind:'seller',warehouse:'Москва'})];
const mixed=summarize({locations:mixedRows,warehouses:[]});assert.equal(mixed.quantity,18);assert.equal(mixed.attention,1);assert.equal(mixed.warehouses.length,2,'only district and seller directions are monitored');
chart.setContext({enabled:true,active:false,overview:false});chart.render({inventory:{logistics:{locations:mixedRows,warehouses:[]}}});
const markup=element('stockWarehouseChart').innerHTML;assert.match(markup,/ЦФО · Центральный/);assert.match(markup,/Москва/);assert.doesNotMatch(markup,/Коледино|Склад не уточнён|data-stock-group-toggle|stock-district-chart/);assert.equal(element('stockTotal').textContent,'18');assert.equal(element('stockLow').textContent,'1');
console.log('FBW monitoring PASS: districts and FBS only, affected names and country aggregates excluded from figures and chart');
