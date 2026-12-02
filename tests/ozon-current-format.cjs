const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const header=['Дата начисления','Группа услуг','Тип начисления','Артикул','Название товара','Количество','Предельная цена','Сумма итого, руб.'];
function parse(rows,columns=header){
 const aoa=[['Период: 01.11.2026-30.11.2026'],columns,...rows];
 const app={XLSX:{read:()=>({SheetNames:['Начисления'],Sheets:{Начисления:{}}}),utils:{sheet_to_json:()=>aoa}},fflate:{unzipSync:()=>({'xl/worksheets/sheet1.xml':new TextEncoder().encode('<worksheet/>')})}};
 const ctx={window:app,document:{},Map,Set,Date,TextDecoder,Uint8Array,BigInt,Number};vm.createContext(ctx);
 for(const file of ['ozon-model.js','parse.js'])vm.runInContext(fs.readFileSync('assets/'+file,'utf8'),ctx);
 return app.WBParse.parseOzonAccruals({arrayBuffer:async()=>new ArrayBuffer(0)});
}
const row=(group,type,amount,quantity=0)=>['05.11.2026',group,type,'top-101','Сыворотка',quantity,760,amount];
const merged=(type,amount,quantity=0)=>row('Услуги маркетплейса и штрафы',type,amount,quantity);
(async()=>{
 const rows=[row('Продажи','Сумма реализации',500,2),row('Продажи','Баллы за скидки',1000,2),row('Продажи','Программы партнёров',20,2),
  row('Возвраты','Возврат суммы реализации',-100,1),row('Возвраты','Баллы за скидки',-200,1),row('Возвраты','Программы партнёров',-4,1),
  merged('Вознаграждение за продажу',-700),merged('Возврат вознаграждения',140),merged('Логистика',-80),merged('Логистика - отмена начисления',10),
  merged('Оплата за клик',-90),merged('Оплата за клик - отмена начисления',5),merged('Размещение на складе',-15),merged('Утилизация товара',-5),
  row('Услуги партнёров','Эквайринг',-20),merged('Новая неизвестная услуга',-30)];
 const result=await parse(rows),p=result.periods[0],r=p.report;
 assert.equal(r.bought_qty,1,'count physical goods once, not every sales component');
 assert.equal(r.sales_amount,1216,'retain realization, discounts, partners and signed refunds');
 assert.equal(r.sales_amount-r.transfer_goods,560,'restore commission from merged service types');
 assert.equal(r.ads_spend,85);assert.equal(r.delivery_cost,70);assert.equal(r.storage_cost,15);assert.equal(r.fines,5);assert.equal(r.other_fees,50);
 assert.equal(r.transfer_total-r.ads_spend,431,'do not deduct advertising twice');
 assert.equal(p.skus[0].bought_qty,1);assert.equal(p.analytics.totals.quantity,1);assert.equal(p.analytics.totals.net,'431.00');
 assert.equal(p.analytics.products[0].groups['Продвижение и реклама'],'-85.00');
 assert.equal(560+r.delivery_cost+r.storage_cost+r.fines+r.other_fees+r.ads_spend,r.sales_amount-(r.transfer_total-r.ads_spend),'all charges must reconcile');
 const credit=(await parse([row('Продажи','Выручка',100,1),row('Компенсации и декомпенсации','Компенсация',20)])).periods[0].report;
 assert.equal(credit.other_fees,-20,'credits reduce expense totals instead of disappearing');
 await assert.rejects(()=>parse([row('Продажи','Будущее название реализации',100,1)]),/тип.*продаж|продаж.*тип/i,'unknown sale format cannot silently import zero quantity');
 const api={};vm.runInNewContext(fs.readFileSync('assets/ozon-model.js','utf8'),{window:api,Map,Date,BigInt,Number});
 for(const damage of [x=>x.periods[0].skus[0].bought_qty++,x=>x.periods[0].skus[0].revenue++,x=>x.periods[0].analytics.days['2026-11-05'].net='0.00',x=>x.periods[0].report.ads_spend++,x=>x.transactionCount++]){
  const broken=structuredClone(result);damage(broken);assert.throws(()=>api.WBOzonModel.validateImport(broken.periods,broken.transactionCount),/автоматическую проверку/);
 }
 console.log('Ozon current format PASS: merged fees, renamed sales/refunds, one quantity per item, signed credits, unknown expenses retained, no advertising double count.');
})().catch(e=>{console.error(e);process.exitCode=1;});
