// The logistics monitor uses reported FBW districts, never named WB source columns.
(function(root){
 'use strict';
 const districts={ЦФО:'Центральный',СЗФО:'Северо-Западный',ЮФО:'Южный',СКФО:'Северо-Кавказский',ПФО:'Приволжский',УФО:'Уральский',СФО:'Сибирский',ДФО:'Дальневосточный'};
 const rawName=w=>String(w?.warehouse||w?.name||'');
 function regionCode(w){if(w?.kind!=='wb')return null;return rawName(w).normalize('NFKC').trim().replace(/\s+/g,' ').match(/^Склад WB (?:СГТ )?РФ\s+(ЦФО|СЗФО|ЮФО|СКФО|ПФО|УФО|СФО|ДФО)(?:\s+СГТ)?$/i)?.[1].toUpperCase()||null;}
 const monitored=w=>w?.kind==='seller'||regionCode(w)!==null;
 const isGrouped=()=>false;
 const groupKey=w=>w?.kind==='seller'?'fbs':regionCode(w)||'excluded';
 const groupTitle=key=>districts[key]?key+' · '+districts[key]:key==='fbs'?'FBS · Склады продавца':'Вне мониторинга';
 function group(list){return ['wb','seller'].map(kind=>{const items=list.filter(w=>w.kind===kind&&monitored(w));return {key:kind==='wb'?'fbw':'fbs',title:kind==='wb'?'FBW · Округа':'FBS · Склады продавца',items,concrete:items,unallocated:[]};}).filter(g=>g.items.length);}
 function displayName(w){const code=regionCode(w);return code?groupTitle(code)+(/сгт/i.test(rawName(w))?' · СГТ':''):rawName(w);}
 const locationLabel=w=>w?.kind==='seller'?'FBS · склад продавца':'FBW · округ';
 const optionLabel=w=>(w?.kind==='seller'?'FBS · ':'')+displayName(w);
 const api={group,groupKey,groupTitle,isGrouped,regionCode,displayName,locationLabel,optionLabel,monitored};
 if(typeof module==='object'&&module.exports)module.exports=api;
 root.WBStockGeography=api;
})(typeof window==='undefined'?globalThis:window);
