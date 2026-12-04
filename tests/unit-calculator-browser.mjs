// Run with a Playwright page and tests/unit-layout-preview.cjs at the given URL.
import assert from 'node:assert/strict';
export async function runUnitCalculatorBrowser(page,url='http://127.0.0.1:4189/app.html?state=calculator#daily'){
 await page.goto(url);await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'На единицу',exact:true}).click();
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 if(!await page.locator('#unitCalculator').evaluate(e=>e.open))await page.locator('#unitCalculator>summary').click();
 await page.locator('#unitCalcPrice').waitFor({timeout:3000});
 assert.equal(await page.locator('[data-calc-result=profit]').innerText(),'290,00 ₽');
 await page.evaluate(()=>{window.scenarioRequests=0;const fn=WBApi.cabinet;WBApi.cabinet=(...args)=>{scenarioRequests++;return fn(...args);};});
 await page.locator('#unitCalcPrice').fill('1200');
 assert.equal(await page.locator('[data-calc-result=profit]').innerText(),'438,00 ₽');
 assert.equal(await page.locator('#unitDetailProfit').innerText(),'290,00 ₽','factual per-unit profit is untouched');
 const adMode=page.getByRole('combobox',{name:'Единица расчёта: Реклама',exact:true});
 await adMode.scrollIntoViewIfNeeded();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await adMode.focus();
 await page.keyboard.press('ArrowDown');await page.keyboard.press('End');await page.keyboard.press('Enter');
 await page.getByLabel('Реклама',{exact:true}).fill('10');
 assert.equal(await page.locator('[data-calc-result=profit]').innerText(),'418,00 ₽');
 await page.getByRole('button',{name:'Сбросить',exact:true}).click();
 assert.equal(await page.locator('[data-calc-result=profit]').innerText(),'290,00 ₽');
 await page.getByLabel('Себестоимость',{exact:true}).fill('');
 assert.equal(await page.locator('[data-calc-result=profit]').innerText(),'—');
 assert.equal(await page.getByLabel('Себестоимость',{exact:true}).getAttribute('aria-invalid'),'true');
 assert.equal(await page.evaluate(()=>scenarioRequests),0,'editing and resetting a scenario sends no API requests');
 await page.locator('#unitRows button').nth(1).click();
 assert.equal(await page.locator('#unitCalculator').evaluate(e=>e.open),false,'changing the article clears and closes the old scenario');
 await page.locator('#unitCalculator>summary').click();
 assert.equal(await page.locator('#unitCalcPrice').inputValue(),'1000');
 assert.equal(await page.locator('[data-calc-result=profit]').innerText(),'290,00 ₽');
 await page.locator('#unitCalcPrice').fill('2000');
 await page.evaluate(()=>WBUnit.setContext({userId:'local-fixture',shopId:'other-local-shop',active:true}));
 await page.locator('#unitCalculator').waitFor({timeout:3000});
 assert.equal(await page.locator('#unitCalculator').evaluate(e=>e.open),false,'shop switching discards a scenario, even when product objects are reused');
 await page.locator('#unitCalculator>summary').click();
 assert.equal(await page.locator('#unitCalcPrice').inputValue(),'1000');
 assert.equal(await page.locator('[data-calc-result=profit]').innerText(),'290,00 ₽');
 return {price:true,adPercent:true,reset:true,unknown:true,sourceUnchanged:true,noRequests:true,articleAndShopIsolation:true};
}
