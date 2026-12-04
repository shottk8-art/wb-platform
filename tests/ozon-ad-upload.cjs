const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let calls=[],response={data:{id:'1'},error:null};
const window={supabaseClient:{rpc:async(name,args)=>{calls.push({name,args});return response;},from:()=>{throw Error('Advertising must not directly mutate finance tables');}}};
const events=[];
vm.runInNewContext(fs.readFileSync('assets/upload.js','utf8'),{window,Map,Set,Date,document:{dispatchEvent:e=>events.push(e)},CustomEvent:class{constructor(name,options){this.name=name;this.detail=options.detail;}}});
(async()=>{
 const file={name:'synthetic.xlsx'};
 await window.WBUpload.uploadOzonAdExpenses('A',file,{source:'promotion'});
 assert.equal(calls[0].name,'import_ozon_promotion');assert.equal(calls[0].args.p_shop_id,'A');
 assert.equal(events[0].name,'ozon-unit-advertising-changed');assert.equal(events[0].detail.shopId,'A');
 await window.WBUpload.uploadOzonAdExpenses('B',file,{version:1});
 assert.equal(calls[1].name,'import_ozon_ad_expenses');assert.equal(calls[1].args.p_shop_id,'B');
 response={data:{sources:[],reports:[]},error:null};await window.WBUpload.latestOzonAdExpenses('A');
 assert.equal(calls[2].name,'get_ozon_ad_reports');assert.equal(calls.length,3);
 response={data:null,error:Error('Denied')};await assert.rejects(()=>window.WBUpload.uploadOzonAdExpenses('A',file,{source:'promotion'}),/Denied/);
 console.log('Ozon advertising upload PASS: correct source-specific RPC, captured shop, bounded read and no direct finance writes.');
})().catch(e=>{console.error(e);process.exitCode=1;});
