const assert=require('node:assert/strict');
const geo=require('../assets/stock-geography.js');
const wb=(name,extra={})=>({kind:'wb',name,scope:'warehouse',...extra});
for(const [name,code] of [['Коледино','ЦФО'],['Электросталь','ЦФО'],['Тула','ЦФО'],['Красный Бор','СЗФО'],['СПБ Шушары','СЗФО'],['СЦ Симферополь (Молодежненское)','ЮФО'],['Невинномысск','СКФО'],['Самара (Новосемейкино)','ПФО'],['Сарапул','ПФО']])assert.equal(geo.groupKey(wb(name)),code,name);
assert.equal(geo.groupKey(wb('  КОЛЕДИНО  ')),'ЦФО');
for(const name of ['Склад WB РФ ЦФО','Склад WB РФ ЦФО СГТ','Склад WB СГТ РФ ЦФО']){assert.equal(geo.groupKey(wb(name)),'ЦФО');assert.equal(geo.isGrouped(wb(name)),true,'older snapshot scope cannot turn an aggregate into a physical warehouse');assert.match(geo.displayName(wb(name)),/Склад не уточнён/);}
assert.equal(geo.groupKey(wb('Склад WB РФ УФО СГТ')),'УФО');
assert.equal(geo.isGrouped(wb('Склад ПФЦ РФ')),true);assert.equal(geo.groupKey(wb('Склад ПФЦ РФ')),'unallocated');
assert.equal(geo.isGrouped(wb('Склад WB РФ')),true);assert.equal(geo.groupKey(wb('Атакент')),'foreign');assert.equal(geo.groupKey(wb('СК Великий Камень')),'foreign');
assert.equal(geo.groupKey(wb('Коледино другой город')),'other','unverified aliases are not assigned by substring');assert.equal(geo.groupKey(wb('Новый склад')),'other');assert.equal(geo.isGrouped(wb('Новый склад')),false);
assert.equal(geo.groupKey(wb('Коледино',{kind:'seller'})),'fbs','FBS and FBW locations never merge');assert.equal(geo.isGrouped(null),false);
const list=[wb('Склад WB РФ ЦФО',{id:'region',quantity:7}),wb('Коледино',{id:'koledino',quantity:10}),wb('Краснодар',{id:'krasnodar',quantity:4}),wb('Коледино',{kind:'seller',id:'seller',quantity:3})],before=JSON.stringify(list),groups=geo.group(list);
assert.deepEqual(groups.map(g=>g.key),['ЦФО','ЮФО','fbs']);assert.deepEqual(groups[0].concrete.map(w=>w.id),['koledino']);assert.deepEqual(groups[0].unallocated.map(w=>w.id),['region']);assert.equal(groups[0].concrete[0].quantity,10,'regional stock is never added to a named warehouse');assert.equal(groups.flatMap(g=>g.items).reduce((n,w)=>n+w.quantity,0),24);assert.equal(new Set(groups.flatMap(g=>g.items).map(w=>w.id)).size,list.length);assert.equal(JSON.stringify(list),before,'geography never mutates inventory or tracking');
console.log('Stock geography PASS: district mapping, FBS separation, foreign/unknown fallback, old aggregate names, unique unchanged source locations and totals');
