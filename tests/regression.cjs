'use strict';
// Node 20+. Execute the application JavaScript directly. No external API or print traffic.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html=source('index.html');
const memory=()=>{
 const items=new Map();
 return {getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,String(v)),removeItem:k=>items.delete(k),
  clear:()=>items.clear(),get length(){return items.size},key:i=>[...items.keys()][i]};
};
function node(tag){
 const el={tag,value:'',checked:false,hidden:false,textContent:'',style:{},dataset:{},children:[],
  parentElement:{classList:{add(){},toggle(){},remove(){}},append(){},after(){},before(){},querySelector(){return null}},
  classList:{contains:()=>false,add(){},remove(){},toggle(){}},addEventListener(){},removeEventListener(){},
  append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},appendChild(o){this.children.push(o);return o},
  setAttribute(){},removeAttribute(){},after(){},before(){},remove(){},scrollIntoView(){},querySelectorAll:()=>[],
  get options(){return this.children},querySelector:()=>null,getContext:()=>({clearRect(){},fillRect(){},drawImage(){},strokeRect(){}})};
 return el;
}
function fixture(){
 const views={},get=id=>views[id]??=node('div');
 const document={body:node('body'),documentElement:node('html'),getElementById:get,createElement:node,addEventListener(){},
  querySelectorAll:()=>[],querySelector:()=>null,scripts:[],hidden:false};
 const env={queueMicrotask,console,document,Blob,File,URL,crypto,FormData,AbortSignal,Response,TextEncoder,TextDecoder,structuredClone,atob,btoa,
  alert(){},confirm:()=>false,prompt:()=>null,navigator:{},location:{protocol:'file:'},matchMedia:()=>({matches:false}),
  indexedDB:{open:()=>({})},sessionStorage:memory(),localStorage:memory(),setTimeout(){},clearTimeout(){},setInterval(){},
  addEventListener(){},fetch:()=>{throw Error('Network disabled')},assert};
 env.window=env;
 const context=vm.createContext(env);
 const run=(s,file='case.js')=>vm.runInContext(s,context,{filename:file});
 run(html.split('<script>')[1].split('</script>')[0],'index.html');
 run(source('sticker-layout.js'),'sticker-layout.js');
 const expose=`window.orders={validRule,planLine,smallRule,smallLayoutRule,epsonRemember,epsonJournal,epsonUpdate,epsonBlocked,
 epsonNewLines,currentLines,confirmEpsonSheets,epsonLineStatus,epsonSheetCounts,markPrinted,epsonPartyRead,
 panel(){showSmallQueue();return smallPanel},seed(orders){
  viewClient='42';lastRun=Date.now();records=orders.map(([posting_number,quantity])=>normalize({posting_number,status:'awaiting_packaging',products:[{offer_id:'ABC',sku:22,quantity}]}));
  registry=new Map([['ABC',{article:'ABC',category:'labels',sha256:'sha'}]]);
 },
 replaceSource(snap){sourceSnapshot=async()=>snap},
 useSheetStore(){const map=this.sheets;smallCacheDb=async()=>({transaction(){const tx={objectStore:()=>({put:(v,k)=>map.set(k,v),delete:k=>map.delete(k)})};queueMicrotask(()=>tx.oncomplete());return tx}})},
 sheets: new Map(),init(){smallCacheTransaction=async(mode,k,v)=>{if(mode==='readonly')return this.sheets.get(k);this.sheets.set(k,v)};epsonDeleteImage=async()=>{};epsonTrim=async()=>{}}
 };`;
 run(source('fbs-orders.js').replace(/\}\)\(\);\s*$/,expose+'})();'),'fbs-orders.js');
 run(source('yandex-names-backup.js').replace(/\}\)\(\);\s*$/,`
 window.conflictTest=async()=>{
  const key='a'.repeat(64);
  ensureIndexDir=async()=>{};listNameIndex=async()=>({names:{[key]:'cloud'},invalid:[]});
  readNames=async()=>({[key]:'local'});await syncNameIndex(false);return dirty&&lastChange>lastOk;
 };
 })();`),'yandex-names-backup.js');
 env.orders.init();get('sellerClient').value='42';get('sellerToken').value='demo';
 return {env,get,run};
}
test('all scripts load and reject an unconfirmed print',()=>{
 const {env}=fixture();
 assert.throws(()=>env.validateEpsonReply({ok:true},{status:'submitted',printer:3,jobId:'x'},1));
 assert.throws(()=>env.validateEpsonReply({ok:true},{status:'submitted',printer:1},1));
 env.validateEpsonReply({ok:true},{status:'submitted',printer:1,jobId:'x'},1);
});

const profile={width:7,height:10,sheet:'A4',orientation:'portrait',paper:'',perSheet:8,pack:16,smallLabels:true};
function queued(quantity=1){
 const ctx=fixture(),{env}=ctx,o=env.orders;
 env.localStorage.setItem('fbsPrintRules:v1:42',JSON.stringify({'["labels"]':profile}));
 o.seed([['P1',quantity]]);
 const print=(part=null,copies=2)=>o.epsonRemember('42',o.currentLines('42'),{article:'ABC',sheet:'A4'},'labels_a4',new Blob(['test'],{type:'image/jpeg'}),copies,300,()=>{},'1',part);
 return {...ctx,o,print};
}
test('saved order cannot be resubmitted, but next posting for same article can',async()=>{
 const {o,print}=queued(),job=await print();
 assert.equal(o.epsonNewLines('42').length,0);
 await assert.rejects(print(),/уже отправлен/);
 assert.equal(o.epsonLineStatus(o.currentLines('42')[0],[job]),'uncertain');
 o.epsonUpdate('42',job.id,{status:'accepted'});
 assert.equal(o.epsonSheetCounts(o.currentLines('42'),o.epsonJournal('42')).accepted,2);
 o.seed([['P1',1],['P2',1]]);
 assert.equal(o.epsonNewLines('42')[0].post.posting_number,'P2');
 assert.equal(o.epsonNewLines('42').length,1);
});
test('partial completion of 52 copies never closes the entire posting',async()=>{
 const {o,print}=queued(26);
 const part={partyId:'test',totalRows:52,rowIds:Array.from({length:50},(_,i)=>i+1)};
 await assert.rejects(print(null,52));
 const a=await print(part,50);
 await assert.rejects(print(part,50));
 const b=await print({...part,rowIds:[51,52]},2);
 o.confirmEpsonSheets('42',a);
 assert.equal(o.currentLines('42')[0].left,26);
 o.confirmEpsonSheets('42',b);
 assert.equal(o.currentLines('42')[0].left,0);
 assert.equal(o.epsonSheetCounts(o.currentLines('42'),o.epsonJournal('42')).printed,52);
});
test('one rules read per set, including 100 lines',()=>{
 const {o,env}=queued();
 const get=env.localStorage.getItem;let n=0;
 env.localStorage.getItem=k=>{if(k.startsWith('fbsPrintRules:'))n++;return get(k)};
 o.seed(Array.from({length:100},(_,i)=>['P'+i,1]));
 assert.equal(o.currentLines('42').length,100);assert.equal(n,1);
});
test('physical dimensions, 10/8 partial layout, small labels without a paper name',()=>{
 const {o}=queued();
 assert.equal(o.smallRule(profile),true);
 assert.equal(o.smallLayoutRule({...profile,pack:10}),true);
 assert.equal(o.planLine(1,{...profile,pack:10}).sheets,2);
 assert.equal(o.smallRule({...profile,pack:10}),false);
 assert.equal(o.validRule({...profile,width:9.1,height:6.6,orientation:'landscape',perSheet:9,pack:18}),true);
 assert.equal(o.validRule({...profile,sheet:'Другой'}),false);
 assert.equal(o.validRule({...profile,sheet:'A3'}),false);
 assert.equal(o.validRule({...profile,sheet:'A5',perSheet:1,width:15,height:21}),false);
});
test('invalid price cannot reuse a previous valid payload',()=>{
 const {run}=fixture();
 for(const x of ['0','-25','abc','530.987','Infinity'])assert.throws(()=>run('ptMoney('+JSON.stringify(x)+')'));
 assert.equal(run("ptMoney('530,90')"),'530.90');
 run("ptBatchDrafts=[{templateId:'gone',payloadPreview:{price:'123'}}];ptBuildPayload()");
 assert.equal(run('ptBatchDrafts[0].payloadPreview'),null);
 assert.ok(run('ptBatchDrafts[0].payloadErrors.length'));
});
test('lost stock response leaves one write and only reads on retry',async()=>{
 const {run}=fixture();
 await run('(async()=>{'+
 "const row={article:'ABC',stock:{warehouse:77,qty:5}},auth={client:'42',key:'demo'};let writes=0,reads=0,stored=false;"+
 "catalogApi=async path=>{if(path==='/v2/products/stocks'){writes++;assert.ok(stored);throw Error('offline')}throw Error(path)};"+
 "ptReadWarehouseStock=async()=>{reads++;return {free:3,value:4}};"+
 "await assert.rejects(ptApplyStock(auth,22,row,{textContent:''},()=>stored=row.stock.writePending),/offline/);"+
 "await ptApplyStock(auth,22,row,{textContent:''});assert.equal(writes,1);assert.equal(reads,1);assert.equal(row.stock.preserved,true)})()");
});
test('stock expiry also applies when waiting for operator permission',()=>{
 const {run}=fixture();
 run("sqRender=()=>{};sqWrite('42',[{id:2,created:Date.now()-86400010,stock:{onlyIfZero:true,qty:5,initialNeeded:true,warehouse:77}}])");
 assert.ok(run("sqRead('42')[0].expired"));
 run("sqEnqueue('42',2,{article:'B',stock:{qty:5,warehouse:77}})");
 assert.equal(run("sqRead('42').filter(x=>!x.expired).length"),1);
});
test('no task ID: explicit review frees other articles and holds the original',async()=>{
 const {run,env}=fixture();
 env.localStorage.setItem('ptBatchImport:42',JSON.stringify({date:1,items:[{article:'ABC'}]}));
 run("ptBatchVisualRender=()=>{};catalogApi=async path=>{assert.equal(path,'/v3/product/info/list');return {items:[]}}");
 assert.equal(await run('ptCheckBatch()'),false);
 assert.ok(env.localStorage.getItem('ptBatchImport:42'));
 env.confirm=()=>true;
 assert.equal(await run('ptCheckBatch()'),true);
 assert.equal(env.localStorage.getItem('ptBatchImport:42'),null);
 assert.throws(()=>run("ptGuardOffers('42',['ABC'])"));run("ptGuardOffers('42',['B'])");
});
test('bulk prices exclude hidden products and report missing results',async()=>{
 const {run,env,get}=fixture();
 env.confirm=()=>true;get('bulkSearch').value='label';get('bulkPrice').value='550';
 run("catalog=[{product_id:10,name:'label'},{product_id:20,name:'poster'}];bulkScope();bulkChosen.add('10');bulkChosen.add('20');bulkRender=()=>{};syncCatalogPrices=async()=>{};catalogApi=async(p,b)=>{if(b.prices){assert.equal(b.prices.length,1);assert.equal(b.prices[0].product_id,10);return {result:[{product_id:10,updated:true}]}}return {items:[]}}");
 await run('bulkChange()');await run('bulkCheck()');
 assert.match(get('bulkStatus').textContent,/0 из 1/);
 assert.ok(env.localStorage.getItem('bulkPriceChecks:42'));
});
test('backup includes settings and queues but no credentials',()=>{
 const {env,run}=fixture();
 env.localStorage.clear();
 const keys=['stickerCustomModes:v1','ptStockQueue:42','ptBatchImport:42','ptUncertain:42','ptBatchHistory:42','fbsEpsonJournal:v1:42'];
 for(const k of keys)env.localStorage.setItem(k,'[]');
 for(const k of ['ydOAuth','aiKey','ozon-api-key','epsonWorkerLocalPassword']){
  env.appSecrets.setItem(k,'demo');assert.equal(env.localStorage.getItem(k),null);assert.equal(env.sessionStorage.getItem(k),'demo');
 }
 assert.deepEqual(Object.keys(run('backupSettings()')).sort(),keys.sort());
});
test('restore pauses pending stock and batch operations',()=>{
 const {run}=fixture();
 const settings=run("prepareRestoreSettings({format:'ozon-backup',settings:{'ptBatchImport:42':JSON.stringify({task:25,complete:false}),'ptStockQueue:42':JSON.stringify([{stock:{qty:2}}])}})");
 assert.equal(JSON.parse(settings.get('ptBatchImport:42')).restoredHold,true);
 assert.equal(JSON.parse(settings.get('ptStockQueue:42'))[0].stock.initialNeeded,true);
});
test('a late restore error rolls back already committed stores',async()=>{
 const {run,env}=fixture();env.localStorage.setItem('theme','light');
 run("window.actions=[];saveLibraryState=async d=>actions.push(d.cats.join(','));backupHandle=async()=>{throw Error('write failed')}");
 await assert.rejects(run("restoreLibraryBackup({format:'ozon-backup',library:{cats:['replacement'],templates:[]},settings:{theme:'dark'}},[{commit:()=>actions.push('commit'),rollback:()=>actions.push('rollback')}],{})"),/отменены/);
 assert.equal(env.localStorage.getItem('theme'),'light');
 assert.deepEqual([...env.actions],['commit','replacement','','rollback']);
});
test('offline manifest and HTML request identical script versions',()=>{
 for(const tag of html.matchAll(/<script src="([^"]+)"/g))assert.ok(source('sw.js').includes("'./"+tag[1]+"'"));
});
test('invalid JSON never reaches the AI provider',async()=>{
 const {handler}=require('../yandex-function/index.js');
 const response=await handler({headers:{origin:'https://grz48.github.io','x-ai-key':'Bearer demo'},httpMethod:'POST',body:'{'});
 assert.equal(response.statusCode,400);
});

function folder(){
 const files=new Map();
 return {files,getDirectoryHandle:async function(){return this},getFileHandle:async (name,options)=>{
  if(!files.has(name)&&!options?.create)throw Object.assign(Error(name),{name:'NotFoundError'});
  return {getFile:async()=>files.get(name),createWritable:async()=>({
   write:async bytes=>files.set(name,new File([bytes],name,{lastModified:123})),close:async()=>{}
  })};
 }};
}
test('lossless folder restore for an outstanding PNG and the matching Epson JPEG',async()=>{
 const {env,run,o,print}=queued();const j=await print(),root=folder(),settings=run('backupSettings()');
 o.useSheetStore();
 const partyKey=JSON.stringify(['epson-pending-party','42']);
 const png=new Blob(['png content'],{type:'image/png'});
 o.sheets.set(partyKey,{id:'batch',active:true,job:{id:5},items:[{}],orderLines:o.currentLines('42'),
  rows:[{id:1,layoutId:0,article:'ABC'},{id:2,layoutId:0,article:'ABC'}],layoutVersion:1,layouts:[png]});
 const jobs=await env.fbsBackupWork(root,settings);
 assert.equal(root.files.size,2);
 o.sheets.clear();
 const staged=await env.fbsStageWork(root,JSON.parse(JSON.stringify(jobs.work)),settings);
 assert.equal(o.sheets.size,0);await staged.commit();
 const party=await o.epsonPartyRead('42');
 assert.equal(party.rows[0].blob,party.rows[1].blob);
 assert.equal(await party.rows[0].blob.text(),'png content');
 assert.equal(await o.sheets.get(JSON.stringify(['epson-history','42',j.id])).blob.text(),'test');
 await staged.rollback();assert.equal(o.sheets.size,0);
 const key=[...root.files.keys()][0];root.files.set(key,new Blob(['changed']));
 await assert.rejects(env.fbsStageWork(root,jobs.work,settings));assert.equal(o.sheets.size,0);
});
test('moving an archive requires every previous original and reuses the old folder',async()=>{
 const {env,o}=queued();const first=folder(),second=folder();
 const key=JSON.stringify(['42','ABC']),blob=new Blob(['v2'],{type:'image/png'}),old=new Blob(['v1'],{type:'image/png'});
 const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
 const meta={key,article:'ABC',category:'labels',filename:'a.png',client:'42',sha256:hash('v2'),previousOriginals:[{size:2,mime:'image/png',sha256:hash('v1')}]};
 const archiveKey=JSON.stringify(['original-history','42','ABC',hash('v1')]);
 const snap={meta:[meta],blobs:new Map([[key,blob],[archiveKey,old]])};o.replaceSource(snap);
 const entries=await env.fbsBackupExport(first);
 assert.equal(first.files.size,2);snap.blobs.delete(archiveKey);
 await assert.rejects(env.fbsBackupExport(second),/предыдущей версии/);
 await env.fbsBackupExport(second,undefined,()=>{},false,first);
 assert.equal(second.files.size,2);
 const current=entries[0].file,file=second.files.get(current);
 let reads=0;const slice=file.slice.bind(file);file.slice=(...a)=>{reads++;return slice(...a)};
 await env.fbsBackupExport(second,entries,()=>{},true);assert.equal(reads,0);
 await env.fbsBackupExport(second,entries);assert.ok(reads>0);
});
test('template refresh keeps local drafts and completed image uploads',()=>{
 const {run}=fixture();
 run("data.productTemplates=[{id:'m',client:'42',name:'Name'}];ptBatchDrafts=[{templateId:'m'}];ybPlan={client:'42',rows:ptBatchDrafts};ptBatchList()");
 assert.equal(run("ybPlan.rows===ptBatchDrafts&&ptBatchDrafts.length"),1);
});
test('category rename updates product templates, slides, print and warehouse rules',async()=>{
 const {env,run}=queued();
 env.fbsCategoryChange=async()=>async()=>{};env.fbsCategoryRefresh=async()=>{};
 env.localStorage.setItem('ptStockConfig:42',JSON.stringify({categories:{labels:{qty:2}}}));
 run("db={};render=()=>{};ptRender=()=>{};saveLibraryState=async()=>{};data={cats:['labels'],templates:[{cat:'labels'}],productTemplates:[{category:'labels'}]}");
 await run("changeCategory('labels','stickers')");
 assert.equal(run("data.productTemplates[0].category"),'stickers');
 assert.equal(run("data.templates[0].cat"),'stickers');
 assert.ok(JSON.parse(env.localStorage.getItem('fbsPrintRules:v1:42'))['["stickers"]']);
 assert.equal(JSON.parse(env.localStorage.getItem('ptStockConfig:42')).categories.stickers.qty,2);
});
test('insufficient estimated budget stops the next AI request',()=>{
 const {env,run}=fixture();
 for(const [k,v] of Object.entries({aiIn:1,aiOut:1,aiDay:1}))env.localStorage.setItem(k,v);
 run("aiCostRender=()=>{};aiTrack({usage:{prompt_tokens:900,completion_tokens:0}},true)");
 assert.throws(()=>run('aiCostCheck()'),/осталось/);
});

test('small-label queue renders a partial sheet as an actionable order',async()=>{
 const {env,o}=queued();
 env.localStorage.setItem('fbsPrintRules:v1:42',JSON.stringify({'["labels"]':{...profile,pack:10}}));
 const panel=o.panel();
 const flatten=n=>[n.textContent,...(n.children||[]).flatMap(flatten)].join(' ');
 assert.match(flatten(panel.body),/на последнем 2 из 8/);
 assert.match(panel.count.textContent,/2 листов/);
});
test('Yandex title conflict stays dirty until a choice is made',async()=>{
 const {env,get}=fixture();
 env.appSecrets.setItem('ydOAuth','demo');
 assert.equal(await env.conflictTest(),true);
 assert.equal(get('ydNameConflicts').children.length,1);
});
test('split job counters reflect a missing part and an ambiguous reply separately',async()=>{
 const {print,o}=queued(26);
 const part={partyId:'split',totalRows:52,rowIds:Array.from({length:50},(_,i)=>i+1)};
 const a=await print(part,50);
 o.epsonUpdate('42',a.id,{status:'accepted'});
 const counts=()=>o.epsonSheetCounts(o.currentLines('42'),o.epsonJournal('42'));
 assert.equal(counts().new,2);assert.equal(counts().accepted,50);
 await print({...part,rowIds:[51,52]},2);
 assert.equal(counts().uncertain,2);assert.equal(counts().accepted,50);assert.equal(counts().new,0);
});
test('an uncertain stock write at zero needs a manual warehouse check',async()=>{
 const {run}=fixture();
 await run("(async()=>{const row={article:'ABC',stock:{warehouse:77,qty:5,writePending:true}};let writes=0;catalogApi=async()=>writes++;ptReadWarehouseStock=async()=>({value:0,free:0});await assert.rejects(ptApplyStock({client:'42',key:'demo'},22,row,{textContent:''}),/Нет подтверждения/);assert.equal(writes,0);assert.ok(row.stock.zeroSeen)})()");
});
test('manual rename requires a usable matching product and explicit approval',()=>{
 const {env}=fixture();
 const item={article:'101',model:'Old'},phase={productId:42},state={id:42,state:'ok',usable:true};
 let prompts=0;env.confirm=()=>{prompts++;return false};
 const review=(s=state,name='New',manual=true)=>env.ptReviewModel(item,phase,s,name,manual);
 review(state,'New',false);review({...state,id:43});review({...state,state:'pending'});review(state,' ');
 assert.equal(prompts,0);review();assert.equal(prompts,1);assert.equal(item.model,'Old');
 env.confirm=()=>true;review();assert.equal(item.model,'New');assert.equal(item.originalModel,'Old');
});
