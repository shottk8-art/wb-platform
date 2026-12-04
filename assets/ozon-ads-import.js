/* Independent Ozon advertising sources. Financial totals come from accruals. */
(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=value=>Number(value).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽';
  const date=value=>String(value).split('-').reverse().join('.');
  const period=p=>`${date(p.from)} — ${date(p.to)}`;
  const monthKey=p=>`${p.year}-${String(p.month).padStart(2,'0')}`;
  const typeName=source=>source==='promotion'?'Аналитика продвижения':'Детализация расходов';
  const release=root=>{if(root)window.WBShell?.components?.releaseSelects?.(root);};
  let context={},revision=0,readRevision=0,importSequence=0,pending=null,cache=null,inFlight=null,selection='';
  function reset(){
    revision++;context={};cache=null;inFlight=null;selection='';
    if(pending){pending(false);pending=null;}
    byId('ozonAdPreview')?.remove();
    release(byId('ozonAdDetails'));byId('ozonAdDetails')?.replaceChildren();
    byId('ozonAdDetails')?.setAttribute('aria-busy','false');
    if(byId('ozonAdDetails'))byId('ozonAdDetails').hidden=true;
    const status=byId('dzOzonAdsStatus');if(status){status.textContent='';status.className='dz-status';}
  }
  function setContext(next){
    if(context.shopId!==next.shopId)reset();
    const wasActive=context.active;context={...next};
    const root=byId('ozonAdDetails');if(!root)return;
    root.hidden=!next.active||!next.shopId;
    if(!next.active){if(wasActive){revision++;inFlight=null;}if(pending){pending(false);pending=null;}return;}
    if(!wasActive || !cache)void refresh();
  }
  function invalidate(){cache=null;inFlight=null;readRevision++;if(context.active)void refresh();}
  async function refresh(){
    if(!context.active||!context.shopId)return;
    if(cache&&Date.now()-cache.at<300000){render(cache.value);return;}
    if(inFlight)return inFlight;
    const target=context.shopId,stamp=revision,readStamp=readRevision,root=byId('ozonAdDetails');
    release(root);root.innerHTML='<p class="ozon-ad-caption" role="status">Загружаем рекламные отчёты…</p>';root.setAttribute('aria-busy','true');
    const request=(async()=>{
      try{
        const value=await window.WBUpload.latestOzonAdExpenses(target);
        if(stamp!==revision||readStamp!==readRevision||target!==context.shopId||!context.active)return;
        cache={at:Date.now(),value};render(value);
      }catch(error){
        if(stamp!==revision||readStamp!==readRevision||target!==context.shopId||!context.active)return;
        root.innerHTML='<p class="ozon-ad-caption" role="alert">Не удалось загрузить рекламные отчёты.</p><button type="button" class="ghost small">Повторить</button>';
        root.querySelector('button').onclick=()=>{inFlight=null;void refresh();};
      }finally{if(stamp===revision&&readStamp===readRevision){inFlight=null;root.setAttribute('aria-busy','false');}}
    })();inFlight=request;return request;
  }
  function render(data){
    const root=byId('ozonAdDetails'),sources=data?.sources||[];
    release(root);if(!sources.length){root.innerHTML='';return;}
    // A replacement import wins only for the same source and month; never sum overlapping files.
    const months=new Map();
    for(const source of [...sources].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))||String(b.upload_id).localeCompare(String(a.upload_id))))for(const p of source.model.periods){
      const key=monthKey(p);if(!months.has(key))months.set(key,{});
      if(!months.get(key)[source.report_type])months.get(key)[source.report_type]={...source,p};
    }
    const keys=[...months.keys()].sort().reverse();if(!months.has(selection))selection=keys[0];
    const selected=months.get(selection);
    const report=(data.reports||[]).find(p=>monthKey(p)===selection);
    const actual=report?.ads_spend;
    const tables=Object.values(selected).map(source=>{
      const p=source.p,promotion=source.report_type==='promotion';
      const complete=p.from===`${selection}-01`&&p.to===`${selection}-${String(new Date(p.year,p.month,0).getDate()).padStart(2,'0')}`;
      const difference=actual==null||!complete?null:Math.round((Number(p.expense)-Number(actual))*100)/100;
      const comparison=difference==null?(actual==null?'Нет начислений для сверки':'Неполный период: сравнение с месячными начислениями недоступно'):difference===0?'Сумма совпадает с рекламой в начислениях':`Разница с начислениями: ${difference>0?'+':''}${money(difference)}`;
      const unassigned=promotion?p.skus.find(s=>s.sku==='0'):null;
      const items=promotion?p.skus:p.campaigns;
      return `<article class="ozon-ad-source"><div class="ozon-ad-source-head"><div><h3>${typeName(source.report_type)}</h3><p class="ozon-ad-caption">${period(p)}${promotion?' · без разбивки по дням':' · даты операций'}</p></div><strong>${money(p.expense)}</strong></div>
        <p class="ozon-ad-check${difference!==null&&difference!==0?' is-different':''}">${esc(comparison)}</p>
        ${promotion?`<p class="ozon-ad-caption">Без SKU: ${money(unassigned?.expense||0)}. SKU — идентификатор Ozon, а не артикул продавца. Бонусы в этом файле не указаны.</p>`:`<p class="ozon-ad-caption">Бонусы в файле: ${money(p.bonuses)}. Показаны отдельно от расходов.</p>`}
        <details><summary>${promotion?'Расходы по SKU':'Расходы по кампаниям'} <span>${items.length}</span></summary><div class="ozon-ad-table-wrap"><table class="ozon-ad-table"><thead><tr><th>${promotion?'Товар / SKU':'Кампания / ID'}</th>${promotion?'':'<th>Услуга</th>'}<th>Расход</th></tr></thead><tbody>${[...items].sort((a,b)=>Number(b.expense)-Number(a.expense)).map(item=>`<tr><td><strong>${esc(promotion?(item.sku==='0'?'Без привязки к товару':item.name):item.name)}</strong><small>${esc(promotion?(item.sku==='0'?'SKU не указан':item.sku):item.id)}</small></td>${promotion?'':`<td>${esc(item.service)}<small>${esc(item.type)}</small></td>`}<td>${money(item.expense)}</td></tr>`).join('')}</tbody></table></div></details>
        ${promotion?`<details><summary>Кампании и места размещения <span>${p.campaigns.length}</span></summary><div class="ozon-ad-table-wrap"><table class="ozon-ad-table"><thead><tr><th>Товар / SKU</th><th>Кампания / инструмент</th><th>Расход</th></tr></thead><tbody>${[...p.campaigns].sort((a,b)=>Number(b.expense)-Number(a.expense)).map(item=>`<tr><td>${esc(item.sku==='0'?'Без SKU':item.name)}<small>${esc(item.sku==='0'?'':item.sku)}</small></td><td>${esc(item.id==='0'?'ID не указан':item.id)}<small>${esc(item.tool)}${item.placement?' · '+esc(item.placement):''}</small></td><td>${money(item.expense)}</td></tr>`).join('')}</tbody></table></div></details>`:''}
      </article>`;
    }).join('');
    root.innerHTML=`<div class="section-head"><h2>Рекламные расходы Ozon</h2><label class="ozon-ad-period">Месяц <select aria-label="Месяц рекламных расходов">${keys.map(key=>`<option value="${key}"${key===selection?' selected':''}>${new Date(key+'-01T12:00:00').toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</option>`).join('')}</select></label></div><div class="card ozon-ad-card"><p class="ozon-ad-caption">Реклама в начислениях за месяц: <strong>${actual==null?'нет отчёта':money(actual)}</strong>. Эти файлы дополняют расшифровку и не вычитаются из прибыли повторно. Сверяйте одинаковые периоды и фильтры выгрузки.</p>${tables}</div>`;
    root.querySelector('select').onchange=event=>{selection=event.target.value;render(data);root.querySelector('select').focus();};
    window.WBShell?.components?.enhanceSelects?.(root);
  }
  function preview(file,model,shopName){
    return new Promise(resolve=>{
      const dialog=document.createElement('dialog');dialog.id='ozonAdPreview';dialog.className='ozon-ad-preview';dialog.setAttribute('aria-labelledby','ozonAdPreviewTitle');
      const promotion=model.source==='promotion';
      dialog.innerHTML=`<form method="dialog"><header><div><h2 id="ozonAdPreviewTitle">Проверить перед загрузкой</h2><p class="ozon-ad-caption">${typeName(model.source)}</p></div><button value="cancel" type="submit" class="ozon-ad-close" aria-label="Закрыть"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header><div class="ozon-ad-preview-body"><p class="ozon-ad-target">Магазин <strong>${esc(shopName)}</strong></p><p class="ozon-ad-caption">В файле нет названия магазина. Убедитесь, что выгрузка относится к выбранному магазину.</p><dl><div><dt>Период</dt><dd>${date(model.date_from)} — ${date(model.date_to)}</dd></div><div><dt>Расход в файле</dt><dd>${money(model.expense)}</dd></div><div><dt>Бонусы в файле</dt><dd>${promotion?'Не указаны':money(model.bonuses)}</dd></div></dl><p class="ozon-ad-caption ozon-ad-filename">${esc(file.name)}</p><p class="ozon-ad-caption">${promotion?'Реклама по SKU войдёт в расходы товаров в юнит-экономике за этот же период. Привязку к артикулу берём из начислений; если их загрузили давно, загрузите файл начислений повторно. Общие расходы и прибыль магазина не изменятся.':'Сохраним расходы по датам и кампаниям. Сумма рекламы в финансовых расчётах останется из отчёта по начислениям.'}</p><label class="ozon-ad-confirm"><input type="checkbox">Файл относится к магазину «${esc(shopName)}»</label></div><footer><button type="submit" value="cancel" class="ghost">Отмена</button><button type="submit" value="import" class="primary" disabled>Загрузить отчёт</button></footer></form>`;
      const finish=value=>{if(pending===finish)pending=null;if(dialog.open)dialog.close();dialog.remove();resolve(value);};pending=finish;
      dialog.querySelector('input').onchange=event=>{dialog.querySelector('[value="import"]').disabled=!event.target.checked;};
      dialog.querySelector('form').onsubmit=event=>{event.preventDefault();finish(event.submitter?.value==='import'&&dialog.querySelector('input').checked);};
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});
      document.body.append(dialog);dialog.showModal();dialog.querySelector('.ozon-ad-close').focus();
    });
  }
  async function importFile(file){
    if(!context.active||!context.shopId)return;
    if(pending)pending(false);
    const target={...context},stamp=revision,ticket=++importSequence,status=byId('dzOzonAdsStatus');
    const current=()=>stamp===revision&&ticket===importSequence&&context.shopId===target.shopId&&context.active;
    status.textContent='Проверяем файл…';status.className='dz-status';
    try{
      const model=await window.WBParse.parseOzonAdExpenses(file);
      if(!current())return;
      const approved=await preview(file,model,target.shopName);
      if(!current())return;
      if(!approved){status.textContent='Загрузка отменена';return;}
      status.textContent='Сохраняем расшифровку…';
      const result=await window.WBUpload.uploadOzonAdExpenses(target.shopId,file,model);
      if(!current())return;
      status.textContent=result?.duplicate?'Этот отчёт уже загружен. Повторных расходов нет.':'Расшифровка загружена. Финансовые расходы не изменены.';status.className='dz-status ok';
      invalidate();document.dispatchEvent(new CustomEvent('ozon-ad-imported'));
    }catch(error){if(current()){status.textContent='Ошибка: '+(error?.message||'Не удалось загрузить файл. Попробуйте ещё раз.');status.className='dz-status err';}}
    finally{const input=byId('fileOzonAds');if(input)input.value='';}
  }
  window.WBOzonAds={setContext,reset,invalidate,refresh,importFile};
})();
