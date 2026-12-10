import {ApiError,cents,rub,validatePeriod} from './core.ts';

export function expenseEntries(value:any,month:string) {
  if(!Array.isArray(value)||value.length>100)throw new ApiError(400,'Допустимо до 100 расходов за месяц');
  const ids=new Set();
  return value.map(item=>{
    if(!item||typeof item!=='object'||typeof item.id!=='string'||!/^[a-zA-Z0-9-]{8,64}$/.test(item.id)||ids.has(item.id)
      ||!['operating','external'].includes(item.kind)||typeof item.note!=='string'||item.note.length>120
      ||typeof item.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(item.date)||item.date.slice(0,7)!==month)
      throw new ApiError(400,'Проверьте дату, категорию и описание расхода');
    validatePeriod(item.date,item.date);
    const amount=cents(item.amount);if(amount<=0n||amount>100000000000n)throw new ApiError(400,'Введите сумму расхода от 0,01 до 1 000 000 000 ₽');
    ids.add(item.id);return {id:item.id,date:item.date,kind:item.kind,amount:rub(amount),note:item.note.trim()};
  });
}
export function manualExpenseSlice(settings:any,from:string,to:string,whole:boolean) {
  const entries=settings?.dated_expenses||[], sums={operating:0n,external:0n},selected={operating:0n,external:0n};
  for(const e of entries){if(!Object.hasOwn(sums,e.kind))throw new ApiError(409,'Проверьте сохранённые расходы');sums[e.kind as keyof typeof sums]+=cents(e.amount);if(e.date>=from&&e.date<=to)selected[e.kind as keyof typeof sums]+=cents(e.amount);}
  const legacy={operating:cents(settings?.operational_expenses??0)-sums.operating,external:cents(settings?.external_promotion_expenses??0)-sums.external};
  if(legacy.operating<0n||legacy.external<0n)throw new ApiError(409,'Даты расходов не совпали с итогами месяца');
  return {operating:rub(selected.operating+(whole?legacy.operating:0n)),external:rub(selected.external+(whole?legacy.external:0n)),
    undated:!whole&&(legacy.operating!==0n||legacy.external!==0n),legacy:{operating:rub(legacy.operating),external:rub(legacy.external)}};
}
export async function saveManualExpenseDates(admin:any,shopId:string,body:any) {
  if(!['api','files'].includes(body.source)||!['wildberries','ozon'].includes(body.marketplace)||body.source==='api'&&body.marketplace!=='wildberries'
    ||!/^\d{4}-(0[1-9]|1[0-2])$/.test(body.month||'')||!Number.isSafeInteger(body.revision)||body.revision<0)
    throw new ApiError(400,'Проверьте магазин, площадку и месяц расходов');
  validatePeriod(body.month+'-01',body.month+'-01');
  const entries=expenseEntries(body.entries,body.month);
  const amount=(value:any)=>{const n=cents(value);if(n<0n||n>100000000000n)throw new ApiError(400,'Проверьте сумму расходов без даты');return n;};
  const op=amount(body.operating),ext=amount(body.external),sum=(kind:string)=>entries.filter(e=>e.kind===kind).reduce((n,e)=>n+cents(e.amount),0n);
  if(op+sum('operating')>100000000000n||ext+sum('external')>100000000000n)throw new ApiError(400,'Итог расходов категории за месяц не должен превышать 1 000 000 000 ₽');
  const values={operational_expenses:rub(op+sum('operating')),external_promotion_expenses:rub(ext+sum('external')),dated_expenses:entries,updated_at:new Date().toISOString()};
  const api=body.source==='api',table=api?'wb_api_month_settings':'monthly_reports';
  const scope=(q:any)=>{q=q.eq('shop_id',shopId);return api?q.eq('month',body.month+'-01'):q.eq('marketplace',body.marketplace).eq('year',+body.month.slice(0,4)).eq('month',+body.month.slice(5));};
  const old=await scope(admin.from(table).select('expenses_revision')).maybeSingle();
  if(old.error)throw new ApiError(500,'Не удалось прочитать расходы');
  if(!old.data&&!api)throw new ApiError(409,'Сначала загрузите отчёт за этот месяц');
  if(old.data&&old.data.expenses_revision!==body.revision)throw new ApiError(409,'Расходы уже изменены. Обновите страницу и повторите');
  const result=old.data?await scope(admin.from(table).update(values)).eq('expenses_revision',body.revision).select('expenses_revision'):
    await admin.from(table).insert({shop_id:shopId,month:body.month+'-01',...values}).select('expenses_revision');
  if(result.error?.code==='23505'||!result.error&&!result.data?.length)throw new ApiError(409,'Расходы уже изменены. Обновите страницу и повторите');
  if(result.error)throw new ApiError(500,'Не удалось сохранить расходы');
  return {saved:true,revision:result.data[0].expenses_revision};
}
