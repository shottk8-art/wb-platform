// Synthetic Ozon ListExpense fixtures; no shop/campaign source data.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const headers=['ID кампании','Название кампании','Тип услуги','Тип продвижения','Дата начисления','Расход, ₽','Бонусы, ₽'];
function parse(rows,columns=headers){
 const app={XLSX:{read:()=>({SheetNames:['Детализация расходов'],Sheets:{'Детализация расходов':{}}}),utils:{sheet_to_json:()=>[['Детализация расходов'],columns,...rows]}},fflate:{unzipSync:()=>({'xl/worksheets/sheet1.xml':new TextEncoder().encode('<worksheet/>')})}};
 vm.runInNewContext(fs.readFileSync('assets/parse.js','utf8'),{window:app,document:{},Map,Set,Date,TextDecoder,Uint8Array,BigInt,Number});
 return app.WBParse.parseOzonAdExpenses({arrayBuffer:async()=>new ArrayBuffer(0)});
}
const row=(date,amount,bonus=0,id=1,type='Оплата за клик')=>[id,'Кампания <A>','Электронная услуга: '+type,type,date,amount,bonus];
(async()=>{
 const p=await parse([row('2026.11.01','0,10',2),row('2026.11.01',.2),row('2026.11.30',-5,-1),row('2026.12.01',100,3,2)]);
 assert.equal(p.row_count,4);assert.equal(p.expense,'95.30');assert.equal(p.bonuses,'4.00');
 assert.equal(p.date_from,'2026-11-01');assert.equal(p.date_to,'2026-12-01');assert.equal(p.periods.length,2);
 assert.equal(p.periods[0].expense,'-4.70');assert.equal(p.periods[0].campaigns.length,1);assert.equal(p.periods[0].days[0].expense,'0.30');assert.equal(p.periods[0].campaigns[0].name,'Кампания <A>');
 assert.equal((await parse([row('2026.11.01',10,5)])).expense,'10.00','bonuses are a separate source column, never added to the expense');
 assert.equal((await parse([row('01.11.2026',10)])).date_from,'2026-11-01');
 await assert.rejects(()=>parse([row('2026.02.30',10)]),/дат/i);
 await assert.rejects(()=>parse([row('не дата',10)]),/дат/i);
 await assert.rejects(()=>parse([row('2026.11.01','—')]),/сумм|расход/i);
 await assert.rejects(()=>parse([row('2026.11.01','10 руб.')]),/сумм|расход/i);
 await assert.rejects(()=>parse([row('2026.11.01',.001)]),/копе/i);
 await assert.rejects(()=>parse([row('2026.11.01',10)],headers.filter(h=>h!=='Бонусы, ₽')),/Детализац/);
 await assert.rejects(()=>parse([]),/операц/i);
 await assert.rejects(()=>parse([[...row('2026.11.01',10)].map((v,i)=>i===0?'Итого':v)]),/кампани/i,'unrecognized summary rows cannot silently become charges');
 const source=fs.readFileSync('assets/parse.js','utf8');assert.doesNotMatch(source.slice(source.indexOf('async function parseOzonAdExpenses'),source.indexOf('window.WBParse =')),/fetch\(|supabase/);
 console.log('Ozon ads parser PASS: original columns, signed exact cents, separate bonuses, month/day/campaign aggregates, strict dates and no inferred SKU attribution.');
})().catch(e=>{console.error(e);process.exitCode=1;});
