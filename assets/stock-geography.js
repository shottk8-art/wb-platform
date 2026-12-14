// Geography is presentation metadata only. Never move stock between source locations.
(function(root){
 'use strict';
 const districts={ЦФО:'Центральный',СЗФО:'Северо-Западный',ЮФО:'Южный',СКФО:'Северо-Кавказский',ПФО:'Приволжский',УФО:'Уральский',СФО:'Сибирский',ДФО:'Дальневосточный'};
 const cities={
  ЦФО:['Коледино','Электросталь','Тула','Владимир','Воронеж','Котовск','Подольск','Обухово','Чехов','Рязань'],
  СЗФО:['СПБ Шушары','Санкт-Петербург Уткина Заводь','Красный Бор'],
  ЮФО:['Краснодар','Волгоград','Симферополь (Молодежненское)'],
  СКФО:['Невинномысск'],ПФО:['Пенза','Самара (Новосемейкино)','Сарапул'],
  УФО:['Екатеринбург','Челябинск'],СФО:['Новосибирск','Новосибирск Пасечная','Новосибирск СГТ'],ДФО:['Хабаровск']
 };
 const normalize=v=>String(v||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
 const rawName=w=>String(w?.warehouse||w?.name||'');
 const byName=new Map(Object.entries(cities).flatMap(([code,names])=>names.map(name=>[normalize(name),code])));
 const foreign=new Set(['Актобе','Астана Карагандинское шоссе','Атакент','Великий Камень','Ереван','Бишкек Красный строитель','Ташкент'].map(normalize));
 function normalizedName(w){return normalize(rawName(w)).replace(/^(?:сц|ск)\s+/,'');}
 function regionCode(w){
  if(w?.kind!=='wb')return null;
  const match=normalize(rawName(w)).match(/^склад wb (?:сгт )?рф\s+(цфо|сзфо|юфо|скфо|пфо|уфо|сфо|дфо)(?:\s+сгт)?$/);
  return match?match[1].toUpperCase():null;
 }
 function isGrouped(w){return w?.kind==='wb'&&(w.scope==='region'||w.scope==='country'||!!regionCode(w)||/^склад (?:wb (?:сгт )?рф(?: сгт)?|пфц рф)$/i.test(normalize(rawName(w))));}
 function groupKey(w){
  if(w?.kind==='seller')return 'fbs';
  const code=regionCode(w);if(code)return code;
  if(isGrouped(w))return 'unallocated';
  const name=normalizedName(w);return byName.get(name)|| (foreign.has(name)?'foreign':'other');
 }
 function groupTitle(key){return districts[key]?key+' · '+districts[key]:({fbs:'FBS · Склады продавца',foreign:'Зарубежные склады WB',unallocated:'WB · Без указания округа',other:'WB · Округ не определён'}[key]||key);}
 const order=[...Object.keys(districts),'foreign','other','unallocated','fbs'];
 function group(list){
  const groups=new Map();
  for(const w of list){const key=groupKey(w);if(!groups.has(key))groups.set(key,{key,title:groupTitle(key),items:[],concrete:[],unallocated:[]});const g=groups.get(key);g.items.push(w);g[isGrouped(w)?'unallocated':'concrete'].push(w);}
  return [...groups.values()].sort((a,b)=>order.indexOf(a.key)-order.indexOf(b.key));
 }
 function displayName(w){return isGrouped(w)?'Склад не уточнён'+(/сгт/i.test(rawName(w))?' · СГТ':/пфц/i.test(rawName(w))?' · ПФЦ':''):rawName(w);}
 function locationLabel(w){const key=groupKey(w);return w?.kind==='seller'?'FBS · склад продавца':isGrouped(w)?'FBW · склад не указан':districts[key]?'FBW · '+key:'FBW · склад WB';}
 function optionLabel(w){const key=groupKey(w);return (districts[key]?key+' · ':key==='fbs'?'FBS · ':'')+displayName(w);}
 const api={group,groupKey,groupTitle,isGrouped,regionCode,displayName,locationLabel,optionLabel};
 if(typeof module==='object'&&module.exports)module.exports=api;
 root.WBStockGeography=api;
})(typeof window==='undefined'?globalThis:window);
