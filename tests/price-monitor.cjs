const assert=require('node:assert/strict');
const {allowed,compare,link,ranks,historyFor}=require('../assets/price-monitor.js');
const shop={id:'853b81a0-e0e2-4195-bc80-1cdc362af946'};
global.WBAccess={allowed:(uid,section)=>uid==='member'&&section==='overview'};
assert(allowed(shop,'member'));
assert(!allowed(shop,'promo'));
assert(!allowed({...shop,stock_only:true},'member'));
assert(!allowed({name:'TOPLASH',id:'other'},'member'));
const day='2026-12-17',prev='2026-12-16';
const offer=(market,listing)=>({market,listing,item:'10001',article:'ABC',title:'Товар',slug:'test'});
const offers=[offer('wb','10001'),offer('wb','10002'),offer('ozon','20001'),offer('market','30001')];
const q=(i,rub,status='ok',date=day)=>({...offers[i],rub,status,day:date});
const item=(...quotes)=>compare({offers,quotes},day)[0];
assert.equal(item(q(0,120),q(1,90)).gap,null,'two cards on one marketplace are not two markets');
assert.equal(item(q(0,120),q(2,90,'ok',prev)).gap,null);
assert.equal(item(q(2,150),q(0,0),q(3,10,'region')).gap,null);
assert.equal(item(q(1,135),q(2,110,'unverified'),q(3,90,'unavailable')).gap,null);
let row=item(q(0,120),q(1,100),q(2,103),q(3,110));
assert.equal(row.byMarket.wb[0].listing,'10002');assert.equal(row.byMarket.wb.length,2);
assert.equal(row.gap,10);assert.equal(row.pct,10);assert(row.complete);
assert.equal(item(q(0,100),q(2,100)).gap,0);
assert.equal(item(q(0,123.45),q(2,123.55)).gap,0.10);
assert.equal(link({...offers[3],slug:'../fake'}),'');
assert.equal(link({...offers[1],listing:'javascript:123'}),'');
const tied=item(q(0,200),q(1,90),q(2,90),q(3,180));
const partial=item(q(0,300),q(2,150),q(3,10,'unverified'));
const single=item(q(0,10),q(1,110));
const items=[tied,partial,single];
assert.deepEqual(ranks(items,'min'),[
  {market:'wb',count:1,share:50},
  {market:'ozon',count:2,share:100},
  {market:'market',count:0,share:0}
],'count both tied markets without counting duplicate listings or single-market products');
assert.deepEqual(ranks(items,'max').map(r=>r.count),[1,0,1]);
assert.deepEqual(ranks([single],'min').map(r=>r.share),[0,0,0]);
const data={offers,quotes:[
  q(0,100),q(1,90),q(2,77,'region'),q(3,0),
  q(0,44,'ok',prev),q(2,50,'ok',prev),q(3,70,'ok',prev)
]};
const history=historyFor(data,row,day);
assert.deepEqual(history,[{day,prices:[90,null,null]},{day:prev,prices:[44,50,70]}]);
assert.deepEqual(historyFor(data,row,prev),history.slice(1),'historical view must not show later prices');
console.log('PASS price monitor: access, daily comparisons, ties, marketplace filters, historical prices and links');
