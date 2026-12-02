import assert from 'node:assert/strict';
import {aggregateFinanceRows} from '../supabase/functions/wb-api/cabinet.ts';
import {aggregateDailyFinance} from '../supabase/functions/wb-api/daily.ts';
import {aggregateUnitFinance} from '../supabase/functions/wb-api/unit.ts';
import {financeIntegrity} from '../supabase/functions/wb-api/integrity.ts';
const rows=[{vendorCode:'SKU',rrDate:'2026-11-30',sellerOperName:'Продажа',docTypeName:'Продажа',quantity:2,retailPriceWithDisc:'100.00',retailAmount:'180.00',forPay:'150.00'},
 {rrDate:'2026-11-30',sellerOperName:'Удержание',deduction:'5.00'}];
const p={dateFrom:'2026-11-01',dateTo:'2026-11-30'},m=aggregateFinanceRows(rows,'9');
m.daily=aggregateDailyFinance(rows,p,'9');m.unit=aggregateUnitFinance(rows,'9');
assert.equal(financeIntegrity(m,{row_count:2,cursor_id:'9'}).status,'passed');
assert.equal(financeIntegrity(m).observed_to,'2026-11-30');
for(const damage of [x=>x.totals.salesAmount='201.00',x=>x.products[0].sales_revenue='100.00',x=>x.daily.days['2026-11-30'].totals.forPay='151.00',x=>x.unit.buckets[0].quantity++,x=>x.daily.days['2026-11-30'].rows++]){
 const broken=structuredClone(m);damage(broken);assert.equal(financeIntegrity(broken).status,'error');
}
assert.equal(financeIntegrity(m,{row_count:3}).status,'error');
assert.equal(financeIntegrity(aggregateFinanceRows([])).status,'passed','real empty periods remain a known zero');
const old=structuredClone(m);delete old.daily;delete old.unit;assert.equal(financeIntegrity(old).status,'passed','legacy monthly data is checked only at available levels');
console.log('Finance integrity PASS: saved cursor/rows, article sales, independent day/SKU financial sums and quantities, signed unassigned fees, legacy and empty periods.');
