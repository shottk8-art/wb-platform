import {cents} from './core.ts';

// Verify saved aggregates locally. Reading a dashboard never calls WB.
// This detects inconsistent processing; it does not certify upstream finality.
export function financeIntegrity(model:any,job:any={}) {
  const issues:string[]=[],checks:string[]=[];
  const fail=(reason:string)=>{if(!issues.includes(reason))issues.push(reason);};
  const decimal=(value:any)=>typeof value==='string'&&/^-?\d+\.\d{2}$/.test(value);
  if(model?.version!==1||!Number.isSafeInteger(model.row_count)||model.row_count<0||!Array.isArray(model.products)||!model.totals)return {status:'error',issues:['Некорректный финансовый снимок'],checks};
  if(job.row_count!=null&&Number(job.row_count)!==model.row_count)fail('Количество строк финансового снимка не совпало с загрузкой');
  if(job.cursor_id!=null&&String(job.cursor_id)!==String(model.cursor_id))fail('Курсор финансового снимка не совпал с загрузкой');
  const keys=Object.keys(model.totals).filter(k=>k!=='salesAmount'||model.totals[k]!=null);
  if(keys.some(k=>!decimal(model.totals[k])))return {status:'error',issues:['Некорректные денежные итоги'],checks};
  checks.push('snapshot');
  if(model.totals.salesAmount!=null&&model.sales_covered_rows===model.row_count){
    if(model.products.some((p:any)=>!decimal(p.sales_revenue))||model.products.reduce((n:bigint,p:any)=>n+cents(p.sales_revenue),0n)!==cents(model.totals.salesAmount))fail('Сумма продаж не совпала с итогами по артикулам');
    checks.push('sku_sales');
  }
  const verify=(buckets:any[],source:any,label:string)=>{
    if(source.row_count!==model.row_count||String(source.cursor_id)!==String(model.cursor_id))return;
    if(buckets.some(b=>!Number.isSafeInteger(b.rows)||!Number.isSafeInteger(b.quantity)||!b.totals||keys.some(k=>!decimal(b.totals[k])))||buckets.reduce((n,b)=>n+b.rows,0)!==model.row_count||buckets.reduce((n,b)=>n+b.quantity,0)!==model.bought_qty){fail(`Не совпали строки или количество: ${label}`);return;}
    for(const k of keys)if(buckets.reduce((n,b)=>n+cents(b.totals[k]),0n)!==cents(model.totals[k]))fail(`Не совпали финансовые итоги: ${label}`);
    checks.push(label);
  };
  if(model.daily?.version===1&&model.daily.days)verify(Object.values(model.daily.days),model.daily,'days');
  if(model.unit?.version===1&&!model.unit.incomplete&&Array.isArray(model.unit.buckets))verify(model.unit.buckets,model.unit,'sku_ledger');
  const observed=Object.keys(model.daily?.days||{}).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1)||null;
  return {status:issues.length?'error':'passed',issues,checks,observed_to:observed};
}
