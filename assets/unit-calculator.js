/* Local what-if scenarios only. No reads, writes or changes to source records. */
(function(){
  'use strict';
  const numeric=value=>{
    if(typeof value==='number')return Number.isFinite(value)?value:null;
    const text=String(value??'').trim().replace(/\s/g,'').replace(',','.');
    return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)&&Number.isFinite(Number(text))?Number(text):null;
  };
  const relative=key=>key==='tax'||key==='commission'||key==='ozon:Вознаграждение Ozon';
  function build(product){
    const qty=numeric(product?.quantity),sales=numeric(product?.sales),profit=numeric(product?.net_profit),cost=numeric(product?.cost_price);
    if(qty==null||qty<=0)return {available:false,reason:'Для расчёта на единицу нужны положительные выкупы за выбранный период.'};
    const grouped=new Map();
    for(const row of product.expenses||[]){
      const key=String(row.key||row.label),amount=numeric(row.amount),old=grouped.get(key);
      grouped.set(key,{key,label:String(row.label||key),amount:old?(old.amount==null||amount==null?null:old.amount+amount):amount});
    }
    if(!grouped.has('cogs'))grouped.set('cogs',{key:'cogs',label:'Себестоимость',amount:cost==null?null:cost*qty});
    if(![...grouped.keys()].some(key=>relative(key)&&key!=='tax'))grouped.set('commission',{key:'commission',label:'Комиссия маркетплейса',amount:0});
    if(!grouped.has('tax'))grouped.set('tax',{key:'tax',label:'Налог с продаж',amount:numeric(product.tax)});
    if(!grouped.has('internal'))grouped.set('internal',{key:'internal',label:'Реклама',amount:numeric(product.internal_ads)});
    if(product.advertising_unknown)grouped.get('internal').amount=null;
    const rank=key=>key==='cogs'?0:relative(key)&&key!=='tax'?1:key==='internal'?2:key==='tax'?3:4;
    const fields=[...grouped.values()].sort((a,b)=>rank(a.key)-rank(b.key)).map((row,i)=>{
      const amount=row.amount==null?null:row.amount/qty,mode=relative(row.key)&&sales>0?'percent':'rub';
      return {...row,id:'f'+i,amount,mode,value:amount==null?null:mode==='percent'?row.amount/sales*100:amount,core:rank(row.key)<4};
    });
    fields.push({id:'extra',key:'scenario_extra',label:'Дополнительные расходы',amount:0,value:0,mode:'rub',core:false,extra:true});
    return {available:true,price:sales==null?null:sales/qty,baseProfit:profit==null?null:profit/qty,fields};
  }
  function calculate(model,state={}){
    if(!model?.available)return {status:'unavailable',message:model?.reason||'Выберите товар.'};
    const price=Object.hasOwn(state,'price')?numeric(state.price):model.price,invalid=[];
    if(price==null||price<0||price>1e9)invalid.push('price');
    let fixed=0,share=0,expenses=0,ads=0;
    const lines=[];
    for(const field of model.fields){
      const change=state.fields?.[field.id],mode=change?.mode||field.mode,value=change&&Object.hasOwn(change,'value')?numeric(change.value):field.value;
      if(!['rub','percent'].includes(mode)||value==null||Math.abs(value)>(mode==='percent'?1000:1e9)||(field.key==='cogs'&&value<0)){invalid.push(field.id);continue;}
      const amount=mode==='percent'?price*value/100:value;
      if(mode==='percent')share+=value/100;else fixed+=value;
      expenses+=amount;if(field.key==='internal')ads+=amount;
      lines.push({id:field.id,amount});
    }
    if(invalid.length)return {status:'needs_values',invalid,message:'Проверьте выделенные поля. Неизвестные расходы нужно заполнить для сценария.'};
    const profit=price-expenses,coefficient=Math.abs(1-share)<1e-12?0:1-share;
    let breakEven=null,breakEvenType='unavailable';
    if(coefficient>0){breakEven=Math.max(0,Math.ceil((fixed/coefficient-1e-9)*100)/100);breakEvenType='minimum';}
    else if(coefficient===0&&fixed<=0){breakEven=0;breakEvenType='minimum';}
    else if(coefficient<0&&fixed<=0){breakEven=Math.max(0,Math.floor((fixed/coefficient+1e-9)*100)/100);breakEvenType='maximum';}
    return {status:'ready',price,expenses,profit,delta:model.baseProfit==null?null:profit-model.baseProfit,
      margin:price>0?profit/price*100:null,profitability:expenses>0?profit/expenses*100:null,drr:price>0?ads/price*100:null,breakEven,breakEvenType,lines};
  }
  const root=typeof document==='undefined'?null:document.getElementById?.('unitCalculator');
  let source=null,scope='',model=null,state={},rendered=false,announceTimer=null;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=v=>v==null?'—':v.toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽';
  const rate=v=>v==null?'—':v.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%';
  const inputValue=(v,mode='rub')=>v==null?'':v.toLocaleString('ru-RU',{useGrouping:false,maximumFractionDigits:mode==='percent'?4:2});
  const release=()=>{if(root)window.WBShell?.components?.releaseSelects?.(root);};
  function reset(){
    clearTimeout(announceTimer);release();source=null;scope='';model=null;state={};rendered=false;
    if(root){root.hidden=true;root.open=false;root.querySelector('[data-calculator-body]')?.replaceChildren();}
  }
  function update(animate=true){
    if(!root||!model?.available)return;
    const result=calculate(model,state),ready=result.status==='ready';
    root.querySelectorAll('[data-calc-input]').forEach(input=>{
      const invalid=(result.invalid||[]).includes(input.dataset.calcInput);input.setAttribute('aria-invalid',String(invalid));
    });
    const put=(name,value,format=money)=>{root.querySelector('[data-calc-result="'+name+'"]').textContent=ready?format(value):'—';};
    put('profit',result.profit);put('margin',result.margin,rate);put('profitability',result.profitability,rate);put('drr',result.drr,rate);put('breakEven',result.breakEven);
    const profit=root.querySelector('[data-calc-result="profit"]');profit.dataset.tone=!ready?'':result.profit<0?'loss':'gain';
    const delta=root.querySelector('[data-calc-delta]');
    delta.textContent=!ready?'Заполните параметры сценария':result.delta!=null?(Math.abs(result.delta)<.005?'Без изменений':(result.delta>0?'+':'')+money(result.delta)+' к факту'):'Факт пока не рассчитан';
    delta.dataset.tone=!ready||result.delta==null||Math.abs(result.delta)<.005?'':result.delta<0?'loss':'gain';
    root.querySelector('[data-calc-breakeven-label]').textContent=ready&&result.breakEvenType==='maximum'?'Максимальная цена безубыточности':'Цена безубыточности';
    root.querySelector('[data-calc-status]').textContent=ready?(result.breakEven==null?'При таких параметрах безубыточность недостижима.':result.breakEvenType==='maximum'?'При цене выше указанного порога сценарий убыточен: процентные расходы превышают выручку.':''):result.message;
    if(ready&&animate&&!document.hidden&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
      profit.getAnimations?.().forEach(a=>a.cancel());profit.animate?.([{opacity:.55,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:180,easing:'cubic-bezier(.16,1,.3,1)'});
    }
    clearTimeout(announceTimer);announceTimer=setTimeout(()=>{
      const live=root.querySelector('[data-calc-live]');if(live)live.textContent=ready?'Прибыль сценария на единицу: '+money(result.profit):result.message;
    },350);
  }
  function draw(){
    const body=root.querySelector('[data-calculator-body]');release();
    if(!model.available){body.innerHTML='<p class="unit-note">'+esc(model.reason)+'</p>';rendered=true;return;}
    const field=row=>`<div class="unit-calc-field"><label for="unitCalc-${row.id}">${esc(row.label)}</label><div class="unit-calc-control"><input type="text" inputmode="decimal" autocomplete="off" id="unitCalc-${row.id}" data-calc-input="${row.id}" value="${esc(inputValue(row.value,row.mode))}" placeholder="Укажите" aria-describedby="unitCalcStatus"><select data-calc-unit="${row.id}" aria-label="Единица расчёта: ${esc(row.label)}"><option value="rub"${row.mode==='rub'?' selected':''}>₽ / шт.</option><option value="percent"${row.mode==='percent'?' selected':''}>% цены</option></select></div></div>`;
    const primary=model.fields.filter(f=>f.core||f.amount==null||f.amount!==0||f.extra),zero=model.fields.filter(f=>!primary.includes(f));
    body.innerHTML=`<div class="unit-calc-output"><span>Прибыль сценария на единицу</span><output data-calc-result="profit">—</output><div class="unit-calc-comparison"><span>Факт: ${money(model.baseProfit)}</span><strong data-calc-delta></strong></div><dl class="unit-calc-ratios"><div><dt>Маржинальность</dt><dd data-calc-result="margin">—</dd></div><div><dt>Рентабельность</dt><dd data-calc-result="profitability">—</dd></div><div><dt>ДРР</dt><dd data-calc-result="drr">—</dd></div></dl></div>
      <div class="unit-calc-toolbar"><p>Меняйте показатели и сравнивайте с фактом.</p><button type="button" class="unit-text-action" data-calc-reset>Сбросить</button></div>
      <div class="unit-calc-field unit-calc-price"><label for="unitCalcPrice">Цена / выручка на единицу, ₽</label><input id="unitCalcPrice" type="text" inputmode="decimal" autocomplete="off" data-calc-input="price" value="${esc(inputValue(model.price))}" placeholder="Укажите" aria-describedby="unitCalcStatus"></div>
      <fieldset class="unit-calc-fields"><legend>Расходы на единицу</legend>${primary.map(field).join('')}${zero.length?`<details class="unit-calc-more"><summary>Ещё ${zero.length} нулевых статей</summary>${zero.map(field).join('')}</details>`:''}</fieldset>
      <p class="unit-calc-status" id="unitCalcStatus" data-calc-status></p><div class="unit-calc-breakeven"><span data-calc-breakeven-label>Цена безубыточности</span><strong data-calc-result="breakEven">—</strong></div>
      <details class="unit-calc-help"><summary>Как считается сценарий</summary><p>Исходная цена — средняя выручка за выбранный период на один выкуп за вычетом возвратов. Комиссия и налог по умолчанию меняются вместе с ценой, остальные расходы фиксированы на единицу. Переключайте ₽ и % для других предположений. Значения из отчёта сохраняют точность, отображение округлено. Общие расходы магазина в сценарий не распределяются. Калькулятор не учитывает влияние новой цены на спрос.</p></details>
      <p class="unit-calc-footnote">Только сценарий. Отчёты, себестоимость в справочнике и прибыль магазина не изменяются.</p><span class="unit-calc-sr" data-calc-live role="status" aria-live="polite"></span>`;
    body.querySelector('[data-calc-reset]').onclick=()=>{state={};draw();body.querySelector('[data-calc-reset]').focus();};
    body.querySelectorAll('[data-calc-input]').forEach(input=>input.addEventListener('input',()=>{
      if(input.dataset.calcInput==='price')state.price=input.value;
      else {const id=input.dataset.calcInput;state.fields||={};state.fields[id]={mode:body.querySelector('[data-calc-unit="'+id+'"]').value,value:input.value};}
      update();
    }));
    body.querySelectorAll('[data-calc-unit]').forEach(select=>select.addEventListener('change',()=>{
      const id=select.dataset.calcUnit,row=model.fields.find(f=>f.id===id),old=state.fields?.[id]||{mode:row.mode,value:row.value};
      const value=numeric(old.value),price=Object.hasOwn(state,'price')?numeric(state.price):model.price;
      const next=value==null?null:select.value===old.mode?value:select.value==='rub'?(price==null?null:price*value/100):price>0?value/price*100:null;
      state.fields||={};state.fields[id]={mode:select.value,value:next};body.querySelector('[data-calc-input="'+id+'"]').value=inputValue(next,select.value);update();
    }));
    window.WBShell?.components?.enhanceSelects?.(body);rendered=true;update(false);
  }
  function setProduct(product,options){
    if(!root)return;
    if(!product){reset();return;}
    if(source!==product||scope!==options.scope){reset();source=product;scope=options.scope;model=build(product);}
    root.hidden=!options.visible;if(options.visible&&!rendered)draw();
  }
  window.WBUnitCalculator={build,calculate,setProduct,reset};
})();
