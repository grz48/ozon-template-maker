/* Тестовая загрузка результатов аудита Ozon: только чтение, без записи в базу и печати. */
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
  if(typeof f.name!=='string'||!f.name||f.name.length>255||/[\/\\]/.test(f.name)||!/\.(jpe?g|png|webp)$/i.test(f.name)||!Number.isSafeInteger(f.size)||f.size<=0||f.size>100*1024*1024||typeof f.sha256!=='string'||!/^[a-f0-9]{64}$/i.test(f.sha256))reasons.push('Нет корректного имени, размера или SHA-256 исходника');
  entries.push({offer_id:a.offer_id,product_id:a.product_id,name:typeof f.name==='string'?f.name:'',size:Number.isSafeInteger(f.size)?f.size:0,sha256:typeof f.sha256==='string'?f.sha256.toLowerCase():'',geometry:g||null,reasons,status:reasons.length?'blocked':'needs_file'});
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
function mountOriginalCheck(parent,getAudit,getSnapshot){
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
 function reset(){revision++;report=null;save.hidden=true;msg.textContent='Выберите план v7 и исходники после загрузки аудита v6.'}
 planInput.onchange=reset;originalInput.onchange=reset;
 function catalogKey(s){return JSON.stringify([s.client,s.products.map(p=>[p.offer_id,p.product_id]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))])}
 function current(a,key){const s=getSnapshot();return getAudit()===a&&s?.ready&&catalogKey(s)===key}
 check.onclick=async()=>{
  const token=++revision;report=null;save.hidden=true;check.disabled=true;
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
   msg.textContent='Совпали байты: '+counts.bytes_match+'; нет файла: '+counts.file_missing+'; SHA-256 не совпал: '+counts.hash_mismatch+'; заблокировано: '+counts.blocked+'.\n'+checked.filter(e=>e.status!=='bytes_match').map(e=>e.offer_id+': '+e.reasons.join('; ')).join('\n')+'\nНичего не сохранено и не напечатано.';save.hidden=false;
  }catch(e){if(token===revision)msg.textContent='Ошибка: '+String(e.message||e)}
  finally{check.disabled=false}
 };
 save.onclick=()=>{if(!report||!current(report.audit,report.key)){reset();msg.textContent='Каталог или аудит изменился; повторите проверку.';return}download(report.value,'ozon-original-bytes-check-v1.json')};
 return reset;
}

function mount(parent,getSnapshot){
 const intro=document.createElement('p');intro.textContent='Только сравнение JSON с текущим каталогом. Оригиналы, Ozon, настройки и печать не меняются.';parent.appendChild(intro);
 const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.style='width:100%;margin:8px 0';parent.appendChild(input);
 const msg=document.createElement('p');msg.setAttribute('role','status');msg.style='white-space:pre-wrap;overflow-wrap:anywhere';msg.textContent='Сначала выполните «Проверить каталог», потом выберите итоговый JSON v6.';parent.appendChild(msg);
 const b=document.createElement('button');b.type='button';b.textContent='Скачать протокол сравнения';b.hidden=true;parent.appendChild(b);
 const planButton=document.createElement('button');planButton.type='button';planButton.textContent='Скачать схему раскладки А4 · ТЕСТ';planButton.hidden=true;parent.appendChild(planButton);
 let last=null,lastData=null;const resetOriginalCheck=mountOriginalCheck(parent,()=>lastData,getSnapshot);b.onclick=()=>{if(last)download(last)};
 planButton.onclick=()=>{if(lastData&&last)download(makeGeometryPlan(lastData),'ozon-a4-layout-geometry-preview-v1.json')};
 input.onchange=async()=>{
  last=null;lastData=null;resetOriginalCheck();b.hidden=true;planButton.hidden=true;const f=input.files?.[0];if(!f)return;
  try{
   const snapshot=getSnapshot();if(!snapshot?.ready)throw Error('Каталог ещё не загружен или операция выполняется');
   if(f.size>10*1024*1024||!f.size)throw Error('JSON должен быть непустым и меньше 10 МБ');
   msg.textContent='Проверяем...';
   const data=JSON.parse(await f.text()),result=inspect(data,snapshot.products);
   const now=getSnapshot();if(!now?.ready||now.client!==snapshot.client)throw Error('Магазин изменился во время проверки');
   last=result;lastData=data;b.hidden=false;planButton.hidden=false;
   msg.textContent='Товаров: '+result.products+'; отложено: '+result.deferred+'.\nСовпали артикулы и Product ID: '+result.matched+'. Нет в текущем каталоге: '+result.unmatched+'.\nКонфликт фото/комплектация: '+result.photoConflicts+'.\nРазмеры: '+result.sizes.map(([k,n])=>k+' — '+n).join('; ')+'.\nОшибок проверки: '+result.errors.length+'.\nКандидатов на раскладку А4: '+result.layoutReady+'; нестандартных: '+result.unplanned+'.\nНичего не сохранено и не напечатано.';
  }catch(e){msg.textContent='Ошибка тестовой проверки: '+String(e.message||e)}
 };
}
root.OzonAuditStagingTest={inspect,makeGeometryPlan,geometryCandidate,inspectOriginalPlan,verifyOriginalFiles,mount};
})(window);