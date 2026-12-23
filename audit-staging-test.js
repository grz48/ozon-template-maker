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
function mount(parent,getSnapshot){
 const intro=document.createElement('p');intro.textContent='Только сравнение JSON с текущим каталогом. Оригиналы, Ozon, настройки и печать не меняются.';parent.appendChild(intro);
 const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.style='width:100%;margin:8px 0';parent.appendChild(input);
 const msg=document.createElement('p');msg.setAttribute('role','status');msg.style='white-space:pre-wrap;overflow-wrap:anywhere';msg.textContent='Сначала выполните «Проверить каталог», потом выберите итоговый JSON v6.';parent.appendChild(msg);
 const b=document.createElement('button');b.type='button';b.textContent='Скачать протокол сравнения';b.hidden=true;parent.appendChild(b);
 const planButton=document.createElement('button');planButton.type='button';planButton.textContent='Скачать схему раскладки А4 · ТЕСТ';planButton.hidden=true;parent.appendChild(planButton);
 let last=null,lastData=null;b.onclick=()=>{if(last)download(last)};
 planButton.onclick=()=>{if(lastData&&last)download(makeGeometryPlan(lastData),'ozon-a4-layout-geometry-preview-v1.json')};
 input.onchange=async()=>{
  last=null;lastData=null;b.hidden=true;planButton.hidden=true;const f=input.files?.[0];if(!f)return;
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
root.OzonAuditStagingTest={inspect,makeGeometryPlan,geometryCandidate,mount};
})(window);