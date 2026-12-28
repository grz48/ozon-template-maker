const fs=require('node:fs');

async function runTests(core){
 const mock=String.raw`
 let n=0,shop='c',viewClient='c',token='token',generalPrintOpening=false,libraryPrintDialog=null,libraryWriting=false,smallTestDialog=null,smallRun=null,busy=false,isFresh=true,saved=null,latest=[],opened=[],alerts=[],status=[],syncs=0,confirmed=true,registryReads=0;
 const window={},bindingOriginals=new Set(),$=()=>({value:token}),ptClient=()=>shop,alert=t=>alerts.push(t),setStatus=t=>status.push(t),confirm=()=>confirmed,show=()=>{},smallAutoSchedule=()=>{},fresh=()=>isFresh,epsonPartyRead=async()=>saved,sync=async()=>{syncs++;isFresh=true},refreshRegistry=async()=>{registryReads++},epsonNewLines=()=>latest,openLibraryPrint=(...a)=>opened.push(a),planLine=(q,r)=>({pieces:q*r.pack,sheets:Math.ceil(q*r.pack/r.perSheet)}),smallRuleKey=r=>JSON.stringify(r),printTransformSignature=m=>m.position||'',epsonItemKind=l=>l.r.sheet==='A3'?'poster_a3':l.r.sheet==='A4'?(l.r.paper==='Самоклеящаяся'?'labels_a4':'poster_a4'):'',groupSnapshot=ls=>JSON.stringify(ls.map(l=>[l.key,l.left,l.m.sha256,l.m.position,l.r]).sort((a,b)=>a[0].localeCompare(b[0])));
 const rule={sheet:'A3',paper:'Глянцевая',pack:1,perSheet:1,width:29.7,height:42},label={sheet:'A4',paper:'Самоклеящаяся',pack:15,perSheet:8,width:7,height:10};
 const line=(id,a,q=1,r=rule,extra={})=>({key:id,post:{status:'awaiting_packaging',posting_number:id},p:{offer_id:a,quantity:q},m:{article:a,sha256:'hash',...extra},r,left:q,ready:true,plan:planLine(q,r)});
 const check=(v,m)=>{if(!v)throw Error(m);n++};function reject(fn,m){let ok=false;try{fn()}catch{ok=true}check(ok,m)}
`;
 const cases=String.raw`
 const a=line('p1','a'),b=line('p2','a',2),c=line('p3','b');
 let p=buildGeneralPrintBatch([a,b,c]);check(p.route==='poster_a3'&&p.sheets===4&&p.items.length===2&&p.items[0].q===3,'A3 group counts');
 p=buildGeneralPrintBatch([line('p1','a',1,{...rule,sheet:'A4',width:21,height:29.7})]);check(p.route==='poster_a4'&&p.sheets===1,'A4 poster');
 const m1=line('m1','set',1,label,{mixedSet:{}}),m2=line('m2','set',2,label,{mixedSet:{}});
 p=buildGeneralPrintBatch([m1,m2]);check(p.route==='labels_a4'&&p.items.length===2&&p.sheets===6,'mixed sets per order');
 const full={...label,pack:16};p=buildGeneralPrintBatch([line('l1','l',1,full),line('l2','l',2,full)]);check(p.items.length===1&&p.sheets===6,'ordinary labels combine');
 reject(()=>buildGeneralPrintBatch([a,a]),'duplicate order');
 reject(()=>buildGeneralPrintBatch([a,m1]),'different paper routes');
 reject(()=>buildGeneralPrintBatch([line('x','x',1,{...rule,sheet:'A5'})]),'unsupported sheet');
 reject(()=>buildGeneralPrintBatch([line('x','x',201)]),'200 sheet limit');
 reject(()=>buildGeneralPrintBatch([a,{...b,m:{...b.m,position:'changed'}}]),'inconsistent same article');
 reject(()=>buildGeneralPrintBatch([{...a,plan:{pieces:1,sheets:2}}]),'wrong sheet count');
 reject(()=>buildGeneralPrintBatch([{...a,post:{status:'cancelled'}}]),'cancelled order');
 latest=[a,b,c];isFresh=false;await openGeneralQueuePrint('c',[a,b,c]);check(syncs===1&&registryReads===1&&opened.length===1&&opened[0][4]===true&&opened[0][6]===true,'refresh then automatic prepare path');
 latest=[a,c];await openGeneralQueuePrint('c',[a,b]);check(opened.length===1&&alerts.length===1,'removed or already sent blocks');
 latest=[{...a,m:{...a.m,position:'changed'}},b];await openGeneralQueuePrint('c',[a,b]);check(opened.length===1&&alerts.length===2,'changed position blocks');
 saved={items:[{m:a.m,r:a.r,q:1}],orderLines:[a],rows:[{}]};confirmed=false;await openGeneralQueuePrint('c',[b]);check(opened.length===1,'different saved party requires consent');
 confirmed=true;await openGeneralQueuePrint('c',[b]);check(opened.length===2&&opened[1][5]===saved&&opened[1][6]===undefined,'existing party opens, no automatic new send');
 await openGeneralQueuePrint('c');check(opened.length===3&&opened[2][5]===saved,'resume from general queue');
 shop='other';await openGeneralQueuePrint('c',[a]);check(opened.length===3&&alerts.length===3,'wrong shop blocked');
 return n;
`;
 return new Function('return (async()=>{'+mock+core+cases+'})();')();
}

const s=fs.readFileSync(require('node:path').join(__dirname,'../fbs-orders.js'),'utf8');runTests(s.slice(s.indexOf('function buildGeneralPrintBatch'),s.indexOf('function buildSmallBatch'))).then(n=>console.log(n+' general Epson queue checks passed')).catch(e=>{console.error(e);process.exitCode=1});
