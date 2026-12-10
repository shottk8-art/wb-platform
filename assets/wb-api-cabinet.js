(function () {
  const el = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = value => value == null ? '—' : Number(value).toLocaleString('ru-RU', {maximumFractionDigits:2}) + ' ₽';
  const number = value => value == null ? '—' : Number(value).toLocaleString('ru-RU');
  let context = null, epoch = 0, requestId = 0, timer = null, busy = false, cabinet = null, dirty = false, reloadQueued = false;
  let cache = new Map(), historyPromise = null, refreshing = false, historyLoading = false, revision = null;
  const listeners = new Set();
  const statusListeners = new Set();
  let readError = false;
  const syncStatus = () => ({
    shopId: context?.shopId,
    checking: !!context?.allowed && !cabinet && !readError,
    loading: historyLoading || (cabinet?.refresh_job || cabinet?.job)?.status === 'loading',
    error: readError || (cabinet?.refresh_job || cabinet?.job)?.status === 'error',
  });
  const statusChanged = () => statusListeners.forEach(listener => listener());
  const now = new Date(), closed = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const defaultMonth = `${closed.getFullYear()}-${String(closed.getMonth() + 1).padStart(2,'0')}`;
  const currentMonth = new Date(now.getTime()+3*3600000).toISOString().slice(0,7);
  el('apiCabinetMonth').value = defaultMonth;
  el('apiCabinetMonth').max = currentMonth;
  const [currentYear,currentNumber] = currentMonth.split('-').map(Number);
  const oldest = new Date(currentYear,currentNumber-12,1);
  el('apiCabinetMonth').min = `${oldest.getFullYear()}-${String(oldest.getMonth() + 1).padStart(2,'0')}`;
  const status = (message, error = false) => { el('apiCabinetStatus').textContent = message; el('apiCabinetStatus').dataset.error = String(error); };
  const changed = () => listeners.forEach(listener => listener());
  const invalidate = () => { cache = new Map(); historyPromise = null; };
  const pairs = rows => rows.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('');
  function render() {
    const loading = (cabinet?.refresh_job || cabinet?.job)?.status === 'loading';
    el('apiCabinetSync').disabled = busy || loading || !context?.allowed;
    el('apiCabinetRefresh').disabled = busy || loading || !context?.allowed;
    el('apiCabinetRefresh').hidden = !cabinet?.complete;
    el('apiCabinetMonth').disabled = busy;
    el('apiCabinetSync').textContent = loading ? 'Загрузка на сервере' : cabinet?.job?.status === 'error' ? 'Повторить загрузку' : cabinet?.complete ? 'Обновить расчёт' : 'Загрузить данные';
    for (const id of ['apiOperationalExpenses','apiExternalExpenses']) el(id).disabled = busy || !context?.allowed;
    el('apiSaveExpenses').disabled = busy || !context?.allowed || !dirty;
    const sources = cabinet?.sources || {}, f = cabinet?.finance;
    const labels = {downloaded:'Получено из API',estimated:'Временно принято 0 ₽',loading:'Загружается',pending:'Ожидает загрузки'};
    el('apiCabinetSources').innerHTML = [['finance','Финансы'],['orders','Заказы'],['ads','Внутренняя реклама'],['media','WB Media']].map(([key,label]) => {
      const state = sources[key]?.status || 'pending';
      return `<li><span>${label}</span><strong data-state="${esc(state)}">${esc(labels[state] || 'Требует проверки')}</strong></li>`;
    }).join('');
    el('apiCabinetFinance').innerHTML = pairs([
      ['К перечислению за товар',money(f?.forPay)],['Логистика',money(f?.deliveryService)],['Хранение',money(f?.paidStorage)],
      ['Приёмка',money(f?.paidAcceptance)],['Штрафы',money(f?.penalty)],['Прочие удержания',money(f?.deduction)],
      ['Корректировка вознаграждения WB',money(f?.additionalPayment)],['Баллы за отзывы и лояльность, нетто',money(f?.cashbackAmount)],
      ['Комиссия лояльности',money(f?.cashbackCommissionChange)],['Компенсация скидки лояльности (справочно)',money(f?.cashbackDiscount)],
      ['Реклама в удержаниях (без повторного вычета)',money(f?.advertisingDeductions)],
    ]);
    const ads = sources.ads?.status === 'downloaded' ? sources.ads.totals : null;
    el('apiCabinetAds').innerHTML = ads && Object.keys(ads).length ? pairs(Object.entries(ads).map(([type,data])=>[type,money(data.amount)])) : '<div><dt>Рекламные списания пока не получены</dt><dd>—</dd></div>';
    const missing = cabinet?.missing_costs?.length || 0;
    el('apiCabinetReadiness').innerHTML = [
      f ? missing ? `Себестоимость не заполнена: ${missing} товаров с выкупами.` : 'Себестоимость заполнена для товаров с выкупами.' : 'Себестоимость проверим после загрузки финансов.',
      `Ставка налога: ${number(cabinet?.shop?.tax_rate)}%.`, `Себестоимость выкупов: ${money(cabinet?.cogs)}.`,
      sources.ads?.undated ? `Списания без даты: ${sources.ads.undated}. Не распределены по месяцам.` : 'Реклама распределяется по дате списания, время Москвы.',
      sources.media?.estimated ? 'Расходы WB Media временно приняты за 0 ₽: данные не получены. Повторяем загрузку в фоне; фактическая сумма заменит временный ноль.' : sources.media?.status === 'downloaded' ? `WB Медиа: ${money(sources.media.amount)} — ${sources.media.source === 'wb_financial_deductions' ? 'удержания финансового отчёта WB за выбранный период; даты могут отличаться от выписки рекламного кабинета' : 'получено автоматически за выбранный месяц'}.` : 'WB Медиа получим автоматически через API. При ошибке временно примем 0 ₽ с пометкой о предварительном расчёте.',
    ].map(s=>`<li>${esc(s)}</li>`).join('');
    el('apiCabinetWarning').textContent = cabinet?.complete ? 'Прибыль = к перечислению после удержаний − себестоимость − налог − денежная реклама − операционные расходы − внешнее продвижение. '+(sources.media?.estimated?'Расчёт предварительный: WB Media временно принята за 0 ₽. ':'Внутренняя реклама и WB Медиа получены из API. ')+'Реклама в удержаниях не вычитается повторно. Бонусы — справочно. Данные API не публикуются в витрине.' : 'Текущий и 11 предыдущих месяцев загружаются автоматически на сервере. Текущий месяц — по сегодняшнюю дату; суммы предварительные и зависят от готовности отчётов WB.';
  }
  function fillExpenses() {
    const settings = cabinet?.settings || {};
    el('apiOperationalExpenses').value = settings.operational_expenses ?? 0;
    el('apiExternalExpenses').value = settings.external_promotion_expenses ?? 0;
    dirty = false;
  }
  async function overview(month = defaultMonth) {
    if (!context?.allowed) return null;
    const current = epoch, ownCache = cache;
    const read = key => {
      if (!ownCache.has(key)) ownCache.set(key, window.WBApi.cabinet('cabinet',key).then(result=>result.cabinet).catch(error=>{ownCache.delete(key);throw error;}));
      return ownCache.get(key);
    };
    if (!historyPromise) historyPromise = window.WBApi.cabinet('cabinet_trend',month).then(result=>result.trend || []).catch(error=>{historyPromise=null;throw error;});
    const [data, trend] = await Promise.all([read(month),historyPromise]);
    if (current !== epoch || !context?.allowed) return null;
    if (ownCache !== cache) return overview(month);
    const [year,m] = month.split('-').map(Number), previousDate = new Date(year,m-2,1);
    const previousKey = `${previousDate.getFullYear()}-${String(previousDate.getMonth()+1).padStart(2,'0')}`;
    const previous = month !== currentMonth && trend.some(p=>`${p.year}-${String(p.month).padStart(2,'0')}`===previousKey) ? await read(previousKey) : null;
    if (current !== epoch || !context?.allowed) return null;
    if (ownCache !== cache) return overview(month);
    if(data && month===el('apiCabinetMonth').value && !dirty){cabinet=data;fillExpenses();render();}
    return {cabinet:data,trend,previous};
  }
  async function load(action = 'cabinet', refresh = false) {
    if (!context?.allowed || busy) return;
    const current = epoch, ticket = ++requestId, month = el('apiCabinetMonth').value;
    clearTimeout(timer); busy = true; render();
    if (action !== 'cabinet_status') status(action === 'cabinet_start' ? 'Ставим загрузку в очередь сервера…' : 'Читаем сохранённые данные…');
    try {
      let result = await window.WBApi.cabinet(action,month,refresh);
      if (current !== epoch || ticket !== requestId) return;
      readError = false;
      if (month !== el('apiCabinetMonth').value) { reloadQueued=true; return; }
      if (action === 'cabinet_status') {
        historyLoading = !!result.history_loading;
        statusChanged();
        if ((result.revision ?? null) === revision) {
          // Row-count progress is cheap metadata, not a new financial snapshot.
          // Update the Settings text without rereading/reanimating all charts.
          const job=cabinet?.refresh_job || cabinet?.job;
          const progress=result.jobs?.find(p=>p.id===job?.id);
          if(progress && job.status==='loading') {
            job.row_count=progress.row_count;
            const stage={finance:'финансы',orders:'заказы',ads:'внутренняя реклама',media_list:'кампании WB Медиа',media_stats:'расходы WB Медиа'}[job.stage] || 'финансы';
            status(`Загружаются ${stage}. Сохранено ${number(job.row_count)} финансовых операций. Можно закрыть страницу.${job.error_message ? ' Последняя попытка: '+job.error_message : ''}`);
          }
          return;
        }
        result = await window.WBApi.cabinet('cabinet',month);
        if (current !== epoch || ticket !== requestId) return;
        if (month !== el('apiCabinetMonth').value) {reloadQueued=true;return;}
      }
      const saved = result.cabinet;
      // Upgrade an already downloaded month once; do not restart its financial
      // history or require the owner to confirm WB Media manually.
      if (action === 'cabinet' && saved?.job?.status === 'complete' && saved.finance && saved.sources?.orders?.status === 'downloaded' && saved.sources?.ads?.status === 'downloaded' && !['downloaded','estimated'].includes(saved.sources?.media?.status)) {
        result = await window.WBApi.cabinet('cabinet_start',month);
      }
      if (current !== epoch || ticket !== requestId) return;
      cabinet = result.cabinet; historyLoading = !!result.history_loading; revision=result.revision ?? null; invalidate(); cache.set(month,Promise.resolve(cabinet));
      statusChanged();
      if (!dirty) fillExpenses();
      const job = cabinet.refresh_job || cabinet.job;
      if (!job) status('История за 12 месяцев будет загружена автоматически после подключения API.');
      else if (job.status === 'loading') {
        const stage = {finance:'финансы',orders:'заказы',ads:'внутренняя реклама',media_list:'кампании WB Медиа',media_stats:'расходы WB Медиа'}[job.stage] || 'финансы';
        status(`Загружаются ${stage}. Сохранено ${number(job.row_count)} финансовых операций. Можно закрыть страницу.${job.error_message ? ' Последняя попытка: '+job.error_message : ''}`);
      } else if (job.status === 'error') status(job.error_message || 'Загрузка остановлена. Проверьте ключ и повторите.',true);
      else status(`${cabinet.complete ? 'Выгрузка готова' : 'Получена часть источников'} · ${new Date(job.updated_at).toLocaleString('ru-RU')}.`);
      changed();
    } catch (error) { if (current === epoch && ticket === requestId) { readError=true; status(error.message,true); statusChanged(); } }
    finally {
      if (current === epoch && ticket === requestId) { busy = false; render(); if (reloadQueued) { reloadQueued=false; load(); } else schedulePoll(); }
    }
  }
  function schedulePoll() {
    clearTimeout(timer);
    if (!document.hidden && (historyLoading || (cabinet?.refresh_job || cabinet?.job)?.status==='loading')) timer=setTimeout(()=>load('cabinet_status'),30000);
  }
  document.addEventListener?.('visibilitychange',()=>{
    clearTimeout(timer);
    if (!document.hidden && context?.allowed && (historyLoading || (cabinet?.refresh_job || cabinet?.job)?.status==='loading')) load('cabinet_status');
  });
  async function saveExpenses(month, operational, external) {
    if (!context?.allowed) throw new Error('Подключение недоступно');
    const current = epoch;
    const result = await window.WBApi.cabinet('cabinet_settings',month,false,{operational_expenses:operational,external_promotion_expenses:external});
    if (current !== epoch || !context?.allowed) return null;
    invalidate(); cache.set(month,Promise.resolve(result.cabinet));
    if (month === el('apiCabinetMonth').value) { cabinet=result.cabinet; if(!dirty) fillExpenses(); render(); }
    changed(); return result.cabinet;
  }
  async function saveOverviewExpenses(month, operational, external) {
    const snapshot = await overview(month);
    if (!snapshot?.cabinet?.complete) throw new Error('Сначала загрузите месяц в настройках');
    return saveExpenses(month,operational,external);
  }
  async function refreshOverview(month = currentMonth) {
    if (!context?.allowed || refreshing) return null;
    const current = epoch;
    refreshing = true;
    try {
      const result = await window.WBApi.cabinet('cabinet_start',month,true);
      if (current !== epoch || !context?.allowed) return null;
      historyLoading = (result.cabinet?.refresh_job || result.cabinet?.job)?.status === 'loading';
      readError = false;
      invalidate(); cache.set(month,Promise.resolve(result.cabinet));
      if (month === el('apiCabinetMonth').value) {
        cabinet = result.cabinet; if(!dirty) fillExpenses(); render();
      }
      statusChanged();
      // Poll saved status only. Closing the tab cannot stop the queue.
      if (busy) reloadQueued=true; else load();
      return result.cabinet;
    } finally { if (current === epoch) refreshing=false; }
  }
  function setContext(next) {
    if (context?.shopId === next.shopId && context?.allowed === next.allowed) return;
    context = {...next}; ++epoch; ++requestId; clearTimeout(timer); busy=false; cabinet=null; dirty=false; reloadQueued=false; refreshing=false; historyLoading=false; revision=null; readError=false; invalidate();
    el('secApiCabinet').hidden = !next.allowed;
    el('apiCabinetMonth').value = defaultMonth;
    el('apiExpensesStatus').textContent = ''; status(''); fillExpenses(); render();
    statusChanged();
    if (next.allowed) load();
  }
  el('apiCabinetMonth').addEventListener('change',()=>{cabinet=null;dirty=false;fillExpenses();el('apiExpensesStatus').textContent='';render();load();});
  el('apiCabinetSync').addEventListener('click',()=>load(cabinet?.complete ? 'cabinet' : 'cabinet_start'));
  el('apiCabinetRefresh').addEventListener('click',()=>load('cabinet_start',true));
  for (const id of ['apiOperationalExpenses','apiExternalExpenses']) el(id).addEventListener('input',()=>{dirty=true;el('apiSaveExpenses').disabled=busy || !context?.allowed;});
  el('apiCabinetExpensesForm').addEventListener('submit',async event=>{
    event.preventDefault(); if (!context?.allowed || busy || !dirty) return;
    const current=epoch, month=el('apiCabinetMonth').value;
    clearTimeout(timer);busy=true;render();
    try {
      const result=await saveExpenses(month,el('apiOperationalExpenses').value,el('apiExternalExpenses').value);
      if(current!==epoch || !result)return;
      cabinet=result;fillExpenses();el('apiExpensesStatus').textContent='Расходы сохранены';el('apiExpensesStatus').dataset.error='false';
    } catch(error) {if(current===epoch){el('apiExpensesStatus').textContent=error.message;el('apiExpensesStatus').dataset.error='true';}}
    finally {if(current===epoch){busy=false;render();if(reloadQueued){reloadQueued=false;load();}else schedulePoll();}}
  });
  window.WBApiCabinet = {setContext,overview,invalidate,refreshOverview,currentMonth,saveOverviewExpenses,get syncStatus(){return syncStatus();},subscribeStatus:listener=>{statusListeners.add(listener);return()=>statusListeners.delete(listener);},subscribe:listener=>{listeners.add(listener);return()=>listeners.delete(listener);},reload:()=>{if(!context?.allowed)return;invalidate();if(busy)reloadQueued=true;else load();}};
})();
