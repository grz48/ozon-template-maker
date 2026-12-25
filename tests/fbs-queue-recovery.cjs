/* Offline regression checks: node tests/fbs-queue-recovery.cjs
   Executes extracted production helpers. No network, Ozon, Epson or real IndexedDB. */
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','fbs-orders.js'),'utf8');
new Function(src);
function extract(name){
 const start=src.indexOf('function '+name+'(');if(start<0)throw Error('Missing '+name);
 const lines=src.slice(start).split('\n');if(lines[0].endsWith('}'))return lines[0];
 const end=lines.findIndex((s,i)=>i>0&&s==='}');if(end<0)throw Error('End '+name);
 return lines.slice(0,end+1).join('\n');
}
function runTests(src){
 const names=['epsonPartInfo','epsonPartGroups','epsonPartComplete','epsonAcceptedTargets','recoveryAllocation','recoveryRows','validatePartyRows','lineKey','isEpsonDuplicate','epsonPendingRows','epsonPartyProgress','epsonProgressText','epsonPartyDiagnostic','epsonTransferInfo','epsonTransient','epsonRecoveryAction','validateEpsonReply','buildSmallBatch','pendingLines'];
 class MockBlob{constructor(){this.type='image/png';this.size=10}}
 const plan=(q,r)=>Number.isSafeInteger(q)&&q>=0&&r?.pack&&r.perSheet?{pieces:q*r.pack,sheets:Math.ceil(q*r.pack/r.perSheet)}:null;
 const api=new Function('planLine','smallRuleKey','Blob','smallLayoutRule','smallRule','printTransformSignature',names.map(extract).join('\n')+'\nreturn {'+names.join(',')+'}')(plan,JSON.stringify,MockBlob,r=>r?.sheet==='A4',r=>r.pack%r.perSheet===0,()=> '');
 const r={sheet:'A4',pack:16,perSheet:8},r18={sheet:'A4',pack:18,perSheet:9};
 const line=(posting,q,rule=r,article='a',done=0)=>({key:JSON.stringify([posting,article,'sku']),post:{posting_number:posting,status:'awaiting_packaging'},p:{offer_id:article,sku:'sku',quantity:q+done},m:{article,sha256:'hash'},r:rule,done,left:q,ready:true,plan:plan(q,rule)});
 const old=line('old',30),fresh=line('new',2);
 const rows=Array.from({length:60},(_,i)=>({id:i+1,article:'a',sheet:'A4',blob:new MockBlob()}));
 const v={id:'party',items:[{m:old.m,r,q:30}],orderLines:[old],dpi:400};
 const j={partyId:'party',article:'a',totalRows:60,copies:50,rowIds:rows.slice(0,50).map(r=>r.id),status:'accepted',lines:[{key:old.key,target:30,quantity:30,rule:r}]},j2={...j,copies:10,rowIds:rows.slice(50).map(r=>r.id),status:'uncertain'};
 const tests=[];function ok(n,b){if(!b)throw Error(n);tests.push(n)}function reject(n,f){let x=false;try{f()}catch{x=true}ok(n,x)}
 const count=(js,st={})=>{const a=[...api.recoveryRows(rows,[old],'party',js,st,true).values()];return [a.filter(x=>x==='new').length,a.filter(x=>x==='accepted').length,a.filter(x=>x==='uncertain').length].join(',')};
 ok('valid saved party',api.validatePartyRows(v,rows));
 reject('duplicate row',()=>api.validatePartyRows(v,[...rows.slice(0,59),rows[0]]));
 reject('missing row',()=>api.validatePartyRows(v,rows.slice(0,59)));
 reject('wrong order identity',()=>api.validatePartyRows({...v,orderLines:[{...old,key:'bad'}]},rows));
 ok('50 accepted 10 pending',count([j])==='10,50,0');
 ok('timeout 10 uncertain',count([j,j2])==='0,50,10');
 ok('server reconciled all 60',count([j,{...j2,status:'accepted'}])==='0,60,0');
 ok('released retry only remaining',count([j,{...j2,status:'released'}])==='10,50,0');
 ok('different party blocked',count([{...j,partyId:'other'}])==='0,0,60');
 ok('allocation mismatch blocked',count([{...j,lines:[{...j.lines[0],target:31}]}])==='0,0,60');
 ok('wrong order in same party blocked',count([{...j,lines:[{...j.lines[0],key:fresh.key}]}])==='0,0,60');
 ok('duplicate history blocked',count([j,j])==='0,0,60');
 ok('completed snapshot not resent',count([j],{[old.key]:{printed:30}})==='0,60,0');
 ok('new posting separate',Array.from(api.recoveryRows(rows,[fresh],'newparty',[j],{},true).values()).every(x=>x==='new'));
 ok('manual uncertain',api.recoveryRows([rows[0]],[],'manual',[{manual:true,partyId:'manual',article:'a',status:'uncertain',rowIds:[1],lines:[]}],{},false).get(1)==='uncertain');
 ok('partial acceptance no closure',api.epsonAcceptedTargets([j,j2]).size===0);
 ok('complete acceptance exact target',api.epsonAcceptedTargets([j,{...j2,status:'accepted'}]).get(old.key).target===30);
 const orders=[{...old.post,products:[old.p]},{...fresh.post,products:[fresh.p]}];
 const pending=api.pendingLines(orders,new Map([['a',old.m]]),{[old.key]:{printed:30}});
 ok('new order remains due after old closure',pending[0].left===0&&pending[1].left===2);
 let batch=api.buildSmallBatch([line('p1',1),line('p2',2)]);
 ok('3 packs one layout six copies',batch.items.length===1&&batch.sheets===6);
 batch=api.buildSmallBatch([line('p3',5,r18)]);
 ok('5 packs one layout ten copies',batch.items.length===1&&batch.sheets===10);
 const reply={status:'submitted',printer:'1',jobId:'job',requestId:'id',copies:10};
 api.validateEpsonReply({ok:true,status:200},reply,'1',true,'id',10);ok('valid response',true);
 reject('wrong printer',()=>api.validateEpsonReply({ok:true,status:200},{...reply,printer:'2'},'1',true,'id',10));
 reject('wrong request',()=>api.validateEpsonReply({ok:true,status:200},{...reply,requestId:'other'},'1',true,'id',10));
 reject('wrong copies',()=>api.validateEpsonReply({ok:true,status:200},{...reply,copies:9},'1',true,'id',10));
 reject('missing job ID',()=>api.validateEpsonReply({ok:true,status:200},{...reply,jobId:''},'1',true,'id',10));
 reject('HTTP failure',()=>api.validateEpsonReply({ok:false,status:500},reply,'1',true,'id',10));
 api.validateEpsonReply({ok:true,status:200},{status:'preview',printer:'1'},'1',false);ok('dry run no acceptance',true);
 const queue=Array.from({length:22},(_,i)=>({id:i+1,article:i<4?'01378139927':i<8?'013777283211':'other-'+i}));
 const selected=api.epsonPendingRows(queue,new Set(),new Set([1,2,3,4]));
 ok('22-sheet conflict: keep 4 disputed and continue 18 independent sheets',selected.pending.length===18&&selected.blockedArticles.has('01378139927'));
 const partial=api.epsonPendingRows(queue,new Set([5,6]),new Set([1,2]));
 ok('hold remaining rows of same disputed article',partial.pending.length===16&&partial.pending.every(r=>r.article!=='01378139927'));
 ok('409 duplicate explicitly recognized',api.isEpsonDuplicate({status:409},{code:'DUPLICATE_PRINT'}));
 ok('unrelated 409 not a duplicate',!api.isEpsonDuplicate({status:409},{code:'OTHER'}));
 ok('ordinary timeout not a duplicate',!api.isEpsonDuplicate({status:504},{code:'DUPLICATE_PRINT'}));
 let duplicate;
 try{api.validateEpsonReply({ok:false,status:409},{code:'DUPLICATE_PRINT'},'3',true,'id',4)}catch(e){duplicate=e}
 ok('duplicate never acknowledged as accepted',duplicate?.code==='DUPLICATE_PRINT');
 const orderA=line('pA',2,r,'01378139927'),orderB=line('pB',9,r,'other');
 const savedRows=Array.from({length:22},(_,i)=>({id:i+1,article:i<4?orderA.m.article:orderB.m.article,sheet:'A4',blob:new MockBlob()}));
 const ja={id:'reqA',partyId:'saved',article:orderA.m.article,printer:'3',totalRows:4,copies:4,rowIds:[1,2,3,4],status:'uncertain',duplicateConflict:true,lines:[{key:orderA.key,posting:'pA',target:2,quantity:2,rule:r}]};
 const p1=api.epsonPartyProgress(savedRows,[orderA,orderB],'saved',[ja],{});
 ok('22 sheet progress distinguishes 18 ready and 4 disputed',p1.total===22&&p1.pending===18&&p1.uncertain===4&&p1.accepted===0&&p1.held===0);
 const p2=api.epsonPartyProgress(savedRows,[orderA,orderB],'saved',[{...ja,copies:2,rowIds:[1,2]}],{});
 ok('remaining sheets of disputed article shown separately',p2.pending===18&&p2.uncertain===2&&p2.held===2);
 const p3=api.epsonPartyProgress(savedRows,[orderA,orderB],'saved',[ja],{[orderB.key]:{printed:9}});
 ok('completed independent article shown as accepted',p3.accepted===18&&p3.uncertain===4&&p3.pending===0);
 ok('article counters total equals party',p3.articles.every(a=>a.total===a.accepted+a.pending+a.held+a.uncertain));
 const report=api.epsonPartyDiagnostic({id:'saved',dpi:400,rows:savedRows,orderLines:[orderA,orderB],password:'SENSITIVE'},[{...ja,token:'SENSITIVE',image:'SENSITIVE'}],{});
 ok('diagnostic links request and order',report.jobs[0].requestId==='reqA'&&report.orders[0].posting==='pA'&&report.counts.pending===18);
 ok('diagnostic excludes secrets and blobs',!JSON.stringify(report).includes('SENSITIVE')&&!JSON.stringify(report).includes('"blob"')&&report.readOnly===true);
 ok('diagnostic progress text includes independent pending count',api.epsonProgressText(p1).includes('можно отправить 18'));
 const transfer=api.epsonTransferInfo('upload','network',{loaded:300000,total:900000,uploaded:false,elapsedMs:2400,at:123,password:'SECRET'});
 ok('partial upload telemetry preserves bytes and time',transfer.loaded===300000&&transfer.total===900000&&transfer.elapsedMs===2400&&transfer.at===123&&!transfer.uploaded);
 ok('transfer excludes credentials and unrecognized free text',!JSON.stringify(transfer).includes('SECRET')&&api.epsonTransferInfo('response','http',{},503,'token=SECRET').workerCode===null);
 ok('timeout after complete upload still unconfirmed',api.epsonTransferInfo('upload','timeout',{loaded:900000,total:900000,uploaded:true}).reason==='timeout');
 ok('network interruption recoverable',api.epsonTransient({transferReason:'network'}));
 ok('server timeout recoverable',api.epsonTransient({httpStatus:504}));
 ok('duplicate and authorization not transient',!api.epsonTransient({httpStatus:409})&&!api.epsonTransient({httpStatus:401}));
 ok('confirmed original request can continue queue',api.epsonRecoveryAction('accepted',200)==='accepted');
 ok('missing status must hold, not resend',api.epsonRecoveryAction('uncertain',404)==='hold');
 ok('pending status must hold, not resend',api.epsonRecoveryAction('uncertain',200)==='hold');
 ok('authorization stops recovery',api.epsonRecoveryAction(null,401)==='auth');
 ok('offline and 503 wait, not resend',api.epsonRecoveryAction(null,null)==='wait'&&api.epsonRecoveryAction(null,503)==='wait');
 const enriched=api.epsonPartyDiagnostic({id:'saved',dpi:400,rows:savedRows,orderLines:[orderA,orderB]},[{...ja,lastTransfer:{...transfer,secret:'SECRET'},lastRecovery:{action:'hold',httpStatus:404,attempt:3,at:123,secret:'SECRET'}}],{});
 ok('export retains transfer and reconciliation without secrets',enriched.jobs[0].lastTransfer.loaded===300000&&enriched.jobs[0].lastRecovery.httpStatus===404&&!JSON.stringify(enriched).includes('SECRET'));
 return tests;
}
const results=runTests(src);for(const n of results)console.log('PASS '+n);console.log(results.length+' / '+results.length+' checks passed');
