const fs=require('node:fs');

function runTests(core){
 const stub="const epsonPartInfo=j=>j.totalRows?{group:JSON.stringify([j.partyId,j.article]),signature:j.signature}:null;";
 return new Function(stub+core+String.raw`
 let n=0;const check=(x,m)=>{if(!x)throw Error(m);n++};
 const j={id:'a',partyId:'p',article:'set',signature:'s',rowIds:[2],totalRows:2,at:1},k={...j,id:'b',rowIds:[1],at:2};
 const list=[j,k,{...j,id:'c',partyId:'other'},{...j,id:'d',signature:'different'},{...j,id:'e',article:'other'}];
 check(epsonHistoryScope(list,'a').map(x=>x.id).join(',')==='b,a','related parts only, sheet order');
 check(epsonHistoryScope(list,'missing').length===0,'missing');
 check(epsonHistoryScope([{id:'old'}],'old').length===1,'legacy');
 const batches=[[{article:'set'}],[{article:'regular'}],[{article:'set'}],[{article:'other'}]];
 const p=epsonPrinterPlan(batches,['1','2','3'],new Set(['set']));
 check(p[0].kind===p[2].kind,'set stays on one printer');
 check(p[0].kind!==p[1].kind,'other work distributed');
 check(p.length===batches.length&&p.every((x,i)=>x.batch===batches[i]),'preserve every batch and order');
 const q=epsonPrinterPlan(batches,['2'],new Set(['set']));check(q.every(x=>x.kind==='2'),'one printer');
 const old=epsonPrinterPlan(batches,['1','2','3'],new Set());check(old.map(x=>x.kind).join(',')==='1,2,3,1','unchanged normal distribution');
 return n;
`)();
}

const s=fs.readFileSync(require('node:path').join(__dirname,'../fbs-orders.js'),'utf8');console.log(runTests(s.slice(s.indexOf('function epsonHistoryScope'),s.indexOf('function epsonHistoryDialog'))));
