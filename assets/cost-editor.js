// The catalogue is shared by WB and Ozon. Search and editing stay within the loaded shop.
(function(){
  'use strict';
  const byId=id=>document.getElementById(id);
  const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const body=byId('costsBody'),tools=byId('costTools'),search=byId('costSearch'),filters=byId('costFilters');
  const normal=value=>String(value??'').trim().toLowerCase().replace(/ё/g,'е');
  let scope='all',entries=[],restricted=null;
  function draw(){
    const terms=normal(search.value).split(/\s+/);
    let shown=0,total=0,missing=0,edited=0;
    for(const entry of entries){
      const inGroup=!restricted||restricted.has(entry.key);
      const unsaved=entry.row.dataset.dirty==='true';
      if(inGroup){total++;if(entry.missing)missing++;if(unsaved)edited++;}
      const visible=inGroup&&(scope==='all'||(scope==='missing'?entry.missing:unsaved))&&terms.every(word=>entry.text.includes(word));
      entry.row.hidden=!visible;
      if(visible)shown++;
    }
    byId('costTotal').textContent=total;
    byId('costMissing').textContent=missing;
    byId('costEdited').textContent=edited;
    byId('costVisible').textContent='Показано '+shown+' из '+total;
    filters.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.costScope===scope)));
    tools.hidden=!entries.length;
    byId('costNoMatches').hidden=!entries.length||shown>0;
    byId('costEmptyMessage').textContent=search.value?'Товаров по запросу нет.':scope==='missing'?'Себестоимость заполнена у всех товаров.':scope==='edited'?'Нет несохранённых изменений.':'Нет товаров в этой выборке.';
  }
  function reset(){
    entries=[];restricted=null;search.value='';scope='all';draw();
  }
  function bind(costs,{valid,save}){
    body.innerHTML = costs.map((c,index) => `
      <tr data-article="${escapeHtml(c.article)}">
        <td class="mono">${escapeHtml(c.article)}</td>
        <td>${escapeHtml(c.name || "")}</td>
        <td data-label="Себестоимость за шт., ₽"><input type="number" min="0" step="0.01" required inputmode="decimal" aria-label="Себестоимость ${escapeHtml(c.article)}" aria-describedby="costNote${index}" placeholder="Укажите сумму" value="${valid(c)?Number(c.cost_price):''}" class="cost-input"><small id="costNote${index}" class="cost-status"></small></td>
        <td><button class="ghost small save-cost-btn" disabled>Сохранить</button></td>
      </tr>`).join("");
    entries=Array.from(body.rows,(row,index)=>{
      const item=costs[index],input=row.querySelector('input'),button=row.querySelector('button');
      const entry={row,key:window.WBDashboard.articleKey(item.article),text:normal(item.article+' '+(item.name||'')),missing:!valid(item)};
      let original=input.value,pending=false;
      function update(){
        const dirty=input.value!==original||input.validity.badInput;
        const invalid=dirty&&!input.validity.valid;
        row.dataset.dirty=String(dirty);
        row.dataset.missing=String(entry.missing);
        button.disabled=pending||!dirty||invalid;
        input.setAttribute('aria-invalid',String(invalid));
        const note=row.querySelector('.cost-status');
        note.textContent=invalid?'Укажите сумму от 0 ₽ с точностью до копейки':pending?'Сохраняем…':dirty?'Не сохранено':entry.missing?'Не заполнено':Number(original)===0?'Нулевая стоимость подтверждена':'';
      }
      input.addEventListener('input',()=>{update();draw();});
      input.addEventListener('keydown',event=>{
        if(pending)return;
        if(event.key==='Enter'){event.preventDefault();button.click();}
        if(event.key==='Escape'){input.value=original;update();draw();}
      });
      button.addEventListener('click',async()=>{
        if(pending||!input.checkValidity()||!row.isConnected)return;
        const value=input.valueAsNumber;
        pending=true;input.readOnly=true;update();
        try{
          if(!await save(item,value)||!row.isConnected)return;
          item.cost_price=value;
          entry.missing=!valid(item);
          original=input.value;
        }finally{
          pending=false;input.readOnly=false;
          if(row.isConnected){update();draw();}
        }
      });
      update();
      return entry;
    });
    draw();
  }
  function restrict(keys){
    if(!!keys!==!!restricted){scope='all';search.value='';}
    restricted=keys;
    draw();
  }
  search.addEventListener('input',draw);
  filters.addEventListener('click',event=>{
    const button=event.target.closest('button[data-cost-scope]');
    if(button){scope=button.dataset.costScope;draw();}
  });
  byId('costReset').addEventListener('click',()=>{
    scope='all';search.value='';
    if(restricted)byId('showAllCosts')?.click();
    draw();search.focus();
  });
  window.WBCostEditor={reset,bind,restrict,get loaded(){return entries.length>0;}};
})();
