(function(){
  'use strict';
  const el=id=>document.getElementById(id),fields={operating:el('operationalExpensesInput'),external:el('externalPromotionInput')};
  let context=null,entries=[],allocation=null,busy=false;
  const money=n=>Number(n).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽';
  function changed(){el('saveManualExpensesBtn').disabled=busy||!context?.enabled;}
  function render(){
    const list=el('datedExpensesList');list.replaceChildren();
    for(const item of entries){const row=document.createElement('li'),copy=document.createElement('div'),title=document.createElement('strong'),note=document.createElement('span'),amount=document.createElement('strong'),remove=document.createElement('button');
      title.textContent=(item.kind==='operating'?'Операционные расходы':'Внешнее продвижение')+' · '+item.date.split('-').reverse().join('.');note.textContent=item.note;copy.append(title,note);amount.textContent=money(item.amount);remove.type='button';remove.className='ghost small';remove.textContent='Убрать';remove.disabled=!context?.enabled;remove.setAttribute('aria-label','Убрать расход '+title.textContent);remove.onclick=()=>{entries=entries.filter(e=>e.id!==item.id);render();changed();};row.append(copy,amount,remove);list.append(row);}
    el('datedExpensesEmpty').hidden=!!entries.length;
    document.querySelectorAll('[data-date-expense]').forEach(b=>{b.disabled=!context?.enabled||Number(fields[b.dataset.dateExpense].value)<=0;});
  }
  function setContext(next){
    context=next;allocation=null;busy=false;const settings=next.settings||{};entries=structuredClone(settings.dated_expenses||[]);
    for(const kind of ['operating','external']){const total=Number(settings[kind==='operating'?'operational_expenses':'external_promotion_expenses']||0),dated=entries.filter(e=>e.kind===kind).reduce((n,e)=>n+Number(e.amount),0);fields[kind].value=(Math.round((total-dated)*100)/100).toFixed(2);fields[kind].disabled=!next.enabled;}
    const date=el('expenseDate');date.value='';date.min=next.month?next.month+'-01':'';date.max=next.month?[window.WBDayRange.last(window.WBDayRange.serial(next.month)),window.WBDayRange.today()].sort()[0]:'';
    for(const id of ['expenseDate','expenseKind','expenseAmount','expenseNote','addDatedExpense'])el(id).disabled=!next.enabled;
    el('expenseAmount').value='';el('expenseNote').value='';el('expenseEntryStatus').textContent='';el('saveManualExpensesBtn').disabled=true;render();
    document.querySelector('.undated-expenses').open=Object.values(fields).some(f=>Number(f.value)>0);
  }
  el('addDatedExpense').addEventListener('click',()=>{
    if(!context?.enabled||busy)return;
    const date=el('expenseDate'),amount=el('expenseAmount'),kind=el('expenseKind').value;
    if(!date.reportValidity()||!amount.reportValidity()||!date.value||!amount.value)return;
    const value=Math.round(Number(amount.value)*100)/100;
    if(entries.length>=100){el('expenseEntryStatus').textContent='Допустимо до 100 записей за месяц';return;}
    if(allocation===kind){const rest=Math.round((Number(fields[kind].value)-value)*100)/100;if(rest<0){el('expenseEntryStatus').textContent='Сумма превышает остаток расходов без даты';return;}fields[kind].value=rest.toFixed(2);}
    entries.push({id:crypto.randomUUID(),date:date.value,kind,amount:value.toFixed(2),note:el('expenseNote').value.trim()});entries.sort((a,b)=>a.date.localeCompare(b.date));allocation=null;
    amount.value='';el('expenseNote').value='';el('expenseEntryStatus').textContent='Запись добавлена. Сохраните расходы, чтобы пересчитать прибыль.';render();changed();
  });
  document.querySelectorAll('[data-date-expense]').forEach(button=>button.addEventListener('click',()=>{
    allocation=button.dataset.dateExpense;el('expenseKind').value=allocation;window.WBShell?.components?.refreshSelects();el('expenseAmount').value=fields[allocation].value;el('expenseEntryStatus').textContent='Выберите дату. Эта сумма перейдёт из расходов без даты — итог месяца не изменится.';el('expenseDate').focus();
  }));
  el('expenseKind').addEventListener('change',()=>{allocation=null;el('expenseEntryStatus').textContent='Новый расход';});
  Object.values(fields).forEach(input=>input.addEventListener('input',()=>{render();changed();}));
  window.WBManualExpenses={setContext,setBusy:value=>{busy=value;document.querySelectorAll('#secManualExpenses input,#secManualExpenses select,#secManualExpenses button').forEach(e=>e.disabled=busy||!context?.enabled);if(!busy)render();},payload:()=>({entries:structuredClone(entries),operating:fields.operating.value||'0',external:fields.external.value||'0',revision:context?.settings?.expenses_revision||0}),valid:()=>Object.values(fields).every(i=>i.reportValidity())};
})();
