// Разбор XLSX-отчётов Wildberries прямо в браузере (SheetJS).
// Формат отчётов иногда чуть отличается по составу столбцов, поэтому
// заголовки ищутся по названию, а не по фиксированной позиции.
(function () {
  function detectHeaderRow(aoa, mustInclude) {
    const limit = Math.min(6, aoa.length);
    for (let i = 0; i < limit; i++) {
      const row = (aoa[i] || []).map((c) => String(c ?? "").trim());
      if (mustInclude.every((req) => row.some((cell) => cell.includes(req)))) return i;
    }
    return -1;
  }

  function colIndex(header, needle) {
    return header.findIndex((h) => String(h ?? "").includes(needle));
  }

  function num(v) {
    if (v == null || v === "") return 0;
    if (typeof v === "number") return v;
    const cleaned = String(v).replace(/\s/g, "").replace(",", ".");
    const n = parseFloat(cleaned);
    return isNaN(n) ? 0 : n;
  }

  // Unknown markers are not zero. Used for order metrics, not legacy fees.
  function optionalNum(value) {
    if (value == null || String(value).trim() === '') return null;
    const number = Number(typeof value === 'number' ? value : String(value).replace(/\s/g,'').replace(',','.'));
    return Number.isFinite(number) ? number : null;
  }

  const libraries = new Map();
  function loadLibrary(globalName,url) {
    if(window[globalName]) return Promise.resolve();
    if(!libraries.has(globalName)) libraries.set(globalName,new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=url; script.async=true;
      script.onload=()=>window[globalName] ? resolve() : fail();
      const fail=()=>{libraries.delete(globalName);script.remove();reject(new Error('Не удалось загрузить обработчик отчётов. Проверьте интернет и повторите загрузку.'));};
      script.onerror=fail;
      document.head.append(script);
    }));
    return libraries.get(globalName);
  }

  async function readWorkbook(file, options = {}) {
    await loadLibrary('XLSX','https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
    const buf = await file.arrayBuffer();
    return window.XLSX.read(buf, { type: "array", cellDates: false, ...options });
  }

  // Ozon формирует XLSX с текстом в ячейках t="str" и XML-сущностями.
  // SheetJS 0.18.5 ошибочно повторно декодирует кириллицу как UTF-8.
  // Эта функция воспроизводит его преобразование, чтобы узнавать как
  // нормальный, так и повреждённый вариант служебных значений без тяжёлого
  // повторного разбора XML-файла на сотни мегабайт.
  function sheetJsLegacyText(text) {
    let out = "", i = 0;
    while (i < text.length) {
      const c = text.charCodeAt(i++);
      if (c < 128) { out += String.fromCharCode(c); continue; }
      const d = text.charCodeAt(i++);
      if (c > 191 && c < 224) {
        out += String.fromCharCode(((c & 31) << 6) | (d & 63));
        continue;
      }
      const e = text.charCodeAt(i++);
      if (c < 240) {
        out += String.fromCharCode(((c & 15) << 12) | ((d & 63) << 6) | (e & 63));
        continue;
      }
      const f = text.charCodeAt(i++);
      const w = (((c & 7) << 18) | ((d & 63) << 12) | ((e & 63) << 6) | (f & 63)) - 65536;
      out += String.fromCharCode(0xD800 + ((w >>> 10) & 1023), 0xDC00 + (w & 1023));
    }
    return out;
  }

  function ozonTextEquals(value, expected) {
    const text = String(value ?? "").trim();
    return text === expected || text === sheetJsLegacyText(expected);
  }

  function ozonColIndex(header, expected) {
    return header.findIndex((cell) => ozonTextEquals(cell, expected));
  }

  function normalizeOzonText(value, knownValues) {
    const text = String(value ?? "").trim();
    return knownValues.find((known) => text === known || text === sheetJsLegacyText(known)) || text;
  }

  function ozonProductName(value) { return String(value ?? '').trim(); }

  function ozonXmlText(value) {
    const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
    return String(value).replace(/&(amp|lt|gt|quot|apos);|&#(x[\da-f]+|\d+);/gi,(_match,named,code)=>{
      if(named)return entities[named.toLowerCase()];
      const n=code[0].toLowerCase()==='x'?parseInt(code.slice(1),16):Number(code);
      return n>0&&n<=0x10ffff?String.fromCodePoint(n):'\ufffd';
    }).replace(/_x([\da-f]{4})_/gi,(_match,code)=>String.fromCharCode(parseInt(code,16)));
  }

  // Recover text from the actual cells, before grouping by article. The old
  // name-only fallback could not match a Cyrillic article already damaged by
  // SheetJS's t="str" decoder. Financial numeric cells are never rewritten.
  async function restoreOzonText(file, workbook, sheetName) {
    await loadLibrary('fflate','https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js');
    const files=window.fflate.unzipSync(new Uint8Array(await file.arrayBuffer()),{
      filter:entry=>/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(entry.name),
    });
    const xml=path=>files[path]?new TextDecoder('utf-8',{fatal:true}).decode(files[path]):'';
    const attr=(text,key)=>new RegExp('(?:^|\\s)'+key+'=["\']([^"\']*)["\']').exec(text)?.[1];
    const sheetTag=[...xml('xl/workbook.xml').matchAll(/<sheet\b([^>]*)\/?\s*>/g)].find(m=>ozonXmlText(attr(m[1],'name')||'')===sheetName);
    const relation=sheetTag&&[...xml('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)\/?\s*>/g)].find(m=>attr(m[1],'Id')===attr(sheetTag[1],'r:id'));
    let path;
    if(relation){
      const target=ozonXmlText(attr(relation[1],'Target')||''),parts=[];
      for(const part of (target.startsWith('/')?target.slice(1):'xl/'+target).split('/')){if(part==='..')parts.pop();else if(part&&part!=='.')parts.push(part);}
      path=parts.join('/');
    }else{
      const sheets=Object.keys(files).filter(p=>p.startsWith('xl/worksheets/'));
      if(sheets.length===1)path=sheets[0];
    }
    if(!path||!files[path])throw Error('Не удалось прочитать текст листа Ozon. Скачайте исходный XLSX и повторите загрузку.');
    const sheet=workbook.Sheets[sheetName],source=xml(path),rows=/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
    let rowIndex=-1,row;
    while((row=rows.exec(source))){
      rowIndex=attr(row[1],'r')?Number(attr(row[1],'r'))-1:rowIndex+1;
      const cells=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;let column=-1,cell;
      while((cell=cells.exec(row[2]||''))){
        const reference=attr(cell[1],'r');column=reference?window.XLSX.utils.decode_cell(reference).c:column+1;
        if(attr(cell[1],'t')!=='str')continue;
        const value=/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(cell[2]||'');if(!value)continue;
        const address=reference||window.XLSX.utils.encode_cell({r:rowIndex,c:column});
        const target=sheet[address];if(!target)continue;
        target.v=ozonXmlText(value[1]);target.t='s';delete target.w;
      }
    }
  }

  // ---- «Сводный отчёт по продавцу» -> строки по месяцам ----
  async function parseSummaryReport(file) {
    const wb = await readWorkbook(file);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const aoa = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });

    const headerIdx = detectHeaderRow(aoa, ["Год", "Месяц", "Итого к перечислению"]);
    if (headerIdx === -1) {
      throw new Error("Не удалось распознать «Сводный отчёт по продавцу» — проверьте формат файла.");
    }
    const header = aoa[headerIdx].map((h) => String(h ?? ""));

    const i = {
      year: colIndex(header, "Год"),
      month: colIndex(header, "Месяц"),
      day: colIndex(header, "День"),
      sales: colIndex(header, "Сумма продаж"),
      orders: colIndex(header, "Сумма заказов"),
      orderedQty: colIndex(header, "Заказано, шт."),
      bought: colIndex(header, "Выкупили"),
      transferGoods: colIndex(header, "К перечислению за товар"),
      delivery: colIndex(header, "Стоимость доставки"),
      storage: colIndex(header, "Стоимость хранения"),
      fines: colIndex(header, "Штрафы"),
      other: colIndex(header, "Доплаты"),
      damage: colIndex(header, "Компенсация ущерба"),
      returnComp: colIndex(header, "Добровольная компенсация"),
      acceptance: colIndex(header, "Операции при при"), // приёмке / приемке
      total: colIndex(header, "Итого к перечислению"),
    };

    const rows = [];
    if (i.orders < 0) throw new Error('В сводном отчёте отсутствует колонка «Сумма заказов». Скачайте полный отчёт Wildberries.');
    for (let r = headerIdx + 1; r < aoa.length; r++) {
      const row = aoa[r];
      if (!row) continue;
      const month = row[i.month];
      const day = row[i.day];
      const hasMonth = month != null && String(month).trim() !== "";
      const hasDay = day != null && String(day).trim() !== "";
      if (!hasMonth || hasDay) continue; // нужны только строки-итоги месяца
      const year = parseInt(row[i.year], 10);
      const monthNum = parseInt(month, 10);
      if (!year || !monthNum) continue;
      const ordersAmount = optionalNum(row[i.orders]);
      if (ordersAmount == null) throw new Error(`В сводном отчёте нет суммы заказов за ${monthNum}.${year}. Скачайте полную выгрузку Wildberries.`);
      const orderedQty = i.orderedQty < 0 ? null : optionalNum(row[i.orderedQty]);
      rows.push({
        year,
        month: monthNum,
        sales_amount: num(row[i.sales]),
        orders_amount: ordersAmount,
        orders_qty: Number.isSafeInteger(orderedQty) && orderedQty >= 0 ? orderedQty : null,
        bought_qty: Math.round(num(row[i.bought])),
        transfer_goods: num(row[i.transferGoods]),
        delivery_cost: num(row[i.delivery]),
        storage_cost: num(row[i.storage]),
        fines: num(row[i.fines]),
        other_fees: num(row[i.other]),
        damage_comp: num(row[i.damage]),
        return_comp: num(row[i.returnComp]),
        acceptance_ops: num(row[i.acceptance]),
        transfer_total: num(row[i.total]),
      });
    }
    return rows;
  }

  // ---- «Продажи» -> агрегат по артикулам за один месяц ----
  async function parseSalesReport(file) {
    const wb = await readWorkbook(file);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const aoa = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });

    const headerIdx = detectHeaderRow(aoa, ["Артикул продавца", "Выкупили"]);
    if (headerIdx === -1) {
      throw new Error("Не удалось распознать отчёт «Продажи» — проверьте формат файла.");
    }
    const header = aoa[headerIdx].map((h) => String(h ?? ""));

    // период отчёта обычно указан в заголовке-баннере над таблицей — попробуем его найти
    let period = null;
    for (let r = 0; r < headerIdx; r++) {
      const text = (aoa[r] || []).map((c) => String(c ?? "")).join(" ");
      const m = /с\s+(\d{2})\.(\d{2})\.(\d{4})\s+по\s+(\d{2})\.(\d{2})\.(\d{4})/.exec(text);
      if (m) { period = { year: parseInt(m[3], 10), month: parseInt(m[2], 10) }; break; }
    }

    const i = {
      article: colIndex(header, "Артикул продавца"),
      name: colIndex(header, "Наименование"),
      bought: colIndex(header, "Выкупили"),
      revenue: colIndex(header, "К перечислению за товар"),
    };

    const byArticle = new Map();
    for (let r = headerIdx + 1; r < aoa.length; r++) {
      const row = aoa[r];
      if (!row) continue;
      const article = row[i.article];
      if (article == null || String(article).trim() === "") continue;
      const key = String(article).trim();
      const entry = byArticle.get(key) || { article: key, name: String(row[i.name] ?? ""), bought_qty: 0, revenue: 0 };
      entry.bought_qty += Math.round(num(row[i.bought]));
      entry.revenue += num(row[i.revenue]);
      if (!entry.name && row[i.name]) entry.name = String(row[i.name]);
      byArticle.set(key, entry);
    }
    return { period, skus: Array.from(byArticle.values()) };
  }

  // ---- Файл себестоимости -> [{article, name, cost_price}] ----
  // Ожидаются столбцы «Артикул» и «Себестоимость» (порядок и остальные
  // столбцы не важны), «Наименование» — опционально.
  async function parseCostsFile(file) {
    const wb = await readWorkbook(file);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const aoa = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });

    const headerIdx = detectHeaderRow(aoa, ["Артикул", "Себестоимость"]);
    if (headerIdx === -1) {
      throw new Error("Не удалось распознать файл — нужны столбцы «Артикул» и «Себестоимость».");
    }
    const header = aoa[headerIdx].map((h) => String(h ?? ""));
    const i = {
      article: colIndex(header, "Артикул"),
      name: colIndex(header, "Наименование"),
      cost: colIndex(header, "Себестоимость"),
    };

    const rows = [];
    for (let r = headerIdx + 1; r < aoa.length; r++) {
      const row = aoa[r];
      if (!row) continue;
      const article = row[i.article];
      if (article == null || String(article).trim() === "") continue;
      rows.push({
        article: String(article).trim(),
        name: i.name >= 0 && row[i.name] != null ? String(row[i.name]).trim() : "",
        cost_price: num(row[i.cost]),
      });
    }
    if (!rows.length) throw new Error("В файле не найдено ни одной строки с артикулом.");
    return rows;
  }

  // ---- «История затрат» на рекламу -> расход по месяцам, отдельно
  // баланс (уменьшает прибыль) и промобонусы (справочно). Период файла
  // может быть произвольным и охватывать несколько месяцев — месяц
  // берётся из даты списания каждой строки, а не из имени файла.
  async function parseAdsSpendFile(file) {
    const wb = await readWorkbook(file);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const aoa = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });

    const headerIdx = detectHeaderRow(aoa, ["Дата списания", "Источник списания", "Сумма"]);
    if (headerIdx === -1) {
      throw new Error("Не удалось распознать файл истории затрат на рекламу — проверьте формат.");
    }
    const header = aoa[headerIdx].map((h) => String(h ?? ""));
    const i = {
      date: colIndex(header, "Дата списания"),
      source: colIndex(header, "Источник списания"),
      sum: colIndex(header, "Сумма"),
    };

    const byMonth = new Map();
    const details = new Map();
    let transactionCount = 0;
    for (let r = headerIdx + 1; r < aoa.length; r++) {
      const row = aoa[r];
      if (!row) continue;
      const rawDate = row[i.date];
      if (rawDate == null || String(rawDate).trim() === "") continue;
      const datePart = String(rawDate).trim().split(" ")[0]; // "2026-08-31 23:59" -> "2026-08-31"
      const [year, month] = datePart.split("-").map((x) => parseInt(x, 10));
      if (!year || !month) continue;

      const key = `${year}-${month}`;
      if (!byMonth.has(key)) byMonth.set(key, { year, month, balance: 0, promo: 0 });
      const entry = byMonth.get(key);
      const amount = num(row[i.sum]);
      // Сравниваем по вхождению, а не точным совпадением — формулировка
      // источника в реальных выгрузках WB встречается с вариациями
      // ("Промобонусы", "промо бонусы" и т.п.), точное сравнение такое
      // пропускало и всё уходило в баланс.
      const source = String(row[i.source] ?? "").trim().toLowerCase();
      if (source.includes("промо")) entry.promo += amount;
      else entry.balance += amount; // "Баланс" и любой другой источник — считаем как реальный расход

      transactionCount++;
    }

    const periods = Array.from(byMonth.values()).sort((a, b) => a.year - b.year || a.month - b.month);
    if (!periods.length) throw new Error("В файле не найдено ни одной строки со списанием.");
    return { periods, transactionCount };
  }

  function normalizedHeader(value) {
    return String(value ?? "").trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
  }

  function findHeaderByAliases(header, aliases) {
    const normalized = header.map(normalizedHeader);
    return normalized.findIndex((cell) => aliases.some((alias) => cell === alias || cell.includes(alias)));
  }

  // ---- WB Media / расширенная статистика ----
  // Формат выгрузок менялся, поэтому узнаём распространённые названия
  // колонок. Период определяется по дате каждой операции.
  async function parseWbMedia(file) {
    const wb = await readWorkbook(file);
    const dateAliases = ["дата", "день", "период"];
    const spendAliases = ["затраты, ₽", "затраты, руб", "затраты (руб", "расходы, ₽", "расходы, руб", "расход, ₽", "потрачено", "сумма затрат"];
    const orderAliases = ["заказы, ₽", "заказы, руб", "сумма заказов", "заказов на сумму"];
    const byMonth = new Map();
    let transactionCount = 0;
    let recognized = false;

    for (const sheetName of wb.SheetNames) {
      const aoa = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null, raw: true });
      const transactionHeaderIdx = detectHeaderRow(aoa, ["Дата списания", "Источник списания", "Сумма"]);
      if (transactionHeaderIdx >= 0) {
        recognized = true;
        const header = aoa[transactionHeaderIdx].map((value) => String(value ?? ""));
        const dateIdx = colIndex(header, "Дата списания");
        const sourceIdx = colIndex(header, "Источник списания");
        const amountIdx = colIndex(header, "Сумма");
        for (let r = transactionHeaderIdx + 1; r < aoa.length; r++) {
          const row = aoa[r];
          const date = row && parseSheetDate(row[dateIdx]);
          if (!date) continue;
          const amount = Math.abs(num(row[amountIdx]));
          if (amount < 0.00001) continue;
          const year = date.getFullYear(), month = date.getMonth() + 1;
          const key = `${year}-${month}`;
          if (!byMonth.has(key)) byMonth.set(key, { year, month, amount: 0, promo: 0, orders: 0 });
          const source = String(row[sourceIdx] ?? "").trim().toLowerCase();
          if (source.includes("промо")) byMonth.get(key).promo += amount;
          else byMonth.get(key).amount += amount;
          transactionCount++;
        }
        continue;
      }
      let headerIdx = -1, dateIdx = -1, spendIdx = -1, ordersIdx = -1;
      for (let r = 0; r < Math.min(15, aoa.length); r++) {
        const header = aoa[r] || [];
        const candidateSpend = findHeaderByAliases(header, spendAliases);
        if (candidateSpend >= 0) {
          headerIdx = r;
          spendIdx = candidateSpend;
          dateIdx = findHeaderByAliases(header, dateAliases);
          ordersIdx = findHeaderByAliases(header, orderAliases);
          break;
        }
      }
      if (headerIdx < 0) continue;
      recognized = true;
      for (let r = headerIdx + 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!row) continue;
        const amount = num(row[spendIdx]);
        if (Math.abs(amount) < 0.00001) continue;
        const date = dateIdx >= 0 ? parseSheetDate(row[dateIdx]) : null;
        const year = date ? date.getFullYear() : 0;
        const month = date ? date.getMonth() + 1 : 0;
        if (!year || !month) continue;
        const key = `${year}-${month}`;
        if (!byMonth.has(key)) byMonth.set(key, { year, month, amount: 0, promo: 0, orders: 0 });
        byMonth.get(key).amount += Math.abs(amount);
        if (ordersIdx >= 0) byMonth.get(key).orders += Math.abs(num(row[ordersIdx]));
        transactionCount++;
      }
    }
    if (!recognized) throw new Error("Не удалось найти колонку «Затраты» в выгрузке WB Media.");
    const periods = [...byMonth.values()].sort((a, b) => a.year - b.year || a.month - b.month);
    if (!periods.length) throw new Error("В файле WB Media не найдено расходов с корректной датой списания.");
    return { periods, transactionCount };
  }

  function parseSheetDate(value) {
    if (value instanceof Date && !isNaN(value)) return value;
    if (typeof value === "number") {
      const d = window.XLSX.SSF.parse_date_code(value);
      return d ? new Date(d.y, d.m - 1, d.d) : null;
    }
    const text = String(value ?? "").trim();
    const ru = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(text);
    if (ru) return new Date(Number(ru[3]), Number(ru[2]) - 1, Number(ru[1]));
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    const parsed = new Date(text);
    return isNaN(parsed) ? null : parsed;
  }

  // ---- Ozon «Отчёт по начислениям» ----
  // Один файл содержит финансовый результат, рекламу и товарный разрез.
  // Периоды определяются по «Дате начисления», поэтому файл может включать
  // произвольный диапазон и одновременно операции FBO и FBS.
  // Current exports merge former service groups. These exact operation types
  // retain their historical Ozon categories; an unfamiliar fee stays in the
  // common ledger and is included in other_fees, never silently dropped.
  const ozonServiceTypes = new Map([
    ['Вознаграждение Ozon', ['Вознаграждение за продажу','Возврат вознаграждения']],
    ['Продвижение и реклама', ['Ozon Рассрочка','Бонусы продавца - рассылка','Внешнее продвижение','Оплата за клик','Подписка Premium Pro','Подписка Premium Pro (процент)','Подписка Управление отзывами','Продвижение бренда','Продвижение с оплатой за заказ','Рассылка пуш-уведомлений: Разовая','Реклама в сети Интернет на Сайте','Технические услуги и иные услуги','Ускоренный сбор отзывов']],
    ['Услуги доставки', ['Доставка до места выдачи силами Ozon','Логистика','Обратная логистика','Доставка вывоза']],
    ['Услуги FBO', ['Бронирование места и персонала для поставки с неполным составом в составе грузоместа','Вывоз товара со склада силами Ozon: Доставка курьером','Дополнительная упаковка товара на складе','Кросс-докинг','Обработка опознанных излишков в составе грузоместа','Обработка срока годности товаров','Обработка товара в составе грузоместа: Сортировка по составу','Подготовка товара к вывозу: Брак','Размещение на складе']],
    ['Другие услуги и штрафы', ['Обеспечение материалами для упаковки товара','Перенос карточек товаров','Утилизация товара']],
  ].flatMap(([group, types]) => types.map(type => [type, group])));
  function ozonServiceGroup(group, type) {
    if (group !== 'Услуги маркетплейса и штрафы') return group;
    return ozonServiceTypes.get(type.replace(/ - отмена начисления$/, '')) || 'Прочие начисления';
  }
  async function parseOzonAccruals(file) {
    const wb = await readWorkbook(file);
    const sheetName = wb.SheetNames.find((name) => name.toLowerCase().includes("начислен")) || wb.SheetNames[0];
    await restoreOzonText(file, wb, sheetName);
    const sheet = wb.Sheets[sheetName];
    const aoa = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });
    const requiredHeaders = ["Дата начисления", "Группа услуг", "Тип начисления", "Сумма итого, руб."];
    const headerIdx = aoa.slice(0, 6).findIndex((row) => requiredHeaders.every((expected) => (row || []).some((cell) => ozonTextEquals(cell, expected))));
    if (headerIdx === -1) throw new Error("Не удалось распознать Ozon «Отчёт по начислениям». Скачайте исходный XLSX из раздела «Финансы → Начисления».");
    const header = aoa[headerIdx].map((h) => String(h ?? "").trim());
    const i = {
      date: ozonColIndex(header, "Дата начисления"), group: ozonColIndex(header, "Группа услуг"),
      type: ozonColIndex(header, "Тип начисления"), article: ozonColIndex(header, "Артикул"),
      sku: ozonColIndex(header, "SKU"), name: ozonColIndex(header, "Название товара"),
      qty: ozonColIndex(header, "Количество"), sellerPrice: ozonColIndex(header, "Цена продавца"),
      total: ozonColIndex(header, "Сумма итого, руб."),
    };
    if (i.qty < 0) throw new Error('В отчёте Ozon отсутствует столбец «Количество». Скачайте полный отчёт по начислениям.');
    if (i.sellerPrice < 0) i.sellerPrice = ozonColIndex(header, 'Предельная цена');
    const knownGroups = ["Продажи", "Возвраты", "Вознаграждение Ozon", "Продвижение и реклама", "Услуги партнёров", "Компенсации и декомпенсации", "Услуги доставки", "Услуги FBO", "Другие услуги и штрафы", "Прочие начисления", 'Услуги маркетплейса и штрафы'];
    const knownTypes = ["Выручка", "Возврат выручки", 'Сумма реализации', 'Возврат суммы реализации', 'Баллы за скидки', 'Программы партнёров', ...ozonServiceTypes.keys()];
    const byMonth = new Map();
    const details = new Map();
    let transactionCount = 0;
    for (let r = headerIdx + 1; r < aoa.length; r++) {
      const row = aoa[r];
      const date = row && parseSheetDate(row[i.date]);
      if (!date) continue;
      const year = date.getFullYear(), month = date.getMonth() + 1, key = `${year}-${month}`;
      if (!byMonth.has(key)) byMonth.set(key, { year, month, totalNet: 0n, groups: new Map(), orders: 0, qty: 0, skus: new Map() });
      const period = byMonth.get(key);
      const sourceGroup = normalizeOzonText(row[i.group], knownGroups);
      let type = normalizeOzonText(row[i.type], knownTypes);
      if (type === 'Сумма реализации') type = 'Выручка';
      if (type === 'Возврат суммы реализации') type = 'Возврат выручки';
      const group = ozonServiceGroup(sourceGroup, type);
      if (['Продажи','Возвраты'].includes(group) && !['Выручка','Возврат выручки','Баллы за скидки','Программы партнёров'].includes(type)) {
        throw new Error(`Не удалось распознать тип продажи Ozon «${type}». Отчёт не загружен, чтобы не исказить количество и себестоимость.`);
      }
      const amount = optionalNum(row[i.total]);
      if (amount == null) throw new Error(`Некорректная сумма в строке ${r+1} отчёта Ozon.`);
      const amountCents = Math.round(amount*100);
      if (!Number.isSafeInteger(amountCents)) throw new Error(`Слишком большая сумма в строке ${r+1} отчёта Ozon.`);
      const quantity = optionalNum(row[i.qty]);
      if (['Выручка','Возврат выручки'].includes(type) && !Number.isSafeInteger(quantity)) throw new Error(`Некорректное количество в строке ${r+1} отчёта Ozon.`);
      if(window.WBOzonModel){
        if(!details.has(key))details.set(key,window.WBOzonModel.create(null));
        const day=`${year}-${String(month).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
        window.WBOzonModel.add(details.get(key),{date:day,group,type,amount:row[i.total],article:String(row[i.article]??row[i.sku]??'').trim(),sku:row[i.sku],name:ozonProductName(row[i.name]),quantity:num(row[i.qty])});
      }
      period.totalNet += BigInt(amountCents);
      period.groups.set(group, (period.groups.get(group) || 0n) + BigInt(amountCents));

      const isSale = group === "Продажи";
      const isReturn = group === "Возвраты";
      if (isSale && type === "Выручка") {
        period.qty += Math.round(num(row[i.qty]));
        period.orders += Math.abs(num(row[i.sellerPrice]));
      } else if (isReturn && type === "Возврат выручки") {
        period.qty -= Math.round(Math.abs(num(row[i.qty])));
      }
      if (isSale || isReturn) {
        const article = String(row[i.article] ?? row[i.sku] ?? "").trim();
        if (article) {
          const sku = period.skus.get(article) || { article, name: ozonProductName(row[i.name]), bought_qty: 0, revenue: 0n };
          sku.revenue += BigInt(amountCents);
          if (type === "Выручка") sku.bought_qty += Math.round(num(row[i.qty]));
          if (type === "Возврат выручки") sku.bought_qty -= Math.round(Math.abs(num(row[i.qty])));
          if (!sku.name && row[i.name]) sku.name = ozonProductName(row[i.name]);
          period.skus.set(article, sku);
        }
      }
      transactionCount++;
    }
    const periods = Array.from(byMonth.values()).map((p) => {
      const g = (name) => Number(p.groups.get(name) || 0n)/100;
      const sales = g("Продажи") + g("Возвраты");
      const commission = -g("Вознаграждение Ozon");
      const ads = -g("Продвижение и реклама");
      const separate = new Set(['Продажи','Возвраты','Вознаграждение Ozon','Продвижение и реклама','Услуги доставки','Услуги FBO','Другие услуги и штрафы']);
      const partnerAndOther = Number([...p.groups].filter(([name])=>!separate.has(name)).reduce((sum,[,value])=>sum+value,0n))/100;
      return {
        report: {
          year: p.year, month: p.month, sales_amount: sales, orders_amount: p.orders,
          bought_qty: p.qty, transfer_goods: sales - commission,
          transfer_total: Number(p.totalNet)/100 + ads,
          delivery_cost: -g("Услуги доставки"),
          storage_cost: -g("Услуги FBO"),
          fines: -g("Другие услуги и штрафы"),
          acceptance_ops: 0, damage_comp: 0, return_comp: 0,
          other_fees: -partnerAndOther,
          ads_spend: ads, ads_promo_spend: 0,
        },
        skus: Array.from(p.skus.values()).map(s=>({...s,revenue:Number(s.revenue)/100})),
      };
    }).sort((a, b) => a.report.year - b.report.year || a.report.month - b.report.month);
    for (const p of periods) for (const key of Object.keys(p.report)) p.report[key] = Math.round(p.report[key]*100)/100;
    if(window.WBOzonModel)for(const p of periods){
      const detail=details.get(`${p.report.year}-${p.report.month}`),dates=[...detail.days.keys()].sort();
      detail.coverage=window.WBOzonModel.coverage(aoa.slice(0,headerIdx),p.report.year,p.report.month,dates);
      p.analytics=window.WBOzonModel.finish(detail);
    }
    if (!periods.length) throw new Error("В отчёте Ozon не найдено ни одной операции с датой начисления.");
    if (window.WBOzonModel) window.WBOzonModel.validateImport(periods,transactionCount);
    return { periods, transactionCount };
  }

  // ListExpense.xlsx is a breakdown/control source, never another profit deduction.
  async function parseOzonAdExpenses(file) {
    const wb=await readWorkbook(file),required=['ID кампании','Название кампании','Тип услуги','Тип продвижения','Дата начисления','Расход, ₽','Бонусы, ₽'];
    let rows,headerAt=-1;
    for(const sheetName of wb.SheetNames){
      const data=window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,defval:null,raw:true});
      const index=data.slice(0,6).findIndex(row=>required.every(h=>(row||[]).some(c=>ozonTextEquals(c,h))));
      if(index<0)continue;
      await restoreOzonText(file,wb,sheetName);
      rows=window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,defval:null,raw:true});headerAt=index;break;
    }
    if(!rows)return parseOzonPromotion(file,wb);
    const positions=required.map(h=>ozonColIndex(rows[headerAt],h)),months=new Map();
    const cents=(value,row)=>{
      const s=String(value??'').trim().replace(/\s/g,'').replace(',','.');
      if(!/^-?\d+(?:\.\d+)?$/.test(s))throw Error(`Некорректная сумма расходов или бонусов в строке ${row}.`);
      if((s.split('.')[1]||'').length>2)throw Error(`Сумма должна быть указана с точностью до копеек, строка ${row}.`);
      const negative=s.startsWith('-'),[whole,fraction='']=s.replace(/^-/,'').split('.'),n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
      if(n>100000000000000n)throw Error(`Слишком большая сумма, строка ${row}.`);
      return negative?-n:n;
    };
    const rub=n=>`${n<0n?'-':''}${(n<0n?-n:n)/100n}.${String((n<0n?-n:n)%100n).padStart(2,'0')}`;
    const dateOf=(value,row)=>{
      let y,m,d;
      if(typeof value==='number' && Number.isInteger(value)){
        const parsed=parseSheetDate(value);if(parsed){y=parsed.getFullYear();m=parsed.getMonth()+1;d=parsed.getDate();}
      }else{
        const s=String(value??'').trim(),ymd=/^(\d{4})[.-](\d{2})[.-](\d{2})$/.exec(s),dmy=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
        if(ymd)[y,m,d]=ymd.slice(1).map(Number);else if(dmy)[d,m,y]=dmy.slice(1).map(Number);
      }
      const parsed=new Date(Date.UTC(y,m-1,d));
      if(!(y>=2000&&y<=2100)||parsed.getUTCFullYear()!==y||parsed.getUTCMonth()+1!==m||parsed.getUTCDate()!==d)throw Error(`Некорректная дата начисления в строке ${row}.`);
      return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    };
    const bucket=()=>({rows:0,expense:0n,bonuses:0n}),add=(b,e,p)=>{b.rows++;b.expense+=e;b.bonuses+=p;};
    const total=bucket();let date_from='',date_to='';
    for(let i=headerAt+1;i<rows.length;i++){
      const row=rows[i];if(!row || row.every(v=>v==null || String(v).trim()===''))continue;
      const [id,name,service,type,dateValue,expenseValue,bonusValue]=positions.map(p=>row[p]),campaign=String(id??'').trim();
      if(!/^\d{1,20}$/.test(campaign))throw Error(`Не распознан ID кампании в строке ${i+1}. Загрузите исходную детализацию без добавленных итоговых строк.`);
      const text=v=>String(v??'').trim();
      if([name,service,type].some(v=>!text(v) || text(v).length>400))throw Error(`Не заполнены название или тип кампании в строке ${i+1}.`);
      const date=dateOf(dateValue,i+1),key=date.slice(0,7),expense=cents(expenseValue,i+1),bonuses=cents(bonusValue,i+1);
      if(!months.has(key))months.set(key,{...bucket(),year:+key.slice(0,4),month:+key.slice(5),from:date,to:date,campaigns:new Map(),days:new Map()});
      const month=months.get(key),ck=JSON.stringify([campaign,text(service),text(type)]);
      if(!month.campaigns.has(ck))month.campaigns.set(ck,{...bucket(),id:campaign,name:text(name),service:text(service),type:text(type)});
      if(!month.days.has(date))month.days.set(date,{...bucket(),date});
      for(const b of [total,month,month.campaigns.get(ck),month.days.get(date)])add(b,expense,bonuses);
      month.from=date<month.from?date:month.from;month.to=date>month.to?date:month.to;
      date_from=!date_from||date<date_from?date:date_from;date_to=date>date_to?date:date_to;
      if(total.rows>1000000 || months.size>36)throw Error('Выберите файл не больше чем за 36 месяцев и до 1 млн строк.');
    }
    if(!total.rows)throw Error('В файле не найдено операций рекламных расходов.');
    const amounts=b=>({...b,expense:rub(b.expense),bonuses:rub(b.bonuses)});
    const periods=[...months.values()].sort((a,b)=>a.year-b.year||a.month-b.month).map(b=>({...amounts(b),campaigns:[...b.campaigns.values()].sort((a,b)=>a.id.localeCompare(b.id)||a.type.localeCompare(b.type)||a.service.localeCompare(b.service)).map(amounts),days:[...b.days.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(amounts)}));
    return {version:1,date_from,date_to,expense:rub(total.expense),bonuses:rub(total.bonuses),row_count:total.rows,periods};
  }

  // Promotion analytics contains monthly SKU statistics, not payment dates.
  // Keep its original precision and never manufacture daily charges or articles.
  async function parseOzonPromotion(file,workbook) {
    const wb=workbook || await readWorkbook(file),required=['SKU','Название товара','Инструмент','Место размещения','ID кампании','Расход, ₽'];
    let rows,headerAt=-1;
    for(const sheetName of wb.SheetNames){
      const data=window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,defval:null,raw:true});
      const i=data.slice(0,6).findIndex(row=>required.every(h=>(row||[]).some(c=>ozonTextEquals(c,h))));
      if(i<0)continue;
      await restoreOzonText(file,wb,sheetName);
      rows=window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,defval:null,raw:true});headerAt=i;break;
    }
    if(!rows)throw Error('Загрузите «Детализацию расходов» или «Аналитику продвижения» Ozon с колонкой «Расход, ₽».');
    const preamble=rows.slice(0,headerAt).flat().filter(v=>v!=null).join(' ');
    const match=/Период:\s*(\d{2})\.(\d{2})\.(\d{4})\s*[-–—]\s*(\d{2})\.(\d{2})\.(\d{4})/.exec(preamble);
    if(!match)throw Error('В аналитике продвижения не найден период. Скачайте исходный файл с указанным периодом.');
    const [,d1,m1,y1,d2,m2,y2]=match.map((v,i)=>i?Number(v):v);
    const valid=(y,m,d)=>y>=2000&&y<=2100&&new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10)===`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    if(!valid(y1,m1,d1)||!valid(y2,m2,d2)||y1!==y2||m1!==m2||d1>d2)throw Error('Аналитику продвижения загружайте отдельно за каждый месяц: в файле нет дат расходов для разбивки между месяцами.');
    const date=d=>`${y1}-${String(m1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    const positions=required.map(h=>ozonColIndex(rows[headerAt],h));
    const decimal=(value,line)=>{
      const s=String(value??'').trim().replace(/\s/g,'').replace(',','.');
      if(!/^-?\d{1,13}(?:\.\d{1,6})?$/.test(s))throw Error(`Некорректный расход в строке ${line}. Допустимо до 6 знаков после запятой.`);
      const [a,b='']=s.replace(/^-/,'').split('.'),n=BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'));return s.startsWith('-')?-n:n;
    };
    const rub=n=>`${n<0n?'-':''}${(n<0n?-n:n)/1000000n}.${String((n<0n?-n:n)%1000000n).padStart(6,'0')}`;
    const campaigns=new Map(),skus=new Map();let total=0n,count=0;
    for(let i=headerAt+1;i<rows.length;i++){
      const row=rows[i];if(!row||row.every(v=>v==null||String(v).trim()===''))continue;
      const [skuValue,nameValue,toolValue,placeValue,idValue,expenseValue]=positions.map(p=>row[p]);
      const text=v=>String(v??'').trim(),sku=text(skuValue),id=text(idValue),name=text(nameValue),tool=text(toolValue),placement=text(placeValue);
      if(!/^\d{1,20}$/.test(sku)||!/^\d{1,20}$/.test(id)||!tool||[name,tool,placement].some(t=>t.length>400)|| (sku!=='0'&&!name))throw Error(`Не распознаны SKU или кампания в строке ${i+1}. Загрузите исходный файл без итоговых строк.`);
      const expense=decimal(expenseValue,i+1),key=JSON.stringify([sku,id,tool,placement]);
      if(!campaigns.has(key))campaigns.set(key,{sku,id,name,tool,placement,rows:0,expense:0n});
      if(!skus.has(sku))skus.set(sku,{sku,name,rows:0,expense:0n});
      if(skus.get(sku).name!==name)throw Error(`Разные названия для одного SKU в строке ${i+1}. Проверьте исходный файл.`);
      for(const b of [campaigns.get(key),skus.get(sku)]){b.rows++;b.expense+=expense;}
      total+=expense;count++;
      if(count>100000||campaigns.size>10000)throw Error('Выберите файл до 100 000 строк и 10 000 сочетаний SKU и кампаний.');
    }
    if(!count)throw Error('В файле не найдено расходов на продвижение.');
    const finish=b=>({...b,expense:rub(b.expense)});
    return {version:1,source:'promotion',date_from:date(d1),date_to:date(d2),expense:rub(total),row_count:count,periods:[{year:y1,month:m1,from:date(d1),to:date(d2),rows:count,expense:rub(total),skus:[...skus.values()].sort((a,b)=>a.sku.localeCompare(b.sku)).map(finish),campaigns:[...campaigns.values()].sort((a,b)=>a.sku.localeCompare(b.sku)||a.id.localeCompare(b.id)||a.tool.localeCompare(b.tool)||a.placement.localeCompare(b.placement)).map(finish)}]};
  }

  window.WBParse = {
    parseSummaryReport, parseSalesReport, parseCostsFile, parseAdsSpendFile,
    parseWbMedia, parseOzonAccruals, parseOzonAdExpenses, parseOzonPromotion,
  };
})();
