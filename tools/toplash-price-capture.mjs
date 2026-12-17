// Normalize storefront observations before calling capture_toplash_prices.
// Input is a whitelist of fields from visible product cards. Never ingest page HTML.
const sources={
  wb:{seller:'36121',title:'WB Кошелёк'},
  ozon:{seller:'toplash-cosmetics',title:'Ozon Банк'},
  market:{seller:'848114',title:'Яндекс Пэй'}
};
const tidy=x=>String(x??'').replace(/\s+/gu,' ').trim();
const price=/^[1-9]\d{0,2}(?: \d{3})?(?:[,.]\d{1,2})? ?₽$|^[1-9]\d{0,4}(?:[,.]\d{1,2})? ?₽$/u;

export function parseBatch({market,city,cards},listings) {
  if(!Object.hasOwn(sources,market)||!Array.isArray(cards)||!Array.isArray(listings))throw Error('Invalid batch');
  const expected=sources[market], region=tidy(city);
  const known=new Set(listings.map(String));
  const result={},conflicts=new Set();
  for(const card of cards){
    const id=String(card.id);
    if(!/^\d{5,15}$/.test(id)||!known.has(id)||region!=='Москва')continue;
    if(String(card.seller)!==expected.seller||conflicts.has(id))continue;
    const tag=tidy(card.tag), amount=tidy(card.price);
    let ok=false;
    if(market==='wb')ok=/^с WB Кошельком$/iu.test(tag);
    if(market==='ozon')ok=/^с (Ozon Картой|картой Ozon)$/iu.test(tag)||
      (/^С банками$/iu.test(tag)&&card.partnerListIncludesOzon===true);
    if(market==='market')ok=/^Цена с картой Яндекс Пэй$/iu.test(tag);
    let value;
    if(card.soldOut===true)value={status:'unavailable'};
    else if(ok&&price.test(amount))value={label:expected.title,price:amount.replaceAll(' ','')};
    else value={status:'unverified'};
    if(result[id]&&result[id].status!=='unverified'){
      if(value.status==='unverified')continue;
      if(JSON.stringify(result[id])!==JSON.stringify(value)){conflicts.add(id);result[id]={status:'unverified'};continue;}
    }
    result[id]=value;
  }
  return {market,city:region==='Москва'?'Москва':region?'other':null,cards:result};
}

export function captureSql(batch,listings){
  const {market,city,cards}=parseBatch(batch,listings);
  const payload=JSON.stringify(cards);
  // Only digits, fixed labels & statuses survive parseBatch. Fail if that ever changes.
  if(/['\\$]/.test(payload))throw Error('Invalid payload');
  return `select public.capture_toplash_prices('${market}',${city?"'"+city+"'":'null'},now(),'${payload}'::jsonb);`;
}

if(process.argv[1] && import.meta.url===new URL('file://'+process.argv[1]).href){
  let raw='';
  process.stdin.setEncoding('utf8');
  for await(const part of process.stdin)raw+=part;
  const {batch,listings}=JSON.parse(raw);
  console.log(captureSql(batch,listings));
}
