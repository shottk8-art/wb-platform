(function(root){
  'use strict';
  const d=root.WBDayRange||(typeof require==='function'&&require('./daily-range.js'));
  const all={},money='₽',count='шт.',pct='%',sku='sku',store='store';
  let group='';
  function field(id,label,unit=money,hint='',options={}){
    all[id]={id,label,unit,group,hint,...options};
  }
  function formula(id,label,unit,hint,inputs,fn,options={}){
    field(id,label,unit,hint,{inputs,fn,...options});
  }
  function ratio(id,label,a,b,unit=pct,hint='',factor=unit===pct?100:1,options={}){
    formula(id,label,unit,hint||all[a].label+' / '+all[b].label,[a,b],(x,y)=>y>0?x/y*factor:null,{...options,denominator:b});
  }
  const shop={only:store},product={only:sku};
  group='Продажи';
  field('sales','Сумма продаж',money,'По цене продавца до СПП, за вычетом возвратов.');
  field('realized','Продажи после СПП',money,'«Вайлдберриз реализовал» за вычетом возвратов.');
  field('qty','Выкупили',count,'Проданные единицы за минусом возвратов по дате операции.');
  field('gross','Продажи до возвратов',count);
  field('grossSales','Выручка до возвратов',money,'В ценах продавца до СПП.');
  field('returns','Возвраты',count);
  field('returnSales','Сумма возвратов',money,'До скидки WB.');
  ratio('returnRate','Доля возвратов','returns','gross');
  ratio('avg','Цена продажи','sales','qty',money,'Средняя цена единицы до СПП после возвратов.');
  ratio('avgPaid','Цена после СПП','realized','qty',money);
  formula('spp','Разница цен до и после СПП',money,'Продажи до СПП минус реализация WB.',['sales','realized'],(s,r)=>s-r);
  ratio('sppRate','Средняя СПП','spp','sales',pct,'Оценка по разнице сумм до и после СПП.');
  group='Прибыль';
  field('profit','Чистая прибыль',money,'Без ручных расходов. По артикулу учитываются только прямые расходы.');
  field('cogs','Себестоимость',money,'По действующему справочнику магазина.');
  field('tax','Налог',money,'По налоговой ставке в настройках магазина.');
  formula('total','Все расходы',money,'Продажи минус чистая прибыль, с учётом корректировок.',['sales','profit'],(s,p)=>s-p);
  formula('grossProfit','Валовая прибыль',money,'Продажи до СПП за вычетом себестоимости.',['sales','cogs'],(s,c)=>s-c);
  ratio('margin','Маржинальность','profit','sales');
  ratio('profitability','Рентабельность затрат','profit','total');
  ratio('roi','Рентабельность себестоимости','profit','cogs');
  ratio('costRate','Доля себестоимости','cogs','sales');
  group='Воронка заказов';
  field('openCount','Переходы в карточку',count);
  field('addToWishlist','Добавили в избранное',count);
  field('cartCount','Добавили в корзину',count);
  field('orders','Заказали',count,'По дате оформления заказа. Включает последующие отмены.');
  field('orderSum','Сумма заказов',money);
  field('buyoutCount','Выкуплено из заказов',count,'По дате заказа. Итог меняется, пока товары в пути.');
  field('buyoutSum','Сумма выкупов из заказов');
  field('cancelCount','Отменено из заказов',count);
  field('cancelSum','Сумма отмен');
  formula('pendingOrders','Без выкупа и отмены',count,'Заказали минус выкупленные и отменённые единицы по дате заказа. Статусы могут измениться при обновлении WB.',
    ['orders','buyoutCount','cancelCount'],(n,b,c)=>n>=b+c?n-b-c:null);
  ratio('orderPrice','Средняя цена заказа','orderSum','orders',money);
  ratio('openCart','Карточка → корзина','cartCount','openCount');
  ratio('cartOrder','Корзина → заказ','orders','cartCount',pct,'Заказанные единицы / добавления в корзину за период. Товар могли добавить раньше, поэтому отношение может превышать 100%.');
  ratio('openOrder','Карточка → заказ','orders','openCount');
  ratio('cancelRate','Доля отмен','cancelCount','orders');
  formula('buyoutRate','Процент выкупа',pct,'Выкупы / (выкупы + отмены) по дате оформления. Единицы без выкупа и отмены в расчёт не входят.',['buyoutCount','cancelCount'],(x,y)=>x+y>0?100*x/(x+y):null);
  ratio('salesOrders','Продажи к заказам','qty','orders',pct,'Выкупили за период / заказали за период. Даты операций могут относиться к разным заказам.');
  group='Расчёты с WB';
  field('payout','Итого к перечислению',money,'Выплата WB до налога и себестоимости.',shop);
  ratio('payoutRate','Доля выплаты','payout','sales',pct,'',100,shop);
  field('forPay','К перечислению за товар',money,'До удержания логистики и других услуг.');
  field('commission','Комиссия и расчёты WB',money,'Включает эквайринг. Продажи минус «К перечислению за товар».');
  field('acquiring','Эквайринг',money,'Входит в общую статью комиссии и расчётов.');
  formula('fee','Комиссия без эквайринга',money,'Из общей статьи расчётов вычтен эквайринг.',['commission','acquiring'],(x,y)=>x-y);
  field('logistics','Логистика');
  field('storage','Хранение');
  field('acceptance','Платная приёмка');
  field('penalty','Штрафы');
  field('deductions','Прочие удержания',money,'Удержания за вычетом рекламных списаний.');
  field('subscription','Подписка «Джем»',money,'Часть прочих удержаний с названием «Джем».');
  field('corrections','Корректировки вознаграждения');
  field('loyalty','Отзывы и лояльность');
  field('cashback','Кешбэк за счёт продавца');
  field('cashFee','Комиссия за кешбэк');
  field('rebate','Компенсация лояльности',money,'Справочная сумма, уже учтена в расчётах WB.');
  group='Реклама';
  field('internal','Внутренняя реклама',money,'Денежные списания без промобонусов.');
  field('media','WB Медиа',money,'По артикулу только прямые удержания с указанием товара.');
  field('bonus','Промобонусы',money,'Не входят в денежные расходы.',shop);
  field('withheld','Реклама в удержаниях WB',money,'Справочная сумма удержаний по финансовому отчёту.');
  formula('ads','Расходы на рекламу',money,'Внутренняя реклама и WB Медиа без ручных расходов.',['internal','media'],(x,y)=>x+y);
  ratio('drr','ДРР выкупа','ads','sales');
  ratio('orderDrr','ДРР заказа','ads','orderSum');
  field('views','Рекламные показы',count);
  field('clicks','Клики по рекламе',count);
  field('adOrders','Заказы из рекламы',count,'Атрибуция кампаний WB. Не складывать с общей воронкой.');
  field('adRevenue','Сумма заказов из рекламы');
  field('adStats','Расход по статистике кампаний',money,'Отличается от денежных списаний. Используется для CPC и CPM.');
  ratio('ctr','CTR','clicks','views');
  ratio('cpc','Цена клика','adStats','clicks',money);
  ratio('cpm','Цена 1 000 показов','adStats','views',money,'Расход по статистике / показы × 1 000.',1000);
  ratio('cpo','Цена рекламного заказа','adStats','adOrders',money);
  ratio('adCR','Клик → заказ','adOrders','clicks');
  ratio('roas','ROAS','adRevenue','adStats','×');
  group='Доли расходов';
  formula('wb','Расходы WB',money,'Услуги, корректировки и денежные расходы на продвижение. Без налога и себестоимости.',
    ['commission','logistics','storage','acceptance','penalty','deductions','corrections','loyalty','ads'],(...vs)=>vs.reduce((s,n)=>s+n,0));
  formula('services','Услуги WB без эквайринга',money,'Расходы WB за вычетом эквайринга.',['wb','acquiring'],(x,y)=>x-y);
  for(const [k,name] of Object.entries({services:'услуг без эквайринга',wb:'расходов WB',fee:'комиссии',commission:'расчётов WB',logistics:'логистики',storage:'хранения',acquiring:'эквайринга',tax:'налога',total:'всех расходов'}))
    ratio(k+'Share','Доля '+name,k,'sales');
  group='На единицу';
  for(const [k,name] of Object.entries({profit:'Прибыль',cogs:'Себестоимость',logistics:'Логистика',storage:'Хранение',commission:'Расчёты WB',wb:'Расходы WB',ads:'Реклама',total:'Все расходы'}))
    ratio(k+'Unit',name+' на единицу',k,'qty',money);
  group='Запасы';
  const snap={last:true};
  field('fbw','На складах WB',count,'Доступно по округам FBW на последнюю дату периода.',snap);
  field('fbwKnown','FBW по имеющимся данным',count,'Только переданные WB строки по округам. На неполные даты показывает известную часть запаса.',snap);
  field('fbs','На складах продавца',count,'Доступно на FBS на последнюю дату периода.',snap);
  formula('stock','Остаток всего',count,'FBW + FBS на последнюю дату.',['fbw','fbs'],(x,y)=>x+y);
  field('stockDays','Остатки за все дни','шт. × дн.','Сумма ежедневных остатков FBW и FBS. Используется для оборачиваемости.',{internal:true});
  ratio('turnover','Оборачиваемость запаса','stockDays','qty','дн.','Средний дневной остаток × число дней / выкупленные единицы. Нужен снимок на каждую дату.');
  field('stockCost','Запасы по себестоимости',money,'Остаток на последнюю дату по текущей себестоимости.',snap);
  field('potential','Потенциальная выручка',money,'Оценка запаса по средней цене заказов за 28 дней до снимка. Нужна цена каждого товара.',snap);
  field('slow','Запасы без заказов',money,'По себестоимости товаров без заказов за 28 дней до снимка.',snap);
  field('sizes','Размеров в наличии',count,'Уникальные размеры в наличии. Если WB и FBS передали разные типы идентификаторов, точное число скрыто.',{...snap,...product});
  field('orders28','Спрос за 28 дней',count,'Заказы за 28 дней до даты снимка.',snap);
  ratio('cover','На сколько хватит','stock','orders28','дн.','Остаток / среднее количество заказов в день за 28 дней.',28);
  field('rating','Рейтинг по отзывам','★','Рейтинг на дату ежедневного снимка карточки.',{...snap,...product});

  // Keep the result of monetary addition/subtraction at ledger precision.
  // Otherwise equal sums such as 0.1+0.2 and 0.3 show a spurious increase.
  const additiveMoney=new Set(['spp','total','grossProfit','fee','ads','wb','services']);
  function prepare(reports){
    const days=new Map(),months=new Map();
    for(const r of reports){
      for(const row of r.days||[])days.set(row.date,row);
      if(r.month)months.set(r.month.from,r.month);
    }
    return {days,months};
  }
  function evaluate(data,from,to){
    const cache=new Map();
    function read(id){
      if(cache.has(id))return cache.get(id);
      const m=all[id];
      let v=null;
      if(m.inputs){
        const args=m.inputs.map(read);
        if(args.every(Number.isFinite)){
          v=m.fn(...args);
          if(v!=null&&additiveMoney.has(id))v=Math.round(v*100)/100;
        }
      }else if(m.last)v=data.days.get(to)?.[id];
      else{
        let n=0;
        for(let dt=from;dt<=to;dt=d.add(dt,1)){
          const month=data.months.get(dt);
          if(month&&month.to>=dt&&month.to<=to&&Number.isFinite(month[id])){
            // An earlier snapshot may diverge from the completed daily funnel.
            // Use the report total only as a fallback for exactly the covered interval.
            let subtotal=0;
            for(let day=dt;day<=month.to;day=d.add(day,1)){
              const amount=data.days.get(day)?.[id];
              if(!Number.isFinite(amount)){subtotal=month[id];break;}
              subtotal+=amount;
            }
            n+=subtotal;dt=month.to;continue;
          }
          const row=data.days.get(dt);
          const x=id==='stockDays'?(Number.isFinite(row?.fbw)&&Number.isFinite(row?.fbs)?row.fbw+row.fbs:null):row?.[id];
          if(!Number.isFinite(x)){n=null;break;}
          n+=x;
        }
        v=n===null?null:Math.round(n*100)/100;
      }
      cache.set(id,Number.isFinite(v)?v:null);
      return cache.get(id);
    }
    return read;
  }
  function spans(from,to,step){
    const ranges=[];
    for(let start=from;start<=to;){
      const last=step==='month'?d.last(d.serial(start)):step==='week'?d.add(start,(7-new Date(start+'T00:00Z').getUTCDay())%7):start;
      const end=last<to?last:to;
      ranges.push({from:start,to:end});start=d.add(end,1);
    }
    return ranges;
  }
  function series(data,from,to,step,ids,compare){
    const prev=d.previous(from,to),cur=spans(from,to,step);
    // For a rolling range, match every displayed bucket to the same number
    // of preceding days. A partial first week cannot be compared to 7 days.
    const shift=Math.round((Date.parse(from)-Date.parse(prev.dateFrom))/86400000);
    let prior=[];
    if(compare&&prev.calendarMonths&&step==='month')prior=spans(prev.dateFrom,prev.dateTo,step);
    else if(compare&&prev.calendarMonths&&step==='day'){
      // Keep every date in both months, including e.g. 29–31 January when
      // February is selected. An absent counterpart is a gap, never a zero.
      cur.length=0;
      for(let m=d.serial(from);m<=d.serial(to);m++){
        const old=m-prev.calendarMonths,a=spans(d.first(m),d.last(m),'day'),b=spans(d.first(old),d.last(old),'day');
        for(let i=0;i<Math.max(a.length,b.length);i++){
          cur.push(a[i]||null);prior.push(b[i]||null);
        }
      }
    }else if(compare){
      prior=cur.map(r=>{
        const a=d.add(r.from,-shift),b=d.add(r.to,-shift);
        return a>prev.dateTo?null:{from:a,to:b>prev.dateTo?prev.dateTo:b};
      });
      const last=prior.at(-1);
      if(last&&last.to<prev.dateTo){
        cur.push(null);prior.push({from:d.add(last.to,1),to:prev.dateTo});
      }
    }
    const point=r=>{if(!r)return {values:ids.map(()=>null)};const read=evaluate(data,r.from,r.to);return {...r,values:ids.map(read)};};
    return {current:cur.map(point),prior:prior.map(point),total:point({from,to}),
      before:compare?point({from:prev.dateFrom,to:prev.dateTo}):null};
  }
  const api={all,prepare,evaluate,spans,series};
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.WBChartMetrics=api;
})(typeof window==='object'?window:globalThis);
