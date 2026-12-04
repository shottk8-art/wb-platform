import {cents,rub} from './core.ts';
import {articleKey} from './articles.ts';

const micros=(value:any)=>{
 const m=String(value??'').match(/^(-?)(\d{1,13})\.(\d{6})$/);
 if(!m)throw Error('Invalid promotion amount');
 return (m[1]?-1n:1n)*(BigInt(m[2])*1000000n+BigInt(m[3]));
};
// Round once per seller article, after summing its Ozon SKUs at source precision.
const rounded=(value:bigint)=>value/10000n+(value%10000n>=5000n?1n:value%10000n< -5000n?-1n:0n);
const ratio=(a:any,b:any)=>a==null||b==null||cents(b)<=0n?null:Number(cents(a))/Number(cents(b))*100;

export function applyOzonUnitAdvertising(result:any,model:any,source:any){
 const metadata:any={status:'not_loaded'};
 if(!source?.model)return {...result,advertising:{...metadata,status:source?.has_other_period?'period_mismatch':'not_loaded'}};
 const report=source.model,p=report.periods?.[0];
 if(report.source!=='promotion'||!p||p.from!==model.coverage.from||p.to!==model.coverage.to)return {...result,advertising:{status:'period_mismatch'}};
 try{
  const skus=p.skus;if(!Array.isArray(skus)||new Set(skus.map((s:any)=>s.sku)).size!==skus.length)throw Error('Invalid SKU breakdown');
  if(skus.reduce((n:bigint,s:any)=>n+micros(s.expense),0n)!==micros(p.expense))throw Error('Invalid promotion total');
  const out=structuredClone(result),products=new Map<string,any>(out.products.map((p:any)=>[articleKey(p.article),p]));
  const sums=new Map<string,bigint>(),unmatched:any[]=[];
  let unassigned=0n;
  for(const s of skus){
   const amount=micros(s.expense),links=model.sku_articles?.[s.sku];
   const candidates=Array.isArray(links)?[...new Set(links.filter((a:any)=>typeof a==='string'&&a.trim()).map(articleKey))]:[];
   const key=s.sku!=='0'&&candidates.length===1?candidates[0]:null;
   if(key && products.has(key))sums.set(key,(sums.get(key)||0n)+amount);
   else {unassigned+=amount;if(s.sku!=='0')unmatched.push({sku:s.sku,reason:candidates.length>1?'ambiguous':'missing_link',expense:rub(rounded(amount))});}
  }
  const commonAds=out.common_expenses.filter((e:any)=>e.key==='internal'&&!e.reference).reduce((n:bigint,e:any)=>n+cents(e.amount),0n);
  const financial=commonAds+out.products.reduce((n:bigint,p:any)=>n+cents(p.internal_ads),0n);
  const info:any={status:sums.size?'applied':'needs_mapping',upload_id:source.upload_id,from:p.from,to:p.to,financial_total:rub(financial),statistical_total:rub(rounded(micros(p.expense))),unassigned:rub(rounded(unassigned)),unmatched_skus:unmatched,matched_articles:sums.size};
  if(!sums.size)return {...result,advertising:info};
  for(const [key,amount] of sums){
   const product=products.get(key),ad=rounded(amount),delta=ad-cents(product.internal_ads);
   const expense=product.expenses.find((e:any)=>e.key==='internal');
   if(expense){expense.amount=rub(ad);expense.label='Продвижение и реклама';}else product.expenses.push({key:'internal',label:'Продвижение и реклама',amount:rub(ad)});
   product.internal_ads=rub(ad);product.advertising_source='promotion';
   if(product.total_expenses!=null)product.total_expenses=rub(cents(product.total_expenses)+delta);
   if(product.net_profit!=null)product.net_profit=rub(cents(product.net_profit)-delta);
   product.drr=ratio(product.internal_ads,product.sales);product.margin=ratio(product.net_profit,product.sales);product.profitability=ratio(product.net_profit,product.total_expenses);
  }
  const attributed=out.products.reduce((n:bigint,p:any)=>n+cents(p.internal_ads),0n),withoutSku=rounded(unassigned),adjustment=financial-attributed-withoutSku;
  // Remove the original shared advertising once. The two signed remainder
  // lines reconcile the statistical allocation to the unchanged accrual total.
  out.common_expenses=out.common_expenses.filter((e:any)=>e.key!=='internal'||e.reference);
  if(withoutSku!==0n)out.common_expenses.push({key:'ozon_ads_unassigned',label:'Реклама без привязки к товару',amount:rub(withoutSku)});
  if(adjustment!==0n)out.common_expenses.push({key:'ozon_ads_difference',label:'Разница распределения рекламы с начислениями',amount:rub(adjustment)});
  info.attributed= rub(attributed);info.adjustment=rub(adjustment);
  return {...out,advertising:info};
 }catch{return {...result,advertising:{status:'invalid_source'}};}
}
