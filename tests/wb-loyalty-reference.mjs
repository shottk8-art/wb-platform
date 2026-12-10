import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {economy,loyaltyCosts,ECONOMY_REVISION} from '../supabase/functions/wb-api/economy.ts';
import {aggregateFinanceRows,readCabinetStatus} from '../supabase/functions/wb-api/cabinet.ts';
import {aggregateDailyFinance,calculateDaily} from '../supabase/functions/wb-api/daily.ts';
import {aggregateUnitFinance,calculateUnit} from '../supabase/functions/wb-api/unit.ts';
import {apiMetrics} from '../supabase/functions/analyze-results/calculations.ts';
import {cents,rub} from '../supabase/functions/wb-api/core.ts';
const base={forPay:'1000.00',salesAmount:'1200.00',retailAmount:'900.00',deliveryService:'100.00',paidStorage:'10.00',paidAcceptance:'20.00',penalty:'5.00',deduction:'150.00',additionalPayment:'10.00',cashbackAmount:'-9.00',cashbackCommissionChange:'2.00',advertisingDeductions:'100.00'};
const settings={operational_expenses:'20.00',external_promotion_expenses:'30.00'},ads={paid:'120.00',bonus:'50.00',unknown:[]};
const zero=economy({...base,cashbackDiscount:'0'},'200.00',settings,'0',ads,5,2000,true);
assert.equal(zero.payout,'712.00');assert.equal(zero.net_profit,'382.00');
// Information never creates income or expense, including returns, absent fields
// and a completely new shop that uses the same unrestricted calculation path.
for(const discount of ['25.00','-25.00','0.00',null,undefined]){
 const e=economy({...base,cashbackDiscount:discount},'200.00',settings,'0',ads,5,2000,true);
 assert.equal(e.payout,zero.payout);assert.equal(e.net_profit,zero.net_profit);assert.equal(e.calculation_revision,ECONOMY_REVISION);
 assert.equal(economy({...base,cashbackDiscount:discount},null,settings,'0',ads,5,2000,true).net_profit,null);
}
assert.equal(loyaltyCosts(base),'-7.00','actual points and fees keep refund signs');
const p={dateFrom:'2026-11-01',dateTo:'2026-11-30'};
const input=[{rrDate:'2026-11-01',vendorCode:'A',sellerOperName:'Продажа',docTypeName:'Продажа',quantity:1,retailPriceWithDisc:'1000.00',forPay:'800.00',deliveryService:'10.00',cashbackAmount:'2.00',cashbackCommissionChange:'1.00'},
 {rrDate:'2026-11-02',vendorCode:'A',sellerOperName:'Компенсация скидки по программе лояльности',docTypeName:'Продажа',quantity:0,cashbackDiscount:'25.00'}];
const model=aggregateFinanceRows(input,'2'),e=economy(model.totals,'100.00',{operational_expenses:'0',external_promotion_expenses:'0'},'0',{paid:'0',bonus:'0',unknown:[]},6,0,true);
const cabinet={complete:true,period:p,job:{row_count:2},finance:{...model.totals,bought_qty:model.bought_qty},shop:{tax_rate:6},settings:{operational_expenses:'0',external_promotion_expenses:'0'},sources:{ads:{status:'downloaded',undated:0},media:{amount:'0.00',source:'wb_financial_deductions'}},cogs:'100.00',products:model.products.map(x=>({...x,revenue:x.sales_revenue,cost_price:'100.00'})),economy:e,net_profit:e.net_profit};
const daily=calculateDaily(cabinet,aggregateDailyFinance(input,p,'2'),{}),unit=calculateUnit(cabinet,aggregateUnitFinance(input,'2'));
assert.equal(e.payout,'787.00');assert.equal(e.net_profit,'627.00');assert.equal(daily.days[1].net_profit,'0.00','compensation-only day cannot invent profit');
assert.equal(daily.monthly_profit,'627.00');assert.equal(unit.products[0].net_profit,'627.00');
for(const d of daily.days)assert.equal(cents(d.sales)-d.expenses.reduce((n,x)=>n+cents(x.amount),0n),cents(d.net_profit));
for(const product of unit.products)assert.equal(cents(product.sales)-product.expenses.reduce((n,x)=>n+cents(x.amount),0n),cents(product.net_profit));
const browser=vm.createContext({window:{},console,Intl,Map,Set,Date,Math,Number,BigInt});vm.runInContext(fs.readFileSync(new URL('../assets/dashboard.js',import.meta.url),'utf8'),browser);
const d=browser.window.WBDashboard.fromApiCabinet(cabinet);assert.equal(d.rep.transfer_total,787);assert.equal(d.netProfit,627);assert.ok(!d.expenses.some(([label])=>label==='Компенсация скидки лояльности'));
assert.equal(rub(cents(d.rep.sales_amount)-d.expenses.reduce((n,[,amount])=>n+cents(amount),0n)),'627.00');
const metrics=apiMetrics(cabinet);assert.equal(metrics.net_profit,627);assert.equal(metrics.loyalty_discount_reference,25);assert.equal(metrics.loyalty_discount,undefined);
const statusAdmin={from(){const q={select(){return q},eq(){return q},gte(){return q},order:async()=>({data:[{id:'job',date_from:p.dateFrom,date_to:p.dateTo,status:'complete',sales_covered:2}],error:null})};return q;}};
assert.match((await readCabinetStatus(statusAdmin,'00000000-0000-4000-8000-000000000001')).revision,new RegExp(ECONOMY_REVISION),'open sessions invalidate old numeric caches without refetching WB');
console.log('WB loyalty reference PASS: source field retained, signed refunds, no invented compensation income, complete expense ledgers, monthly/daily/SKU/display/AI parity and cache revision.');
