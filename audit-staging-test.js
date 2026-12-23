/* Тестовая загрузка результатов аудита Ozon: только чтение, без записи в базу и печати. */
(function(root){
'use strict';
function inspect(d,catalog){
 if(!d||d.schema!=='ozon-audit-staging-v6'||d.do_not_import_into_live_program_without_adapter!==true||!Array.isArray(d.products)||d.products.length<1||d.products.length>10000)throw Error('Нужен безопасный JSON аудита v6');
 if(!Array.isArray(d.blocked_operations)||!d.blocked_operations.includes('assign_original'))throw Error('Нет обязательных блокировок операций');
 const current=new Map((catalog||[]).map(x=>[String(x.offer_id),String(x.product_id)])),seen=new Set(),sizes=new Map(),errors=[];let matched=0,unmatched=0,deferred=0,photoConflicts=0;
 for(const p of d.products){
  if(!p||typeof p.offer_id!=='string'||!p.offer_id||typeof p.product_id!=='string'||!p.product_id)throw Error('Нет артикула или Product ID');
  if(seen.has(p.offer_id))throw Error('Повтор артикула: '+p.offer_id);seen.add(p.offer_id);
  if(p.apply_automatically!==false||p.local_original_verified!==false)throw Error('Запрещённое разрешение на автопечать: '+p.offer_id);
  if(!p.proposed_print||typeof p.proposed_print!=='object')throw Error('Нет предлагаемых параметров: '+p.offer_id);
  const a=p.proposed_print,group=String(a.size_group||a.size||'не указан');sizes.set(group,(sizes.get(group)||0)+1);
  if(p.excluded_from_current_review){deferred++;if(p.excluded_from_current_import!==true)throw Error('Отложенный товар не исключён из импорта: '+p.offer_id)}
  if(current.has(p.offer_id)){if(current.get(p.offer_id)===p.product_id)matched++;else errors.push({offer_id:p.offer_id,kind:'PRODUCT_ID_MISMATCH'})}else unmatched++;
  const s=group.replace(/,/g,'.').replace(/\s/g,'');
  if(!p.excluded_from_current_review&&s==='10×7'&&a.pack_quantity!==16)errors.push({offer_id:p.offer_id,kind:'RULE_10x7_MISMATCH'});
  if(!p.excluded_from_current_review&&s==='9×6.5'&&a.pack_quantity!==18)errors.push({offer_id:p.offer_id,kind:'RULE_9x6_5_MISMATCH'});
  const photo=p.photo_evidence?.pack_quantity;
  if(!p.excluded_from_current_review&&Number.isInteger(photo)&&photo!==a.pack_quantity){photoConflicts++;errors.push({offer_id:p.offer_id,kind:'PHOTO_QUANTITY_DISAGREES',photo,proposed:a.pack_quantity})}
 }
 if(d.summary?.unique_products!==seen.size||d.summary?.products_ready_for_autoprint!==0)throw Error('Контрольные числа не совпадают');
 return {format:'ozon-audit-comparison-test-v1',products:seen.size,deferred,matched,unmatched,photoConflicts,sizes:[...sizes],errors,read_only:true,created_at:new Date().toISOString()};
}
function download(v){
 const b=new Blob([JSON.stringify(v,null,2)],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download='ozon-audit-comparison-test.json';document.body.appendChild(a);try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(u),20000)}
}
function mount(parent,getSnapshot){
 const intro=document.createElement('p');intro.textContent='Только сравнение JSON с текущим каталогом. Оригиналы, Ozon, настройки и печать не меняются.';parent.appendChild(intro);
 const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.style='width:100%;margin:8px 0';parent.appendChild(input);
 const msg=document.createElement('p');msg.setAttribute('role','status');msg.style='white-space:pre-wrap;overflow-wrap:anywhere';msg.textContent='Сначала выполните «Проверить каталог», потом выберите итоговый JSON v6.';parent.appendChild(msg);
 const b=document.createElement('button');b.type='button';b.textContent='Скачать протокол сравнения';b.hidden=true;parent.appendChild(b);
 let last=null;b.onclick=()=>{if(last)download(last)};
 input.onchange=async()=>{
  last=null;b.hidden=true;const f=input.files?.[0];if(!f)return;
  try{
   const snapshot=getSnapshot();if(!snapshot?.ready)throw Error('Каталог ещё не загружен или операция выполняется');
   if(f.size>10*1024*1024||!f.size)throw Error('JSON должен быть непустым и меньше 10 МБ');
   msg.textContent='Проверяем...';
   const data=JSON.parse(await f.text()),result=inspect(data,snapshot.products);
   const now=getSnapshot();if(!now?.ready||now.client!==snapshot.client)throw Error('Магазин изменился во время проверки');
   last=result;b.hidden=false;
   msg.textContent='Товаров: '+result.products+'; отложено: '+result.deferred+'.\nСовпали артикулы и Product ID: '+result.matched+'. Нет в текущем каталоге: '+result.unmatched+'.\nКонфликт фото/комплектация: '+result.photoConflicts+'.\nРазмеры: '+result.sizes.map(([k,n])=>k+' — '+n).join('; ')+'.\nОшибок проверки: '+result.errors.length+'.\nНичего не сохранено и не напечатано.';
  }catch(e){msg.textContent='Ошибка тестовой проверки: '+String(e.message||e)}
 };
}
root.OzonAuditStagingTest={inspect,mount};
})(window);