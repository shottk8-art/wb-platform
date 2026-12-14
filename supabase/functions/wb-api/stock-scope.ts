// Logistics controls FBW by reported federal district, and FBS by seller warehouse.
// Named FBW columns can contain affected goods. Never assign them to a district.
export function stockDistrict(row:any){
 if(row?.kind!=='wb')return null;
 const name=String(row.warehouse||row.name||'').normalize('NFKC').trim().replace(/\s+/g,' ');
 const code=name.match(/^Склад WB (?:СГТ )?РФ\s+(ЦФО|СЗФО|ЮФО|СКФО|ПФО|УФО|СФО|ДФО)(?:\s+СГТ)?$/i)?.[1];
 return code?.toUpperCase()||null;
}
export const monitoredStock=(row:any)=>row?.kind==='seller'||stockDistrict(row)!==null;
