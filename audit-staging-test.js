/* Аудит Ozon и изолированное тестовое сохранение оригиналов. Без записи в рабочую базу и печати. */
(function(root){
'use strict';
function geometryCandidate(p){
 if(p.excluded_from_current_review||p.excluded_from_current_import||p.workflow_group==='deferred_multi_design_set'||p.workflow_group==='deferred_sign_sticker')return null;
 const a=p.proposed_print||{},w=Number(a.size_width_cm),h=Number(a.size_height_cm),n=a.pack_quantity;
 const near=(a,b)=>Math.abs(a-b)<0.02;
 if(near(w,6.5)&&near(h,9)&&n===18)return {sheet:'A4',width_cm:6.5,height_cm:9,columns:3,rows:3,per_sheet:9,pack_quantity:18,sheets_per_pack:2,rotation_degrees:0};
 if(near(w,7)&&near(h,10)&&n===16)return {sheet:'A4',width_cm:7,height_cm:10,columns:2,rows:4,per_sheet:8,pack_quantity:16,sheets_per_pack:2,rotation_degrees:90};
 return null;
}
function makeGeometryPlan(d){
 const candidates=[],excluded=[],needsSeparateRule=[];
 for(const p of d.products){
  if(p.excluded_from_current_review){excluded.push({offer_id:p.offer_id,product_id:p.product_id,reason:'deferred'});continue}
  const geometry=geometryCandidate(p);
  if(!geometry){needsSeparateRule.push({offer_id:p.offer_id,product_id:p.product_id,size:p.proposed_print?.size,quantity:p.proposed_print?.pack_quantity});continue}
  candidates.push({offer_id:p.offer_id,product_id:p.product_id,...geometry,preview_only:true,original_assigned:false,approved_for_print:false});
 }
 return {schema:'ozon-a4-layout-geometry-preview-v1',source:'ozon-audit-staging-v6',read_only:true,apply_automatically:false,blocked_operations:d.blocked_operations,summary:{candidates:candidates.length,excluded:excluded.length,needs_separate_rule:needsSeparateRule.length},candidates,excluded,needs_separate_rule:needsSeparateRule};
}
function inspect(d,catalog){
 if(!d||d.schema!=='ozon-audit-staging-v6'||d.do_not_import_into_live_program_without_adapter!==true||!Array.isArray(d.products)||d.products.length<1||d.products.length>10000)throw Error('Нужен безопасный JSON аудита v6');
 if(!Array.isArray(d.blocked_operations)||!d.blocked_operations.includes('assign_original'))throw Error('Нет обязательных блокировок операций');
 const current=new Map((catalog||[]).map(x=>[String(x.offer_id),String(x.product_id)])),seen=new Set(),sizes=new Map(),errors=[];let matched=0,unmatched=0,deferred=0,photoConflicts=0,layoutReady=0,unplanned=0;
 for(const p of d.products){
  if(!p||typeof p.offer_id!=='string'||!p.offer_id||typeof p.product_id!=='string'||!p.product_id)throw Error('Нет артикула или Product ID');
  if(seen.has(p.offer_id))throw Error('Повтор артикула: '+p.offer_id);seen.add(p.offer_id);
  if(p.apply_automatically!==false||p.local_original_verified!==false)throw Error('Запрещённое разрешение на автопечать: '+p.offer_id);
  if(!p.proposed_print||typeof p.proposed_print!=='object')throw Error('Нет предлагаемых параметров: '+p.offer_id);
  const a=p.proposed_print,group=String(a.size_group||a.size||'не указан');sizes.set(group,(sizes.get(group)||0)+1);
  if(p.excluded_from_current_review){deferred++;if(p.excluded_from_current_import!==true)throw Error('Отложенный товар не исключён из импорта: '+p.offer_id)}else if(geometryCandidate(p))layoutReady++;else unplanned++;
  if(current.has(p.offer_id)){if(current.get(p.offer_id)===p.product_id)matched++;else errors.push({offer_id:p.offer_id,kind:'PRODUCT_ID_MISMATCH'})}else unmatched++;
  const s=group.replace(/,/g,'.').replace(/\s/g,'');
  if(!p.excluded_from_current_review&&s==='10×7'&&a.pack_quantity!==16)errors.push({offer_id:p.offer_id,kind:'RULE_10x7_MISMATCH'});
  if(!p.excluded_from_current_review&&s==='9×6.5'&&a.pack_quantity!==18)errors.push({offer_id:p.offer_id,kind:'RULE_9x6_5_MISMATCH'});
  const photo=p.photo_evidence?.pack_quantity;
  if(!p.excluded_from_current_review&&Number.isInteger(photo)&&photo!==a.pack_quantity){photoConflicts++;errors.push({offer_id:p.offer_id,kind:'PHOTO_QUANTITY_DISAGREES',photo,proposed:a.pack_quantity})}
 }
 if(d.summary?.unique_products!==seen.size||d.summary?.products_ready_for_autoprint!==0)throw Error('Контрольные числа не совпадают');
 return {format:'ozon-audit-comparison-test-v1',products:seen.size,deferred,matched,unmatched,photoConflicts,layoutReady,unplanned,sizes:[...sizes],errors,read_only:true,created_at:new Date().toISOString()};
}
function download(v,filename){
 const b=new Blob([JSON.stringify(v,null,2)],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=filename||'ozon-audit-comparison-test.json';document.body.appendChild(a);try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(u),20000)}
}

/* FBS 92: проверка плана v7 и повторно выбранных байтов. Никакой записи. */
function inspectOriginalPlan(plan,audit,catalog){
 inspect(audit,catalog);
 if(!plan||plan.schema!=='ozon-original-assignment-preview-v7'||plan.read_only!==true||plan.preview_only!==true||plan.auto_apply!==false||plan.source_unique_products!==audit.products.length||!Array.isArray(plan.assignments)||!plan.assignments.length||plan.assignments.length>audit.products.length||plan.checked_originals!==plan.assignments.length)throw Error('Неверный тестовый план оригиналов v7');
 if(!Array.isArray(plan.blocked_operations)||!['assign_original','change_print_rule','send_to_printer','automatic_print','update_ozon'].every(x=>plan.blocked_operations.includes(x)))throw Error('Нет обязательных блокировок плана');
 const products=new Map(audit.products.map(p=>[p.offer_id,p])),live=new Map(),seen=new Set(),entries=[];
 for(const p of catalog||[]){const key=String(p.offer_id);if(!live.has(key))live.set(key,[]);live.get(key).push(String(p.product_id))}
 const normal=s=>String(s??'').replace(/\s/g,'').replace(/,/g,'.').replace(/[xх]/gi,'×');
 for(const a of plan.assignments){
  if(!a||typeof a.offer_id!=='string'||!a.offer_id||typeof a.product_id!=='string'||!a.product_id||seen.has(a.offer_id))throw Error('Некорректный или повторный артикул плана');
  seen.add(a.offer_id);
  const p=products.get(a.offer_id),f=a.original_file||{},reasons=[],g=p&&geometryCandidate(p);
  if(!p||p.product_id!==a.product_id)reasons.push('Артикул / Product ID не совпадает с аудитом');
  const ids=live.get(a.offer_id)||[];
  if(ids.length!==1||ids[0]!==a.product_id)reasons.push('Нет однозначного совпадения с текущим каталогом');
  if(!g)reasons.push('Товар отложен или нет стандартной раскладки');
  if(p&&(normal(a.proposed_size)!==normal(p.proposed_print.size)||a.proposed_pack_quantity!==p.proposed_print.pack_quantity))reasons.push('Размер или комплект не совпадает с аудитом');
  if(p&&Number.isInteger(p.photo_evidence?.pack_quantity)&&p.photo_evidence.pack_quantity!==p.proposed_print.pack_quantity)reasons.push('Конфликт количества на фото');
  if(a.confirmed_by_user!==true||a.ready_for_autoprint!==false||a.source_content_preserved!==true)reasons.push('Нет безопасного ручного подтверждения');
  if(typeof f.name!=='string'||!f.name||f.name.length>255||/[\/\\]/.test(f.name)||!/\.(jpe?g|png|webp)$/i.test(f.name)||!Number.isSafeInteger(f.size)||f.size<=0||f.size>=35*1024*1024||typeof f.sha256!=='string'||!/^[a-f0-9]{64}$/i.test(f.sha256))reasons.push('Нет корректного имени, размера или SHA-256 исходника');
  entries.push({offer_id:a.offer_id,product_id:a.product_id,proposed_size:p?.proposed_print?.size||null,name:typeof f.name==='string'?f.name:'',size:Number.isSafeInteger(f.size)?f.size:0,sha256:typeof f.sha256==='string'?f.sha256.toLowerCase():'',geometry:g||null,reasons,status:reasons.length?'blocked':'needs_file'});
 }
 return entries;
}
async function verifyOriginalFiles(entries,files,hashFile){
 const result=[],cache=new Map(),index=new Map();
 for(const f of files){const key=JSON.stringify([f.name,f.size]);if(!index.has(key))index.set(key,[]);index.get(key).push(f)}
 for(const e of entries){
  if(e.status==='blocked'){result.push(e);continue}
  const candidates=index.get(JSON.stringify([e.name,e.size]))||[];
  let matched=false,failed=false;
  for(const f of candidates){
   try{if(!cache.has(f))cache.set(f,await hashFile(f));if(cache.get(f)===e.sha256){matched=true;break}}catch{failed=true}
  }
  result.push({...e,status:matched?'bytes_match':candidates.length?'hash_mismatch':'file_missing',reasons:matched?[]:[failed?'Не удалось вычислить SHA-256; выберите файл повторно':candidates.length?'Контрольная сумма не совпадает':'Файл с нужным именем и размером не выбран']});
 }
 return result;
}

/* Isolated staging registry, never used by live FBS or Epson. */
let stageDb;
function openStage(){
 if(!stageDb)stageDb=new Promise((ok,no)=>{
  const r=indexedDB.open('OzonAuditOriginalStaging',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('originals',{keyPath:'key'}).createIndex('client','client');
  r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();stageDb=null};ok(r.result)};
  r.onerror=()=>{stageDb=null;no(r.error)};r.onblocked=()=>{stageDb=null;no(Error('Тестовая база занята другой вкладкой'))};
 });return stageDb;
}
const stagedKey=(client,article)=>JSON.stringify([client,article]);
async function stageHash(blob){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')}
function stageDecision(old,next){
 if(!old)return 'new';
 return old.key===next.key&&old.product_id===next.product_id&&old.sha256===next.sha256&&old.size===next.size&&JSON.stringify(old.geometry)===JSON.stringify(next.geometry)?'already_saved':'existing_conflict';
}
async function stageRead(client,key){
 const db=await openStage();return new Promise((ok,no)=>{
  const tx=db.transaction('originals'),s=tx.objectStore('originals'),r=key?s.get(key):s.index('client').getAll(client);
  r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);tx.onabort=()=>no(tx.error||Error('Чтение прервано'));
 });
}
async function stageWrite(client,e,file,guard){
 guard();
 if(e.status!=='bytes_match'||!e.geometry||file.name!==e.name||file.size!==e.size||await stageHash(file)!==e.sha256)throw Error('Исходник не подтверждён');
 guard();const head=new Uint8Array(await file.slice(0,12).arrayBuffer()),ext=file.name.split('.').pop().toLowerCase();let mime='';
 if(head[0]===255&&head[1]===216&&head[2]===255&&['jpg','jpeg'].includes(ext))mime='image/jpeg';
 if([137,80,78,71,13,10,26,10].every((v,i)=>head[i]===v)&&ext==='png')mime='image/png';
 if(String.fromCharCode(...head.slice(0,4))==='RIFF'&&String.fromCharCode(...head.slice(8,12))==='WEBP'&&ext==='webp')mime='image/webp';
 if(!mime||/[\/\\\x00-\x1f\x7f]/.test(file.name))throw Error('Неверный формат или имя исходника');
 const blob=file.slice(0,file.size,mime),im=await createImageBitmap(blob);try{if(!im.width||!im.height)throw Error('Изображение не читается')}finally{im.close()}
 guard();const next={key:stagedKey(client,e.offer_id),client,offer_id:e.offer_id,product_id:e.product_id,name:file.name,size:blob.size,mime,sha256:e.sha256,geometry:e.geometry,proposed_size:e.proposed_size,created_at:new Date().toISOString(),blob,ready_for_autoprint:false};
 const db=await openStage();guard();
 const state=await new Promise((ok,no)=>{
  const tx=db.transaction('originals','readwrite'),s=tx.objectStore('originals'),r=s.get(next.key);let reason,state;
  r.onsuccess=()=>{try{guard();state=stageDecision(r.result,next);if(state==='new')s.add(next)}catch(e){reason=e;tx.abort()}};
  tx.oncomplete=()=>ok(state);tx.onabort=tx.onerror=()=>no(reason||tx.error||Error('Ошибка записи. Проверьте свободную память'));
 });
 if(state==='existing_conflict')return state;
 const saved=await stageRead(client,next.key);
 if(stageDecision(saved,next)!=='already_saved'||!(saved.blob instanceof Blob)||saved.blob.size!==next.size||await stageHash(saved.blob)!==next.sha256)throw Error('Запись не прошла повторную проверку');
 return state;
}
function stageGroups(records,limit=40*1024*1024){
 const groups=[];let g=[],size=0;
 for(const r of records){if(!Number.isSafeInteger(r.size)||r.size<1||r.size>limit)throw Error('Некорректный размер '+r.offer_id);
  if(g.length&&(size+r.size>limit||g.length>=100)){groups.push(g);g=[];size=0}g.push(r);size+=r.size;
 }if(g.length)groups.push(g);return groups;
}
async function stageArchive(group,client,zip,guard,hash=stageHash){
 const entries=[],assignments=[];
 for(let i=0;i<group.length;i++){
  const r=group[i];guard();
  if(r.client!==client||r.ready_for_autoprint!==false||!(r.blob instanceof Blob)||r.blob.size!==r.size||await hash(r.blob)!==r.sha256||!r.geometry||!r.proposed_size||typeof r.name!=='string'||/[\/\\\x00-\x1f\x7f]/.test(r.name))throw Error('Повреждён исходник '+r.offer_id);
  const filename='originals/'+String(i+1).padStart(3,'0')+'/'+r.name;
  entries.push({name:filename,data:new Uint8Array(await r.blob.arrayBuffer())});
  assignments.push({offer_id:r.offer_id,product_id:r.product_id,original_file:{name:r.name,relative_path:filename,size:r.size,type:r.mime,sha256:r.sha256},proposed_size:r.proposed_size,proposed_pack_quantity:r.geometry.pack_quantity,confirmed_by_user:true,ready_for_autoprint:false,source_content_preserved:true});
 }
 guard();const plan={schema:'ozon-original-assignment-preview-v7',created_at:new Date().toISOString(),read_only:true,preview_only:true,auto_apply:false,source_unique_products:379,checked_originals:assignments.length,blocked_operations:['assign_original','change_print_rule','send_to_printer','automatic_print','update_ozon'],assignments};
 entries.push({name:'ozon-original-assignment-preview-v7.json',data:new TextEncoder().encode(JSON.stringify(plan,null,2))});return zip(entries);
}
function mountStage(add,getSnapshot,getReport,current,getFiles,zip){
 add('p','Массовое сохранение · ТЕСТ. Проверенные файлы записываются с артикулами в отдельную базу браузера. Рабочая база, категории, остатки и Epson не меняются.');
 const bind=add('button','Сохранить проверенные исходники в тестовую базу');bind.type='button';bind.hidden=true;
 const status=add('p','');status.setAttribute('role','status');status.style='white-space:pre-wrap;overflow-wrap:anywhere';
 const refresh=add('button','Показать сохранённые исходники и партии копии');refresh.type='button';
 const select=add('select','');select.hidden=true;select.style='width:100%';
 const backup=add('button','Скачать выбранную резервную ZIP-копию');backup.type='button';backup.hidden=true;
 let working=false,rev=0,groups=[],groupClient='',groupKey='';
 const lock=on=>{working=on;bind.disabled=refresh.disabled=select.disabled=backup.disabled=on};
 function invalidate(){rev++;bind.hidden=true;groups=[];groupClient='';groupKey='';select.hidden=backup.hidden=true;status.textContent=''}
 function showReport(){bind.hidden=!getReport()?.value.entries.some(e=>e.status==='bytes_match')}
 const snapshotKey=s=>JSON.stringify([s.client,s.products.map(p=>[p.offer_id,p.product_id]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))]);
 async function loadGroups(client,key,guard){
  const list=await stageRead(client);guard();
  groups=stageGroups(list.sort((a,b)=>a.offer_id.localeCompare(b.offer_id,'ru')));groupClient=client;groupKey=key;select.replaceChildren();
  groups.forEach((g,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent='Партия '+(i+1)+' · '+g.length+' исходников · '+(g.reduce((n,r)=>n+r.size,0)/1048576).toFixed(1)+' МБ';select.appendChild(o)});
  select.hidden=backup.hidden=!groups.length;status.textContent+=(status.textContent?'\n':'')+'В тестовой базе: '+list.length+' · ZIP-партий: '+groups.length+'. Скачайте каждую партию и проверьте папку загрузок.';
 }
 bind.onclick=async()=>{
  if(working)return;const report=getReport(),s=getSnapshot();if(!report||!s?.ready||!current(report.audit,report.key)){invalidate();status.textContent='Повторите проверку плана и исходников.';return}
  const entries=report.value.entries.filter(e=>e.status==='bytes_match');if(!entries.length)return;
  if(!root.confirm('Сохранить до '+entries.length+' проверенных исходников в отдельную тестовую базу? Другие оригиналы не заменяются. Печать не запускается.'))return;
  const token=++rev,client=s.client,key=snapshotKey(s),files=Array.from(getFiles());
  const guard=()=>{if(token!==rev||getReport()!==report||!current(report.audit,report.key))throw Error('Магазин, план или исходники изменились. Операция остановлена')};
  lock(true);select.hidden=backup.hidden=true;groups=[];let added=0,already=0,conflict=0,failed=0,done=0,errors=[];
  try{
   for(const e of entries){guard();
    try{let match=null;for(const f of files){if(f.name===e.name&&f.size===e.size&&await stageHash(f)===e.sha256){match=f;break}}
     guard();if(!match)throw Error('Исходник не найден повторно');
     const state=await stageWrite(client,e,match,guard);
     if(state==='new')added++;else if(state==='already_saved')already++;else{conflict++;errors.push(e.offer_id+': уже привязан другой исходник / размер')}
    }catch(err){guard();failed++;errors.push(e.offer_id+': '+String(err.message||err))}
    done++;status.textContent='Обработано '+done+' / '+entries.length+' · новых '+added+' · уже сохранено '+already+' · конфликтов '+conflict+' · ошибок '+failed;
   }
   guard();try{await navigator.storage?.persist?.()}catch{}guard();
   status.textContent='Готово: новых '+added+'; повторно проверено '+already+'; конфликтов '+conflict+'; ошибок '+failed+'.'+(errors.length?'\n'+errors.join('\n'):'');
   await loadGroups(client,key,guard);
  }catch(e){status.textContent='Остановлено: '+done+' / '+entries.length+'; новых '+added+'; уже сохранено '+already+'; конфликтов '+conflict+'; ошибок '+failed+'. '+String(e.message||e)+'. Уже записанные позиции остаются в тестовой базе; повтор безопасен.'}
  finally{lock(false);showReport()}
 };
 refresh.onclick=async()=>{
  if(working)return;const s=getSnapshot();if(!s?.ready){status.textContent='Сначала обновите каталог магазина.';return}
  const token=++rev,key=snapshotKey(s),guard=()=>{const now=getSnapshot();if(token!==rev||!now?.ready||snapshotKey(now)!==key)throw Error('Каталог изменился')};
  lock(true);status.textContent='';select.hidden=backup.hidden=true;
  try{await loadGroups(s.client,key,guard)}catch(e){status.textContent=String(e.message||e)}finally{lock(false)}
 };
 backup.onclick=async()=>{
  if(working)return;const s=getSnapshot(),group=groups[Number(select.value)];if(!s?.ready||!group||s.client!==groupClient||snapshotKey(s)!==groupKey){status.textContent='Обновите список резервных партий.';return}
  const token=++rev,key=groupKey,guard=()=>{const now=getSnapshot();if(token!==rev||!now?.ready||snapshotKey(now)!==key)throw Error('Каталог изменился')};
  const part=Number(select.value)+1,total=groups.length;lock(true);
  try{
   status.textContent='Проверяем и собираем ZIP '+part+' / '+total+'…';const blob=await stageArchive(group,s.client,zip,guard);guard();
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ozon-staged-originals-'+String(part).padStart(2,'0')+'-of-'+String(total).padStart(2,'0')+'.zip';document.body.appendChild(a);try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
   status.textContent='Партия '+part+' / '+total+' передана браузеру на скачивание. Проверьте наличие ZIP. Сохранение на диск браузер не подтверждает.';
   if(part<total)select.value=String(part);
  }catch(e){status.textContent='Ошибка копии: '+String(e.message||e)}finally{lock(false)}
 };
 return {invalidate,showReport};
}

function mountOriginalCheck(parent,getAudit,getSnapshot,zip){
 const panel=document.createElement('details');parent.appendChild(panel);
 const heading=document.createElement('summary');heading.textContent='Проверить план оригиналов v7 · без записи';panel.appendChild(heading);
 const add=(tag,t)=>{const el=document.createElement(tag);el.textContent=t;panel.appendChild(el);return el};
 add('p','После сравнения аудита v6 загрузите план v7, затем повторно выберите исходные JPG/PNG/WebP. Проверяются точные артикулы, размеры, количество и SHA-256. Никаких записей, печати или изменения остатков.');
 const planInput=add('input','');planInput.type='file';planInput.accept='.json,application/json';planInput.style='width:100%';
 const originalInput=add('input','');originalInput.type='file';originalInput.multiple=true;originalInput.accept='.jpg,.jpeg,.png,.webp';originalInput.style='width:100%';
 const check=add('button','Проверить исходники');check.type='button';
 const msg=add('p','Сначала загрузите аудит v6, затем план v7.');msg.setAttribute('role','status');msg.style='white-space:pre-wrap;overflow-wrap:anywhere';
 const save=add('button','Скачать протокол исходников · ТЕСТ');save.type='button';save.hidden=true;
 let revision=0,report=null;
 const storage=mountStage(add,getSnapshot,()=>report,current,()=>originalInput.files||[],zip);
 function reset(){revision++;report=null;save.hidden=true;storage.invalidate();msg.textContent='Выберите план v7 и исходники после загрузки аудита v6.'}
 planInput.onchange=reset;originalInput.onchange=reset;
 function catalogKey(s){return JSON.stringify([s.client,s.products.map(p=>[p.offer_id,p.product_id]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))])}
 function current(a,key){const s=getSnapshot();return getAudit()===a&&s?.ready&&catalogKey(s)===key}
 check.onclick=async()=>{
  const token=++revision;report=null;save.hidden=true;storage.invalidate();check.disabled=true;
  try{
   const audit=getAudit(),snapshot=getSnapshot(),f=planInput.files?.[0];
   if(!audit||!snapshot?.ready)throw Error('Сначала сравните аудит v6 с каталогом');
   if(!f||!f.size||f.size>5*1024*1024)throw Error('Выберите непустой план v7 до 5 МБ');
   if(!globalThis.crypto?.subtle)throw Error('SHA-256 недоступен. Откройте тест на HTTPS в современном браузере');
   const key=catalogKey(snapshot),plan=JSON.parse(await f.text()),entries=inspectOriginalPlan(plan,audit,snapshot.products);
   const originals=Array.from(originalInput.files||[]);
   msg.textContent='Проверяем контрольные суммы…';
   const checked=await verifyOriginalFiles(entries,originals,async file=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join(''));
   if(token!==revision)return;
   if(!current(audit,key))throw Error('Каталог или аудит изменился; повторите проверку');
   const counts={bytes_match:0,blocked:0,file_missing:0,hash_mismatch:0};
   for(const e of checked)counts[e.status]++;
   report={audit,key,value:{schema:'ozon-original-bytes-check-v1',read_only:true,preview_only:true,auto_apply:false,ready_for_autoprint:false,source:'ozon-original-assignment-preview-v7',summary:counts,entries:checked}};
   msg.textContent='Совпали байты: '+counts.bytes_match+'; нет файла: '+counts.file_missing+'; SHA-256 не совпал: '+counts.hash_mismatch+'; заблокировано: '+counts.blocked+'.\n'+checked.filter(e=>e.status!=='bytes_match').map(e=>e.offer_id+': '+e.reasons.join('; ')).join('\n')+'\nНичего не сохранено и не напечатано.';save.hidden=false;storage.showReport();
  }catch(e){if(token===revision)msg.textContent='Ошибка: '+String(e.message||e)}
  finally{check.disabled=false}
 };
 save.onclick=()=>{if(!report||!current(report.audit,report.key)){reset();msg.textContent='Каталог или аудит изменился; повторите проверку.';return}download(report.value,'ozon-original-bytes-check-v1.json')};
 return reset;
}


/* Bulk category bridge: only exact, already configured local print profiles. */
const geometryKey=g=>g?JSON.stringify([g.width_cm,g.height_cm,g.pack_quantity,g.per_sheet,g.columns,g.rows,g.rotation_degrees]):'';
function matchingProfiles(g,profiles){
 if(!g)return [];
 return profiles.filter(p=>{
  const r=p.rule||{},z=p.grid||{};
  return p.valid===true&&typeof p.category==='string'&&!!p.category&&r.sheet==='A4'&&r.orientation==='portrait'&&r.width===g.width_cm&&r.height===g.height_cm&&r.pack===g.pack_quantity&&r.perSheet===g.per_sheet&&z.cols===g.columns&&z.rows===g.rows&&Number(z.rotate||0)===g.rotation_degrees&&Math.abs(z.w-(g.rotation_degrees?g.height_cm:g.width_cm)*10)<.01&&Math.abs(z.h-(g.rotation_degrees?g.width_cm:g.height_cm)*10)<.01;
 });
}
function categoryPlan(audit,snapshot,stored,profiles,choices={}){
 inspect(audit,snapshot.products);
 const ids=new Map(),records=new Map(),duplicates=new Set();
 for(const x of snapshot.products){const k=String(x.offer_id);if(!ids.has(k))ids.set(k,[]);ids.get(k).push(String(x.product_id))}
 for(const x of stored){if(records.has(x.offer_id))duplicates.add(x.offer_id);records.set(x.offer_id,x)}
 const entries=[];
 for(const p of audit.products){
  const g=geometryCandidate(p),s=records.get(p.offer_id),live=ids.get(p.offer_id)||[],reason=[];
  let status='candidate',category='',signature='';
  if(!g){status='excluded';reason.push('Отложенный / нестандартный товар')}
  else if(live.length!==1||live[0]!==p.product_id){status='blocked';reason.push('Нет точного совпадения с каталогом')}
  else if(Number.isInteger(p.photo_evidence?.pack_quantity)&&p.photo_evidence.pack_quantity!==p.proposed_print.pack_quantity){status='blocked';reason.push('Конфликт количества на фото')}
  else if(!s){status='missing_original';reason.push('Нет сохранённого проверенного оригинала')}
  else if(duplicates.has(p.offer_id)||s.client!==snapshot.client||s.key!==stagedKey(snapshot.client,p.offer_id)||s.product_id!==p.product_id||s.ready_for_autoprint!==false||geometryKey(s.geometry)!==geometryKey(g)||!Number.isSafeInteger(s.size)||s.size<1||!/^[a-f0-9]{64}$/.test(s.sha256)){status='blocked';reason.push('Несовпадение данных тестового оригинала')}
  else{
   const candidates=matchingProfiles(g,profiles),choice=choices[geometryKey(g)],selected=choice?candidates.find(x=>x.category===choice):candidates.length===1?candidates[0]:null;
   if(!selected){status=candidates.length?'choose_category':'missing_profile';reason.push(candidates.length?'Выберите категорию':'Нет существующего подходящего правила печати')}
   else{category=selected.category;signature=selected.signature}
  }
  entries.push({offer_id:p.offer_id,product_id:p.product_id,name:String(p.title||''),geometry:g,status,category,signature,sha256:s?.sha256||null,reasons:reason});
 }
 const summary={};for(const e of entries)summary[e.status]=(summary[e.status]||0)+1;
 return {schema:'ozon-category-plan-v1',preview_only:true,auto_apply:false,ready_for_autoprint:false,summary,entries};
}
function mountCategoryBridge(parent,getAudit,getSnapshot,adapter){
 if(!adapter)return ()=>{};
 const panel=document.createElement('details');parent.appendChild(panel);
 const add=(tag,t)=>{const e=document.createElement(tag);e.textContent=t;panel.appendChild(e);return e};
 add('summary','Массовое назначение категорий · тестовая ветка');
 add('p','Только существующие локальные категории с точным правилом печати. Для записи в рабочую базу требуется отдельное подтверждение. Правила печати и карточки Ozon не изменяются; Epson не запускается.');
 const prepare=add('button','Проверить категории и оригиналы');prepare.type='button';
 const selectors=add('div',''),msg=add('p','');msg.setAttribute('role','status');msg.style='white-space:pre-wrap;overflow-wrap:anywhere';
 const save=add('button','Скачать план категорий');save.type='button';save.hidden=true;
 const apply=add('button','Добавить проверенные оригиналы в рабочую базу');apply.type='button';apply.hidden=true;
 let rev=0,context=null,result=null,working=false;
 const key=s=>JSON.stringify([s.client,s.generation,s.products.map(p=>[p.offer_id,p.product_id]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))]);
 const profileKey=p=>JSON.stringify(p.map(x=>[x.category,x.signature]).sort((a,b)=>a[0].localeCompare(b[0])));
 function reset(){rev++;context=null;result=null;selectors.replaceChildren();save.hidden=apply.hidden=true;msg.textContent=''}
 function lock(on){working=on;prepare.disabled=save.disabled=apply.disabled=on;for(const e of selectors.querySelectorAll('select'))e.disabled=on}
 function guard(ctx,token){
  const s=getSnapshot();if(rev!==token||getAudit()!==ctx.audit||!s?.ready||key(s)!==ctx.key||profileKey(adapter.profiles(s.client))!==ctx.profileKey)throw Error('Каталог, аудит или категории изменились; повторите проверку');
 }
 function render(){
  const c=context;if(!c)return;
  result=categoryPlan(c.audit,c.snapshot,c.records,c.profiles,c.choices);
  const a=result.summary;
  msg.textContent='Кандидатов на добавление: '+(a.candidate||0)+' · нет оригинала: '+(a.missing_original||0)+' · нет правила: '+(a.missing_profile||0)+' · выбрать категорию: '+(a.choose_category||0)+' · заблокировано: '+(a.blocked||0)+' · отложено/нестандартно: '+(a.excluded||0)+'.\nСначала скачайте резервные ZIP-копии оригиналов. Существующие рабочие записи не заменяются.';
  save.hidden=false;apply.hidden=!(a.candidate>0);
 }
 prepare.onclick=async()=>{
  if(working)return;reset();const token=rev, s=getSnapshot(),audit=getAudit();
  if(!s?.ready||!audit){msg.textContent='Сначала сравните аудит v6 с каталогом';return}
  lock(true);
  try{
   const profiles=adapter.profiles(s.client),ctx={audit,snapshot:s,key:key(s),profiles,profileKey:profileKey(profiles),records:[],choices:{}};
   ctx.records=await stageRead(s.client);guard(ctx,token);context=ctx;
   const geometries=new Map();for(const p of audit.products){const g=geometryCandidate(p);if(g)geometries.set(geometryKey(g),g)}
   for(const [k,g] of geometries){
    const label=document.createElement('label');label.style='display:block;margin:8px 0';label.textContent=g.width_cm+' × '+g.height_cm+' см · '+g.pack_quantity+' шт. · '+g.per_sheet+' на листе';selectors.appendChild(label);
    const sel=document.createElement('select');sel.style='width:100%';label.appendChild(sel);
    const candidates=matchingProfiles(g,profiles);
    const option=(v,t)=>{const o=document.createElement('option');o.value=v;o.textContent=t;sel.appendChild(o)};
    option('',candidates.length?'Выберите категорию':'Нет подходящего правила');
    for(const p of candidates)option(p.category,p.category);
    if(candidates.length===1){sel.value=candidates[0].category;ctx.choices[k]=sel.value}
    sel.onchange=()=>{ctx.choices[k]=sel.value;render()};
   }
   render();
  }catch(e){if(token===rev)msg.textContent=String(e.message||e)}finally{lock(false)}
 };
 save.onclick=()=>{try{if(!context||!result)return;guard(context,rev);download(result,'ozon-category-plan-v1.json')}catch(e){msg.textContent=e.message;apply.hidden=true}};
 apply.onclick=async()=>{
  if(working||!context||!result)return;const ctx=context,token=rev,rows=result.entries.filter(e=>e.status==='candidate');
  if(!rows.length)return;
  try{guard(ctx,token)}catch(e){msg.textContent=e.message;apply.hidden=true;return}
  if(!root.confirm('Добавить до '+rows.length+' оригиналов в рабочую базу с выбранными локальными категориями? Проверьте резервные ZIP. Существующие оригиналы и правила не заменяются. После добавления обычная очередь FBS может автоматически подготовить листы, но не отправляет их на Epson.'))return;
  lock(true);apply.hidden=true;
  try{
   const records=new Map(ctx.records.map(r=>[r.offer_id,r]));
   const out=await adapter.apply(ctx.snapshot.client,rows,async e=>{
    guard(ctx,token);const r=records.get(e.offer_id);
    if(!r||!(r.blob instanceof Blob)||r.blob.size!==r.size||r.sha256!==e.sha256||await stageHash(r.blob)!==e.sha256)throw Error('Тестовый исходник повреждён');
    guard(ctx,token);return r;
   },()=>guard(ctx,token),s=>{msg.textContent=s});
   msg.textContent=out;context=null;result=null;save.hidden=true;
  }catch(e){msg.textContent='Операция остановлена: '+String(e.message||e)+'. Проверьте рабочую базу перед повтором.';context=null;result=null;save.hidden=true}
  finally{lock(false)}
 };
 return reset;
}

function mount(parent,getSnapshot,zip,adapter){
 const intro=document.createElement('p');intro.textContent='Сравнение JSON и отдельная тестовая база. Перенос в рабочую базу только отдельной кнопкой с подтверждением. Ozon, правила и Epson не меняются.';parent.appendChild(intro);
 const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.style='width:100%;margin:8px 0';parent.appendChild(input);
 const msg=document.createElement('p');msg.setAttribute('role','status');msg.style='white-space:pre-wrap;overflow-wrap:anywhere';msg.textContent='Сначала выполните «Проверить каталог», потом выберите итоговый JSON v6.';parent.appendChild(msg);
 const b=document.createElement('button');b.type='button';b.textContent='Скачать протокол сравнения';b.hidden=true;parent.appendChild(b);
 const planButton=document.createElement('button');planButton.type='button';planButton.textContent='Скачать схему раскладки А4 · ТЕСТ';planButton.hidden=true;parent.appendChild(planButton);
 let last=null,lastData=null;const resetOriginalCheck=mountOriginalCheck(parent,()=>lastData,getSnapshot,zip);const resetCategoryBridge=mountCategoryBridge(parent,()=>lastData,getSnapshot,adapter);b.onclick=()=>{if(last)download(last)};
 planButton.onclick=()=>{if(lastData&&last)download(makeGeometryPlan(lastData),'ozon-a4-layout-geometry-preview-v1.json')};
 let auditRevision=0;
 input.onchange=async()=>{
  const rev=++auditRevision;last=null;lastData=null;resetOriginalCheck();resetCategoryBridge();b.hidden=true;planButton.hidden=true;const f=input.files?.[0];if(!f)return;
  try{
   const snapshot=getSnapshot();if(!snapshot?.ready)throw Error('Каталог ещё не загружен или операция выполняется');
   if(f.size>10*1024*1024||!f.size)throw Error('JSON должен быть непустым и меньше 10 МБ');
   msg.textContent='Проверяем...';
   const data=JSON.parse(await f.text()),result=inspect(data,snapshot.products);
   if(rev!==auditRevision)return;const now=getSnapshot();if(!now?.ready||now.client!==snapshot.client)throw Error('Магазин изменился во время проверки');
   last=result;lastData=data;b.hidden=false;planButton.hidden=false;
   msg.textContent='Товаров: '+result.products+'; отложено: '+result.deferred+'.\nСовпали артикулы и Product ID: '+result.matched+'. Нет в текущем каталоге: '+result.unmatched+'.\nКонфликт фото/комплектация: '+result.photoConflicts+'.\nРазмеры: '+result.sizes.map(([k,n])=>k+' — '+n).join('; ')+'.\nОшибок проверки: '+result.errors.length+'.\nКандидатов на раскладку А4: '+result.layoutReady+'; нестандартных: '+result.unplanned+'.\nНичего не сохранено и не напечатано.';
  }catch(e){if(rev===auditRevision)msg.textContent='Ошибка тестовой проверки: '+String(e.message||e)}
 };
}
root.OzonAuditStagingTest={inspect,makeGeometryPlan,geometryCandidate,inspectOriginalPlan,verifyOriginalFiles,stageDecision,stageGroups,stageArchive,matchingProfiles,categoryPlan,geometryKey,mount};
})(window);