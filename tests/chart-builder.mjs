import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {CHART_SHOP,chartDetails,chartStock,funnelRows,collectFunnel} from '../supabase/functions/wb-api/chart-collection.ts';
import {financeChart,readCharts,memberCharts,funnelTotals,stockTotals,legacyDemand} from '../supabase/functions/wb-api/charts.ts';
import {costCatalogue} from '../supabase/functions/wb-api/articles.ts';
import {actionSections} from '../supabase/functions/wb-api/sections.ts';
import {aggregateFinanceRows,adsSnapshot,buyoutValue,orderPage,readCabinet} from '../supabase/functions/wb-api/cabinet.ts';
import {aggregateDailyFinance,operationDay} from '../supabase/functions/wb-api/daily.ts';
import {aggregateUnitFinance} from '../supabase/functions/wb-api/unit.ts';
import {campaignDebits,campaignStats} from '../supabase/functions/wb-api/article-ads.ts';
const require=createRequire(import.meta.url),M=require('../assets/chart-metrics.js'),D=require('../assets/daily-range.js');
const month=D.first(D.serial(D.today())-1).slice(0,7);
const dateFrom=month+'-01',dateTo=month+'-02',period={dateFrom,dateTo},body={month,marketplace:'wildberries'};
assert.deepEqual(actionSections('charts'),[]);
for(const action of ['daily','daily_start','unit','ozon_months'])assert.deepEqual(actionSections(action),['daily']);
await assert.rejects(readCharts({},'other-shop',body,true),e=>e.status===403);
await assert.rejects(readCharts({},CHART_SHOP,{...body,marketplace:'ozon'},true),e=>e.status===403);
const rows=[
 {rrdId:1,rrDate:dateFrom,vendorCode:'SKU',sellerOperName:'Продажа',docTypeName:'Продажа',quantity:3,retailPriceWithDisc:1000,retailAmount:2250,forPay:2100,acquiringFee:24,cashbackDiscount:37},
 {rrdId:2,rrDate:dateTo,vendorCode:'sku',sellerOperName:'Возврат',docTypeName:'Возврат',quantity:1,retailPriceWithDisc:1000,retailAmount:750,forPay:700,acquiringFee:8},
 {rrdId:3,rrDate:dateTo,vendorCode:'SKU',sellerOperName:'Логистика',deliveryService:100},
 {rrdId:4,rrDate:dateFrom,sellerOperName:'Удержание',bonusTypeName:'WB Продвижение',deduction:150},
 {rrdId:5,rrDate:dateTo,sellerOperName:'Удержание',bonusTypeName:'Джем',deduction:20}
];
const model=aggregateFinanceRows(rows,'5');
model.daily=aggregateDailyFinance(rows,period,'5');model.unit=aggregateUnitFinance(rows,'5');
// All layers need to apply the same quantity and money signs.
for(const docTypeName of [' ВОЗВРАТ ','возврат',undefined,' ']){
  const edited=[{...rows[0],sellerOperName:' продажа '},{...rows[1],sellerOperName:' ВОЗВРАТ ',docTypeName}];
  const normalized=aggregateFinanceRows(edited);
  assert.equal(normalized.bought_qty,2);
  assert.equal(normalized.totals.salesAmount,'2000.00');
  assert.equal(normalized.totals.forPay,'1400.00');
  assert.equal(normalized.products[1].for_pay,'-700.00');
  assert.equal(aggregateDailyFinance(edited,period).days[dateTo].quantity,-1);
  assert.equal(aggregateUnitFinance(edited).buckets[0].quantity,2);
  const detail=chartDetails(null,edited,operationDay,buyoutValue).items[1];
  assert.equal(detail.returns,1);assert.equal(detail.acquiring,'-8.00');
}
const before={row_count:1,chart_details:chartDetails(null,rows.slice(0,1),operationDay,buyoutValue)};
model.chart_details=chartDetails(before,rows.slice(1),operationDay,buyoutValue);
assert.equal(chartDetails({row_count:1},rows.slice(1),operationDay,buyoutValue),undefined);
const raw={data:{currency:'RUB',products:[{product:{nmId:17,vendorCode:'SKU'},statistic:{selected:{period:{start:dateFrom,end:dateFrom},orderCount:4,orderSum:4000,cartCount:10,openCount:50,buyoutCount:2,buyoutSum:2000,cancelCount:1,cancelSum:1000}}}]}};
const funnel=funnelRows(raw,dateFrom,orderPage),totals=funnelTotals(funnel,'sku');
assert.equal(totals.openCount,50);assert.equal(totals.addToWishlist,null);
assert.equal(M.evaluate(M.prepare([{days:[{date:dateFrom,...totals}]}]),dateFrom,dateFrom)('pendingOrders'),1);
const incoherent=funnelTotals([...funnel,{...funnel[0],orders:1,cancelCount:0}],'');
assert.equal(incoherent.orders,5);assert.equal(incoherent.buyoutCount,null);
assert.equal(funnelTotals([{orders:1.5,orderSum:-10}],'').orderSum,null);
assert.equal(funnelTotals([{orders:1.5,orderSum:-10}],'').orders,null);
const empty=M.evaluate(M.prepare([{days:[{date:dateFrom,orders:0,buyoutCount:0,cancelCount:0,internal:.10,media:.20}]}]),dateFrom,dateFrom);
assert.equal(empty('pendingOrders'),0);assert.equal(empty('buyoutRate'),null);
assert.equal(empty('ads'),.30);
assert.equal(M.evaluate(M.prepare([{days:[{date:dateFrom,orders:1,buyoutCount:0}]}]),dateFrom,dateFrom)('pendingOrders'),null);
assert.throws(()=>funnelRows(raw,dateTo,orderPage));
const expenses=[{advertId:22,updTime:dateFrom+'T10:00:00+03:00',updSum:150,paymentType:'Баланс'}];
const ad=campaignDebits(expenses,dateFrom,dateTo);
const traffic={views:300,clicks:20,orders:2,sum_price:2000,sum:150};
const campaign={advertId:22,sum:150,currency:'RUB',days:[{date:dateFrom,...traffic,apps:[{appType:1,nms:[{nmId:17,...traffic}]}]}]};
const stats=campaignStats([campaign],[22],dateFrom,dateTo,true);
assert.equal(campaignStats([campaign],[22],dateFrom,dateTo)[0].daily_stats.days[0].nms[0].traffic,undefined);
Object.assign(ad.campaigns[0],stats[0]);ad.status='downloaded';ad.traffic_version=1;ad.operator_version=1;
const orders={status:'downloaded',date_from:dateFrom,date_to:dateTo,orders_amount:'4000.00',orders_count:4,rows:orderPage(raw,dateFrom,dateFrom)};
const job={id:'fixture',date_from:dateFrom,date_to:dateTo,status:'complete',cursor_id:'5',row_count:5,finance_model:model,summary:{pilot:{finance_complete:true},api_sources:{
  orders,internal_ads:adsSnapshot(expenses,dateFrom,dateTo,true),article_ads:ad,media:{status:'downloaded',date_from:dateFrom,date_to:dateTo,amount:'0.00'}}}};
const shop={id:CHART_SHOP,name:'Example',tax_rate:6},costs=[{article:'sKu',cost_price:100}];
const cabinet=await readCabinet({},CHART_SHOP,period,job.id,{shop,costs,job,settings:[]});
const shopRows=financeChart(cabinet,job,'',new Set()),skuRows=financeChart(cabinet,job,'sku',new Set());
assert.equal(shopRows.length,2);
assert.equal(shopRows[0].payout,1950);
assert.equal(shopRows[0].profit,1470);
assert.equal(shopRows[1].profit,-660);
assert.equal(shopRows[1].subscription,20);
assert.equal(shopRows[1].returns,1);
assert.equal(shopRows[1].acquiring,-8);
assert.equal(skuRows[0].profit,1470);
assert.equal(skuRows[1].profit,-640); // no allocation of shared subscription
assert.equal(skuRows[0].clicks,20);
// A product that only incurred ad spend must still be included.
const noSale=structuredClone(job);
noSale.summary.api_sources.orders.rows.push({nm_id:'18',vendor_code:'Other',orders_count:0,orders_amount:'0.00'});
const campaignOnly=noSale.summary.api_sources.article_ads.campaigns[0];
campaignOnly.nms[0].nm_id=campaignOnly.daily_stats.days[0].nms[0].nm_id='18';
const noSaleCab=await readCabinet({},CHART_SHOP,period,job.id,{shop,costs,job:noSale,settings:[]});
const onlyAds=financeChart(noSaleCab,noSale,'other',new Set());
assert.equal(onlyAds[0].sales,0);assert.equal(onlyAds[0].internal,150);assert.equal(onlyAds[0].profit,-150);
assert.equal(financeChart(noSaleCab,noSale,'sku',new Set())[0].internal,0);
assert.equal(shopRows[0].adRevenue,2000);
// The spend feed is independent of the financial statement. A completed
// download may end two days later than the last posted financial operation.
const delayed=structuredClone(job),third=D.add(dateTo,1),fourth=D.add(third,1);
delayed.date_to=fourth;delayed.updated_at=third+'T21:15:00Z';
delayed.finance_model.daily.date_to=fourth;
const src=delayed.summary.api_sources;
src.internal_ads=adsSnapshot([...expenses,{...expenses[0],updTime:third+'T10:00:00+03:00',updSum:28155}],dateFrom,fourth,true);
src.media.date_to=src.orders.date_to=fourth;
const delayedCab=await readCabinet({},CHART_SHOP,{dateFrom,dateTo:fourth},job.id,{shop,costs,job:delayed,settings:[]});
const delayedRows=financeChart(delayedCab,delayed,'',new Set());
assert.equal(delayedRows.length,3);
assert.equal(delayedRows[2].financePending,true);
assert.equal(delayedRows[2].internal,28155);
assert.equal(delayedRows[2].sales,undefined);
assert.equal(delayedRows[2].profit,undefined);
const limitedPeriod=M.prepare([{days:delayedRows}]);
assert.equal(M.evaluate(limitedPeriod,dateFrom,third)('profit'),null);
assert.equal(M.evaluate(limitedPeriod,dateFrom,dateTo)('profit'),810);
assert.equal(M.evaluate(limitedPeriod,dateFrom,third)('internal'),28305);
// Charges can arrive on a different day from the impressions. Use the
// sole SKU in the validated campaign, never allocate by guesswork.
const shifted=structuredClone(job),c=shifted.summary.api_sources.article_ads.campaigns[0];
c.daily_stats.days[0].date=dateTo;
const shiftedNotes=new Set(),paid=financeChart(cabinet,shifted,'sku',shiftedNotes);
assert.equal(paid[0].internal,150);assert.equal(paid[1].internal,0);
assert.equal(paid[0].profit,1470);assert.equal(paid[0].clicks,undefined);assert.equal(paid[1].clicks,20);
assert.match([...shiftedNotes].join(' '),/единственному товару/);
const split=structuredClone(shifted),mixed=split.summary.api_sources.article_ads.campaigns[0];
for(const list of [mixed.nms,mixed.daily_stats.days[0].nms]){
  list[0].amount='110.00';list.push({...list[0],nm_id:'18',amount:'40.00'});
}
split.summary.api_sources.orders.rows.push({nm_id:'18',vendor_code:'Other'});
const unclear=financeChart(cabinet,split,'sku',new Set());
assert.equal(unclear[0].internal,null);assert.equal(unclear[0].profit,null);
const badDetail=structuredClone(job);
badDetail.finance_model.chart_details.items[0].gross++;
const verified=financeChart(cabinet,badDetail,'',new Set());
assert.equal(verified[0].gross,undefined);assert.equal(verified[0].sales,3000);
assert.equal(verified[1].returns,1);
const data=M.prepare([{days:[{...shopRows[0],...totals},shopRows[1]]}]);
const read=M.evaluate(data,dateFrom,dateTo);
assert.equal(read('sales'),2000);assert.equal(read('realized'),1500);
assert.equal(read('fee'),584);assert.equal(read('profit'),810);assert.equal(read('wb'),870);
assert.equal(read('drr'),7.5);assert.equal(read('margin'),40.5);
assert.equal(read('profitUnit'),405);assert.equal(read('cpc'),7.5);
assert.equal(read('orders'),null);assert.equal(read('orderDrr'),null);
assert.equal(M.evaluate(data,dateFrom,dateFrom)('openCart'),20);
assert.equal(M.evaluate(data,dateTo,dateTo)('drr'),null);
for(const id in M.all)assert(read(id)===null||Number.isFinite(read(id)));
const metrics=Object.keys(M.all).filter(k=>!M.all[k].internal);
for(const step of ['day','week','month']){
  const grouped=M.series(data,dateFrom,dateTo,step,metrics,true);
  assert.deepEqual(grouped.total.values,metrics.map(read));
  for(const row of [...grouped.current,...grouped.prior,grouped.before])
    assert(row.values.every(x=>x===null||Number.isFinite(x)));
}
const old=structuredClone(job);delete old.finance_model.chart_details;
delete old.summary.api_sources.article_ads.campaigns[0].daily_stats.days[0].operator;
const basic=financeChart(cabinet,old,'',new Set());
assert.equal(basic[0].returns,undefined);assert.equal(basic[0].views,undefined);
assert.equal(basic[0].profit,1470);
const stock=chartStock({catalogue:[{nm_id:'17',article:'sKu',orders:3,price28:123.4567}],rows:[
  {nm_id:'17',kind:'seller',quantity:4,size:'42'},
  {nm_id:'17',kind:'wb',warehouse:'Склад WB РФ ЦФО',quantity:8,size:'42'},
  {nm_id:'17',kind:'wb',warehouse:'Неизвестный склад',quantity:10}
]});
const inventory=stockTotals(stock,'sku',costCatalogue(costs));
assert.equal(inventory.stockCost,1200);assert.equal(inventory.sizes,1);assert.equal(inventory.potential,1481.48);
assert.equal(stockTotals(stock,'sku',new Map()).stockCost,null);
const combo=chartStock({catalogue:[{nm_id:17,article:'SKU',orders:3},{nm_id:18,article:'Retired',orders:2}],rows:[
  {nm_id:17,kind:'seller',quantity:1,size_id:'100'},
  {nm_id:17,kind:'wb',quantity:1,size:'S',warehouse:'Склад WB РФ ЦФО'}
]});
const comboTotals=stockTotals(combo,'',costCatalogue(costs));
assert.equal(comboTotals.orders28,5);
assert.equal(comboTotals.stockCost,200);
assert.equal(stockTotals(combo,'sku',new Map()).sizes,null);
assert.equal(stockTotals(combo,'retired',new Map()).fbw,undefined);
assert.equal(stockTotals([{article:'SKU',fbw:2,fbs:4,sizes:12}],'sku',new Map()).sizes,null);
const oldStock=[{nm:'17',article:'Known',fbw:20,fbs:4,orders28:50}];
const preceding=new Map(Array.from({length:28},(_,i)=>[D.add(dateFrom,-28+i),[
  {nm:'17',article:'Known',orders:4},{nm:'18',article:'Retired',orders:i<7?1:0}
]]));
preceding.set(dateFrom,[{nm:'18',article:'Retired',orders:100}]);
const supplement=legacyDemand(oldStock,dateFrom,preceding);
assert.deepEqual(supplement,[{nm:'18',article:'Retired',orders28:7,demandOnly:true}]);
const fixedStock=stockTotals([...oldStock,...supplement],'',new Map());
assert.equal(fixedStock.orders28,57);assert.equal(fixedStock.fbw,20);assert.equal(fixedStock.fbs,4);
preceding.delete(D.add(dateFrom,-28));
assert.equal(legacyDemand(oldStock,dateFrom,preceding),null);
const reports=[{days:[{date:dateFrom,fbw:90},{date:dateTo,...inventory}],month:{from:dateFrom,to:dateTo,orders:30}}];
const r=M.evaluate(M.prepare(reports),dateFrom,dateTo);
const history=M.prepare([{days:[{date:dateFrom,orders:11,orderSum:500,internal:100,media:5},{date:dateTo,orders:5,orderSum:1000,internal:45,media:0}],
  month:{from:dateFrom,to:dateTo,orders:99,orderSum:900}}]);
for(const grouping of ['day','week','month']){
 const totals=M.series(history,dateFrom,dateTo,grouping,['orders','orderSum','orderDrr'],false);
 assert.deepEqual(totals.total.values,[16,1500,10]);
 assert.equal(totals.current.reduce((s,d)=>s+d.values[0],0),16);
}
assert.equal(r('stock'),12);assert.equal(r('cover'),112);assert.equal(r('orders'),30);
assert.equal(M.evaluate(M.prepare(reports),dateFrom,dateFrom)('orders'),null);
assert.equal(M.spans('2026-12-06','2026-12-14','week').length,3);
assert.equal(M.spans('2026-11-30','2026-12-01','month').length,2);
const seen=[];
const db={from(name){
  seen.push(name);
  const response={data:({shops:shop,sku_costs:costs,wb_api_preview_jobs:[job],wb_chart_days:[{day:dateFrom,funnel,stock}],wb_stock_snapshots:null})[name]};
  return Object.assign(response,{select(){return this},eq(k,v){if(k==='shop_id'||k==='id')assert.equal(v,CHART_SHOP);return this},single(){return this},maybeSingle(){return this},order(){return this},limit(){return this},range(){return this},gte(){return this},lte(){return this}});
}};
const authorized={
  from(name){
    if(name==='shop_members'){
      return {select(){return this},eq(k,v){this[k]=v;return this},maybeSingle(){
        assert.equal(this.shop_id,CHART_SHOP);
        return {data:['member','logistics'].includes(this.user_id)?{user_id:this.user_id}:null};
      }};
    }
    const query=db.from(name);
    if(name==='shops')query.data={...shop,owner_id:'owner'};
    return query;
  },
  rpc(name,{p_user_id,p_section}){
    assert.equal(name,'app_section_allowed');assert.equal(p_section,'stocks');
    return {data:['owner','logistics'].includes(p_user_id)};
  }
};
for(const id of ['stranger','stock-viewer','removed'])
  await assert.rejects(memberCharts(authorized,CHART_SHOP,id,body),e=>e.status===403);
assert(!seen.includes('wb_chart_days'));
await assert.rejects(memberCharts(authorized,CHART_SHOP,'member',{...body,marketplace:'ozon'}),e=>e.status===403);
await assert.rejects(memberCharts(authorized,'other-shop','owner',body),e=>e.status===403);
const member=await memberCharts(authorized,CHART_SHOP,'member',{...body,stocks:true});
assert.equal(member.stocks,false);assert.equal(member.days[0].orders,4);assert.equal(member.days[0].stockCost,undefined);
const limited=await readCharts(db,CHART_SHOP,body,false);
assert.equal(limited.days[0].stockCost,undefined);assert(!seen.includes('wb_stock_snapshots'));
assert.equal(limited.days[0].orders,4);assert.equal(limited.month.orders,4);
for(const user of ['owner','logistics'])assert.equal((await memberCharts(authorized,CHART_SHOP,user,body)).stocks,true);
const full=await readCharts(db,CHART_SHOP,{...body,article:'SKU'},true);
assert.equal(full.days[0].stockCost,1200);assert.equal(full.days[0].profit,1470);
// A legacy stock day at a month boundary needs the preceding month. The
// extra read must remain shop-scoped, bounded and invisible in the graph.
preceding.set(D.add(dateFrom,-28),[{nm:'18',article:'Retired',orders:1}]);
let prefixCalls=0;
const archive={from(name){
  if(name!=='wb_chart_days')return db.from(name);
  return {
    select(fields){this.fields=fields;return this;},
    eq(field,id){assert.equal(field,'shop_id');assert.equal(id,CHART_SHOP);return this;},
    gte(field,start){this.start=start;return this;},
    lte(field,end){
      if(this.start===dateFrom)return {data:[{day:dateFrom,funnel,stock:oldStock}]};
      prefixCalls++;
      assert.equal(this.fields,'day,funnel');assert.equal(this.start,D.add(dateFrom,-28));assert.equal(end,D.add(dateFrom,-1));
      return {data:[...preceding].filter(([d])=>d<dateFrom).map(([day,funnel])=>({day,funnel}))};
    }
  };
}};
const archiveDay=await readCharts(archive,CHART_SHOP,body,true);
assert.equal(archiveDay.days[0].orders28,57);assert.equal(archiveDay.days[0].restoredDemand,7);
assert(!archiveDay.articles.includes('Retired'));assert.equal(prefixCalls,1);
const noStockAccess=await readCharts(archive,CHART_SHOP,body,false);
assert.equal(noStockAccess.days[0].orders28,undefined);assert.equal(prefixCalls,1);
const knownStock=await readCharts(archive,CHART_SHOP,{...body,article:'Known'},true);
assert.equal(knownStock.days[0].orders28,50);assert.equal(prefixCalls,1);
preceding.delete(D.add(dateFrom,-5));
const shortHistory=await readCharts(archive,CHART_SHOP,body,true);
assert.equal(shortHistory.days[0].orders28,null);assert.equal(shortHistory.days[0].fbw,20);
const denied={from(){return {update(){return this},eq(){return this},gt(){return this},select(){return this},maybeSingle(){return {data:null}}}}};
await assert.rejects(collectFunnel(denied,'used',()=>assert.fail(),orderPage),e=>e.status===403);
const inv=M.evaluate(M.prepare([{days:[{date:dateFrom,fbw:2,fbs:4,qty:2},{date:dateTo,fbw:1,fbs:5,qty:1}]}]),dateFrom,dateTo);
assert.equal(inv('turnover'),4);assert.equal(r('turnover'),null);
assert.equal(read('services'),854);assert(Math.abs(read('servicesShare')-42.7)<1e-8);
const aligned=M.series(data,'2026-03-01','2026-03-31','day',['profit'],true);
assert.equal(aligned.prior[27].from,'2026-02-28');assert.equal(aligned.prior[28].values[0],null);
const weekly=M.series(data,'2026-12-06','2026-12-14','week',['profit'],true);
assert.equal(weekly.prior[0].from,weekly.prior[0].to);
assert.equal(weekly.prior.at(-1).to,'2026-12-05');
for(const step of ['day','week','month']){
  for(const [from,to] of [['2026-02-01','2026-02-28'],['2024-02-01','2024-02-29'],['2026-02-01','2026-03-31'],['2026-03-01','2026-03-31'],['2026-11-25','2026-12-09']]){
    const range=D.previous(from,to),days=[];
    for(let date=range.dateFrom;date<=to;date=D.add(date,1))days.push({date,sales:1,orders:2,profit:date.endsWith('01')?3:0});
    const s=M.series(M.prepare([{days}]),from,to,step,['sales','orders','margin'],true);
    assert.equal(s.current.length,s.prior.length);
    for(const [rows,total] of [[s.current,s.total],[s.prior,s.before]]){
      assert.equal(rows.reduce((n,r)=>n+(r.values[0]??0),0),total.values[0]);
      assert.equal(rows.reduce((n,r)=>n+(r.values[1]??0),0),total.values[1]);
      assert.equal(rows.filter(r=>r.from).at(-1).to,total.to);
    }
  }
}
assert.equal(M.evaluate(M.prepare([{days:[{date:dateFrom,sales:40,profit:20},{date:dateTo,sales:60,profit:0}]}]),dateFrom,dateTo)('margin'),20);
let written=null,release=null;
const worker={
  from(table){
    const chain={update(p){if(!p.used)release=p;return this;},select(){return this},eq(){return this},gt(){return this},
      maybeSingle(){return {data:{day:dateFrom,pending:[]}};},
      upsert(payload){assert.equal(table,'wb_chart_days');written=payload;return {error:null};}};
    return chain;
  },
  rpc(name,{p_shop_id}){
    assert.equal(p_shop_id,CHART_SHOP);
    if(name==='wb_api_claim_analytics')return {data:0};
    assert.equal(name,'wb_api_read_key');
    return {data:'test.'+btoa(JSON.stringify({acc:3})).replace(/=/g,'')+'.'+'x'.repeat(120)};
  }
};
const fetched=await collectFunnel(worker,'fixture',async(_token,url,body)=>{
  assert(url.endsWith('/sales-funnel/products'));assert.deepEqual(body.selectedPeriod,{start:dateFrom,end:dateFrom});
  return raw;
},orderPage);
assert(fetched.processed);assert.equal(written.funnel[0].orders,4);assert.equal(written.day,dateFrom);
assert.equal(release.lease,null);assert.equal(release.day,null);
assert.deepEqual(await collectFunnel({...worker,rpc:()=>({data:63})},'wait',()=>assert.fail(),orderPage),{processed:false});
console.log('Wear Plus charts OK ·',Object.values(M.all).filter(x=>!x.internal).length,'metrics');
