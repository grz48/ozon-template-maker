const fs=require('node:fs');

function runTests(core,part){
 const stub="const planLine=(q,r)=>({sheets:Math.ceil(q*r.pack/r.perSheet)}),smallRuleKey=r=>JSON.stringify(r),epsonDefaults={labels_a4:'1'};";
 return new Function(stub+part+core+String.raw`
 const rule={pack:15,perSheet:8},a={id:'a',partyId:'p',article:'set',rowIds:[1],copies:1,totalRows:2,at:1,printer:'1',status:'accepted',lines:[{key:'o1',target:1,quantity:1,rule}]},b={...a,id:'b',rowIds:[2],printer:'2',at:2};
 let n=0;const check=(x,m)=>{if(!x)throw Error(m);n++};
 let c=epsonHistoryCards([b,a],[b,a]);check(c.length===1&&c[0].scope.length===2&&c[0].total===2&&c[0].accepted===2&&c[0].printers.join(',')==='1,2','split printers one card');
 c=epsonHistoryCards([a],[a,b]);check(c.length===1&&c[0].accepted===2,'all related jobs even if only one matches');
 c=epsonHistoryCards([a],[a]);check(c[0].total===2&&c[0].accepted===1&&c[0].uncertain===0,'missing sheet is not accepted');
 const u={...b,status:'uncertain'};c=epsonHistoryCards([a,u],[a,u]);check(c[0].accepted===1&&c[0].uncertain===1,'uncertain remains separate count');
 const released={...b,id:'r',status:'released'};c=epsonHistoryCards([a,b],[a,b,released]);check(c[0].scope.length===3&&c[0].active.length===2&&c[0].accepted===2,'released not counted twice');
 const next={...a,id:'next',partyId:'p2',lines:[{key:'o2',target:1,quantity:1,rule}]};c=epsonHistoryCards([a,b,next],[a,b,next]);check(c.length===2,'new order not merged');
 const collision={...b,id:'dup',rowIds:[1]};c=epsonHistoryCards([a,collision],[a,collision]);check(c[0].invalid&&c[0].total===null,'duplicate rows flagged');
 const legacy={id:'old',copies:2,article:'set',status:'accepted',printer:'3'};c=epsonHistoryCards([a,legacy],[a,legacy]);check(c.length===2&&c[1].total===2&&c[1].accepted===2,'legacy stays separate');
 return n;
`)();
}

const s=fs.readFileSync(require('node:path').join(__dirname,'../fbs-orders.js'),'utf8');console.log(runTests(s.slice(s.indexOf('function epsonHistoryScope'),s.indexOf('function epsonPrinterPlan')),s.slice(s.indexOf('function epsonPartInfo'),s.indexOf('function epsonPartComplete'))));
