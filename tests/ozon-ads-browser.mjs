// Browser regression harness. Invoke runOzonAdsBrowserChecks(page) with Playwright.
// Uses synthetic data and a local DOM, with no network or production writes.
import fs from 'node:fs';
import assert from 'node:assert/strict';
export async function runOzonAdsBrowserChecks(page){
 await page.goto('about:blank');
 await page.setContent('<div id="ozonAdDetails" hidden></div><div id="dzOzonAdsStatus"></div><input type="file" id="fileOzonAds">');
 await page.evaluate(()=>{
  window.saved=[];window.reads=0;
  const period={year:2026,month:11,from:'2026-11-01',to:'2026-11-30',rows:1,expense:'12.123456',skus:[{sku:'1',name:'Test <B>',expense:'12.123456'}],campaigns:[{sku:'1',id:'1',name:'Test <B>',tool:'CPC',placement:'Search',expense:'12.123456'}]};
  window.fixtureModel={version:1,source:'promotion',row_count:1,date_from:period.from,date_to:period.to,expense:period.expense,periods:[period]};
  window.WBParse={parseOzonAdExpenses:async()=>window.fixtureModel};window.WBShell={};
  const older=structuredClone(window.fixtureModel);older.periods[0].month=10;older.periods[0].from='2026-10-01';older.periods[0].to='2026-10-31';
  window.WBUpload={latestOzonAdExpenses:async id=>{window.reads++;return {sources:id==='A'?[{upload_id:'1',report_type:'promotion',created_at:'2026-12-04',model:window.fixtureModel},{upload_id:'0',report_type:'promotion',created_at:'2026-11-01',model:older}]:[],reports:[{year:2026,month:11,ads_spend:10}]};},uploadOzonAdExpenses:async(id,file,model)=>{window.saved.push({id,model});return {id:'2'};}};
 });
 await page.addScriptTag({content:fs.readFileSync(new URL('../assets/corbel-components.js',import.meta.url),'utf8')});
 await page.addScriptTag({content:fs.readFileSync(new URL('../assets/ozon-ads-import.js',import.meta.url),'utf8')});
 await page.evaluate(()=>WBOzonAds.setContext({shopId:'A',shopName:'Store A',active:true}));
 await page.locator('#ozonAdDetails h2').waitFor({timeout:3000});
 assert.equal(await page.locator('.ozon-ad-table td strong').first().textContent(),'Test <B>');
 assert.equal(await page.locator('.ozon-ad-table td strong b').count(),0,'product names are escaped');
 await page.evaluate(()=>{for(let i=0;i<3;i++)WBOzonAds.setContext({shopId:'A',shopName:'Store A',active:true});});
 assert.equal(await page.evaluate(()=>reads),1,'section re-renders do not repeat reads');
 await page.locator('#ozonAdDetails select').selectOption('2026-10');
 assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('select-trigger')),true,'month selection preserves focus on the platform combobox');
 assert.equal(await page.locator('.corbel-select-menu').count(),1,'month changes release the replaced popup');
 const open=async name=>{
  await page.evaluate(name=>{window.job=WBOzonAds.importFile({name});},name);
  await page.locator('#ozonAdPreview[open]').waitFor({timeout:3000});
 };
 await open('cancel.xlsx');await page.keyboard.press('Escape');
 assert.equal(await page.evaluate(()=>saved.length),0);
 await open('accept.xlsx');
 assert.equal(await page.locator('[value=import]').isDisabled(),true);
 await page.locator('.ozon-ad-confirm input').check();await page.locator('[value=import]').click();
 await page.waitForFunction(()=>saved.length===1);
 assert.equal(await page.evaluate(()=>saved[0].id),'A');
 await open('switch.xlsx');
 await page.evaluate(()=>WBOzonAds.setContext({shopId:'B',shopName:'Store B',active:true}));
 assert.equal(await page.locator('#ozonAdPreview').count(),0);
 assert.equal(await page.evaluate(()=>saved.length),1);
 await page.evaluate(()=>{
  WBOzonAds.setContext({shopId:'A',shopName:'Store A',active:true});
  WBParse.parseOzonAdExpenses=()=>new Promise(r=>window.finishParse=r);
  window.job=WBOzonAds.importFile({name:'slow.xlsx'});
  WBOzonAds.setContext({shopId:'B',shopName:'Store B',active:true});finishParse(fixtureModel);
 });
 await page.evaluate(()=>window.job);
 assert.equal(await page.locator('#ozonAdPreview').count(),0,'late parser cannot open in another shop');
 await page.evaluate(()=>{
  WBUpload.latestOzonAdExpenses=id=>id==='A'?new Promise(r=>window.finishRead=r):Promise.resolve({sources:[],reports:[]});
  WBOzonAds.setContext({shopId:'A',shopName:'Store A',active:true});
  WBOzonAds.setContext({shopId:'B',shopName:'Store B',active:true});
  finishRead({sources:[{report_type:'promotion',created_at:'2026-12-04',model:fixtureModel}],reports:[]});
 });
 await page.waitForFunction(()=>document.getElementById('ozonAdDetails').getAttribute('aria-busy')==='false');
 assert.equal(await page.locator('#ozonAdDetails').innerText(),'','stale data cannot paint in another shop');
 await page.evaluate(()=>{
  WBUpload.latestOzonAdExpenses=()=>new Promise(r=>window.finishLoading=r);
  WBParse.parseOzonAdExpenses=async()=>{throw Error('Rejected fixture file');};
  WBOzonAds.setContext({shopId:'C',shopName:'Store C',active:true});window.job=WBOzonAds.importFile({name:'broken.xlsx'});
 });
 await page.evaluate(()=>window.job);
 await page.evaluate(()=>finishLoading({sources:[],reports:[]}));
 await page.waitForFunction(()=>document.getElementById('ozonAdDetails').getAttribute('aria-busy')==='false');
 assert.equal(await page.locator('#ozonAdDetails').innerText(),'','file rejection cannot strand an independent panel read');
 return {confirmation:true,cancel:true,capturedShop:true,escapedLabels:true,cachedReads:true,lateParseIgnored:true,lateReadIgnored:true,monthFocus:true,dropdownCleanup:true,failedImportDoesNotCancelRead:true};
}
