import assert from 'node:assert/strict';
globalThis.Deno={serve(){}};
const r=await import('../supabase/functions/gf-promo-connection/index.ts').catch(()=>null);
if(!r){
 // Test pure validation without a Deno/network dependency.
 const {readFileSync}=await import('node:fs');
 const {stripTypeScriptTypes}=await import('node:module');
 const {runInNewContext}=await import('node:vm');
 const src=readFileSync(new URL('../supabase/functions/gf-promo-connection/index.ts',import.meta.url),'utf8').replace(/^import[^\n]*\n/,'').replace('export function','function');
 const check=runInNewContext(stripTypeScriptTypes(src,{mode:'transform'})+';credentialInfo',{Deno:globalThis.Deno,atob});
 const k=(x={})=>'header.'+Buffer.from(JSON.stringify({acc:3,s:64,exp:Math.floor(Date.now()/1000)+100000,...x})).toString('base64url')+'.'+'s'.repeat(80);
 assert.equal(check(k()).key.length,k().length);
 assert.throws(()=>check(k({s:64+(1<<30)})),/только для чтения/);
 assert.throws(()=>check(k({s:64+(1<<13)})),/только категорию/);
 assert.throws(()=>check(k({acc:1})),/Персональный/);
 assert.throws(()=>check(k({exp:1})),/истёк/);
 assert.throws(()=>check('123'));
 console.log('GREEN FLOW promotion key validation PASS');
}
