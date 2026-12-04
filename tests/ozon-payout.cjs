// Synthetic regression amounts; private source snapshots are kept outside this checkout.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const document={getElementById(){return null;},createElement(){return {set innerHTML(html){const number={textContent:'',classList:{add(){},remove(){}}};this.content={firstChild:{html,number,querySelector:()=>number}};}};}};
const window={matchMedia:()=>({matches:true})};
const ctx=vm.createContext({window,document,Intl,Map,Set,WeakMap,Date,console});
for(const f of ['dashboard.js','period-range.js'])vm.runInContext(fs.readFileSync('assets/'+f,'utf8'),ctx);
const d=window.WBDashboard,r=window.WBRange;
const report={marketplace:'ozon',year:2026,month:11,sales_amount:250000,bought_qty:200,transfer_goods:120000.25,transfer_total:100000.25,ads_spend:90000.15,wb_media_spend:0,external_promotion_expenses:0};
const derive=(rep=report)=>d.computeDerived(rep,[],new Map(),6);
function payoutCard(derived,previous,scope){const root={children:[],appendChild(c){this.children.push(c);}};d.renderKPI(root,derived,previous,scope);return root.children.find(c=>/kpi-label\">(?:К выплате|Итого к перечислению)/.test(c.html));}
async function main(){
 const ozon=derive();
 assert.equal(payoutCard(ozon,null,'ozon').number.textContent.replace(/\s/g,''),'10000','Ozon payout card must deduct advertising already in the accruals');
 assert.equal(Math.round(ozon.netProfit*100),-499990,'profit must keep its single advertising deduction');
 assert.equal(report.transfer_total,100000.25,'the stored pre-advertising base must remain untouched');
 const wb=derive({...report,marketplace:'wildberries',transfer_total:100000,ads_spend:1000});
 assert.equal(payoutCard(wb,null,'wildberries').number.textContent.replace(/\s/g,''),'100000');
 const combined=d.combineDerived([{derived:wb,shop:{marketplace:'wildberries'}},{derived:ozon,shop:{marketplace:'ozon'}}]);
 assert.equal(payoutCard(combined,null,'all').number.textContent.replace(/\s/g,''),'110000');
 const ranged=r.aggregate([{derived:ozon,marketplace:'ozon'},{derived:ozon,marketplace:'ozon'}]);
 assert.equal(payoutCard(ranged,null,'ozon').number.textContent.replace(/\s/g,''),'20000');
 assert.equal(r.trendPoint({year:2026,month:11},ranged).transfer,20000.20);
 window.supabaseClient={rpc:async()=>({data:[{report,cogs:0}],error:null})};
 const trend=await d.loadTrendData('only-this-shop',6,'ozon');assert.equal(trend[0].transfer,10000.10);
 assert.equal(d.combineTrend([trend,[{year:2026,month:11,transfer:100000}]])[0].transfer,110000.10);
 const api=d.fromApiCabinet({economy:{payout:700},sources:{},finance:{},products:[]});
 assert.equal(payoutCard(api,null,'wildberries').number.textContent,'700');
 const unknown=d.combineDerived([{derived:d.fromApiCabinet(null),shop:{marketplace:'wildberries'}},{derived:ozon,shop:{marketplace:'ozon'}}]);
 assert.match(payoutCard(unknown,null,'all').html,/kpi-number\">—/);
 assert.equal(d.payoutAmount(derive({...report,transfer_total:0,ads_spend:5}),'ozon'),-5,'negative accruals are real, not zero');
 assert.equal(d.payoutAmount(derive({...report,transfer_total:null}),'ozon'),null);
 assert.match(payoutCard(ozon,derive({...report,ads_spend:85000.15}),'ozon').html,/−5\s?000/,'comparison uses after-advertising values');
 console.log('Ozon payout PASS: card, comparison, trend, multi-month and combined totals; WB and net profit unchanged.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
