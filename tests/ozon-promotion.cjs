const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const headers=['SKU','Название товара','Инструмент','Место размещения','ID кампании','Расход, ₽'];
function parse(rows,period='Период: 01.11.2026 - 30.11.2026'){
 const sheets={Statistics:[[period],headers,...rows],Union:[[period],['SKU в продвижении','Расход, ₽'],[999,99999]]};
 const app={XLSX:{read:()=>({SheetNames:Object.keys(sheets),Sheets:{Statistics:{name:'Statistics'},Union:{name:'Union'}}}),utils:{sheet_to_json:s=>sheets[s.name]}},fflate:{unzipSync:()=>({'xl/worksheets/sheet1.xml':new TextEncoder().encode('<worksheet/>')})}};
 vm.runInNewContext(fs.readFileSync('assets/parse.js','utf8'),{window:app,document:{},Map,Set,Date,TextDecoder,Uint8Array,BigInt,Number});
 return app.WBParse.parseOzonAdExpenses({arrayBuffer:async()=>new ArrayBuffer(0)});
}
const row=(sku,id,amount,name='Тестовый товар')=>[sku,name,'Оплата за клик','Поиск',id,amount];
(async()=>{
 const p=await parse([row(1,10,.123456),row(1,10,.2),row(1,11,3),row(2,12,-1),row(0,0,2,'')]);
 assert.equal(p.source,'promotion');assert.equal(p.row_count,5);assert.equal(p.expense,'4.323456');
 const m=p.periods[0];assert.equal(m.skus.length,3);assert.equal(m.campaigns.length,4);assert.equal(m.skus.find(s=>s.sku==='1').expense,'3.323456');
 assert.equal(m.skus.find(s=>s.sku==='0').expense,'2.000000');assert.equal(m.days,undefined);assert.equal(p.bonuses,undefined);
 assert.equal((await parse([row(1,1,'0,000001')])).expense,'0.000001');
 assert.equal((await parse([row(1,1,10)],'Период: 12.11.2026 - 15.11.2026')).date_from,'2026-11-12');
 await assert.rejects(()=>parse([row(1,1,10)],'Период: 01.10.2026 - 30.11.2026'),/отдельно за каждый месяц/);
 await assert.rejects(()=>parse([row(1,1,10)],'Период: 31.02.2026 - 31.02.2026'),/месяц/);
 await assert.rejects(()=>parse([row(1,1,10)],'Нет периода'),/период/);
 await assert.rejects(()=>parse([row('Итого',1,10)]),/SKU/);
 await assert.rejects(()=>parse([row(1,1,'—')]),/расход/);
 await assert.rejects(()=>parse([row(1,1,.0000001)]),/расход/);
 await assert.rejects(()=>parse([row(1,1,10,'')]),/SKU/);
 await assert.rejects(()=>parse([row(1,1,10,'A'),row(1,2,10,'B')]),/названия/);
 console.log('Ozon promotion PASS: six-decimal exact amounts, SKU0 separate, Union excluded, no inferred article/daily/bonus data, strict dates, malformed and cross-month reports rejected.');
})().catch(e=>{console.error(e);process.exitCode=1;});
