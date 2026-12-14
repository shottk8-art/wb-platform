const assert=require('node:assert/strict'),geo=require('../assets/stock-geography.js');
const row=(name,extra={})=>({kind:'wb',name,...extra});
for(const name of ['Склад WB РФ ЦФО','Склад WB РФ ЦФО СГТ','Склад WB СГТ РФ ЦФО']){assert.equal(geo.regionCode(row(name)),'ЦФО');assert.match(geo.displayName(row(name)),/ЦФО · Центральный/);assert.equal(geo.monitored(row(name)),true);}
for(const name of ['Коледино','Краснодар','Электросталь','СК Ереван','Склад WB РФ','Склад ПФЦ РФ','Новый склад'])assert.equal(geo.monitored(row(name)),false,name);
assert.equal(geo.monitored(row('Москва',{kind:'seller'})),true);assert.equal(geo.monitored(null),false);
const input=[row('Коледино',{quantity:1000}),row('Склад WB РФ ЦФО',{quantity:10}),row('Москва',{kind:'seller',quantity:20})],before=JSON.stringify(input),groups=geo.group(input);
assert.deepEqual(groups.map(g=>g.key),['fbw','fbs']);assert.equal(groups.flatMap(g=>g.items).reduce((n,p)=>n+p.quantity,0),30);assert.equal(JSON.stringify(input),before);
console.log('Stock labels PASS: district names, flat FBW/FBS sections, excluded named sources, stable input');
