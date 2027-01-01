/* FBS orders and local print-source registry. Read-only Seller API. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const E=(tag,text,parent)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(parent)parent.append(e);return e};
const B=(p,t,f)=>{const b=E('button',t,p);b.onclick=f;return b};
let busy=false,lastRun=0,viewClient='',records=[],registry=new Map(),dbPromise,generalPrintOpening=false;
const key=(c,a)=>JSON.stringify([String(c),String(a)]);
const cacheKey=c=>'fbsOrders:v1:'+c;
const stateKey=c=>'fbsPrintState:v1:'+c;
const labels={awaiting_packaging:'Ожидает сборки',awaiting_deliver:'Ожидает отгрузки',delivering:'Доставляется',delivered:'Доставлен',cancelled:'Отменён',awaiting_registration:'Ожидает регистрации',awaiting_approve:'Ожидает подтверждения',arbitration:'Арбитраж',client_arbitration:'Арбитраж доставки',driver_pickup:'У водителя',acceptance_in_progress:'Приёмка',not_accepted:'Не принят',sent_by_seller:'Отправлен'};
function openDb(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{const r=indexedDB.open('OzonPrintSources',2);r.onupgradeneeded=()=>{const db=r.result;if(db.objectStoreNames.contains('meta'))return;const m=db.createObjectStore('meta',{keyPath:'key'});m.createIndex('client','client');db.createObjectStore('images')};r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();dbPromise=null};resolve(r.result)};r.onerror=()=>{dbPromise=null;reject(r.error)};r.onblocked=()=>{dbPromise=null;reject(Error('База печати занята другой вкладкой'))}});return dbPromise}
function sharedImageKey(hash,size,mime){return '@shared:'+hash+':'+size+':'+mime}
function imageAlias(v){return v&&typeof v.sharedImage==='string'&&v.sharedImage.startsWith('@shared:')}
function imageGet(bs,k){
 const out={result:undefined,onsuccess:null,onerror:null};
 const r=bs.get(k);r.onerror=()=>out.onerror?.(r);
 r.onsuccess=()=>{if(imageAlias(r.result)){const q=bs.get(r.result.sharedImage);q.onerror=()=>out.onerror?.(q);q.onsuccess=()=>{out.result=q.result;out.onsuccess?.()}}else{out.result=r.result;out.onsuccess?.()}};
 return out;
}
function imagePut(bs,blob,k,hash){
 if(!/^[a-f0-9]{64}$/.test(hash)||!(blob instanceof Blob)){bs.transaction.abort();return}
 const shared=sharedImageKey(hash,blob.size,blob.type);
 // All callers provide bytes whose hash was checked before the transaction.
 // Rewriting the same key is safe and also repairs a damaged shared value.
 bs.put(blob,shared);bs.put({sharedImage:shared},k);
}
async function dbRead(store,k,index=false){const db=await openDb();return new Promise((ok,no)=>{const tx=db.transaction(store),s=tx.objectStore(store),r=store==='images'?imageGet(s,k):index?s.index('client').getAll(k):s.get(k);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error||Error('Ошибка чтения оригинала'));tx.onabort=()=>no(tx.error||Error('Чтение прервано'))})}
// Original files stay on this device. File inputs do not expose absolute Android paths.
async function originalHash(blob){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')}
// Non-destructive, per-article color settings. Same pixel engine for preview and print.
const printColorFields=[['brightness','Яркость'],['contrast','Контрастность'],['saturation','Насыщенность'],['gamma','Гамма'],['temperature','Теплее / холоднее'],['red','Красный'],['green','Зелёный'],['blue','Синий'],['sharpness','Резкость']];
function normalizePrintColor(raw){
 const p={enabled:raw?.enabled===true};
 for(const [k] of printColorFields){const n=Number(raw?.[k]);p[k]=Number.isFinite(n)?Math.round(Math.max(k==='sharpness'?0:-100,Math.min(100,n))):0}
 return p;
}
function printColorSettingsKey(raw){return JSON.stringify(normalizePrintColor(raw))}
function printColorSignature(raw){const p=normalizePrintColor(raw);return p.enabled&&printColorFields.some(([k])=>p[k]!==0)?JSON.stringify(p):''}
// Crop is stored as exact source-pixel margins; original bytes are never rewritten.
function normalizePrintCrop(raw){
 if(raw==null)return null;
 const {w,h,left,top,right,bottom}=raw;
 if(![w,h,left,top,right,bottom].every(Number.isSafeInteger)||w<1||h<1||Math.min(left,top,right,bottom)<0||left+right>=w||top+bottom>=h)throw Error('Некорректные границы обрезки');
 return left||top||right||bottom?{w,h,left,top,right,bottom}:null;
}
function printCropKey(raw){return JSON.stringify(normalizePrintCrop(raw))}
function normalizeCutColor(v){return v==='white'||v==='#ffffff'?'white':v==='black'||v==='#000000'?'black':typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v.toLowerCase():''}
function articleCut(meta,override=''){return normalizeCutColor(override)||normalizeCutColor(meta?.printCut)||'white'}
function cutLabel(v){return v==='white'?'Белая':v==='black'?'Чёрная':v||'Белая (стандарт)'}

function setMemberArticle(a,id){return '@set-part:'+JSON.stringify([a,id])}
function mixedSetPlan(m,q,r){
 const v=m?.mixedSet;if(!v||v.version!==1||!Array.isArray(v.parts)||!v.parts.length||v.parts.length>50||!Number.isSafeInteger(q)||q<1||!smallLayoutRule(r))throw Error('Некорректный состав или формат набора');
 const ids=new Set();let pack=0;
 for(const p of v.parts){if(typeof p.id!=='string'||!p.id||ids.has(p.id)||!/^[a-f0-9]{64}$/.test(p.sha256)||!Number.isSafeInteger(p.qty)||p.qty<1||p.qty>10000)throw Error('Повреждён состав набора');ids.add(p.id);pack+=p.qty}
 if(pack!==r.pack||pack*q>200*r.perSheet)throw Error('Состав набора не совпадает с правилом или превышен лимит 200 листов');
 const slots=v.parts.flatMap((p,i)=>Array(p.qty*q).fill(i)),extra=(r.perSheet-slots.length%r.perSheet)%r.perSheet;
 let fill=null;if(v.fill?.mode==='same'){fill=v.parts.findIndex(p=>p.id===v.fill.id);if(fill<0)throw Error('Не выбран дополнительный дизайн')}else if(v.fill?.mode==='other'){if(!v.fill.part||typeof v.fill.part.id!=='string'||ids.has(v.fill.part.id)||!/^[a-f0-9]{64}$/.test(v.fill.part.sha256))throw Error('Некорректный дополнительный оригинал');fill=v.parts.length}else if(v.fill?.mode!=='empty')throw Error('Неизвестный режим заполнения');
 slots.push(...Array(extra).fill(fill));return {slots,pack,pieces:pack*q,extra:fill===null?0:extra,empty:fill===null?extra:0,sheets:slots.length/r.perSheet}
}
function setRule(m,r){if(!m?.mixedSet)return r;const v=m.mixedSet,base=v.rule;if(!base||!Array.isArray(v.parts))return null;const p={...base,pack:v.parts.reduce((n,x)=>n+Number(x.qty),0),mixedSet:true};try{mixedSetPlan(m,1,p);return p}catch{return null}}
async function setPartBlob(c,m,p){const a=setMemberArticle(m.article,p.id),k=key(c,a),meta=await dbRead('meta',k),source=await dbRead('images',k);if(!meta||meta.key!==k||meta.setParent!==m.article||meta.client!==c||meta.sha256!==p.sha256||!source?.size||!source.type.startsWith('image/')||source.size!==meta.size||source.type!==meta.mime||await originalHash(source)!==p.sha256)throw Error('Нет проверенного оригинала набора: '+(p.name||p.id));return source}
async function renderMixedSet(c,o,r,count,onPage,options){
 const m=o.meta,q=count/r.pack,p=mixedSetPlan(m,q,r);if(typeof window.stickerRenderMixedFbs!=='function')throw Error('Обновите модуль раскладки');
 const list=[...m.mixedSet.parts,...(m.mixedSet.fill.mode==='other'?[m.mixedSet.fill.part]:[])],sources=[];
 for(const part of list){if(c!==ptClient()||window.backupRestoring)throw Error('Магазин изменился');sources.push(await correctedPrintSource(await setPartBlob(c,m,part),part,r,options?.dpi||300))}
 await window.stickerRenderMixedFbs(sources,p.slots,r,onPage,options);
}
async function renderArticle(c,o,r,count,onPage,options){if(o.meta.mixedSet)return renderMixedSet(c,o,r,count,onPage,options);return window.stickerRenderFbs(await correctedPrintSource(o.source,o.meta,r,options?.dpi||300),r,count,onPage,options)}
async function openMixedSet(c,initial,onChange=()=>{},presetArticle=''){
 if(c!==ptClient()||c!==viewClient||libraryWriting||smallRun||libraryPrintDialog||smallTestDialog||window.backupRestoring||document.querySelector('.fbsSetEditor[open]'))return;
 const d=E('dialog','',document.body);d.className='fbsLibraryDialog fbsSetEditor';let working=false,rows=[],urls=[],old=null,filler=null;
 Object.assign(d.style,{width:'min(94vw,680px)',maxWidth:'94vw',height:'min(90dvh,850px)',maxHeight:'90dvh',boxSizing:'border-box',padding:'10px',overflow:'hidden',flexDirection:'column',gap:'8px'});
 const head=E('div','',d);head.style='display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0';E('h3','Набор наклеек',head).style='margin:0;font-size:17px';const close=B(head,'Закрыть ×',()=>{if(!working)d.close()});
 const body=E('div','',d);body.style='display:flex;flex-direction:column;gap:8px;flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain';
 const article=E('input','',body);article.placeholder='Артикул Ozon или номер отправления';article.value=initial?.article||presetArticle;article.readOnly=!!initial;
 const lookup=B(body,'Найти товар по отправлению',findArticle);lookup.hidden=!!initial;const found=E('div','',body);
 async function findArticle(){if(working||initial)return;const value=article.value.trim();found.replaceChildren();if(!value){status.textContent='Введите номер отправления';return}const matches=currentLines(c).filter(l=>String(l.post.posting_number)===value);const unique=[...new Map(matches.map(l=>[String(l.p.offer_id),l])).values()];if(!unique.length){status.textContent='Отправление не найдено среди загруженных заказов. Обновите заказы или введите артикул.';return}const choose=l=>{article.value=String(l.p.offer_id);found.replaceChildren();status.textContent='Выбран товар: '+l.p.name;const suggested=l.m?.category||categoryEvidence(c,article.value,printCategories(c));if([...cat.options].some(o=>o.value===suggested))cat.value=suggested;update()};if(unique.length===1)choose(unique[0]);else for(const l of unique)B(found,l.p.name+' · '+l.p.offer_id,()=>choose(l));}

 const cat=E('select','',body);E('option','Выберите категорию с раскладкой А4',cat).value='';for(const name of printCategories(c)){const r=readRules(c)[categoryKey(name)];if(smallLayoutRule(r))E('option',name+' · '+r.width+'×'+r.height+' см · '+r.perSheet+' на А4',cat).value=name}
 cat.value=initial?.category||'';
 for(const field of [article,cat])field.style='width:100%;min-width:0;max-width:100%;box-sizing:border-box;margin:0';
 const pick=E('input','',body);pick.type='file';pick.accept='image/*';pick.multiple=true;pick.hidden=true;pick.style.display='none';
 const add=B(body,'+ Добавить изображения',()=>pick.click());add.style='width:100%;margin:0';const added=E('small','Пока нет оригиналов',body);
 const bulk=E('div','',body);bulk.style='display:flex;align-items:center;gap:6px;flex-wrap:wrap';
 E('small','Количество каждого:',bulk);const allQty=E('input','',bulk);allQty.type='number';allQty.min='1';allQty.max='10000';allQty.value='3';allQty.style='width:68px;min-width:0;margin:0;box-sizing:border-box';
 const applyAll=B(bulk,'Ко всем',()=>{const q=Number(allQty.value);if(!Number.isSafeInteger(q)||q<1||q>10000){status.textContent='Укажите целое количество от 1 до 10000';return}for(const x of rows)x.qty=q;render()});

 const box=E('div','',body),fill=E('select','',body);for(const [v,t] of [['same','Заполнять свободные места дизайном из набора'],['other','Заполнять другим оригиналом'],['empty','Оставлять пустыми']])E('option',t,fill).value=v;
 const same=E('select','',body),external=E('input','',body);external.type='file';external.accept='image/*';external.hidden=true;external.style.display='none';const externalButton=B(body,'Выбрать дополнительный файл',()=>external.click());
 const extList=E('select','',body);E('option','Или выбрать оригинал из базы',extList).value='';
 const extStatus=E('small','',body);const fillerPosition=B(body,'Масштаб дополнительного оригинала',async()=>{if(working||!filler)return;working=true;lock();try{const {r}=draft(),v=await editPrintPosition(filler.file,filler,r,'Положение дополнительного оригинала');guard();if(v!==null)filler.printPosition=v.position}catch(e){status.textContent=e.message}finally{working=false;update()}});for(const field of [fill,same,extList])field.style='width:100%;max-width:100%;min-width:0;box-sizing:border-box;margin:0';const footer=E('div','',d);footer.style='flex-shrink:0;display:grid;gap:5px;border-top:1px solid var(--border,#485164);padding-top:8px';const summary=E('p','',footer),status=E('p','',footer);summary.style='font-size:13px;margin:0;overflow-wrap:anywhere';status.style='white-space:pre-wrap;font-size:12px;margin:0;max-height:64px;overflow:auto;overflow-wrap:anywhere';const buttons=E('div','',footer);buttons.style='display:grid;grid-template-columns:1fr 1fr;gap:6px';
 const save=B(buttons,'Сохранить',saveSet);save.className='primary';const preview=B(buttons,'Предпросмотр',async()=>{if(working)return;try{const {m,r}=draft();const q=prompt('Количество комплектов','1');if(q===null)return;const p=mixedSetPlan(m,Number(q),r);if(p.sheets>20)throw Error('Для предпросмотра максимум 20 листов');working=true;lock();const out=E('dialog','',document.body);out.className='fbsLibraryDialog';const links=[];B(out,'Закрыть',()=>out.close());out.addEventListener('close',()=>{links.forEach(u=>URL.revokeObjectURL(u));out.remove()},{once:true});E('p',p.pieces+' основных · '+p.extra+' дополнительных · '+p.sheets+' листов',out);out.showModal();const sources=[];for(const x of [...rows,...(fill.value==='other'?[filler]:[])])sources.push(await correctedPrintSource(x.file,x,r,smallDpi()));await window.stickerRenderMixedFbs(sources,p.slots,r,async(blob,i)=>{if(!out.open)throw Error('Предпросмотр закрыт');const url=URL.createObjectURL(blob);links.push(url);const im=E('img','',out);im.src=url;im.style='width:100%;max-height:420px;object-fit:contain';E('p','Лист '+i,out)},{dpi:smallDpi(),cut:articleCut(initial)});}catch(e){status.textContent=e.message}finally{working=false;lock()}});
 const guard=()=>{if(!d.open||c!==ptClient()||c!==viewClient||window.backupRestoring)throw Error('Магазин или окно изменились')};
 function lock(){for(const e of d.querySelectorAll('input,select,button'))e.disabled=working;close.disabled=working;save.disabled=preview.disabled=working||!rows.length;applyAll.disabled=working||!rows.length;fillerPosition.disabled=working||!filler;add.disabled=working||rows.length>=50;lookup.hidden=!!initial}
 function update(){const prev=same.value;same.replaceChildren();for(const x of rows)E('option',x.name,same).value=x.id;if(rows.some(x=>x.id===prev))same.value=prev;same.hidden=fill.value!=='same';externalButton.hidden=extList.hidden=extStatus.hidden=fillerPosition.hidden=fill.value!=='other';added.textContent=rows.length?'✓ Добавлено оригиналов: '+rows.length:'Пока нет оригиналов';add.textContent=rows.length?'+ Добавить ещё изображения':'+ Добавить изображения';extStatus.textContent=filler?'Дополнительный: '+filler.name:'Выберите дополнительный оригинал';try{const {m,r}=draft();const p=mixedSetPlan(m,1,r);summary.textContent=rows.length+' дизайнов · '+p.pieces+' в комплекте · '+p.sheets+' листов · '+p.extra+' дополнительных · '+p.empty+' пустых'}catch(e){summary.textContent=e.message}lock()}
 function render(){box.replaceChildren();for(const x of rows){
 const row=E('div','',box);row.style='display:grid;grid-template-columns:54px minmax(0,1fr) 64px;gap:6px;align-items:center;padding:7px 0;border-bottom:1px solid var(--border,#485164)';
 const im=E('img','',row);im.src=x.url;im.style='width:54px;height:76px;object-fit:contain';const info=E('div','',row);info.style='min-width:0';E('strong',x.name,info).style='display:block;font-size:13px;overflow-wrap:anywhere';
 const q=E('input','',row);q.type='number';q.min='1';q.max='10000';q.value=x.qty;q.setAttribute('aria-label','Количество '+x.name);q.style='width:100%;min-width:0;box-sizing:border-box;margin:0';q.oninput=()=>{x.qty=Number(q.value);update()};
 const actions=E('div','',info);actions.style='display:flex;flex-wrap:wrap;gap:4px;margin-top:4px';
 const replace=E('input','',actions);replace.type='file';replace.accept='image/*';replace.hidden=true;replace.style.display='none';
 const action=(label,title,fn)=>{const b=B(actions,label,fn);b.title=title;b.setAttribute('aria-label',title);b.style='padding:5px 7px;min-height:34px;margin:0;font-size:12px;line-height:1.2';return b};
 action('↻','Заменить '+x.name,()=>replace.click());
 replace.onchange=async()=>{if(working||!replace.files[0])return;working=true;lock();try{const n=await makePart(replace.files[0]);guard();Object.assign(x,n,{qty:x.qty})}catch(e){status.textContent=e.message}finally{working=false;render()}};
 action('✂','Обрезка '+x.name,async()=>{if(working)return;working=true;lock();try{const v=await editPrintCrop(x.file,x.printCrop,x.name);guard();if(v!==null)x.printCrop=v.crop}catch(e){status.textContent=e.message}finally{working=false;update()}});
 action('Цвет','Цветокоррекция '+x.name,async()=>{if(working)return;working=true;lock();try{const v=await editPrintColor(x.file,x.printColor,x.name,x.printCrop);guard();if(v!==null)x.printColor=v}catch(e){status.textContent=e.message}finally{working=false;update()}});
 action('Масштаб','Положение '+x.name,async()=>{if(working)return;working=true;lock();try{const {r}=draft();const v=await editPrintPosition(x.file,x,r,'Положение · '+x.name);guard();if(v!==null)x.printPosition=v.position}catch(e){status.textContent=e.message}finally{working=false;update()}});
 action('×','Удалить '+x.name,()=>{rows=rows.filter(v=>v!==x);render()});
 }update()}
 async function makePart(file,meta={}){if(!file?.size||!file.type.startsWith('image/'))throw Error('Выберите изображение');const im=await createImageBitmap(file);im.close();const url=URL.createObjectURL(file);urls.push(url);return {id:crypto.randomUUID(),name:file.name||meta.filename||'Оригинал',qty:1,file,url,sha256:await originalHash(file),printCrop:meta.printCrop||null,printColor:meta.printColor||null,printPosition:normalizePrintPosition(meta.printPosition)}}
 function part(x){return {id:x.id,name:x.name,qty:x.qty,sha256:x.sha256,printCrop:x.printCrop||null,printColor:x.printColor||null,...(x.printPosition?{printPosition:normalizePrintPosition(x.printPosition)}:{})}}
 function draft(){const base=cat.value?(cat.value===old?.category&&old?.mixedSet?old.mixedSet.rule:readRules(c)[categoryKey(cat.value)]):null;if(!smallLayoutRule(base))throw Error('Выберите категорию с корректной раскладкой А4');const rule={...base,pack:rows.reduce((n,x)=>n+x.qty,0),mixedSet:true},v={version:1,rule,parts:rows.map(part),fill:fill.value==='same'?{mode:'same',id:same.value}:fill.value==='other'?{mode:'other',part:filler?part(filler):null}:{mode:'empty'}};return {m:{mixedSet:v},r:rule}}
 pick.onchange=async()=>{if(working)return;working=true;lock();try{for(const file of pick.files){if(rows.length>=50)throw Error('Максимум 50 дизайнов');const item=await makePart(file);guard();rows.push(item)}}catch(e){status.textContent=e.message}finally{working=false;pick.value='';render()}};
 external.onchange=async()=>{if(working)return;working=true;lock();try{if(external.files[0])filler=await makePart(external.files[0]);guard()}catch(e){status.textContent=e.message}finally{working=false;update()}};
 extList.onchange=async()=>{if(working||!extList.value)return;working=true;lock();try{const m=await dbRead('meta',key(c,extList.value));if(!m||m.mixedSet||m.setParent)throw Error('Выберите одиночный оригинал');const blob=await dbRead('images',m.key);if(!blob||await originalHash(blob)!==m.sha256)throw Error('Оригинал повреждён');filler=await makePart(new File([blob],m.filename,{type:blob.type}),m);guard()}catch(e){status.textContent=e.message}finally{working=false;update()}};
 fill.onchange=same.onchange=cat.onchange=update;
 async function saveSet(){
 if(working)return;working=true;lock();let locked=false;
 try{guard();const a=article.value.trim();if(!a||a.startsWith('@set-part:'))throw Error('Укажите обычный артикул');const {m,r}=draft();mixedSetPlan(m,1,r);if(libraryWriting||bindingOriginals.size||smallRun||libraryPrintDialog||smallTestDialog)throw Error('Завершите подготовку печати');libraryWriting=true;locked=true;
 const token=$('sellerToken').value.trim(),product=await fetchCatalogOriginal(c,a,token);guard();if(!product)throw Error('Артикул не найден в Ozon');const k=key(c,a),prior=await dbRead('meta',k),priorBlob=await dbRead('images',k);if(!prior&&priorBlob)throw Error('Найдены данные без записи артикула. Сначала восстановите реестр');if(initial&&JSON.stringify(prior)!==JSON.stringify(old)||!initial&&prior)throw Error('Запись уже существует: откройте её из базы для изменения набора');
 if(originalReplacePendingSplit(a,currentLines(c),epsonJournal(c),states(c))||await epsonPartyRead(c))throw Error('Сначала завершите сохранённую партию Epson');
 const parts=[...rows,...(fill.value==='other'?[filler]:[])],prepared=[];
 for(const x of parts){const pa=setMemberArticle(a,x.id),pk=key(c,pa),prev=await dbRead('meta',pk),blob=await dbRead('images',pk);if(await originalHash(x.file)!==x.sha256||prev&&(prev.sha256!==x.sha256||prev.setParent!==a)||blob&&await originalHash(blob)!==x.sha256)throw Error('Конфликт оригинала набора');prepared.push({meta:{key:pk,client:c,article:pa,setParent:a,name:x.name,category:'',filename:x.name,created:prev?.created||Date.now(),size:x.file.size,mime:x.file.type,sha256:x.sha256,storage:'local'},blob:x.file,prior:prev,had:!!blob})}
 const first=rows[0],mainBlob=priorBlob||first.file;if(prior&&(!priorBlob||await originalHash(priorBlob)!==prior.sha256))throw Error('Существующий оригинал повреждён');const parent={...(prior||{}),key:k,client:c,article:a,name:product.name,category:cat.value,filename:prior?.filename||first.name,created:prior?.created||Date.now(),categoryChangedAt:Date.now(),size:mainBlob.size,mime:mainBlob.type,sha256:prior?.sha256||first.sha256,storage:'local',mixedSet:m.mixedSet};
 prepared.push({meta:parent,blob:mainBlob,prior,had:!!priorBlob});guard();if(!confirm('Сохранить '+a+' · '+r.pack+' наклеек в комплекте? Старые файлы сохраняются; заказы и остатки Ozon не изменяются.'))return;
 const db=await openDb();guard();await new Promise((ok,no)=>{const tx=db.transaction(['meta','images'],'readwrite'),ms=tx.objectStore('meta'),bs=tx.objectStore('images');for(const p of prepared){const req=ms.get(p.meta.key);req.onsuccess=()=>{if(JSON.stringify(req.result??null)!==JSON.stringify(p.prior??null)||c!==ptClient()){tx.abort();return}const v=imageGet(bs,p.meta.key);v.onsuccess=()=>{if(!!v.result!==p.had){tx.abort();return}ms.put(p.meta);if(!p.had)imagePut(bs,p.blob,p.meta.key,p.meta.sha256)}}}tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(tx.error||Error('Запись набора отменена'))});
 for(const p of prepared)await verifyLocalOriginal(p.meta);old=parent;initial=parent;article.readOnly=true;lookup.hidden=true;await refreshRegistry(c);show();const backed=await confirmOriginalBackup(c,prepared.map(p=>p.meta));guard();const message='Набор сохранён: '+a+' · '+r.pack+' наклеек на комплект'+(backed?' · копия подтверждена':' · только в браузере');status.textContent=message;setStatus(message);await onChange();guard();d.close();
 }catch(e){status.textContent=e.message}finally{if(locked)libraryWriting=false;working=false;lock()}
 }
 d.addEventListener('cancel',e=>{if(working)e.preventDefault()});d.addEventListener('close',()=>{urls.forEach(u=>URL.revokeObjectURL(u));d.remove()},{once:true});d.showModal();d.style.display='flex';working=true;lock();
 try{for(const m of await dbRead('meta',c,true))if(!m.setParent&&!m.mixedSet&&m.article!==initial?.article)E('option',m.name+' · '+m.article,extList).value=m.article;
 if(initial){old=await dbRead('meta',initial.key);if(!old)throw Error('Запись не найдена');if(old.mixedSet){for(const p of old.mixedSet.parts){const file=await setPartBlob(c,old,p);const x=await makePart(new File([file],p.name,{type:file.type}),p);rows.push({...x,...p})}fill.value=old.mixedSet.fill.mode;if(fill.value==='other'){const p=old.mixedSet.fill.part,blob=await setPartBlob(c,old,p);filler={...await makePart(new File([blob],p.name,{type:blob.type}),p),...p}}}else{const file=await dbRead('images',old.key);if(file)rows.push(await makePart(new File([file],old.filename,{type:file.type}),old))}}
 }catch(e){status.textContent=e.message;save.hidden=true;preview.hidden=true}finally{working=false;render();if(old?.mixedSet?.fill.mode==='same')same.value=old.mixedSet.fill.id;update()}
}


function normalizePrintPosition(v){
 if(v==null)return null;
 if(!['cover','contain','width','height'].includes(v.fit)||![0,90,180,270].includes(v.rotation)||![v.scale,v.x,v.y].every(Number.isFinite)||v.scale<.1||v.scale>5||Math.abs(v.x)>2||Math.abs(v.y)>2)throw Error('Некорректное положение изображения');
 if(v.guardMm!==undefined&&(!Number.isInteger(v.guardMm)||v.guardMm<0||v.guardMm>10))throw Error('Некорректный запас для печати без полей');
 if(v.guardProfile!==undefined&&!/^smart(?:300|360|600|720)-(?:left|right|up|down)$/.test(v.guardProfile))throw Error('Некорректный профиль Epson');
 return {fit:v.fit,scale:Math.round(v.scale*10000)/10000,x:Math.round(v.x*10000)/10000,y:Math.round(v.y*10000)/10000,rotation:v.rotation,...(v.guardMm!==undefined?{guardMm:v.guardMm}:{}),...(v.guardProfile?{guardProfile:v.guardProfile}:{})};
}
function printPositionGeometry(sw,sh,w,h,raw){
 const p=normalizePrintPosition(raw);if(!p||![sw,sh,w,h].every(n=>Number.isFinite(n)&&n>0))throw Error('Некорректные размеры позиционирования');
 const turn=p.rotation%180!==0,rw=turn?sh:sw,rh=turn?sw:sh;
 const sx=w/rw,sy=h/rh,base=p.fit==='cover'?Math.max(sx,sy):p.fit==='contain'?Math.min(sx,sy):p.fit==='width'?sx:sy;
 const scale=base*p.scale,dw=sw*scale,dh=sh*scale,cx=w*(.5+p.x),cy=h*(.5+p.y),bw=rw*scale,bh=rh*scale;
 return {cx,cy,dw,dh,rotation:p.rotation,covered:cx-bw/2<=.001&&cy-bh/2<=.001&&cx+bw/2>=w-.001&&cy+bh/2>=h-.001};
}
function paintPrintPosition(ctx,source,w,h,p){
 const g=printPositionGeometry(source.width,source.height,w,h,p);
 ctx.save();ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();ctx.translate(g.cx,g.cy);ctx.rotate(g.rotation*Math.PI/180);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(source,-g.dw/2,-g.dh/2,g.dw,g.dh);ctx.restore();return g;
}
// A3 borderless printers can enlarge the submitted sheet. Keep the composed
// picture inside an adjustable reserve and extend its edge pixels, not white borders.
function fullA3Position(r){
 return r?.sheet==='A3'&&r.perSheet===1&&Math.abs(Math.min(r.width,r.height)-29.7)<.001&&Math.abs(Math.max(r.width,r.height)-42)<.001;
}
// Experimental Smart Panel table (360 dpi), NOT a measured Epson Connect profile.
 // Assume the remote renderer uniformly covers the expanded paper and centers it.
 // Invert that transform to place the desired composition inside the visible sheet.
function smartSheetPosition(r){
 const api=window.epsonPaperRules;return !!api&&!!api.forSheet(r,360,r.width>r.height?270:0);
}
function smartA3VisibleArea(w,h,p,r){
 if(!p.guardProfile||!smartSheetPosition(r))return null;
 const m=/^smart(300|360|600|720)-(left|right|up|down)$/.exec(p.guardProfile);
 if(!m)throw Error('Некорректный профиль Epson');
 const dpi=Number(m[1]),land=r.width>r.height,turn=land?(m[2]==='right'?90:270):(m[2]==='down'?180:0);
 const api=window.epsonPaperRules,q=api.forSheet(r,dpi,turn);
 if(!q)throw Error('Размер в таблице Epson не соответствует листу. Выберите другую сетку.');
 return {...api.inverse(w,h,r.width*10,r.height*10,q),profile:p.guardProfile};
}
function printPositionGuardLabel(p,r){
 if(smartSheetPosition(r)&&p.guardProfile)return r.sheet+' · Smart Panel '+p.guardProfile.match(/\d+/)[0]+' dpi · '+(r.width>r.height?(p.guardProfile.endsWith('right')?'лист вправо':'лист влево'):(p.guardProfile.endsWith('down')?'лист 180°':'лист 0°'))+' (экспериментальный; Epson Connect не проверен)';
 const mm=fullA3Position(r)?(p.guardMm??5):0;return mm?'А3 · компенсация без полей '+mm+' мм по короткой стороне':r.sheet+' · компенсация без полей отключена';
}
function printPositionReserve(w,h,p,r){
 const smart=smartA3VisibleArea(w,h,p,r);if(smart)return smart;
 const mm=fullA3Position(r)?(p.guardMm??5):0;
 const scale=1-2*mm/297;
 const iw=Math.max(1,Math.round(w*scale)),ih=Math.max(1,Math.round(h*scale));
 const x=Math.floor((w-iw)/2),y=Math.floor((h-ih)/2);
 return {mm,x,y,iw,ih,right:w-x-iw,bottom:h-y-ih};
}
function paintProtectedPrintPosition(ctx,source,w,h,raw,r){
 const p=normalizePrintPosition(raw),b=printPositionReserve(w,h,p,r);
 if(!b.mm)return {...paintPrintPosition(ctx,source,w,h,p),reserve:b};
 const {x,y,iw,ih,right,bottom}=b;
 ctx.save();ctx.translate(x,y);
 const g=paintPrintPosition(ctx,source,iw,ih,p);
 ctx.restore();
 // Self-copy uses a snapshot of the canvas. First extend top/bottom, then
 // extend the sides over the whole height (including the four corners).
 ctx.save();ctx.imageSmoothingEnabled=false;
 const c=ctx.canvas;
 if(y)ctx.drawImage(c,x,y,iw,1,x,0,iw,y);
 if(bottom)ctx.drawImage(c,x,y+ih-1,iw,1,x,y+ih,iw,bottom);
 if(x)ctx.drawImage(c,x,0,1,h,0,0,x,h);
 if(right)ctx.drawImage(c,x+iw-1,0,1,h,x+iw,0,right,h);
 ctx.restore();
 return {...g,reserve:b};
}
function printPositionSize(r,dpi){
 if(!r||![r.width,r.height].every(n=>Number.isFinite(n)&&n>0)||![300,360,400,600].includes(dpi))throw Error('Сначала настройте физический размер печати');
 const w=Math.trunc(r.width*10*dpi/25.4),h=Math.trunc(r.height*10*dpi/25.4);if(w<1||h<1||w*h>75000000)throw Error('Слишком большой растр позиционирования');return {w,h};
}
async function editPrintPosition(file,meta,r,title='Положение и масштаб'){
 const target=printPositionSize(r,300),source=await correctedPrintSource(file,{...meta,printPosition:null}),bitmap=await createImageBitmap(source);
 let dlg;
 try{return await new Promise(resolve=>{
  const opened=normalizePrintPosition(meta.printPosition),a3=fullA3Position(r),smart=smartSheetPosition(r),defaults={fit:'cover',scale:1,x:0,y:0,rotation:0,...(a3?{guardMm:5}:{})};let p={...defaults,...opened},legacy=!opened,answer=null;
  dlg=E('dialog','',document.body);dlg.className='fbsLibraryDialog';dlg.style='width:min(94vw,680px);max-height:92dvh;overflow:auto;box-sizing:border-box;padding:10px';
  const head=E('div','',dlg);head.className='fbsBulkHead';E('h3',title,head);B(head,'Отмена ×',()=>dlg.close());
  E('small','Двигайте одним пальцем, масштабируйте двумя. Рамка соответствует размеру изделия '+r.width+' × '+r.height+' см. Белые участки внутри рамки попадут в печать.',dlg);
  const canvas=E('canvas','',dlg),f=720/Math.max(target.w,target.h);canvas.width=Math.max(1,Math.round(target.w*f));canvas.height=Math.max(1,Math.round(target.h*f));canvas.style='display:block;width:auto;height:auto;max-width:100%;max-height:42dvh;touch-action:none;cursor:grab;margin:6px auto;outline:1px solid #9a8cff;background:white';
  const ctx=canvas.getContext('2d');const info=E('p','',dlg);info.style='font-size:12px;margin:6px 0';
  const fit=E('select','',dlg);fit.style='width:100%;margin:0';for(const [v,t] of [['legacy','Стандартная раскладка (как раньше)'],['cover','Заполнить без полей'],['contain','Уместить целиком'],['width','По ширине'],['height','По высоте']])E('option',t,fit).value=v;
  let reserveSelect=null;
  if(a3||smart){E('small','Защита от увеличения Epson при печати без полей. Края расширяются цветом изображения; пунктир — граница сохранённой композиции, не линия печати. Точный запас зависит от принтера.',dlg);reserveSelect=E('select','',dlg);reserveSelect.style='width:100%';for(const mm of (a3?[0,1,2,3,4,5,6,7,8,9,10]:[0]))E('option',mm?'Запас по короткой стороне: '+mm+' мм':'Без компенсации',reserveSelect).value=String(mm);
   if(smart)for(const dpi of [360,300,600,720])for(const [dir,turn,label] of (r.width>r.height?[['left',270,'влево'],['right',90,'вправо']]:[['up',0,'0°'],['down',180,'180°']]))if(window.epsonPaperRules.forSheet(r,dpi,turn))E('option','Smart Panel '+dpi+' · лист '+label+' (тест)',reserveSelect).value='smart'+dpi+'-'+dir;
   reserveSelect.onchange=()=>change(()=>{const v=reserveSelect.value;if(v.startsWith('smart'))p.guardProfile=v;else{delete p.guardProfile;p.guardMm=Number(v)}})}
  const slider=E('input','',dlg);slider.type='range';slider.min='10';slider.max='500';slider.step='1';slider.style='width:100%;margin:5px 0';slider.setAttribute('aria-label','Масштаб в процентах');
  const controls=E('div','',dlg);controls.style='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px';
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  function change(fn){legacy=false;fn();p.scale=clamp(p.scale,.1,5);p.x=clamp(p.x,-2,2);p.y=clamp(p.y,-2,2);draw()}
  function draw(){
   let covered=true;
   if(legacy){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)}
   else {const g=paintProtectedPrintPosition(ctx,bitmap,canvas.width,canvas.height,p,r);covered=g.covered;const b=g.reserve;if(b.mm){ctx.save();ctx.strokeStyle='#ffb000';ctx.lineWidth=1;ctx.setLineDash([5,4]);ctx.strokeRect(b.x+.5,b.y+.5,b.iw-1,b.ih-1);ctx.restore()}}
   if(reserveSelect){const profile=p.guardProfile?.replace(/-(left|right|up|down)$/,(_,d)=>'-'+(r.width>r.height?(d==='right'?'right':'left'):(d==='down'?'down':'up')));reserveSelect.value=profile||String(a3?(p.guardMm??5):0);reserveSelect.disabled=legacy;}
   info.textContent=legacy?'Стандартная раскладка (как раньше)':Math.round(p.scale*100)+'% · X '+(p.x*100).toFixed(1)+'% · Y '+(p.y*100).toFixed(1)+'% · '+p.rotation+'°'+(covered?' · без полей':' · есть белые поля')+(smart&&p.guardProfile?' · профиль Smart Panel: пробная печать обязательна':'');
   slider.value=String(Math.round(p.scale*100));fit.value=legacy?'legacy':p.fit;
  }
  fit.onchange=()=>{if(fit.value==='legacy'){p={...defaults};legacy=true;draw()}else change(()=>{p={...defaults,fit:fit.value,rotation:p.rotation,...((a3||smart)?{guardMm:p.guardMm??(a3?5:0),...(p.guardProfile?{guardProfile:p.guardProfile}:{})}:{})}})};
  slider.oninput=()=>change(()=>{p.scale=Number(slider.value)/100});
  B(controls,'−',()=>change(()=>{p.scale/=1.1}));B(controls,'По центру',()=>change(()=>{p.x=p.y=0}));B(controls,'+',()=>change(()=>{p.scale*=1.1}));
  B(controls,'←',()=>change(()=>{p.x-=.02}));B(controls,'↑',()=>change(()=>{p.y-=.02}));B(controls,'→',()=>change(()=>{p.x+=.02}));
  B(controls,'↶ 90°',()=>change(()=>{p.rotation=(p.rotation+270)%360}));B(controls,'↓',()=>change(()=>{p.y+=.02}));B(controls,'90° ↷',()=>change(()=>{p.rotation=(p.rotation+90)%360}));
  const points=new Map();let start=null;
  const point=e=>{const b=canvas.getBoundingClientRect(),q=printPositionReserve(canvas.width,canvas.height,p,r);return {x:((e.clientX-b.left)/b.width*canvas.width-q.x)/q.iw,y:((e.clientY-b.top)/b.height*canvas.height-q.y)/q.ih,px:e.clientX,py:e.clientY}};
  const measure=()=>{const a=[...points.values()],u=a[0],v=a[1];return v?{x:(u.x+v.x)/2,y:(u.y+v.y)/2,d:Math.hypot(u.px-v.px,u.py-v.py)}:u?{x:u.x,y:u.y,d:0}:null};
  function begin(){const q=measure();start=q?{...q,p:{...p}}:null}
  canvas.onpointerdown=e=>{if(e.button!==0||points.size>=2)return;e.preventDefault();points.set(e.pointerId,point(e));canvas.setPointerCapture?.(e.pointerId);begin()};
  canvas.onpointermove=e=>{if(!points.has(e.pointerId)||!start)return;points.set(e.pointerId,point(e));const q=measure(),g=start;change(()=>{const z=g.d>0&&q.d>0?clamp(g.p.scale*q.d/g.d,.1,5):g.p.scale,ratio=z/g.p.scale;p.scale=z;p.x=q.x-.5-(g.x-.5-g.p.x)*ratio;p.y=q.y-.5-(g.y-.5-g.p.y)*ratio})};
  const end=e=>{points.delete(e.pointerId);begin()};canvas.onpointerup=end;canvas.onpointercancel=end;canvas.onlostpointercapture=end;
  canvas.addEventListener('wheel',e=>{e.preventDefault();const q=point(e);change(()=>{const z=clamp(p.scale*Math.exp(-e.deltaY*.002),.1,5),ratio=z/p.scale;p.x=q.x-.5-(q.x-.5-p.x)*ratio;p.y=q.y-.5-(q.y-.5-p.y)*ratio;p.scale=z})},{passive:false});
  const footer=E('div','',dlg);footer.style='display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:8px';
  B(footer,'↺ Как было',()=>{p={...defaults,...opened};legacy=!opened;draw()});B(footer,'Стандарт',()=>{p={...defaults};legacy=true;draw()});
  const save=B(footer,'Сохранить положение',()=>{answer={position:legacy?null:normalizePrintPosition(p)};dlg.close()});save.className='primary';save.style='grid-column:1/-1';
  dlg.addEventListener('close',()=>{canvas.width=canvas.height=1;dlg.remove();resolve(answer)},{once:true});dlg.showModal();draw();
 })}finally{bitmap.close();if(dlg?.isConnected)dlg.remove()}
}

function printSettingsKey(meta){return JSON.stringify([normalizePrintColor(meta?.printColor),normalizePrintCrop(meta?.printCrop),meta?.category||'',Number(meta?.categoryChangedAt)||0,normalizeCutColor(meta?.printCut),meta?.mixedSet||null,normalizePrintPosition(meta?.printPosition)])}
function printTransformSignature(meta){
 if(meta?.mixedSet)return JSON.stringify(['mixed-set-v1',meta.mixedSet,normalizeCutColor(meta.printCut)||'white']);
 const color=printColorSignature(meta?.printColor),crop=normalizePrintCrop(meta?.printCrop);
 // Preserve existing cache and party signatures for all articles without a crop.
 const base=crop?JSON.stringify(['crop-v1',crop,color]):color,cut=normalizeCutColor(meta?.printCut),pos=normalizePrintPosition(meta?.printPosition),sig=cut&&cut!=='white'?JSON.stringify(['cut-v1',base,cut]):base;return pos?JSON.stringify(['position-v1',sig,pos]):sig;
}
function cropRect(w,h,raw){
 const crop=normalizePrintCrop(raw);
 if(!crop)return {x:0,y:0,w,h};
 if(crop.w!==w||crop.h!==h)throw Error('Размер оригинала изменился. Настройте обрезку заново.');
 return {x:crop.left,y:crop.top,w:w-crop.left-crop.right,h:h-crop.top-crop.bottom};
}
async function printSourceHash(meta,rawHash=meta.sha256){
 const crop=normalizePrintCrop(meta.printCrop),sig=printTransformSignature(meta);
 return sig&&rawHash?originalHash(new Blob([crop?'print-crop-v1:':'print-color-v1:',rawHash,':',sig])):rawHash;
}
async function editPrintCrop(blob,initial,title='Обрезка оригинала',adding=false){
 const bitmap=await createImageBitmap(blob);let dlg;
 try{
  const w=bitmap.width,h=bitmap.height;cropRect(w,h,initial);
  const opened=normalizePrintCrop(initial)||{w,h,left:0,top:0,right:0,bottom:0},p={...opened};
  const scale=Math.min(1,900/Math.max(w,h)),cw=Math.max(1,Math.round(w*scale)),ch=Math.max(1,Math.round(h*scale));
  return await new Promise(resolve=>{
   dlg=E('dialog','',document.body);dlg.className='fbsLibraryDialog';dlg.style='width:min(94vw,720px);max-height:92dvh;overflow:auto;padding:10px;box-sizing:border-box';
   const header=E('div','',dlg);header.className='fbsBulkHead';E('h3',title,header);B(header,'Отмена ×',()=>dlg.close());
   E('small','Перетаскивайте стороны рамки или задайте точные отступы в пикселях. Затемнённые края не попадут в печать.',dlg);
   const canvas=E('canvas','',dlg);canvas.width=cw;canvas.height=ch;canvas.style='display:block;width:auto;height:auto;max-width:100%;max-height:38dvh;margin:6px auto;touch-action:none;background:#777;cursor:crosshair';
   const ctx=canvas.getContext('2d');if(!ctx)throw Error('Предпросмотр недоступен');
   const fields=[],names=[['left','Слева','right',w],['right','Справа','left',w],['top','Сверху','bottom',h],['bottom','Снизу','top',h]];
   let answer=null,after=false,gesture=null;
   const size=E('p','',dlg);size.style='margin:5px 0;font-size:12px;text-align:center';size.setAttribute('role','status');
   const compare=B(dlg,'Показать результат',()=>{after=!after;draw()});compare.style='width:100%;min-height:36px;margin:3px 0;padding:5px';
   const controls=E('div','',dlg);controls.style='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 8px';
   for(const [k,label,opp,dim] of names){
    const wrap=E('label','',controls);wrap.style='padding:0;margin:0;font-size:12px';E('span',label+' · px',wrap);
    const input=E('input','',wrap);input.type='number';input.inputMode='numeric';input.min='0';input.step='1';input.setAttribute('aria-label',label+' пикселей');input.style='display:block;width:100%;min-width:0;min-height:36px;margin:2px 0;padding:5px';
    const set=()=>{if(input.value==='')return;const n=Number(input.value);if(!Number.isFinite(n))return;p[k]=Math.max(0,Math.min(dim-p[opp]-1,Math.round(n)));after=false;draw()};
    input.oninput=set;input.onchange=()=>{set();draw()};fields.push({k,opp,dim,input});
   }
   function draw(){
    const rect=cropRect(w,h,p);ctx.clearRect(0,0,cw,ch);
    if(after){const f=Math.min(cw/rect.w,ch/rect.h),dw=rect.w*f,dh=rect.h*f;ctx.drawImage(bitmap,rect.x,rect.y,rect.w,rect.h,(cw-dw)/2,(ch-dh)/2,dw,dh)}
    else{
     ctx.drawImage(bitmap,0,0,cw,ch);
     const x=rect.x*cw/w,y=rect.y*ch/h,r=(rect.x+rect.w)*cw/w,b=(rect.y+rect.h)*ch/h;
     ctx.fillStyle='rgba(0,0,0,.58)';ctx.fillRect(0,0,cw,y);ctx.fillRect(0,b,cw,ch-b);ctx.fillRect(0,y,x,b-y);ctx.fillRect(r,y,cw-r,b-y);
     ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.strokeRect(x+0.5,y+0.5,Math.max(0,r-x-1),Math.max(0,b-y-1));ctx.strokeStyle='#8e79ff';ctx.lineWidth=1.5;ctx.strokeRect(x+0.5,y+0.5,Math.max(0,r-x-1),Math.max(0,b-y-1));
     ctx.fillStyle='#fff';for(const [a,c] of [[x,(y+b)/2],[r,(y+b)/2],[(x+r)/2,y],[(x+r)/2,b]]){ctx.beginPath();ctx.arc(Math.min(cw-5,Math.max(5,a)),Math.min(ch-5,Math.max(5,c)),5,0,Math.PI*2);ctx.fill()}
    }
    size.textContent='Оригинал: '+w+' × '+h+' px · После: '+rect.w+' × '+rect.h+' px';
    compare.textContent=after?'Показать рамку обрезки':'Показать результат';
    for(const {k,opp,dim,input} of fields){input.max=String(dim-p[opp]-1);if(input!==document.activeElement||input.value!==''&&Number(input.value)!==p[k])input.value=String(p[k])}
   }
   const point=e=>{const b=canvas.getBoundingClientRect();return {x:(e.clientX-b.left)/b.width*w,y:(e.clientY-b.top)/b.height*h,b}};
   canvas.onpointerdown=e=>{
    if(after||gesture||e.button!==0)return;
    const q=point(e),rect=cropRect(w,h,p);
    const dist=[['left',Math.abs(q.x-rect.x)*q.b.width/w],['right',Math.abs(q.x-rect.x-rect.w)*q.b.width/w],['top',Math.abs(q.y-rect.y)*q.b.height/h],['bottom',Math.abs(q.y-rect.y-rect.h)*q.b.height/h]].sort((a,b)=>a[1]-b[1]);
    if(dist[0][1]>32)return;
    gesture={id:e.pointerId,k:dist[0][0],x:q.x,y:q.y,before:p[dist[0][0]]};canvas.setPointerCapture?.(e.pointerId);
   };
   canvas.onpointermove=e=>{
    if(!gesture||gesture.id!==e.pointerId)return;
    const q=point(e),g=gesture,[, ,opp,dim]=names.find(f=>f[0]===g.k);
    const d=g.k==='left'?q.x-g.x:g.k==='right'?g.x-q.x:g.k==='top'?q.y-g.y:g.y-q.y;
    p[g.k]=Math.max(0,Math.min(dim-p[opp]-1,Math.round(g.before+d)));draw();
   };
   canvas.onpointerup=e=>{if(gesture?.id===e.pointerId){canvas.onpointermove(e);gesture=null}};
   const cancel=e=>{if(gesture?.id===e.pointerId){p[gesture.k]=gesture.before;gesture=null;draw()}};
   canvas.onpointercancel=cancel;canvas.onlostpointercapture=cancel;
   const footer=E('div','',dlg);footer.style='display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:6px';
   B(footer,'↺ Как было',()=>{Object.assign(p,opened);after=false;draw()});
   B(footer,'Без обрезки',()=>{Object.assign(p,{left:0,top:0,right:0,bottom:0});after=false;draw()});
   const save=B(footer,adding?'Далее к цветокоррекции':'Сохранить обрезку',()=>{answer={crop:normalizePrintCrop(p)};dlg.close()});save.className='primary';save.style='grid-column:1/-1;margin:0';
   dlg.addEventListener('close',()=>{canvas.width=canvas.height=1;dlg.remove();resolve(answer)},{once:true});
   draw();dlg.showModal();
  });
 }finally{bitmap.close();if(dlg?.isConnected)dlg.remove()}
}
function colorPixelEngine(raw){
 const p=normalizePrintColor(raw),active=!!printColorSignature(p);
 const contrast=Math.pow(2,p.contrast/100),sat=1+p.saturation/100,gamma=Math.pow(2,p.gamma/100);
 const offset=p.brightness*.85,temperature=p.temperature*.55;
 const lut=Array.from({length:256},(_,i)=>255*Math.pow(Math.max(0,Math.min(255,(i-127.5)*contrast+127.5+offset))/255,1/gamma));
 const clamp=x=>Math.max(0,Math.min(255,x)),tone=x=>lut[Math.round(clamp(x))];
 return {active,sharp:p.sharpness/100*.65,pixel(r,g,b){
  if(!active)return [r,g,b];
  r=tone(r);g=tone(g);b=tone(b);
  const y=.2126*r+.7152*g+.0722*b;
  return [clamp(y+(r-y)*sat+p.red*.65+temperature),clamp(y+(g-y)*sat+p.green*.65),clamp(y+(b-y)*sat+p.blue*.65-temperature)];
 }};
}
// Both preview and print read immutable input pixels. Only one complete preview is painted.
function colorTransformBlock(d,o,w,h,top,y,n,engine){
 if(!engine.active){o.set(d.subarray((y-top)*w*4,(y-top+n)*w*4));return}
 for(let j=0;j<n;j++)for(let x=0;x<w;x++){
  const yy=y+j,at=((yy-top)*w+x)*4,to=(j*w+x)*4;
  let r=d[at],g=d[at+1],b=d[at+2];
  if(engine.sharp&&x>0&&x<w-1&&yy>0&&yy<h-1&&d[at+3]===255&&d[at-1]===255&&d[at+7]===255&&d[at-w*4+3]===255&&d[at+w*4+3]===255){
   const k=engine.sharp,blur=i=>(d[i-4]+d[i+4]+d[i-w*4]+d[i+w*4])/4;
   r+=k*(r-blur(at));g+=k*(g-blur(at+1));b+=k*(b-blur(at+2));
  }
  const v=engine.pixel(r,g,b);o[to]=v[0];o[to+1]=v[1];o[to+2]=v[2];o[to+3]=d[at+3];
 }
}
function colorCanvas(canvas,source,raw,rect=null){
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.clearRect(0,0,canvas.width,canvas.height);if(rect)ctx.drawImage(source,rect.x,rect.y,rect.w,rect.h,0,0,canvas.width,canvas.height);else ctx.drawImage(source,0,0,canvas.width,canvas.height);
 const engine=colorPixelEngine(raw);if(!engine.active)return;
 const w=canvas.width,h=canvas.height;
 let base=null,bctx=null;
 try{
  if(engine.sharp){base=document.createElement('canvas');base.width=w;base.height=h;bctx=base.getContext('2d',{willReadFrequently:true});bctx.drawImage(canvas,0,0)}
  const reader=bctx||ctx;
  for(let y=0;y<h;y+=64){
   const n=Math.min(64,h-y),top=engine.sharp?Math.max(0,y-1):y,bottom=engine.sharp?Math.min(h,y+n+1):y+n;
   const block=reader.getImageData(0,top,w,bottom-top),out=ctx.createImageData(w,n);
   colorTransformBlock(block.data,out.data,w,h,top,y,n,engine);
   ctx.putImageData(out,0,y);
  }
 }finally{if(base)base.width=base.height=1}
}
function colorPreviewPixels(original,out,w,h,raw){
 colorTransformBlock(original,out,w,h,0,0,h,colorPixelEngine(raw));
}
async function correctedPrintSource(source,meta,r=null,dpi=300){
 const crop=normalizePrintCrop(meta.printCrop),position=normalizePrintPosition(meta.printPosition),color=printColorSignature(meta.printColor);if(!crop&&!color&&!position)return source;
 const bitmap=await createImageBitmap(source);let canvas,out;
 try{
  let image=bitmap;
  if(crop||color){const rect=cropRect(bitmap.width,bitmap.height,crop);canvas=document.createElement('canvas');canvas.width=rect.w;canvas.height=rect.h;colorCanvas(canvas,bitmap,meta.printColor,rect);image=canvas}
  if(position){const size=printPositionSize(r,dpi);out=document.createElement('canvas');out.width=size.w;out.height=size.h;paintProtectedPrintPosition(out.getContext('2d'),image,size.w,size.h,position,r);image=out}
  const blob=await new Promise(resolve=>image.toBlob(resolve,'image/png'));if(!blob?.size)throw Error('Не удалось применить настройки печати');return blob;
 }finally{bitmap.close();if(canvas)canvas.width=canvas.height=1;if(out)out.width=out.height=1}
}
async function editPrintColor(blob,initial,title='Цветокоррекция для печати',crop=null){
 const bitmap=await createImageBitmap(blob);let dlg,base;
 try{
  const rect=cropRect(bitmap.width,bitmap.height,crop),scale=Math.min(1,480/Math.max(rect.w,rect.h));
  base=document.createElement('canvas');base.width=Math.max(1,Math.round(rect.w*scale));base.height=Math.max(1,Math.round(rect.h*scale));const baseCtx=base.getContext('2d',{willReadFrequently:true});baseCtx.drawImage(bitmap,rect.x,rect.y,rect.w,rect.h,0,0,base.width,base.height);bitmap.close();
  const originalPixels=baseCtx.getImageData(0,0,base.width,base.height);
  return await new Promise(resolve=>{
   dlg=E('dialog','',document.body);dlg.className='fbsLibraryDialog fbsColorCompact';dlg.style='width:min(94vw,720px);height:min(90dvh,820px);max-height:90dvh;overflow:hidden;box-sizing:border-box;padding:10px;flex-direction:column;gap:3px';
   const h=E('div','',dlg);h.className='fbsBulkHead';h.style='margin:0;gap:5px;flex:none';E('h3',title,h).style='margin:0;font-size:15px';B(h,'Отмена ×',()=>dlg.close());
   const opened=Object.freeze(normalizePrintColor(initial)),p={...opened};let answer=null,showBefore=false,validPreview=false,lastPreviewKey='';
   const previewBox=E('div','',dlg);previewBox.style='flex:none;background:var(--app-panel,#20232e);padding:3px 0';
   const preview=E('canvas','',previewBox);preview.width=base.width;preview.height=base.height;preview.style='display:block;width:auto;height:auto;max-width:100%;max-height:26dvh;object-fit:contain;background:transparent;margin:0 auto';
   const previewCtx=preview.getContext('2d',{willReadFrequently:true}),previewPixels=previewCtx.createImageData(base.width,base.height);
   const compare=B(previewBox,'Показать оригинал (до)',()=>{showBefore=!showBefore;compare.textContent=showBefore?'Показать результат (после)':'Показать оригинал (до)';update()});
   compare.style='display:block;margin:3px auto 0;min-height:34px;padding:5px 9px;font-size:12px';
   const controls=E('div','',dlg);controls.style='flex:1 1 0;min-height:0;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;padding:2px 2px 6px';
   const en=E('label','',controls),enabled=E('input','',en);en.style='display:flex;align-items:center;gap:6px;margin:4px 0;padding:0;font-size:13px';enabled.type='checkbox';enabled.style='margin:0;padding:0';enabled.checked=p.enabled;en.append(' Применять при печати');
   E('small','Оригинал не меняется. Цвет на бумаге может отличаться.',controls).style='display:block;font-size:11px;line-height:1.25;margin:2px 0';
   const fields=[],msg=E('p','',controls);msg.setAttribute('role','status');msg.style='font-size:12px;line-height:1.2;margin:4px 0;overflow-wrap:anywhere';
   const sliders=E('div','',controls);sliders.style='display:grid;gap:2px;margin:0;padding:0';
   const footer=E('div','',dlg);footer.style='flex:none;display:grid;grid-template-columns:1fr 1fr;gap:4px;background:var(--app-panel,#20232e);padding:5px 0 0;border-top:1px solid var(--app-border,#41475a)';
   const save=B(footer,'Сохранить настройки',()=>{if(!validPreview)return;answer=normalizePrintColor(p);dlg.close()});save.className='primary';
   const update=()=>{
    const raw=showBefore?{enabled:false}:p,key=printColorSettingsKey(raw);
    if(validPreview&&lastPreviewKey===key){msg.textContent=showBefore?'До коррекции':p.enabled?'После коррекции':'Коррекция выключена';return}
    validPreview=false;save.disabled=true;
    try{
     colorPreviewPixels(originalPixels.data,previewPixels.data,base.width,base.height,raw);
     previewCtx.putImageData(previewPixels,0,0);
     lastPreviewKey=key;validPreview=true;save.disabled=false;
     msg.textContent=showBefore?'До коррекции':p.enabled?'После коррекции':'Коррекция выключена';
    }catch(e){msg.textContent='Ошибка предпросмотра: '+e.message}
   };
   const showResult=()=>{showBefore=false;compare.textContent='Показать оригинал (до)'};
   const syncChanged=()=>{
    const changed=printColorSettingsKey(p)!==printColorSettingsKey(opened);
    restoreAll.disabled=!changed;
    reset.disabled=!printColorFields.some(([k])=>p[k]!==0);
    save.textContent=p.enabled?'Сохранить настройки':'Сохранить без коррекции';
   };
   for(const [k,label] of printColorFields){
    const wrap=E('div','',sliders);wrap.style='display:grid;grid-template-columns:minmax(0,1fr) auto 30px;align-items:center;gap:0 6px;margin:0;padding:0;line-height:1.15;font-size:13px';
    const text=E('span',label,wrap),value=E('span','',wrap);
    const undo=B(wrap,'↺',()=>{p[k]=opened[k];slider.value=String(p[k]);showResult();draw();syncChanged();update()});
    undo.title='Вернуть '+label.toLowerCase()+' к значению при открытии: '+opened[k];undo.setAttribute('aria-label',undo.title);undo.style='width:30px;height:30px;min-height:30px;margin:0;padding:0;border-radius:50%;font-size:19px;line-height:1';
    const track=E('div','',wrap);track.style='position:relative;grid-column:1 / -1;height:28px;touch-action:pan-y';const slider=E('input','',track);value.style='font-variant-numeric:tabular-nums;text-align:right';slider.type='range';slider.min=k==='sharpness'?'0':'-100';slider.max='100';slider.step='1';slider.value=String(p[k]);slider.style='display:block;width:100%;touch-action:pan-y;min-height:28px;height:28px;padding:0;margin:0;box-sizing:border-box';slider.setAttribute('aria-label',label);
    const draw=()=>{
     const changed=p[k]!==opened[k];
     value.textContent=(p[k]>0?'+':'')+p[k]+(changed?' *':'');
     value.style.color=changed?'var(--app-accent,#a69aff)':'inherit';
     value.style.fontWeight=changed?'700':'400';
     undo.disabled=!changed;undo.style.opacity=changed?'1':'.38';undo.style.color=changed?'var(--app-accent,#a69aff)':'inherit';
     slider.disabled=!p.enabled;
    };fields.push({k,slider,draw});
    const change=()=>{p[k]=Number(slider.value);showResult();draw();syncChanged();update()};slider.oninput=change;slider.onchange=change;draw();
    // On touch screens, vertical swipes and simple taps must not move a slider.
    // Keep the native range available to keyboard and assistive technology.
    if(window.matchMedia?.('(any-pointer: coarse)').matches){
     const touch=E('div','',track);touch.setAttribute('aria-hidden','true');touch.style='position:absolute;inset:0;touch-action:pan-y;cursor:ew-resize';
     let gesture=null;
     const moveTo=x=>{
      const box=track.getBoundingClientRect(),low=Number(slider.min),high=Number(slider.max);
      const width=Math.max(1,box.width-16),fraction=Math.max(0,Math.min(1,(x-box.left-8)/width));
      slider.value=String(Math.round(low+fraction*(high-low)));change();
     };
     touch.onpointerdown=e=>{
      if(!p.enabled||gesture||e.button!==0)return;
      gesture={id:e.pointerId,x:e.clientX,y:e.clientY,before:p[k],drag:false,vertical:false,mouse:e.pointerType==='mouse'};
      touch.setPointerCapture?.(e.pointerId);
      if(gesture.mouse){gesture.drag=true;moveTo(e.clientX)}
     };
     touch.onpointermove=e=>{
      if(!gesture||gesture.id!==e.pointerId||gesture.vertical)return;
      const dx=Math.abs(e.clientX-gesture.x),dy=Math.abs(e.clientY-gesture.y);
      if(!gesture.drag){
       if(dy>=7&&dy>=dx){gesture.vertical=true;return}
       if(dx<8||dx<dy*1.25)return;
       gesture.drag=true;
      }
      moveTo(e.clientX);
     };
     touch.onpointerup=e=>{if(!gesture||gesture.id!==e.pointerId)return;if(gesture.drag&&!gesture.vertical)moveTo(e.clientX);gesture=null};
     touch.onpointercancel=e=>{if(!gesture||gesture.id!==e.pointerId)return;const g=gesture;gesture=null;if(g.drag){slider.value=String(g.before);change()}};
     touch.onlostpointercapture=e=>{if(gesture?.id===e.pointerId){const g=gesture;gesture=null;if(g.drag){slider.value=String(g.before);change()}}};
    }
   }
   enabled.onchange=()=>{p.enabled=enabled.checked;showResult();fields.forEach(f=>f.draw());syncChanged();update()};
   save.textContent=p.enabled?'Сохранить настройки':'Сохранить без коррекции';
   const restoreAll=B(footer,'↺ Вернуть как было',()=>{Object.assign(p,opened);enabled.checked=p.enabled;for(const f of fields){f.slider.value=String(p[f.k]);f.draw()}showResult();syncChanged();update()});
   const reset=B(footer,'Обнулить всё',()=>{for(const f of fields){p[f.k]=0;f.slider.value='0';f.draw()}showResult();syncChanged();update()});
   footer.append(save);for(const btn of [restoreAll,reset])btn.style='min-width:0;margin:0;padding:6px 5px;min-height:34px;font-size:12px;white-space:normal';save.style='grid-column:1 / -1;min-width:0;margin:0;padding:7px 9px;min-height:38px;font-size:13px;white-space:normal';
   syncChanged();
   dlg.addEventListener('close',()=>{preview.width=preview.height=1;dlg.remove();resolve(answer)},{once:true});
   dlg.showModal();dlg.style.display='flex';update();
  });
 }finally{try{bitmap.close()}catch{}if(base)base.width=base.height=1;if(dlg?.isConnected)dlg.remove()}
}
function localOriginalMeta(client,row,category,blob,hash){
 const article=String(row.article??''),src=row.source;
 return {key:key(client,article),client,article,name:row.name,category,filename:String(src.name||article),relativePath:String(src.relativePath||''),lastModified:Number.isFinite(src.lastModified)?src.lastModified:null,created:Date.now(),size:blob.size,mime:blob.type,sha256:hash,storage:'local'};
}
async function saveSources(client,rows,progress=()=>{}){
 const prepared=[],seen=new Set(),guard=()=>{if(client!==ptClient())throw Error('Магазин изменился')};
 const db=await openDb();
 if(!rows.length)throw Error('Нет оригиналов для сохранения');
 progress(0,rows.length,'Сохраняем оригиналы на телефоне…');
 for(const row of rows){
  guard();const article=String(row.article??''),source=row.source;
  if(!article||seen.has(article)||!source?.src)throw Error('Нет уникального оригинала для артикула '+article);seen.add(article);
  const response=await fetch(source.src);if(!response.ok)throw Error('Не удалось прочитать оригинал '+article);
  const blob=await response.blob();
  if(!blob.size||!blob.type.startsWith('image/')||(source.size!=null&&Number(source.size)!==blob.size))throw Error('Некорректный оригинал или размер изменился: '+article);
  const template=(data.productTemplates||[]).find(t=>t.id===row.templateId&&t.client===client);if(!template)throw Error('Нет шаблона для оригинала '+article);
  const hash=await originalHash(blob),meta=localOriginalMeta(client,row,template.category||'',blob,hash);
  const previous=await dbRead('meta',meta.key),oldBlob=await dbRead('images',meta.key);if(previous?.mixedSet)throw Error('Артикул уже является набором: '+article);
  if(oldBlob&&await originalHash(oldBlob)!==hash)throw Error('Для артикула '+article+' уже сохранён другой оригинал. Перезапись запрещена.');
  if(previous?.sha256&&previous.sha256!==hash)throw Error('Артикул '+article+' уже связан с другим оригиналом. Перезапись запрещена.');
  if(previous){meta.created=previous.created??meta.created;if(previous.previousHashes)meta.previousHashes=previous.previousHashes;if(previous.previousOriginal)meta.previousOriginal=previous.previousOriginal;if(previous.previousOriginals)meta.previousOriginals=previous.previousOriginals;if(previous.updated)meta.updated=previous.updated;if(previous.printColor)meta.printColor=normalizePrintColor(previous.printColor);if(previous.printCrop)meta.printCrop=normalizePrintCrop(previous.printCrop);if(previous.printPosition)meta.printPosition=normalizePrintPosition(previous.printPosition);if(previous.printCut)meta.printCut=normalizeCutColor(previous.printCut);if(previous.categoryChangedAt)meta.categoryChangedAt=previous.categoryChangedAt}
  prepared.push({row,source,meta,blob,prior:JSON.stringify(previous??null),hadBlob:!!oldBlob});
  progress(prepared.length,rows.length,'Проверено исходников: '+prepared.length+' / '+rows.length);
 }
 guard();if(prepared.some(p=>p.row.source!==p.source||String(p.row.article)!==p.meta.article))throw Error('Исходник или артикул изменился');
 progress(0,rows.length,'Записываем оригиналы в память телефона…');
 await new Promise((ok,no)=>{
  const tx=db.transaction(['meta','images'],'readwrite'),ms=tx.objectStore('meta'),bs=tx.objectStore('images');let reason;
  const abort=message=>{reason=Error(message);tx.abort()};
  for(const p of prepared){
   const req=ms.get(p.meta.key);
   req.onsuccess=()=>{
    if(JSON.stringify(req.result??null)!==p.prior){abort('Оригинал изменился в другой вкладке: '+p.meta.article);return}
    const image=imageGet(bs,p.meta.key);
    image.onsuccess=()=>{
     if(!!image.result!==p.hadBlob){abort('Локальный файл изменился: '+p.meta.article);return}
     // Do not replace a verified existing byte-for-byte identical copy.
     ms.put(p.meta);if(!p.hadBlob)imagePut(bs,p.blob,p.meta.key,p.meta.sha256);
    };
   };
  }
  tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(reason||tx.error||Error('Не удалось сохранить оригиналы. Проверьте свободную память телефона.'));
 });
 guard();
 for(const p of prepared){const saved=await dbRead('images',p.meta.key),meta=await dbRead('meta',p.meta.key);if(!saved||saved.size!==p.meta.size||meta?.sha256!==p.meta.sha256||await originalHash(saved)!==p.meta.sha256)throw Error('Не подтверждено сохранение оригинала '+p.meta.article);}
 guard();
 // Ask the browser to retain site storage where supported; denial is not a failed save.
 let persistent=false;try{persistent=!!(await navigator.storage?.persisted?.());if(!persistent)persistent=!!(await navigator.storage?.persist?.())}catch{}
 guard();progress(rows.length,rows.length,'Оригиналы сохранены. Проверяем резервную копию…');const backed=typeof fbsBackupAfterSave==='function'&&await fbsBackupAfterSave(prepared.map(p=>p.meta));guard();progress(rows.length,rows.length,'Оригиналы сохранены: '+rows.length+' / '+rows.length+(backed?' · Резервная копия подтверждена':' · Только браузер: настройте папку копий.'));
}
window.fbsSavePrintSources=saveSources;
// Full local folder backup: immutable image files plus a manifest, no API credentials.
const backupImageDir='OzonPrintOriginals';
const backupExt=m=>({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/bmp':'bmp','image/tiff':'tiff','image/avif':'avif','image/heic':'heic','image/heif':'heif','image/svg+xml':'svg'})[m]||'img';
const backupMagic='OZON-PRINT-BACKUP-V1\n';
const legacyBackupName=m=>m.sha256+'.'+backupExt(m.mime);
const packedBackupName=m=>legacyBackupName(m)+'.backup';
const packBackup=blob=>new Blob([backupMagic,blob],{type:'application/octet-stream'});
async function unpackBackup(file,m){
 if(!file)throw Error('Отсутствует оригинал '+m.article);
 let blob;
 if(m.file===packedBackupName(m)){
  if(file.size!==m.size+backupMagic.length||await file.slice(0,backupMagic.length).text()!==backupMagic)throw Error('Повреждён контейнер '+m.article);
  blob=file.slice(backupMagic.length,file.size,m.mime);
 }else if(m.file===legacyBackupName(m)){
  if(file.size!==m.size)throw Error('Повреждён старый оригинал '+m.article);
  blob=file.slice(0,file.size,m.mime);
 }else throw Error('Неизвестный формат оригинала '+m.article);
 if(blob.size!==m.size||await originalHash(blob)!==m.sha256)throw Error('Контрольная сумма оригинала не совпала: '+m.article);
 return blob;
}
function backupEntry(m,blob,sha){
 if(!m||typeof m.client!=='string'||!m.client||typeof m.article!=='string'||!m.article||m.key!==key(m.client,m.article)||!blob?.size||!blob.type.startsWith('image/')||!/^\w+$/.test(backupExt(blob.type))||!/^[a-f0-9]{64}$/.test(sha))throw Error('Некорректный оригинал: '+(m?.article||''));
 const {cloudPath,cloudManifest,...safe}=m;
 return {...safe,size:blob.size,mime:blob.type,sha256:sha,storage:'local',file:packedBackupName({sha256:sha,mime:blob.type})};
}
function validateBackupEntries(entries){
 if(!Array.isArray(entries))throw Error('В копии нет реестра оригиналов');
 const seen=new Set();
 for(const m of entries){
  if(!m||typeof m.client!=='string'||!m.client||typeof m.article!=='string'||!m.article||m.key!==key(m.client,m.article)||seen.has(m.key)||!Number.isSafeInteger(m.size)||m.size<1||typeof m.mime!=='string'||!m.mime.startsWith('image/')||typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/.test(m.sha256)||![legacyBackupName(m),packedBackupName(m)].includes(m.file)||typeof m.category!=='string'||typeof m.filename!=='string')throw Error('Некорректная запись оригинала в копии');
  normalizePrintCrop(m.printCrop);normalizePrintPosition(m.printPosition);for(const p of [...(m.mixedSet?.parts||[]),...(m.mixedSet?.fill?.part?[m.mixedSet.fill.part]:[])])normalizePrintPosition(p.printPosition);if(m.printCut!=null&&m.printCut!==''&&!normalizeCutColor(m.printCut))throw Error('Некорректный цвет линии реза в копии');seen.add(m.key);
 }
 return entries;
}
function assertBackupCoverage(oldEntries,newEntries){
 const next=new Map(newEntries.map(x=>[x.key,x])),replaced=[];
 for(const old of validateBackupEntries(oldEntries)){
  const current=next.get(old.key);
  if(current?.sha256===old.sha256)continue;
  if(current&&Array.isArray(current.previousHashes)&&current.previousHashes.includes(old.sha256)){replaced.push(old);continue}
  throw Error('В папке уже есть оригинал '+old.article+', отсутствующий или отличающийся в браузере. Сначала восстановите копию или выберите новую папку.');
 }
 return replaced;
}
// Keep the transaction active while comparing the actual bytes, not just file sizes.
// All writes commit together; a mismatch or interrupted operation aborts the transaction.
async function migrateOriginalGroups(db,plans,before,valid,report){
 return new Promise((ok,no)=>{
  const tx=db.transaction(['meta','images'],'readwrite'),ms=tx.objectStore('meta'),bs=tx.objectStore('images');
  let reason,saved=0,finished=false;
  const abort=e=>{reason=e instanceof Error?e:Error(String(e));finished=true;try{tx.abort()}catch{}};
  tx.oncomplete=()=>ok(saved);tx.onabort=tx.onerror=()=>{finished=true;no(reason||tx.error||Error('Оптимизация отменена'))};
  const queue=[];
  const request=fn=>new Promise((resolve,reject)=>queue.push(()=>{try{const r=fn();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}catch(e){reject(e)}}));
  const get=(store,k)=>request(()=>store.get(k)),put=(store,v,k)=>request(()=>store.put(v,k));
  const keepAlive=()=>{if(finished)return;for(const op of queue.splice(0))op();const r=ms.count();r.onsuccess=keepAlive};
  keepAlive();
  (async()=>{
   let n=0;
   for(const [id,g] of plans){
    if(!valid())throw Error('Операция отменена');
    const existing=await get(bs,id);
    if(existing!==undefined&&(!(existing instanceof Blob)||sharedImageKey(await originalHash(existing),existing.size,existing.type)!==id))throw Error('Общий файл повреждён или изменился');
    for(const p of g){
     if(!valid())throw Error('Операция отменена');
     const m=await get(ms,p.m.key),v=await get(bs,p.m.key),prior=before.get(p.m.key);
     if(JSON.stringify(m)!==JSON.stringify(p.m))throw Error('Привязка изменилась: '+p.m.article);
     if(imageAlias(prior)?!imageAlias(v)||v.sharedImage!==prior.sharedImage:!(v instanceof Blob))throw Error('Файл изменился: '+p.m.article);
     const blob=imageAlias(v)?await get(bs,v.sharedImage):v;
     if(!(blob instanceof Blob)||sharedImageKey(await originalHash(blob),blob.size,blob.type)!==id)throw Error('Содержимое изменилось: '+p.m.article);
     if(!imageAlias(v))saved+=blob.size;
    }
    // A verified group replaces only its own records, never another article's bytes.
    if(!existing){saved-=g[0].blob.size;await put(bs,g[0].blob,id)}
    for(const p of g)await put(bs,{sharedImage:id},p.m.key);
    report.textContent='Объединение групп '+(++n)+' / '+plans.length;
   }
   if(!valid())throw Error('Операция отменена');
   finished=true;
  })().catch(abort);
 });
}
async function sourceSnapshot(){
 const db=await openDb();return new Promise((ok,no)=>{
  const tx=db.transaction(['meta','images']),m=tx.objectStore('meta').getAll(),keys=tx.objectStore('images').getAllKeys(),b=tx.objectStore('images').getAll();
  tx.oncomplete=()=>{const raw=new Map(keys.result.map((k,i)=>[k,b.result[i]]));const blobs=new Map(Array.from(raw,([k,v])=>[k,imageAlias(v)?raw.get(v.sharedImage):v]));ok({meta:m.result,blobs,raw})};tx.onabort=tx.onerror=()=>no(tx.error||Error('Не удалось прочитать базу оригиналов'));
 });
}
async function backupFile(dir,name){try{return await (await dir.getFileHandle(name)).getFile()}catch(e){if(e.name==='NotFoundError')return null;throw e}}
async function backupWriteFile(dir,name,blob){
 const fh=await dir.getFileHandle(name,{create:true}),w=await fh.createWritable();
 try{await w.write(blob);await w.close()}catch(e){try{await w.abort()}catch{}throw e}
}
// Store the exact original bytes behind a non-image header, not as gallery media.
const checkedFiles=new WeakMap();
function priorVersions(m){return Array.isArray(m.previousOriginals)?m.previousOriginals:m.previousOriginal?[m.previousOriginal]:[]}
function priorEntry(m,p){
 if(!p||!/^[a-f0-9]{64}$/.test(p.sha256)||typeof p.mime!=='string'||!p.mime.startsWith('image/')||!Number.isSafeInteger(p.size)||p.size<1)throw Error('Повреждена история '+m.article);
 return {...p,article:m.article,file:packedBackupName(p)};
}
async function exportOriginalFolder(root,oldEntries,progress=()=>{},incremental=false,previousFolder=null){
 const snap=await sourceSnapshot(),entries=[],blobs=new Map();
 const dir=await root.getDirectoryHandle(backupImageDir,{create:true});
 const stamps=checkedFiles.get(root)||new Map();checkedFiles.set(root,stamps);

 for(const m of snap.meta){
  const blob=snap.blobs.get(m.key);
  if(!blob)throw Error('Нет локального файла для '+m.article);
  const sha=m.sha256||await originalHash(blob),entry=backupEntry(m,blob,sha);
  entries.push(entry);blobs.set(entry.file,{entry,blob});
  for(const p of priorVersions(m)){
   const archiveEntry=priorEntry(m,p);
   let oldBlob=snap.blobs.get(libraryArchiveKey(m.client,m.article,p.sha256));
   if(!oldBlob){
    let file=await backupFile(dir,archiveEntry.file);
    if(!file&&previousFolder)file=await backupFile(await previousFolder.getDirectoryHandle(backupImageDir),archiveEntry.file);
    if(!file)throw Error('Нет предыдущей версии '+m.article+'. Сначала восстановите её из прежней папки.');
    oldBlob=await unpackBackup(file,archiveEntry);
   }
   if(oldBlob.size!==p.size||oldBlob.type!==p.mime)throw Error('Повреждена предыдущая версия '+m.article);
   blobs.set(archiveEntry.file,{entry:archiveEntry,blob:oldBlob});



  }
 }
 validateBackupEntries(entries);
 const replaced=oldEntries!==undefined?assertBackupCoverage(oldEntries,entries):[];

 for(const old of replaced)await unpackBackup(await backupFile(dir,old.file),old);
 let n=0;
 for(const [name,{entry,blob}] of blobs){
  let file=await backupFile(dir,name);
  if(incremental&&file&&Number.isFinite(file.lastModified)&&file.size===entry.size+backupMagic.length&&stamps.get(name)===file.lastModified){progress(++n,blobs.size);continue}

  if(!file){
   if(await originalHash(blob)!==entry.sha256)throw Error('Локальный оригинал повреждён: '+entry.article);
   await backupWriteFile(dir,name,packBackup(blob));file=await backupFile(dir,name);
  }
  await unpackBackup(file,entry);
  if(Number.isFinite(file.lastModified))stamps.set(name,file.lastModified);
  progress(++n,blobs.size);
 }
 return entries;
}
// Called ONLY after the new manifest has been written and read back.
// Only the exact old hash-named copies in our backup subfolder may be removed.
async function cleanupLegacyBackups(root,entries,confirmManifest){
 validateBackupEntries(entries);
 const dir=await root.getDirectoryHandle(backupImageDir);
 const unique=new Map(entries.map(m=>[legacyBackupName(m),m]));
 let removed=0;const warnings=[];
 for(const [name,m] of unique){
  try{
   if(m.file!==packedBackupName(m))throw Error('Новая копия не в служебном формате');
   const old=await backupFile(dir,name);if(!old)continue;
   await unpackBackup(old,{...m,file:name});
   await unpackBackup(await backupFile(dir,m.file),m);
   await confirmManifest();
   await dir.removeEntry(name);
   if(await backupFile(dir,name))throw Error('Старый файл ещё существует');
   removed++;
  }catch(e){warnings.push(name+': '+(e?.message||String(e)))}
 }
 return {removed,warnings};
}
window.fbsBackupCleanup=cleanupLegacyBackups;
async function restoreOriginalFolder(root,entries,progress=()=>{},stageOnly=false){
 validateBackupEntries(entries);const dir=entries.length?await root.getDirectoryHandle(backupImageDir):null;
 const snap=await sourceSnapshot(),old=new Map(snap.meta.map(m=>[m.key,m])),prepared=[],read=new Map();
 const history=new Map();
 for(const m of entries){
  let blob=read.get(m.file);
  if(!blob){blob=await unpackBackup(await backupFile(dir,m.file),m);read.set(m.file,blob)}
  if(blob.size!==m.size||blob.type!==m.mime)throw Error('Несовместимые записи оригинала '+m.article);
  const prev=snap.blobs.get(m.key);if(prev&&await originalHash(prev)!==m.sha256||old.get(m.key)?.sha256&&old.get(m.key).sha256!==m.sha256)throw Error('Артикул '+m.article+' уже связан с другим оригиналом. Восстановление остановлено.');
  for(const p of priorVersions(m)){
   const a=priorEntry(m,p),k=libraryArchiveKey(m.client,m.article,p.sha256);
   let b=read.get(a.file);
   if(!b){b=await unpackBackup(await backupFile(dir,a.file),a);read.set(a.file,b)}
   if(b.type!==p.mime||b.size!==p.size)throw Error('Повреждена история '+m.article);
   history.set(k,b);
  }
  const {file,...meta}=m;prepared.push({meta,blob,previous:JSON.stringify(old.get(m.key)??null),hadBlob:!!prev});progress(prepared.length,entries.length);
 }
 const db=await openDb();
 const commit=()=>new Promise((ok,no)=>{
  const tx=db.transaction(['meta','images'],'readwrite'),ms=tx.objectStore('meta'),bs=tx.objectStore('images');let reason;
  const abort=message=>{reason=Error(message);tx.abort()};
   for(const [k,b] of history)bs.put(b,k);
  for(const p of prepared){
   const req=ms.get(p.meta.key);
   req.onsuccess=()=>{if(JSON.stringify(req.result??null)!==p.previous)return abort('Локальная база изменилась во время восстановления');const img=imageGet(bs,p.meta.key);img.onsuccess=()=>{if(!!img.result!==p.hadBlob)return abort('Локальная база изменилась во время восстановления');ms.put(p.meta);if(!p.hadBlob)imagePut(bs,p.blob,p.meta.key,p.meta.sha256)}};
  }
  tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(reason||tx.error||Error('Не удалось восстановить оригиналы'));
 });
 const prior=new Map();
 for(const k of history.keys())prior.set(k,snap.raw.get(k));
 for(const {meta,blob,hadBlob} of prepared)if(!hadBlob){
  prior.set(meta.key,snap.raw.get(meta.key));
  const shared=sharedImageKey(meta.sha256,blob.size,blob.type);prior.set(shared,snap.raw.get(shared));
 }
 const rollback=()=>new Promise((ok,no)=>{
  const t=db.transaction(['meta','images'],'readwrite'),meta=t.objectStore('meta'),images=t.objectStore('images');
  for(const p of prepared){const k=p.meta.key;if(old.has(k))meta.put(old.get(k));else meta.delete(k)}
  for(const [k,v] of prior)if(v===undefined)images.delete(k);else images.put(v,k);
  t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error||Error('Не удалось вернуть оригиналы'));
 });
 if(stageOnly)return {commit,rollback};
 await commit();return prepared.length;
}
window.fbsBackupExport=exportOriginalFolder;
window.fbsBackupRestore=restoreOriginalFolder;
window.fbsBackupRestored=()=>{lastRun=0;viewClient='';registry=new Map();records=[];if($('fbsSection').classList.contains('active'))window.fbsOpen()};
window.fbsCategoryChange=async (from,to)=>{
 if(busy||libraryWriting||smallRun||libraryPrintDialog||bindingOriginals.size||window.backupRestoring)throw Error('Сначала завершите операции с заказами');
 const db=await openDb(),changed=[];
 const update=(undo=false)=>new Promise((ok,no)=>{
  const tx=db.transaction('meta','readwrite'),s=tx.objectStore('meta');
  if(undo){for(const m of changed)s.put(m)}
  else{
   const q=s.openCursor();
   q.onsuccess=()=>{const cursor=q.result;if(!cursor)return;
    const m=cursor.value;if(m.category===from){changed.push(m);cursor.update({...m,category:to})}
    cursor.continue();
   };
  }
  tx.oncomplete=ok;tx.onerror=tx.onabort=()=>no(tx.error||Error('Не удалось обновить категории оригиналов'));
 });
 await update();
 return ()=>update(true);
};
window.fbsCategoryRefresh=async()=>{ruleCats='';if(viewClient)await refreshRegistry(viewClient);if($('fbsSection').classList.contains('active'))show()};


function loadJSON(k,fallback){try{return JSON.parse(localStorage.getItem(k)||'null')??fallback}catch{return fallback}}
function states(c){return loadJSON(stateKey(c),{})}
function lineKey(post,p){return JSON.stringify([post.posting_number,p.offer_id,p.sku])}
function isFbs(x){
 const explicit=String(x.scheme??x.fulfillment_type??'').toLowerCase();
 if(explicit&&['rfbs','real_fbs','realfbs','fbo','fbp'].includes(explicit))return false;
 if(explicit==='fbs')return true;
 const integ=String(x.tpl_integration_type??'').toLowerCase(),provider=String(x.delivery_method?.tpl_provider??'').toLowerCase(),pid=String(x.delivery_method?.tpl_provider_id??'');
 if(integ&&integ!=='ozon')return false;
 return integ==='ozon'||pid==='24'||provider==='доставка ozon'||provider==='ozon';
}
function normalize(x){
 if(!x||!x.posting_number||!x.status||!Array.isArray(x.products))throw Error('Неизвестный формат отправления FBS');
 const products=new Map();
 for(const p of x.products){const article=String(p.offer_id??''),sku=String(p.sku??''),qty=Number(p.quantity);if(!article||!Number.isSafeInteger(qty)||qty<1)throw Error('Некорректная позиция отправления '+x.posting_number);const k=JSON.stringify([article,sku]),prior=products.get(k);if(prior)prior.quantity+=qty;else products.set(k,{offer_id:article,sku,quantity:qty,name:String(p.name??article)})}
 return {posting_number:String(x.posting_number),order_number:String(x.order_number??''),status:String(x.status),created:String(x.in_process_at??x.created_at??''),shipment:String(x.shipment_date??x.cutoff??''),warehouse:String(x.delivery_method?.warehouse??''),products:[...products.values()]};
}
async function fetchOrders(call,now,days){
 const filter={since:new Date(now-days*86400000).toISOString(),to:new Date(now).toISOString()};let cursor='',seen=new Set(),map=new Map(),excluded=0;
 for(let page=0;page<1000;page++){const d=await call('/v4/posting/fbs/list',{filter,limit:100,cursor,sort_dir:'DESC',with:{analytics_data:false,barcodes:false,financial_data:false,legal_info:false}}),r=Array.isArray(d.postings)?d:d.result;
 if(!Array.isArray(r?.postings)||typeof r.has_next!=='boolean')throw Error('Неизвестный ответ списка FBS');
 for(const x of r.postings){if(!isFbs(x)){excluded++;continue}const v=normalize(x);if(map.has(v.posting_number))throw Error('Повтор отправления при загрузке: '+v.posting_number);map.set(v.posting_number,v)}
 if(!r.has_next)return {records:[...map.values()],excluded};
 if(typeof r.cursor!=='string'||!r.cursor||seen.has(r.cursor))throw Error('Не завершена пагинация заказов');seen.add(r.cursor);cursor=r.cursor;
 }throw Error('Лимит страниц заказов');
}
function pendingLines(rows,meta,st){const out=[];for(const post of rows){if(post.status!=='awaiting_packaging')continue;for(const p of post.products){const k=lineKey(post,p),m=meta.get(p.offer_id),done=Math.min(p.quantity,Math.max(0,Math.floor(Number(st[k]?.printed)||0)));out.push({key:k,post,p,m,done,left:p.quantity-done})}}return out}
function time(v){const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString('ru-RU'):'—'}
function setStatus(s){$('fbsStatus').textContent=s}
async function refreshRegistry(c){const m=await dbRead('meta',c,true);if(c===ptClient()&&c===viewClient)registry=new Map(m.filter(x=>!x.setParent).map(x=>[x.article,x]))}
function changeClient(){const c=ptClient();if(c!==viewClient){viewClient=c;records=[];registry=new Map();lastRun=0;const cache=loadJSON(cacheKey(c),null);if(cache&&Array.isArray(cache.records)){records=cache.records;lastRun=cache.at||0;setStatus('Сохранённые данные · '+time(lastRun)+' · обновите перед печатью.')}else setStatus('Нажмите «Загрузить заказы».');}}

// Print rules are explicitly configured per store/category; sold units remain the persisted unit.
const ruleKey=c=>'fbsPrintRules:v1:'+c, packKey=c=>'fbsLocalPacking:v1:'+c;
const readRules=c=>loadJSON(ruleKey(c),{}), readPacked=c=>loadJSON(packKey(c),{});
const categoryKey=c=>JSON.stringify([c]);
function validRule(r){return !!r&&typeof r==='object'&&['portrait','landscape'].includes(r.orientation)&&['A3','A4','A5','10×15'].includes(r.sheet)&&(smallEnabled(r)||typeof r.paper==='string'&&!!r.paper.trim())&&[r.width,r.height].every(n=>Number.isFinite(n)&&n>0&&n<=1000)&&[r.pack,r.perSheet].every(n=>Number.isSafeInteger(n)&&n>0&&n<=10000)&&!layoutError(r)}
function layoutError(r){
 const dims={A3:[29.7,42],A4:[21,29.7],A5:[14.8,21],'10×15':[10,15]}[r.sheet];
 if(!dims)return 'Выберите поддерживаемый формат листа.';
 if(r.orientation==='portrait'&&r.width>r.height||r.orientation==='landscape'&&r.width<r.height)return 'Ширина и высота не совпадают с ориентацией.';
 if(r.perSheet>1){
  if(r.sheet!=='A4')return 'Для нескольких изделий нужен лист A4.';
  if(!window.stickerFbsGrid?.(r))return 'Изделия не помещаются на A4 с полями. Уменьшите размеры или количество на листе.';
 }else if(Math.min(r.width,r.height)>dims[0]+.001||Math.max(r.width,r.height)>dims[1]+.001)return 'Изделие больше листа '+r.sheet+' ('+dims.join(' × ')+' см).';
 return '';
}
function planLine(q,r){if(!validRule(r)||!Number.isSafeInteger(q)||q<0)return null;const pieces=q*r.pack,sheets=Math.ceil(pieces/r.perSheet);return Number.isSafeInteger(pieces)&&Number.isSafeInteger(sheets)?{pieces,sheets}:null}
function enrich(l,rules,st){const saved=st[l.key],snap=saved?.rule,categoryChanged=!!l.left&&(Number(l.m?.categoryChangedAt)||0)>(Number(saved?.at)||0),r=setRule(l.m,validRule(snap)&&!categoryChanged?snap:rules[categoryKey(l.m?.category||'')]),plan=planLine(l.left,r);return {...l,r,plan,ready:!!(l.m&&plan),problem:!l.m?'Нет оригинала':!l.m.category&&(!validRule(snap)||categoryChanged)?'Не назначена категория':!plan?'Не заданы правила печати':''}}
// Group only identical articles/SKUs with identical print profiles. Preserve allocations.
function deadlineValue(v){const t=Date.parse(v);return Number.isFinite(t)?t:Infinity}
function productionGroups(lines){
 const groups=new Map();
 for(const l of lines){if(!l.ready||!l.left)continue;const r=l.r,k=JSON.stringify([r.sheet,r.paper]);if(!groups.has(k))groups.set(k,{key:k,sheet:r.sheet,paper:r.paper,products:new Map()});const g=groups.get(k),pk=JSON.stringify([l.p.offer_id,l.p.sku,r.width,r.height,r.orientation,r.pack,r.perSheet,r.sheet,r.paper,smallEnabled(r),l.m?.sha256||'',printTransformSignature(l.m)]);if(!g.products.has(pk))g.products.set(pk,{key:pk,items:[],units:0,pieces:0,sheets:0,deadline:Infinity});const p=g.products.get(pk);p.items.push(l);p.units+=l.left;p.pieces+=l.plan.pieces;p.sheets+=l.plan.sheets;p.deadline=Math.min(p.deadline,deadlineValue(l.post.shipment));}
 const cmp=(a,b)=>a.deadline===b.deadline?0:a.deadline<b.deadline?-1:1;
 return [...groups.values()].map(g=>{const products=[...g.products.values()].sort(cmp);for(const p of products)p.items.sort((a,b)=>{const x=deadlineValue(a.post.shipment),y=deadlineValue(b.post.shipment);return x===y?String(a.post.posting_number).localeCompare(String(b.post.posting_number)):x<y?-1:1});return {...g,products,deadline:products[0].deadline,units:sum(products,p=>p.units),pieces:sum(products,p=>p.pieces),sheets:sum(products,p=>p.sheets),postings:new Set(products.flatMap(p=>p.items.map(l=>l.post.posting_number))).size}}).sort(cmp);
}
function signature(post){return JSON.stringify(post.products.map(p=>[p.offer_id,p.sku,p.quantity]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))}
function stage(post,lines,packed){if(post.status!=='awaiting_packaging')return post.status;const list=lines.filter(l=>l.post.posting_number===post.posting_number);if(!list.length)return 'blocked';if(list.every(l=>l.left===0))return packed[JSON.stringify([post.posting_number])]?.signature===signature(post)?'packed':'assembly';if(list.some(l=>l.left>0&&!l.ready))return 'blocked';return list.some(l=>l.done>0)?'printing':'new'}
const stageLabels={new:'К печати',printing:'Частично напечатан',blocked:'Требует настройки',assembly:'К сборке',packed:'Собран локально'};
const sum=(a,fn)=>a.reduce((n,x)=>n+fn(x),0);
let ruleUI,ruleClient=null,ruleCats='',thumbUrls=[];
function addField(parent,label,tag='input',values=[]){const wrap=E('label','',parent);E('span',label,wrap);const x=E(tag,'',wrap);if(tag==='select')for(const [v,t] of values)E('option',t,x).value=v;return x}
function makeRulesUI(){
 const section=$('fbsSection'),queue=$('fbsQueue').parentElement,orders=$('fbsRows').parentElement;
 const style=E('style','',section);style.textContent='#fbsSection .fbsMetrics>div{background:#8585a009;border-radius:14px;min-width:0}#fbsSection .fbsMetrics strong{font-size:25px}#fbsSection .fbsOrder{border-radius:14px;padding:12px}#fbsSection .fbsHead,#fbsSection .fbsActions{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}#fbsSection .fbsHead strong{font-size:16px}#fbsSection .fbsTag{font-size:12px;padding:4px 8px;border:1px solid #8886;border-radius:8px}#fbsSection .fbsTag[data-stage="blocked"]{color:#d28a24}#fbsSection .fbsTag[data-stage="assembly"],#fbsSection .fbsTag[data-stage="packed"]{color:#24a47b}#fbsSection .fbsProduct{display:grid;grid-template-columns:78px minmax(0,1fr);gap:10px;align-items:start}#fbsSection .fbsThumb{width:78px;height:100px;object-fit:contain;border-radius:6px;background:#8882}#fbsSection .fbsTotals{padding:10px 0;font-weight:600;border-top:1px solid #8885}#fbsSection .fbsForm{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#fbsSection .fbsForm label{display:flex;flex-direction:column;gap:4px;min-width:0}#fbsSection .fbsForm input,#fbsSection .fbsForm select{width:100%;min-width:0;box-sizing:border-box}#fbsSection .fbsWarn{color:#d28a24}#fbsSection .fbsActions button{margin:3px 0;white-space:normal}#fbsSection .fbsLine{overflow-wrap:anywhere}#fbsSection .fbsLine input[type=file]{max-width:100%}';
 queue.before(orders);
 const details=E('details','');details.className='panel fbsCompactGroup';details.id='fbsRuleGroup';queue.after(details);
 const ruleSummary=E('summary','',details);E('strong','Настройки печати по категориям',ruleSummary);E('small','Бумага, формат, комплектность и раскладка',ruleSummary);E('p','Укажите реальные размеры, комплектность и бумагу. Неизвестные правила не рассчитываются автоматически.',details);
 const category=addField(details,'Категория','select'), preset=addField(details,'Заполнить пример','select',[['','Выбрать пример'],['16','10×7 · 16 / 8 · вертикально'],['18','18 / 9 · горизонтально (введите размер)'],['a3','Постер А3 · 1 / 1'],['a4','Наклейка А4 · 1 / 1']]);
 const grid=E('div','',details);grid.className='fbsForm';const width=addField(grid,'Ширина, см'),height=addField(grid,'Высота, см'),pack=addField(grid,'Штук в комплекте'),perSheet=addField(grid,'Штук на листе');
 for(const v of [width,height,pack,perSheet]){v.type='number';v.min='0.1';v.step='any'}for(const v of [pack,perSheet]){v.min='1';v.step='1'}
 const orientation=addField(grid,'Расположение','select',[['','Выбрать'],['portrait','Вертикально'],['landscape','Горизонтально']]),sheet=addField(grid,'Формат листа','select',[['','Выбрать'],...['A3','A4','A5','10×15'].map(x=>[x,x.replace('A','А')])]),paper=addField(details,'Тип бумаги');paper.placeholder='Для мелких наклеек можно не указывать';const msg=E('p','',details);msg.setAttribute('role','status');
 const smallLabel=E('label','',details);const smallLabels=E('input','',smallLabel);smallLabels.type='checkbox';smallLabel.append(' Мелкие наклейки — автоматическая раскладка');
 ruleUI={details,category,preset,width,height,pack,perSheet,orientation,sheet,paper,msg,smallLabels};
 function clear(){smallLabels.checked=false;for(const x of [width,height,pack,perSheet,orientation,sheet,paper,preset])x.value=''}
 function read(){const r=readRules(viewClient)[categoryKey(category.value)];clear();if(r&&typeof r==='object')for(const k of ['width','height','pack','perSheet','orientation','sheet','paper'])ruleUI[k].value=String(r[k]??'');smallLabels.checked=smallEnabled(r);msg.textContent=r?(layoutError(r)||'Сохранённое правило категории'):'Нет сохранённого правила'}
 ruleUI.read=read;category.onchange=read;
 preset.onchange=()=>{const v=preset.value;if(!v)return;clear();smallLabels.checked=v==='16'||v==='18';if(v==='16'){width.value='7';height.value='10';pack.value='16';perSheet.value='8';orientation.value='portrait';sheet.value='A4';paper.value='Самоклеящаяся'}else if(v==='18'){pack.value='18';perSheet.value='9';orientation.value='landscape';sheet.value='A4';paper.value='Самоклеящаяся'}else{width.value=v==='a3'?'29.7':'21';height.value=v==='a3'?'42':'29.7';pack.value=perSheet.value='1';sheet.value=v.toUpperCase();orientation.value='portrait';paper.value=v==='a3'?'Глянцевая':'Самоклеящаяся'}msg.textContent='Пример не сохранён. Проверьте поля, бумагу и формат листа.'};
 B(details,'Сохранить правило',()=>{if(!viewClient||viewClient!==ptClient()||!category.value)return msg.textContent='Выберите магазин и категорию';const r={width:Number(width.value),height:Number(height.value),pack:Number(pack.value),perSheet:Number(perSheet.value),orientation:orientation.value,sheet:sheet.value,paper:paper.value.trim(),smallLabels:smallLabels.checked};if(smallEnabled(r)&&!r.paper)r.paper="Самоклеящаяся";if(layoutError(r))return msg.textContent=layoutError(r);if(!validRule(r))return msg.textContent='Заполните все поля корректными значениями';if(r.orientation==='portrait'&&r.width>r.height||r.orientation==='landscape'&&r.width<r.height)return msg.textContent='Ширина и высота не совпадают с ориентацией';if(r.perSheet>1&&r.sheet!=='Другой'){const dims={A3:[29.7,42],A4:[21,29.7],A5:[14.8,21],'10×15':[10,15]}[r.sheet];if(dims&&r.width*r.height*r.perSheet>dims[0]*dims[1]+0.001)return msg.textContent='Изделия по площади не помещаются на выбранном листе'}if(r.smallLabels&&!smallLayoutRule(r))return msg.textContent='Мелкие наклейки: проверьте формат А4, размеры и количество на листе';try{const rules=readRules(viewClient);rules[categoryKey(category.value)]=r;localStorage.setItem(ruleKey(viewClient),JSON.stringify(rules));scheduleAutoBackup();msg.textContent='Правило сохранено. Геометрия листа проверена.';show()}catch(e){msg.textContent='Не удалось сохранить: '+e.message}});
 const filter=$('fbsFilter');filter.options[0].textContent='Все активные (ожидают сборки Ozon)';for(const [v,t] of Object.entries(stageLabels))E('option',t,filter).value='local:'+v;
 const h=orders.querySelector('h3');if(h)h.textContent='Заказы и сборка';const qh=queue.querySelector('p');if(qh)qh.textContent='По бумаге и артикулам. Сначала ближайшая отгрузка. Серверная печать Epson: подготовка, выбор принтера и подтверждение отправки.';
}
function updateRuleCats(c){const cats=printCategories(c);const sig=JSON.stringify(cats);if(c===ruleClient&&sig===ruleCats)return;const prior=c===ruleClient?ruleUI.category.value:'';ruleClient=c;ruleCats=sig;ruleUI.category.replaceChildren();E('option','Выберите категорию',ruleUI.category).value='';for(const x of cats)E('option',x,ruleUI.category).value=x;ruleUI.category.value=cats.includes(prior)?prior:'';ruleUI.read()}
function openRule(cat){if(cat&&[...ruleUI.category.options].some(x=>x.value===cat)){ruleUI.category.value=cat;ruleUI.read()}ruleUI.details.open=true;ruleUI.details.scrollIntoView({behavior:'smooth',block:'start'})}
function fresh(c){if(window.backupRestoring||busy||c!==ptClient()||!lastRun||Date.now()-lastRun>120000||!$('sellerToken').value.trim()){setStatus('Сначала обновите заказы.');return false}return true}
function currentLines(c){const st=states(c),rules=readRules(c);return pendingLines(records,registry,st).map(l=>enrich(l,rules,st))}
function markPrinted(c,l){if(!fresh(c))return;if(epsonBlocked(c).has(l.key))return epsonHistoryDialog(c);let latest=currentLines(c).find(x=>x.key===l.key);if(!latest?.ready||!latest.left)return;const answer=prompt('Сколько ПОЛНЫХ заказанных комплектов/товаров напечатано? Один комплект: '+latest.r.pack+' шт. Осталось '+latest.left+' комплектов/товаров.',String(latest.left));if(answer===null||!/^\d+$/.test(answer))return;const n=Number(answer);if(!fresh(c))return;latest=currentLines(c).find(x=>x.key===l.key);if(!latest?.ready||!Number.isSafeInteger(n)||n<1||n>latest.left)return;if(epsonBlocked(c).has(l.key))return epsonHistoryDialog(c);const st=states(c);st[l.key]={printed:latest.done+n,rule:latest.r,at:Date.now()};try{localStorage.setItem(stateKey(c),JSON.stringify(st));scheduleAutoBackup();show()}catch(e){setStatus('Не удалось сохранить отметку: '+e.message)}}
function groupSnapshot(items){return JSON.stringify(items.map(l=>[l.key,l.left,l.done,l.p.quantity,l.r.width,l.r.height,l.r.orientation,l.r.pack,l.r.perSheet,l.r.sheet,l.r.paper,smallEnabled(l.r),l.m?.sha256||'',printTransformSignature(l.m)]).sort((a,b)=>a[0].localeCompare(b[0])))}
let markingGroup=false;
async function markGroupPrinted(c,g,small=false){
 const notify=msg=>{setStatus(msg);smallSay(c,msg)};
 if(markingGroup){notify('Уже выполняется подтверждение партии.');return}
 markingGroup=true;
 try{
  const snap=groupSnapshot(g.items),find=()=>productionGroups(epsonNewLines(c)).flatMap(x=>x.products).find(x=>x.key===g.key);
  const check=async()=>{
   if(c!==ptClient()||c!==viewClient||window.backupRestoring)throw Error('Магазин изменился или выполняется восстановление.');
   if(!fresh(c)){
    notify('Обновляем заказы перед подтверждением…');
    for(let n=0;busy&&n<120;n++)await new Promise(ok=>setTimeout(ok,500));
    if(!fresh(c)&&!busy)await sync(false);
    if(!fresh(c))throw Error('Не удалось получить актуальные заказы. Повторите после обновления.');
   }
   const latest=find();
   if(!latest||groupSnapshot(latest.items)!==snap)throw Error('Состав партии изменился. Проверьте обновлённый список.');
   if(latest.items.some(l=>epsonBlocked(c).has(l.key)))throw Error('Есть задания Epson, ожидающие подтверждения. Подтвердите их в истории печати.');
   return latest;
  };
  await check();
  if(!confirm('Подтвердить, что ВСЕ '+g.sheets+' листов ('+g.pieces+' изделий) действительно напечатаны? Это только локальная отметка.')){notify('Подтверждение отменено.');return}
  const latest=await check(),st=states(c),at=Date.now();
  for(const l of latest.items)st[l.key]={printed:l.done+l.left,rule:l.r,at};
  localStorage.setItem(stateKey(c),JSON.stringify(st));
  try{scheduleAutoBackup()}catch{}
  show();notify('Партия отмечена напечатанной: '+g.units+' компл. · '+g.sheets+' листов. Заказы перенесены к сборке, если все позиции готовы.');
 }catch(e){show();notify('Не удалось подтвердить партию: '+e.message);alert('Не удалось подтвердить партию: '+e.message)}
 finally{markingGroup=false}
}
function markPacked(c,post){if(!fresh(c))return;const latest=records.find(x=>x.posting_number===post.posting_number);if(!latest||stage(latest,currentLines(c),readPacked(c))!=='assembly')return;if(!confirm('Все позиции отправления '+post.posting_number+' собраны? Это локальная отметка, Ozon не изменяется.'))return;if(!fresh(c))return;const cur=records.find(x=>x.posting_number===post.posting_number);if(!cur||stage(cur,currentLines(c),readPacked(c))!=='assembly')return;try{const st=readPacked(c);st[JSON.stringify([cur.posting_number])]={signature:signature(cur),at:Date.now()};localStorage.setItem(packKey(c),JSON.stringify(st));scheduleAutoBackup();show()}catch(e){setStatus(e.message)}}
async function downloadOriginal(c,l){try{if(c!==ptClient())return;const blob=await dbRead('images',key(c,l.p.offer_id));if(c!==ptClient())return;if(!blob)throw Error('Оригинал отсутствует');const url=URL.createObjectURL(blob),a=E('a','');a.href=url;a.download=l.m.filename||l.p.offer_id;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}catch(e){setStatus(e.message)}}
// Categories belong to the local print workflow, not Ozon's marketplace categories.
function printCategories(c){
 return [...new Set([...(Array.isArray(data?.cats)?data.cats:[]),...[...registry.values()].map(m=>m.category),...(data.productTemplates||[]).filter(t=>String(t.client)===c).map(t=>t.category)])].filter(x=>typeof x==='string'&&x.trim()).sort((a,b)=>a.localeCompare(b,'ru'));
}
function categoryEvidence(c,article,cats){
 const allowed=new Set(cats),exact=new Set(),templates=(data.productTemplates||[]).filter(t=>String(t.client)===c);
 const hist=[loadJSON('ptBatchImport:'+c,null),...loadJSON('ptBatchHistory:'+c,[])];
 for(const r of hist)for(const item of Array.isArray(r?.items)?r.items:[])if(String(item.article)===article&&allowed.has(item.category))exact.add(item.category);
 for(const t of templates){const items=t.raw?.info?.items??t.raw?.info?.result?.items??[];if(Array.isArray(items)&&items.some(x=>String(x.offer_id)===article)&&allowed.has(t.category))exact.add(t.category)}
 return exact.size===1?[...exact][0]:'';
}
function modelCategory(c,model,cats){
 if(!model||model==='0')return '';
 const allowed=new Set(cats),matches=new Set();
 for(const t of (data.productTemplates||[]).filter(t=>String(t.client)===c)){
  const items=t.raw?.info?.items??t.raw?.info?.result?.items??[],attrs=t.raw?.attrs?.result??[];
  const item=Array.isArray(items)?items.find(x=>String(x.id??x.product_id)===String(t.productId)):null;
  const attr=Array.isArray(attrs)?attrs.find(x=>String(x.id??x.product_id)===String(t.productId)):null;
  if([item?.model_info?.model_id,attr?.model_info?.model_id].some(x=>String(x??'')===model)&&allowed.has(t.category))matches.add(t.category);
 }
 return matches.size===1?[...matches][0]:'';
}
function categoryPrintDescription(r){
 return validRule(r)?r.width+' × '+r.height+' см · '+r.sheet+' · '+r.pack+' шт. в комплекте · '+r.perSheet+' на листе':'Нет настроенного правила печати';
}
function choosePrintCategory(c,l,initial='',hint=''){
 return new Promise(resolve=>{
  const dlg=E('dialog','',document.body);dlg.className='fbsCategoryDialog';dlg.setAttribute('aria-label','Категория печати');
  E('h3','Категория для печати',dlg);E('p',l.p.name+' · '+l.p.offer_id,dlg);
  const cats=printCategories(c),sel=E('select','',dlg);sel.setAttribute('aria-label','Категория печати');E('option','Выберите категорию',sel).value='';
  const rules=readRules(c);
  for(const cat of cats)E('option',cat+' · '+categoryPrintDescription(rules[categoryKey(cat)]),sel).value=cat;
  if(cats.includes(initial))sel.value=initial;
  const msg=E('p',hint||'Выберите категорию из сохранённых шаблонов. Печатные параметры берутся из её правила.',dlg);msg.className='fbsCategoryHint';
  const details=E('p','',dlg);details.style='overflow-wrap:anywhere;font-weight:600';
  const actions=E('div','',dlg);actions.className='fbsCategoryButtons';
  let answer=null;B(actions,'Отмена',()=>dlg.close());const ok=B(actions,'Сохранить',()=>{if(c!==ptClient()||window.backupRestoring||!printCategories(c).includes(sel.value))return;answer=sel.value;dlg.close()});ok.className='primary';const update=()=>{ok.disabled=!sel.value;details.textContent=sel.value?'Размер и раскладка: '+categoryPrintDescription(rules[categoryKey(sel.value)]):''};sel.onchange=update;update();
  if(!cats.length)msg.textContent='Сначала создайте категорию в разделе «Категории».';
  dlg.addEventListener('close',()=>{dlg.remove();resolve(answer)},{once:true});dlg.showModal();
 });
}
const bindingOriginals=new Set();
async function assignCategory(c,l){
 const k=key(c,l.p.offer_id);
 if(c!==ptClient()||c!==viewClient||window.backupRestoring)return;
 const guard=()=>{if(c!==ptClient()||c!==viewClient||window.backupRestoring)throw Error('Магазин изменился или идёт восстановление')};
 try{
  const prior=await dbRead('meta',k);guard();if(!prior)throw Error('Нет сохранённого оригинала');
  const cat=await choosePrintCategory(c,l,prior.category||'','Изменится категория только этого артикула. Отправленные задания останутся в истории.');guard();
  if(!cat||cat===prior.category)return;
  const result=await saveArticlePrintSettings(c,prior,{category:cat},guard);guard();
  show();setStatus('Категория изменена: '+cat+' · '+(result.backed?'резервная копия подтверждена':'копия не подтверждена'));
 }catch(e){setStatus(e.message)}finally{smallAutoSchedule()}
}
const originalBackupNotices=new Map();
async function verifyLocalOriginal(meta){
 const saved=await dbRead('images',meta.key),stored=await dbRead('meta',meta.key);
 if(!(saved instanceof Blob)||saved.size!==meta.size||stored?.sha256!==meta.sha256||await originalHash(saved)!==meta.sha256)throw Error('Не подтверждена запись оригинала '+meta.article+' в браузере');
}
// Incremental registry: one small verified record per article, independent of the full snapshot.
const originalDeltaDir='OzonOriginalIndex';
const originalDeltaName=async k=>await originalHash(new Blob([k]))+'.json';
function readDeltaRecord(raw){
 if(raw?.format!=='ozon-original-delta'||raw.version!==1||!Number.isFinite(Date.parse(raw.date)))throw Error('Повреждена запись дополнения оригиналов');
 validateBackupEntries([raw.entry]);return raw;
}
function mergeOriginalEntry(base,delta,capturedAt){
 const next=delta.entry;if(!base)return next;
 if(base.sha256===next.sha256)return Date.parse(delta.date)>capturedAt?next:base;
 const baseHas=Array.isArray(base.previousHashes)&&base.previousHashes.includes(next.sha256),nextHas=Array.isArray(next.previousHashes)&&next.previousHashes.includes(base.sha256);
 if(baseHas&&nextHas)return Date.parse(delta.date)>capturedAt?next:base;
 if(baseHas)return base;
 if(nextHas)return next;
 throw Error('Несовместимые версии оригинала '+next.article+' в резервной копии');
}
async function mergeOriginalDeltas(folder,raw){
 let dir;try{dir=await folder.getDirectoryHandle(originalDeltaDir)}catch(e){if(e.name==='NotFoundError')return raw;throw e}
 if(!raw||raw.format!=='ozon-backup'||![2,3].includes(raw.version))throw Error('Нужна основная резервная копия для дополнений оригиналов');
 validateBackupEntries(raw.fbsOriginals);
 const entries=new Map(raw.fbsOriginals.map(m=>[m.key,m]));
 const captured=Date.parse(raw.originalsCapturedAt||raw.date)||0;
 for await(const [name,handle] of dir.entries()){
  if(handle.kind!=='file'||!/^([a-f0-9]{64})\.json$/.test(name))continue;
  const d=readDeltaRecord(JSON.parse(await (await handle.getFile()).text()));
  if(name!==await originalDeltaName(d.entry.key))throw Error('Имя дополнения не соответствует артикулу '+d.entry.article);
  entries.set(d.entry.key,mergeOriginalEntry(entries.get(d.entry.key),d,captured));
 }
 return {...raw,fbsOriginals:[...entries.values()]};
}
window.fbsMergeOriginalDeltas=mergeOriginalDeltas;
const deltaBaseCache=new WeakMap();
async function originalBaseIndex(folder){
 const file=await (await folder.getFileHandle('ozon-backup.json')).getFile(),cached=deltaBaseCache.get(folder);
 if(cached&&cached.size===file.size&&cached.modified===file.lastModified)return cached;
 const raw=JSON.parse(await file.text());
 if(raw?.format!=='ozon-backup'||![2,3].includes(raw.version))throw Error('Сначала создайте полную копию в папке');
 validateBackupEntries(raw.fbsOriginals);
 const result={size:file.size,modified:file.lastModified,captured:Date.parse(raw.originalsCapturedAt||raw.date)||0,entries:new Map(raw.fbsOriginals.map(m=>[m.key,m]))};
 deltaBaseCache.set(folder,result);return result;
}
async function backupOriginalChanges(folder,metas,progress=()=>{},locked=false){
 if(!locked&&navigator.locks?.request)return navigator.locks.request('ozon-original-delta',()=>backupOriginalChanges(folder,metas,progress,true));
 const guard=()=>{if(folder!==backupFolder||window.backupRestoring)throw Error('Папка резервирования изменилась или идёт восстановление')};
 guard();if(await folder.queryPermission({mode:'readwrite'})!=='granted')throw Error('Нет разрешения на запись');
 const base=await originalBaseIndex(folder),dir=await folder.getDirectoryHandle(backupImageDir,{create:true}),index=await folder.getDirectoryHandle(originalDeltaDir,{create:true});
 async function store(entry,blob){
  guard();let file=await backupFile(dir,entry.file);
  if(!file){
   if(!blob||blob.size!==entry.size||await originalHash(blob)!==entry.sha256)throw Error('Нет корректного оригинала '+entry.article);
   await backupWriteFile(dir,entry.file,packBackup(blob));file=await backupFile(dir,entry.file);
  }
  await unpackBackup(file,entry);
 }
 let n=0;
 for(const m of metas){
  guard();await verifyLocalOriginal(m);
  const current=await dbRead('meta',m.key),blob=await dbRead('images',m.key);
  if(current?.sha256!==m.sha256||printSettingsKey(current)!==printSettingsKey(m))throw Error('Оригинал или настройки печати изменились '+m.article);
  const entry=backupEntry(current,blob,m.sha256),name=await originalDeltaName(m.key);
  const previousFile=await backupFile(index,name);
  const previous=previousFile?readDeltaRecord(JSON.parse(await previousFile.text())):null;
  if(previous&&previous.entry.key!==m.key)throw Error('Запись дополнения принадлежит другому артикулу');
  const effective=previous?mergeOriginalEntry(base.entries.get(m.key),previous,base.captured):base.entries.get(m.key);
  if(effective&&effective.sha256!==entry.sha256&&!(entry.previousHashes||[]).includes(effective.sha256))throw Error('В копии есть другая версия оригинала '+m.article);
  for(const p of priorVersions(entry)){
   const a=priorEntry(entry,p);let old=await dbRead('images',libraryArchiveKey(entry.client,entry.article,p.sha256));
   if(!old&&!await backupFile(dir,a.file)){const legacy=legacyBackupName(p);old=await unpackBackup(await backupFile(dir,legacy),{...a,file:legacy})}
   await store(a,old);
  }
  await store(entry,blob);guard();
  const record={format:'ozon-original-delta',version:1,date:new Date().toISOString(),entry};
  await backupWriteFile(index,name,new Blob([JSON.stringify(record)],{type:'application/json'}));
  const check=readDeltaRecord(JSON.parse(await (await backupFile(index,name)).text()));
  if(JSON.stringify(check)!==JSON.stringify(record))throw Error('Не подтверждена запись дополнения '+m.article);
  progress(++n,metas.length);
 }
 guard();return true;
}
window.fbsBackupOriginalChanges=backupOriginalChanges;
async function confirmOriginalBackup(c,metas){
 const guard=()=>{if(c!==ptClient()||window.backupRestoring)throw Error('Магазин изменился или идёт восстановление')};
 guard();
 for(const m of metas)await verifyLocalOriginal(m);
 try{if(!await navigator.storage?.persisted?.())await navigator.storage?.persist?.()}catch{}
 guard();
 const dlg=E('dialog','',document.body);dlg.className='fbsLibraryDialog';
 E('h3','Сохранение оригиналов',dlg);
 E('p','✓ В браузере сохранено и проверено: '+metas.length,dlg);
 const msg=E('p','Проверяем доступ к резервной папке…',dlg);msg.setAttribute('role','status');
 const controls=E('div','',dlg);controls.className='fbsActions';
 let running=false,result=false;
 const save=B(controls,'Разрешить запись и сохранить',()=>attempt(true));save.className='primary';
 const skip=B(controls,'Оставить пока только в браузере',()=>{if(!running&&confirm('Резервная копия не подтверждена. Оригиналы останутся только в браузере. Продолжить?'))dlg.close()});
 const done=new Promise(resolve=>dlg.addEventListener('close',()=>{dlg.remove();resolve(result)},{once:true}));
 dlg.addEventListener('cancel',e=>{e.preventDefault();if(!running)skip.click()});
 async function attempt(gesture){
  if(running)return;running=true;save.disabled=skip.disabled=true;
  try{
   guard();
   if(!backupFolder){
    if(!gesture){msg.textContent='Выберите папку резервной копии.';save.textContent='Выбрать папку и сохранить';return}
    await chooseBackupFolder();
    if(!backupFolder)throw Error('Папка не выбрана или не подтверждена. Проверьте настройки резервирования.');
   }else if(gesture){
    await ensureBackupPermission();
   }else if(await backupFolder.queryPermission({mode:'readwrite'})!=='granted'){
    msg.textContent='Нужно разрешение на запись. Нажмите кнопку ниже и подтвердите доступ.';return;
   }
   guard();const folder=backupFolder;
   msg.textContent='Сохраняем только новые или изменённые оригиналы: 0 / '+metas.length;
   await backupOriginalChanges(folder,metas,(n,total)=>{msg.textContent='Сохранено и проверено: '+n+' / '+total});guard();
   if(folder!==backupFolder)throw Error('Папка изменилась');
   $('backupStatus').textContent='Дополнение копии сохранено и проверено: '+metas.length+' оригиналов · '+folder.name;
   if(folder!==backupFolder)throw Error('Папка изменилась');
   result=true;dlg.close();
  }catch(e){msg.textContent='Оригиналы сохранены в браузере, но копия не подтверждена: '+e.message;save.textContent='Повторить сохранение копии'}
  finally{running=false;save.disabled=skip.disabled=false}
 }
 dlg.showModal();void attempt(false);
 const backed=await done;
 const notice=backed?'✓ Оригиналы сохранены в браузере и проверены в резервной копии: '+metas.length:'⚠ '+metas.length+' оригиналов сохранены в браузере, резервная копия не подтверждена. Используйте «Дополнить резервную копию».';
 originalBackupNotices.set(c,notice);return backed;
}
function attachOriginal(c,l,row,onSaved=()=>{},onError=()=>{}){
 const input=E('input','',row);input.type='file';input.accept='image/*';
 input.onchange=async()=>{
  const file=input.files[0],article=l.p.offer_id,k=key(c,article);
  if(!file||c!==ptClient()||window.backupRestoring||bindingOriginals.has(k))return;
  bindingOriginals.add(k);input.disabled=true;
  const guard=()=>{if(c!==ptClient()||window.backupRestoring)throw Error('Магазин изменился или идёт восстановление')};
  try{
   if(!file.size||!file.type.startsWith('image/'))throw Error('Выберите корректное изображение');
   const im=await createImageBitmap(file);im.close();guard();
   const prior=await dbRead('meta',k),old=await dbRead('images',k),sha=await originalHash(file);guard();if(prior?.mixedSet)throw Error('Редактируйте состав набора через базу оригиналов');
   if(old&&await originalHash(old)!==sha||prior?.sha256&&prior.sha256!==sha)throw Error('Этот артикул уже связан с другим оригиналом. Перезапись запрещена.');
   const cats=printCategories(c);
   let cat=cats.includes(prior?.category)?prior.category:categoryEvidence(c,article,cats);
   if(!cat){
    let entry=photoEntry(c,article);
    if(!entry?.model){try{entry=await getCardEntry(c,article)}catch{}}
    guard();const suggested=modelCategory(c,entry?.model,cats);
    cat=await choosePrintCategory(c,l,suggested,suggested?'По модели Ozon предложена категория «'+suggested+'». Проверьте её перед сохранением.':'');
   }
   if(!cat)return;guard();
   if(!printCategories(c).includes(cat))throw Error('Категория больше недоступна');
   const edit=await editPrintCrop(file,prior?.printCrop,'Обрезка · '+article,true);guard();if(edit===null)return;
   const color=await editPrintColor(file,prior?.printColor,'Цветокоррекция · '+article,edit.crop);guard();if(color===null)return;
   const meta={...(prior||{}),key:k,client:c,article,name:l.p.name,category:cat,filename:old&&prior?.filename?prior.filename:file.name,created:prior?.created??Date.now(),size:file.size,mime:file.type,sha256:sha,lastModified:file.lastModified,storage:'local',printColor:color,printCrop:edit.crop};
   const db=await openDb();guard();
   await new Promise((ok,no)=>{const tx=db.transaction(['meta','images'],'readwrite'),ms=tx.objectStore('meta'),bs=tx.objectStore('images'),r=ms.get(k);r.onsuccess=()=>{if(c!==ptClient()||window.backupRestoring||JSON.stringify(r.result??null)!==JSON.stringify(prior??null)){tx.abort();return}const b=imageGet(bs,k);b.onsuccess=()=>{if(c!==ptClient()||window.backupRestoring||!!b.result!==!!old){tx.abort();return}ms.put(meta);if(!old)imagePut(bs,file,k,sha)}};tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(tx.error||Error('Данные изменились. Повторите привязку.'))});
   guard();await confirmOriginalBackup(c,[meta]);guard();await refreshRegistry(c);show();setStatus(originalBackupNotices.get(c)+' · '+article);await onSaved();
  }catch(e){setStatus('Не удалось привязать оригинал: '+e.message);onError(e)}
  finally{bindingOriginals.delete(k);input.disabled=false;input.value=''}
 };
}
// Ozon card photos are for identification only, never for the print-source registry.

const PHOTO_STORE='ozon-card-photos-v1';
const photoCache=new Map(),photoPending=new Map(),photoJobs=new Map(),opaqueHosts=new Set();
let photoObserver,photoTimer,photoBusy=false,photoRefreshRun=null;
const photoId=(c,a)=>JSON.stringify([String(c),String(a)]);
const photoRoot=()=>new URL('./__ozon_card_photo__/',location.href).href;
const photoPrefix=c=>photoRoot()+'s-'+encodeURIComponent(String(c))+'/';
const photoBase=(c,a)=>photoPrefix(c)+'a-'+encodeURIComponent(String(a))+'/';
const photoMetaKey=(c,a)=>photoBase(c,a)+'meta.json';
function photoEntry(c,a){const v=photoCache.get(photoId(c,a));return v&&(v.cached||v.until>Date.now())?v:null}
function photoGuard(c,token){if(c!==viewClient||c!==ptClient()||window.backupRestoring||(token!==undefined&&token!==$('sellerToken').value.trim()))throw Error('Магазин изменился или идёт восстановление')}
async function photoDiskRead(c,a){
 try{
  if(!navigator.serviceWorker?.controller)return null;
  const store=await caches.open(PHOTO_STORE),response=await store.match(photoMetaKey(c,a));if(!response)return null;
  const m=await response.json();
  if(m.client!==c||m.article!==a||typeof m.url!=='string'||!m.url.startsWith(photoBase(c,a)+'image-')||!await store.match(m.url))return null;
  return {...m,cached:true};
 }catch{return null}
}
function photoDecode(url){
 return new Promise((ok,no)=>{const im=new Image();let timer=setTimeout(()=>{im.src='';no(Error('Время проверки фотографии истекло'))},18000);im.onload=()=>{clearTimeout(timer);if(im.naturalWidth&&im.naturalHeight)ok();else no(Error('Пустое изображение'))};im.onerror=()=>{clearTimeout(timer);no(Error('Фото не открывается'))};im.src=url});
}
async function photoResponse(remote){
 const host=new URL(remote).host;
 if(!opaqueHosts.has(host)){
  try{
   const r=await fetch(remote,{mode:'cors',credentials:'omit',cache:'reload',signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw Error('HTTP '+r.status);
   const blob=await r.blob();if(!blob.size)throw Error('Пустое фото');
   const im=await createImageBitmap(blob);let canvas;
   try{
    const scale=Math.min(1,1000/Math.max(im.width,im.height));canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(im.width*scale));canvas.height=Math.max(1,Math.round(im.height*scale));
    const x=canvas.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,canvas.width,canvas.height);x.drawImage(im,0,0,canvas.width,canvas.height);
    const jpeg=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',.86));if(!jpeg)throw Error('Не удалось создать миниатюру');
    return {response:new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}}),bytes:jpeg.size,opaque:false};
   }finally{im.close();if(canvas)canvas.width=canvas.height=1}
  }catch{}
 }
 const r=await fetch(remote,{mode:'no-cors',credentials:'omit',cache:'reload',signal:AbortSignal.timeout(20000)});
 if(r.type==='opaque'){opaqueHosts.add(host);return {response:r,bytes:null,opaque:true}}
 if(!r.ok)throw Error('HTTP '+r.status);
 return {response:r,bytes:null,opaque:false};
}
async function photoDiskSave(c,a,item,guard){
 if(!navigator.serviceWorker?.controller||!window.caches)throw Error('Кэш фотографий пока недоступен. Обновите страницу.');
 const store=await caches.open(PHOTO_STORE),metaKey=photoMetaKey(c,a);
 const oldResponse=await store.match(metaKey);let old=null;try{old=oldResponse?await oldResponse.json():null}catch{}
 const url=photoBase(c,a)+'image-'+Date.now()+'-'+Math.random().toString(36).slice(2);
 let committed=false;
 try{
  const packed=await photoResponse(item.url);guard();
  await store.put(url,packed.response);await photoDecode(url);guard();
  const entry={client:c,article:a,url,remoteUrl:item.url,model:item.model||'',updated:Date.now(),bytes:packed.bytes,opaque:packed.opaque,cached:true};
  await store.put(metaKey,new Response(JSON.stringify(entry),{headers:{'Content-Type':'application/json'}}));committed=true;
  // Old bytes stay available if downloading or validating the replacement failed.
  if(old?.url&&old.url!==url&&old.url.startsWith(photoBase(c,a)+'image-'))try{await store.delete(old.url)}catch{}
  return entry;
 }finally{if(!committed)try{await store.delete(url)}catch{}}
}
function selectCardPhoto(p){for(const v of [p?.primary_image,p?.images])for(const x of Array.isArray(v)?v:[v]){const u=typeof x==='string'?x:x?.url;if(typeof u==='string'&&/^https:\/\//i.test(u))return u}return ''}
async function readCardPhotos(call,articles){
 const d=await call('/v3/product/info/list',{offer_id:articles}),items=d.items??d.result?.items;
 if(!Array.isArray(items))throw Error('Неизвестный ответ фотографий Ozon');
 const wanted=new Set(articles),out=new Map();
 for(const x of items){const a=String(x.offer_id??'');if(wanted.has(a))out.set(a,{url:selectCardPhoto(x),model:String(x.model_info?.model_id??'')})}
 return out;
}

function paintPhoto(img,entry){
 if(!img.isConnected||img.dataset.fbsClient!==viewClient)return;
 const url=entry?.url||'',local=img.dataset.localPhoto||'';
 img.onerror=()=>{img.onerror=null;if(local&&img.getAttribute('src')!==local){img.src=local;img.title='Локальный оригинал · фото Ozon не загрузилось'}else{img.removeAttribute('src');img.alt='Нет фото';img.title='Фото недоступно'}};
 if(url){if(img.getAttribute('src')!==url){img.src=url}img.alt='Фото товара Ozon';img.title='Фото Ozon · нажмите для увеличения'}
 else if(local){img.src=local;img.alt='Локальный оригинал';img.title='Локальный оригинал · нажмите для увеличения'}
 else{img.removeAttribute('src');img.alt=entry?'Нет фото':'Фото…';img.title=entry?.error?'Не удалось получить фото Ozon; повтор при обновлении':'Фото карточки Ozon'}
}

function repaintPhotos(c,a){for(const img of document.querySelectorAll('#fbsSection img[data-fbs-article],.fbsBulkPicker img[data-fbs-article],.fbsBulkDialog img[data-fbs-article],.fbsLibraryDetail img[data-fbs-article]'))if(img.dataset.fbsClient===c&&img.dataset.fbsArticle===a){const entry=photoEntry(c,a);paintPhoto(img,entry);if(img.closest('.fbsLibraryDetail')&&entry?.url){img.hidden=false;const note=img.parentElement.querySelector('.fbsLibraryPhotoStatus');if(note)note.textContent=entry.cached?'Из кэша · '+time(entry.updated):'Фото Ozon'}}}
async function performPhotoBatch(c,articles,force){
 const out=new Map(),missing=[],previous=new Map(),token=$('sellerToken').value.trim();
 const guard=()=>photoGuard(c,token);
 function finish(a,entry,error=''){out.set(a,{entry,error});if(c===viewClient&&c===ptClient()&&entry){photoCache.set(photoId(c,a),entry);repaintPhotos(c,a)}}
 for(const a of articles){
  const mem=photoEntry(c,a),disk=mem?.cached?mem:await photoDiskRead(c,a),prior=disk||mem;
  if(prior)previous.set(a,prior);
  if(!force&&prior){finish(a,prior,prior.error||'');continue}
  missing.push(a);
 }
 if(!missing.length)return out;
 let found=new Map(),apiError='';
 try{
  guard();if(!token)throw Error('Подключите Ozon Seller');
  const call=(path,body)=>{guard();return catalogApi(path,body,{client:c,key:token},AbortSignal.timeout(60000))};
  async function load(part){try{return await readCardPhotos(call,part)}catch(e){if(/HTTP 404/.test(e.message)&&part.length>1){const mid=Math.floor(part.length/2);return new Map([...await load(part.slice(0,mid)),...await load(part.slice(mid))])}if(/HTTP 404/.test(e.message)&&part.length===1)return new Map();throw e}}
  found=await load(missing);guard();
 }catch(e){apiError=e.message}
 let cursor=0;
 async function worker(){
  while(cursor<missing.length){
   const a=missing[cursor++],prior=previous.get(a),item=found.get(a);
   try{guard();if(apiError)throw Error(apiError);if(!item?.url)throw Error('Ozon не вернул главное фото');
    const entry=await photoDiskSave(c,a,item,guard);finish(a,entry);
   }catch(e){
    // Do not discard a previously verified cached image, even on quota/network errors.
    const fallback=prior?.cached?prior:item?.url?{url:item.url,model:item.model||'',until:Date.now()+300000,cached:false,error:e.message}:prior||{url:'',model:'',until:Date.now()+60000,error:e.message};
    finish(a,fallback,e.message);
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(3,missing.length)},worker));return out;
}
async function loadPhotoEntries(c,articles,force=false){
 const ids=[...new Set(articles.map(String))],wait=[],todo=[];
 for(const a of ids){const k=photoId(c,a),job=photoJobs.get(k);
  if(job)wait.push([a,force?job.then(()=>loadPhotoEntries(c,[a],true)).then(m=>m.get(a)):job]);
  else todo.push(a);
 }
 if(todo.length){
  const batch=performPhotoBatch(c,todo,force).catch(e=>new Map(todo.map(a=>[a,{entry:photoEntry(c,a),error:e.message}])));
  for(const a of todo){
   const k=photoId(c,a),job=batch.then(m=>m.get(a)).finally(()=>{if(photoJobs.get(k)===job)photoJobs.delete(k)});
   photoJobs.set(k,job);wait.push([a,job]);
  }
 }
 return new Map(await Promise.all(wait.map(async([a,p])=>[a,await p])));
}
function enqueuePhoto(c,a){
 if(c!==viewClient||c!==ptClient()||photoEntry(c,a))return;
 photoPending.set(photoId(c,a),{c,a});
 if(!photoBusy){clearTimeout(photoTimer);photoTimer=setTimeout(flushPhotos,80)}
}
async function flushPhotos(){
 if(photoBusy)return;photoBusy=true;
 try{
  while(photoPending.size){
   const c=viewClient,batch=[];
   for(const [k,v] of photoPending){photoPending.delete(k);if(v.c===c&&c===ptClient()&&!photoEntry(c,v.a))batch.push(v.a);if(batch.length===24)break}
   if(batch.length)await loadPhotoEntries(c,batch);
  }
 }finally{photoBusy=false;if(photoPending.size){clearTimeout(photoTimer);photoTimer=setTimeout(flushPhotos,1000)}}
}
async function getCardEntry(c,a,force=false){
 const result=(await loadPhotoEntries(c,[a],force)).get(String(a));
 if(force&&result?.error)throw Error(result.error);
 return result?.entry||{url:'',model:'',error:'Фото недоступно'};
}
async function storedPhotoArticles(c){
 const store=await caches.open(PHOTO_STORE),prefix=photoPrefix(c),suffix='/meta.json';
 return (await store.keys()).map(r=>r.url).filter(u=>u.startsWith(prefix+'a-')&&u.endsWith(suffix)).map(u=>decodeURIComponent(u.slice(prefix.length+2,-suffix.length)));
}
async function refreshAllPhotos(){
 if(photoRefreshRun){photoRefreshRun.stop=true;$('fbsPhotoStatus').textContent='Останавливаем после текущих фотографий…';return}
 const c=viewClient;if(!c||c!==ptClient()||window.backupRestoring)return;
 const btn=$('fbsPhotoRefreshAll'),status=$('fbsPhotoStatus'),job={stop:false};photoRefreshRun=job;btn.disabled=true;
 try{
  if(!navigator.serviceWorker?.controller)throw Error('Обновите страницу, чтобы включить кэш миниатюр.');
  const stored=await storedPhotoArticles(c);photoGuard(c);
  const articles=[...new Set([...stored,...records.filter(p=>p.status==='awaiting_packaging').flatMap(p=>p.products.map(x=>String(x.offer_id)))])];
  if(!articles.length){status.textContent='Нет сохранённых фотографий и активных заказов';return}
  if(!$('sellerToken').value.trim())throw Error('Подключите Ozon Seller');
  if(!confirm('Обновить '+articles.length+' миниатюр? Сохранённые фото и активные заказы текущего магазина. Потребуется интернет.'))return;
  btn.disabled=false;btn.textContent='Остановить обновление';
  let done=0,failed=0,updated=0;
  for(let offset=0;offset<articles.length&&!job.stop;offset+=12){
   photoGuard(c);const part=articles.slice(offset,offset+12);status.textContent='Обновляем '+(done+1)+'–'+(done+part.length)+' из '+articles.length+'…';
   const result=await loadPhotoEntries(c,part,true);photoGuard(c);
   for(const a of part){done++;const v=result.get(a);if(v?.error||!v?.entry?.cached)failed++;else updated++}
  }
  status.textContent=(job.stop?'Остановлено. ':'Готово. ')+'Обновлено '+updated+' из '+articles.length+' · Ошибок '+failed+(failed?' · Старые сохранённые фото оставлены.':'');
 }catch(e){status.textContent='Не удалось завершить обновление: '+e.message}
 finally{photoRefreshRun=null;btn.disabled=false;btn.textContent='Обновить все миниатюры'}
}
function showCardPhoto(c,article,hasLocal){
 if(c!==ptClient()||c!==viewClient||document.querySelector('.fbsPhotoDialog[open]'))return;
 const dlg=E('dialog','',document.body);dlg.className='fbsPhotoDialog';dlg.setAttribute('aria-label','Фото товара Ozon');
 const head=E('div','',dlg);head.className='fbsPhotoHeading';E('strong','Первый слайд карточки',head);B(head,'Закрыть ×',()=>dlg.close());
 const caption=E('p','Артикул '+article,dlg),refresh=B(dlg,'↻ Обновить миниатюру',()=>load(true)),msg=E('p','Загружаем фото…',dlg),im=E('img','',dlg);im.alt='Первый слайд карточки Ozon';im.hidden=true;let localUrl='',closed=false;
 dlg.addEventListener('close',()=>{closed=true;if(localUrl)URL.revokeObjectURL(localUrl);dlg.remove()},{once:true});
 dlg.showModal();
 const active=()=>!closed&&dlg.open&&c===ptClient()&&c===viewClient;
 async function fallback(){
  if(!active())return;im.onerror=null;im.hidden=true;
  if(hasLocal){try{const blob=await dbRead('images',key(c,article));if(!active())return;if(blob){if(localUrl)URL.revokeObjectURL(localUrl);localUrl=URL.createObjectURL(blob);im.alt='Локальный оригинал';msg.textContent='Фото Ozon недоступно. Показан локальный оригинал, а не слайд карточки.';im.onerror=()=>{im.hidden=true;msg.textContent='Изображение не удалось открыть.'};im.src=localUrl;im.hidden=false;return}}catch{}}
  if(active())msg.textContent='Первый слайд Ozon недоступен. Проверьте подключение и повторите попытку.';
 }
 async function load(force=false){
  if(!active()||refresh.disabled)return;refresh.disabled=true;
  if(force)msg.textContent='Обновляем фото из Ozon…';
  try{
   const entry=await getCardEntry(c,article,force);if(!active())return;
   if(!entry.url){await fallback();return}
   msg.textContent=entry.cached?(force?'Миниатюра обновлена · ':'Сохранённое фото · ')+time(entry.updated):'Фото Ozon · не сохранено в кэше'+(entry.error?' ('+entry.error+')':'');
   im.onerror=()=>{fallback()};im.src=entry.url;im.hidden=false;
  }catch(e){if(active()){const old=photoEntry(c,article);if(old?.url){im.onerror=()=>{fallback()};im.src=old.url;im.hidden=false;msg.textContent='Обновление не удалось: '+e.message+(old.cached?' · Показано прежнее сохранённое фото.':' · Показано доступное фото без сохранения.')}else{await fallback();if(active())msg.textContent+=' · '+e.message}}}
  finally{refresh.disabled=false}
 }
 load();
}
function thumb(parent,c,article,hasLocal=true){
 const img=E('img','',parent);img.className='fbsThumb';img.alt='Фото…';img.loading='lazy';img.dataset.fbsClient=c;img.dataset.fbsArticle=article;img.style.cursor='pointer';
 img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-label','Открыть главное фото товара '+article);img.onclick=e=>{e.preventDefault();e.stopPropagation();showCardPhoto(c,article,hasLocal)};img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();showCardPhoto(c,article,hasLocal)}};
 paintPhoto(img,photoEntry(c,article));
 if(!photoEntry(c,article)){
  if(typeof IntersectionObserver==='function'){if(!photoObserver)photoObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){const el=entry.target;photoObserver.unobserve(el);if(el.isConnected)enqueuePhoto(el.dataset.fbsClient,el.dataset.fbsArticle)}},{rootMargin:'250px'});photoObserver.observe(img)}
  else enqueuePhoto(c,article);
 }
 if(hasLocal&&!photoEntry(c,article)?.url)dbRead('images',key(c,article)).then(blob=>{if(blob&&img.isConnected&&c===viewClient){const url=URL.createObjectURL(blob);thumbUrls.push(url);img.dataset.localPhoto=url;if(!photoEntry(c,article)?.url||!img.getAttribute('src'))paintPhoto(img,photoEntry(c,article)?.url?null:photoEntry(c,article))}}).catch(()=>{});
}

function layoutButton(parent,c,items,repeat=false){
 if(!repeat&&items.length&&items.every(l=>smallLayoutRule(l.r))){smallQueueButton(parent);return}

 const button=B(parent,repeat?'Повторить раскладку':'Сформировать раскладку',async()=>{
  if(button.disabled)return;button.disabled=true;
  const dlg=E('dialog','',document.body);dlg.style='width:min(92vw,720px);max-height:85vh;overflow:auto;background:#20232e;color:#eef0fa;border:1px solid #555;border-radius:12px;padding:16px';
  const urls=[];let stopped=false;
  B(dlg,'Закрыть',()=>dlg.close());const status=E('p','Подготовка оригиналов…',dlg);
  dlg.addEventListener('close',()=>{stopped=true;for(const u of urls)URL.revokeObjectURL(u);dlg.remove();button.disabled=false},{once:true});
  dlg.showModal();E('small','После изменения оригинала закройте это окно и сформируйте раскладку заново. Сохранённые листы не изменяются.',dlg);
  try{
   if(typeof window.stickerRenderFbs!=='function')throw Error('Обновите страницу для загрузки механизма раскладки');
   let n=0;const dpi=smallDpi();
   for(const l of items){
    if(stopped||c!==ptClient())break;
    const original=await smallReadOriginal(c,l.p.offer_id);
    const count=(repeat?l.p.quantity:l.left)*l.r.pack;
    await renderArticle(c,original,l.r,count,async(b,i)=>{
     if(stopped||c!==ptClient())throw Error('Раскладка остановлена');
     const url=URL.createObjectURL(b);urls.push(url);n++;
     const box=E('div','',dlg);E('p',l.p.offer_id+' · лист '+i+' · '+l.r.sheet+' · '+l.r.paper+' · '+dpi+' DPI',box);
     const im=E('img','',box);im.src=url;im.classList.add('fbsSheetPreview');im.style.maxHeight='420px';
     const dimensions=E('small','',box);im.addEventListener('load',()=>{dimensions.textContent='Размер PNG: '+im.naturalWidth+' × '+im.naturalHeight+' px · '+dpi+' DPI'},{once:true});
     B(box,'Положение и масштаб оригинала',()=>quickOriginal(c,{article:l.p.offer_id,name:l.p.name}));
     const a=E('a','Сохранить PNG',box);a.href=url;a.download=l.p.offer_id+'_'+l.post.posting_number+'_'+i+'.png';a.style='display:block;padding:12px;color:#b8afff';
     status.textContent='Подготовлено листов: '+n+' · '+dpi+' DPI';
    },{dpi,...(smallLayoutRule(l.r)?{cut:articleCut(original.meta)}:{})});
    }
    if(!stopped)status.textContent='Готово: '+n+' листов. Статусы печати не изменены.';
  }catch(e){if(!stopped)status.textContent='Ошибка: '+e.message+' · готовые листы ниже, если есть.'}
 });
}

// FBS 10×7: one reusable A4 layout for each original and cut mode.
let smallPanel=null,smallRun=null,smallDbPromise,smallMessage='',smallMessageClient='';
const smallCutKey=c=>'fbsSmallCut:v1:'+c;
function smallEnabled(r){return r?.smallLabels===true||(r?.smallLabels===undefined&&r?.sheet==='A4'&&r?.perSheet>1)}
function smallLayoutRule(r){return validRule(r)&&smallEnabled(r)&&r.sheet==='A4'&&r.perSheet>1&&typeof window.stickerFbsGrid==='function'&&!!window.stickerFbsGrid(r)}
function smallRule(r){return smallLayoutRule(r)&&!r.mixedSet&&r.pack%r.perSheet===0}
function smallRuleReason(r){if(!smallLayoutRule(r))return 'Нужна многоместная раскладка А4: проверьте размеры и количество на листе.';return 'Комплект содержит неполный лист. Откройте очередь мелких наклеек и выберите «Сформировать без лишних наклеек».'}
function smallRuleKey(r){return JSON.stringify([r.sheet,r.width,r.height,r.orientation,r.pack,r.perSheet,r.paper,smallEnabled(r)])}
function smallCut(c){return 'white'}

const epsonJournalKey=c=>'fbsEpsonJournal:v1:'+c;
function epsonJournal(c){const raw=localStorage.getItem(epsonJournalKey(c));if(raw===null)return [];const v=JSON.parse(raw);if(!Array.isArray(v)||v.some(j=>!j||!Array.isArray(j.lines)||j.lines.some(a=>!a||typeof a.key!=='string'||!Number.isSafeInteger(a.target)||a.target<1)))throw Error('История Epson повреждена. Печать остановлена до проверки данных.');return v}
// Split jobs must agree on every order allocation and contain distinct physical sheet IDs.
function epsonPartInfo(j){
 if(!j||j.manual||typeof j.partyId!=='string'||!j.partyId||typeof j.article!=='string'||!j.article||
    !Number.isSafeInteger(j.totalRows)||j.totalRows<1||j.totalRows>200||
    !Number.isSafeInteger(j.copies)||j.copies<1||j.copies>50||j.copies>j.totalRows||
    !Array.isArray(j.rowIds)||j.rowIds.length!==j.copies||new Set(j.rowIds).size!==j.copies||
    j.rowIds.some(id=>!Number.isSafeInteger(id)||id<1||id>200)||!Array.isArray(j.lines)||!j.lines.length)return null;
 const seen=new Set(),alloc=[];let total=0;
 for(const l of j.lines){
  if(typeof l.key!=='string'||!l.key||seen.has(l.key)||!Number.isSafeInteger(l.target)||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.target<l.quantity)return null;
  const p=planLine(l.quantity,l.rule);if(!p)return null;
  seen.add(l.key);total+=p.sheets;alloc.push([l.key,l.target,l.quantity,smallRuleKey(l.rule)]);
 }
 if(total!==j.totalRows)return null;
 return {group:JSON.stringify([j.partyId,j.article]),signature:JSON.stringify([j.totalRows,alloc.sort((a,b)=>a[0].localeCompare(b[0]))])};
}
function epsonPartGroups(journal){
 const groups=new Map();
 for(const j of journal){
  if(j.manual||!['accepted','uncertain','printed'].includes(j.status)||(!j.rowIds&&!j.totalRows))continue;
  const key=JSON.stringify([j.partyId,j.article]),info=epsonPartInfo(j);
  let group=groups.get(key);
  if(!group){group={first:j,signature:info?.signature,rows:new Map(),invalid:false};groups.set(key,group)}
  if(!info||group.signature!==info.signature){group.invalid=true;continue}
  for(const id of j.rowIds){if(group.rows.has(id))group.invalid=true;else group.rows.set(id,j.status)}
  if(group.rows.size>j.totalRows)group.invalid=true;
 }
 return groups;
}
function epsonPartComplete(group,printedOnly=false){
 return !!group&&!group.invalid&&group.rows.size===group.first.totalRows&&[...group.rows.values()].every(s=>printedOnly?s==='printed':s==='accepted'||s==='printed');
}
function epsonAcceptedTargets(journal){
 const targets=new Map();
 const add=j=>{for(const l of j.lines){const old=targets.get(l.key);if(!old||old.target<l.target)targets.set(l.key,l)}};
 for(const j of journal){
  if(j.manual||!['accepted','printed'].includes(j.status)||j.rowIds||j.totalRows)continue;
  add(j);
 }
 for(const group of epsonPartGroups(journal).values())if(epsonPartComplete(group))add(group.first);
 return targets;
}
function epsonApplyAccepted(c){
 if(!c||c!==ptClient()||window.backupRestoring)return 0;
 const journal=epsonJournal(c),st=states(c),targets=epsonAcceptedTargets(journal);let changed=0;
 for(const l of targets.values())if((Number(st[l.key]?.printed)||0)<l.target){
  st[l.key]={printed:l.target,rule:l.rule,at:Date.now(),source:'epson-accepted'};changed++;
 }
 if(changed){localStorage.setItem(stateKey(c),JSON.stringify(st));scheduleAutoBackup()}
 return changed;
}
function epsonOutstanding(c,j,st=states(c)){if(j.manual)return j.status==='uncertain';return (j.status==='accepted'||j.status==='uncertain'||j.status==='printed')&&j.lines.some(l=>(Number(st[l.key]?.printed)||0)<l.target)}
function epsonBlocked(c,partyId=null){const st=states(c),keys=new Set();for(const j of epsonJournal(c))if((!partyId||partyId!==j.partyId)&&(epsonOutstanding(c,j,st)||j.status==='printed'))for(const l of j.lines)if((Number(st[l.key]?.printed)||0)<l.target)keys.add(l.key);return keys}
function epsonLineStatus(l,journal){
 if(!l.left)return 'printed';
 const matches=journal.filter(j=>['accepted','uncertain','printed'].includes(j.status)&&j.lines.some(a=>a.key===l.key&&Number(a.target)>l.done));
 if(matches.some(j=>j.status==='uncertain'))return 'uncertain';
 // Не разблокируем заказ, пока приняты не все части его тиража.
 const parts=epsonPartGroups(journal);
 if(matches.some(j=>(j.rowIds||j.totalRows)&&!epsonPartComplete(parts.get(JSON.stringify([j.partyId,j.article])))))return 'uncertain';
 if(matches.length)return 'accepted';
 return 'new';
}
function epsonNewLines(c){const journal=epsonJournal(c);return currentLines(c).filter(l=>epsonLineStatus(l,journal)==='new')}
function epsonSheetCounts(lines,journal){
 const count={new:0,accepted:0,uncertain:0,printed:0};
 const active=new Map(lines.filter(l=>l.left).map(l=>[l.key,l])),handled=new Set();
 for(const group of epsonPartGroups(journal).values()){
  const first=group.first;
  if(group.invalid||!first.lines?.length)continue;
  const parts=first.lines.map(a=>active.get(a.key));
  if(parts.some((l,i)=>!l||handled.has(l.key)||first.lines[i].target!==l.done+l.left)||
     sum(parts,l=>l.plan?.sheets||0)!==first.totalRows)continue;
  for(const l of parts)handled.add(l.key);
  count.new+=first.totalRows-group.rows.size;
  for(const state of group.rows.values())count[['accepted','printed'].includes(state)?state:'uncertain']++;
 }
 for(const l of lines){
  count.printed+=l.done?planLine(l.done,l.r)?.sheets||0:0;
  if(l.left&&!handled.has(l.key))count[epsonLineStatus(l,journal)]+=l.plan?.sheets||0;
 }
 return count;
}
function epsonQueueDiagnostic(c){
 const journal=epsonJournal(c),lines=currentLines(c).filter(l=>l.post.status==='awaiting_packaging'),dlg=E('dialog','',document.body);dlg.className='fbsLibraryDialog';
 E('h3','Почему заказ не в очереди?',dlg);B(dlg,'Закрыть',()=>dlg.close());
 const names={new:'Ожидает печати',accepted:'Принято Epson (часть тиража)',uncertain:'Статус отправки неизвестен',printed:'Напечатано'};
 for(const l of lines){
  const state=epsonLineStatus(l,journal),row=E('div','',dlg);row.className='fbsLine';
  E('strong',l.p.offer_id+' · '+l.post.posting_number,row);
  E('p',names[state]+' · осталось '+l.left+' компл.',row);
  if(state==='new'&&!l.ready)E('small',l.problem||'Нет оригинала или правила',row);
  else if(state==='new'&&!smallLayoutRule(l.r))E('small',smallRuleReason(l.r),row);
  else if(state==='new')E('small',smallRule(l.r)?'Включён в подготовку мелких наклеек':'В очереди. Неполный лист формируется при печати.',row);
  for(const j of journal.filter(j=>['accepted','uncertain','printed'].includes(j.status)&&j.lines.some(a=>a.key===l.key&&Number(a.target)>l.done)))E('small','История: '+time(j.at)+' · принтер №'+j.printer+' · '+names[j.status==='printed'?'accepted':j.status],row);
 }
 dlg.addEventListener('close',()=>dlg.remove(),{once:true});dlg.showModal();
}
const epsonImageKey=(c,id)=>JSON.stringify(['epson-history',c,id]);
function epsonWrite(c,list,backup=true){localStorage.setItem(epsonJournalKey(c),JSON.stringify(list));if(backup)try{scheduleAutoBackup()}catch{}}
function epsonUpdate(c,id,patch,backup=true){const list=epsonJournal(c),j=list.find(x=>x.id===id);if(!j)throw Error('Запись Epson не найдена');Object.assign(j,patch);epsonWrite(c,list,backup);if(patch.status==='accepted')epsonApplyAccepted(c)}
async function epsonDeleteImage(c,id){const db=await smallCacheDb();return new Promise((ok,no)=>{const t=db.transaction('sheets','readwrite');t.objectStore('sheets').delete(epsonImageKey(c,id));t.oncomplete=()=>ok();t.onerror=t.onabort=()=>no(t.error||Error('Не удалось очистить архив'))})}
// Keep the original submission and its preview for later reprints; no automatic history deletion.
async function epsonRemember(c,lines,row,route,jpeg,copies,dpi,guard,printer=epsonDefaults[route],part=null,locked=false){
 // Serialize check-and-record when two tabs share one shop.
 if(!locked&&navigator.locks?.request)return navigator.locks.request('ozon-epson:'+c,()=>epsonRemember(c,lines,row,route,jpeg,copies,dpi,guard,printer,part,true));
 if(!Number.isSafeInteger(copies)||copies<1||copies>50)throw Error('Допустимо 1–50 копий в задании');
 const j={...part,id:crypto.randomUUID(),at:Date.now(),article:row.article,sheet:row.sheet,route,printer,copies,dpi,status:'uncertain',lines:lines.map(l=>({key:l.key,posting:l.post.posting_number,target:l.done+l.left,quantity:l.left,rule:l.r}))};
 if(part&&!part.manual&&!epsonPartInfo(j))throw Error('Некорректное распределение листов по заказам');
 guard();
 await smallCacheWrite(epsonImageKey(c,j.id),{blob:jpeg});guard();
 const blocked=epsonBlocked(c,part?.partyId),latest=currentLines(c).filter(l=>lines.some(x=>x.key===l.key));
 const history=epsonJournal(c),info=part&&!part.manual?epsonPartInfo(j):null;
 const collision=part&&history.some(x=>x.partyId===part.partyId&&x.status!=='released'&&(x.rowIds?.some(id=>part.rowIds.includes(id))||info&&x.article===j.article&&epsonPartInfo(x)?.signature!==info.signature));
 if(collision||lines.some(l=>blocked.has(l.key))||groupSnapshot(latest)!==groupSnapshot(lines)){await epsonDeleteImage(c,j.id);throw Error('Заказ уже отправлен или изменился. Обновите очередь.')}
 try{epsonWrite(c,[j,...epsonJournal(c)])}catch(e){await epsonDeleteImage(c,j.id);throw e}
 return j;
}
function confirmEpsonSheets(c,j){
 const list=epsonJournal(c),current=list.find(x=>x.id===j.id);
 if(!current||current.status!==j.status||current.status==='released')throw Error('Статус изменился. Обновите историю.');
 current.status='printed';current.printedAt=Date.now();epsonWrite(c,list);
 if(current.manual)return 'Ручная печать подтверждена.';
 if(current.rowIds||current.totalRows){
  const group=epsonPartGroups(list).get(JSON.stringify([current.partyId,current.article]));
  if(!group||group.invalid)return 'Некорректная история частей тиража. Заказы не закрыты автоматически.';
  if(!epsonPartComplete(group,true))return 'Подтверждена часть тиража. Осталось подтвердить '+(current.totalRows-[...group.rows.values()].filter(s=>s==='printed').length)+' листов.';
 }
 const st=states(c);
 for(const l of current.lines)if((Number(st[l.key]?.printed)||0)<l.target)st[l.key]={printed:l.target,rule:l.rule,at:Date.now()};
 localStorage.setItem(stateKey(c),JSON.stringify(st));scheduleAutoBackup();
 return 'Отмечено напечатанным.';
}
function isEpsonDuplicate(response,data){return Number(response?.status)===409&&data?.code==='DUPLICATE_PRINT'}
function epsonPendingRows(rows,accepted,uncertain){
 const blockedArticles=new Set(rows.filter(r=>uncertain.has(r.id)).map(r=>r.article));
 return {blockedArticles,pending:rows.filter(r=>!accepted.has(r.id)&&!uncertain.has(r.id)&&!blockedArticles.has(r.article))};
}
// Diagnostic data contains no request bodies or arbitrary server messages.
function epsonTransferInfo(stage,reason,transfer={},httpStatus=null,workerCode=null){
 const num=n=>Number.isSafeInteger(n)&&n>=0?n:null;
 return {stage:['upload','response','status-check'].includes(stage)?stage:'prepare',
 reason:['started','awaiting-response','accepted','network','timeout','abort','send-error','http','invalid-response','duplicate','rejected'].includes(reason)?reason:'unconfirmed',
 loaded:num(transfer?.loaded),total:num(transfer?.total),uploaded:transfer?.uploaded===true,elapsedMs:num(transfer?.elapsedMs),
 httpStatus:Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599?httpStatus:null,
 workerCode:typeof workerCode==='string'&&/^[A-Z][A-Z_]{1,47}$/.test(workerCode)?workerCode:null,at:num(transfer?.at)??Date.now()};
}
function epsonTransient(error){return ['network','timeout'].includes(error?.transferReason)||[408,429,500,502,503,504].includes(error?.httpStatus)}
function epsonRecoveryAction(status,http){
 if(status==='accepted'||status==='printed')return 'accepted';
 if(http===401||http===403)return 'auth';
 if(http===404||http===200)return 'hold';
 return 'wait';
}
function validateEpsonReply(response,data,printer,real=true,requestId,copies){
 if(real&&isEpsonDuplicate(response,data)){const err=Error('Worker обнаружил возможный дубль (409 DUPLICATE_PRINT). Требуется сверка прежнего задания.');err.code='DUPLICATE_PRINT';err.httpStatus=409;throw err}
 if(!response.ok||data?.status!==(real?'submitted':'preview')||String(data?.printer)!==String(printer)||
    (copies!=null&&data?.copies!=null&&Number(data.copies)!==copies)||
     (real&&(!String(data?.jobId||'').trim()||(data.requestId&&requestId&&data.requestId!==requestId))))
  {const err=Error([data?.stage,data?.error,data?.message,data?.code,data?.status,'HTTP Worker '+response.status,'Принтер или приём не подтверждены. Проверьте Epson.'].filter(Boolean).join(' · '));err.httpStatus=response.status;err.workerCode=data?.code;throw err;}
}
window.validateEpsonReply=validateEpsonReply;

function epsonUpload(form,password,meter,info,onUploaded=()=>{}){
 meter.max=100;meter.value=0;
 return new Promise((resolve,reject)=>{
        const xhr=new XMLHttpRequest(),start=performance.now();let last=start,lastBytes=0,speed=0,uploaded=false,loaded=0,total=null;
         const transfer=()=>({loaded,total,uploaded,elapsedMs:Math.round(performance.now()-start)});
        const fmt=n=>n>=1048576?(n/1048576).toFixed(2)+' МБ':(n/1024).toFixed(1)+' КБ';
        const elapsed=()=>Math.floor((performance.now()-start)/1000)+' с';
        const timer=setInterval(()=>{if(uploaded)info.textContent='Файл передан браузером · ожидание ответа сервера · '+elapsed();else if(performance.now()-last>2000)info.textContent=fmt(lastBytes)+' · ожидание сети · '+elapsed()},1000);
        const finish=()=>clearInterval(timer);
        xhr.open('POST','https://ozon-epson-print.purgenpurga.workers.dev/api/ozon/print');
        xhr.timeout=120000;xhr.setRequestHeader('Authorization','Basic '+btoa('admin:'+password));
        xhr.upload.onprogress=e=>{loaded=e.loaded;if(e.lengthComputable)total=e.total;const now=performance.now(),dt=(now-last)/1000;if(dt>=.25){speed=(e.loaded-lastBytes)/dt;last=now;lastBytes=e.loaded}const pct=e.lengthComputable?Math.min(100,Math.floor(e.loaded/e.total*100)):null;if(pct===null)meter.removeAttribute('value');else meter.value=pct;info.textContent=(pct===null?'':pct+'% · ')+fmt(e.loaded)+(e.lengthComputable?' / '+fmt(e.total):'')+' · '+fmt(speed)+'/с · '+elapsed()};
        xhr.upload.onload=e=>{uploaded=true;if(e.lengthComputable){loaded=e.loaded;total=e.total}meter.value=100;info.textContent='Загрузка завершена · ожидание ответа сервера';onUploaded(transfer())};
        xhr.onload=()=>{finish();resolve({ok:xhr.status>=200&&xhr.status<300,status:xhr.status,text:async()=>xhr.responseText,transfer:transfer()})};
        const fail=reason=>{finish();info.textContent=reason==='timeout'?'Истекло время ожидания · проверяем задание':'Связь прервана · проверяем задание';const err=Error(reason==='timeout'?'Истекло время ожидания ответа Worker':'Ответ сервера не получен');err.transferReason=reason;err.transfer=transfer();reject(err)};
         xhr.onerror=()=>fail('network');xhr.ontimeout=()=>fail('timeout');xhr.onabort=()=>fail('abort');
         try{xhr.send(form)}catch(e){fail('send-error')}
       });
}
function epsonRemoteStatus(value){
 const code=String(value||'').trim().toLowerCase().slice(0,80);
 if(code==='completed')return {label:'Печать завершена по данным Epson',color:'#74dba4',kind:'completed'};
 if(['error','failed','aborted','cancelled','canceled'].includes(code))return {label:code==='cancelled'||code==='canceled'?'Печать отменена':'Ошибка печати',color:'#ff8a8a',kind:'error'};
 if(['pending','queued','waiting','held','paused'].includes(code))return {label:'Ожидает печати / приостановлено',color:'#ffbd70',kind:'waiting'};
 if(['printing','processing','in_progress','in-progress'].includes(code))return {label:'В процессе печати',color:'#86b5ff',kind:'printing'};
 if(['submitted','accepted','sent'].includes(code))return {label:'Отправлено на принтер',color:'#86b5ff',kind:'sent'};
 return {label:code?'Статус Epson: '+code:'Статус Epson не получен',color:'#ffbd70',kind:'unknown'};
}
function epsonHistoryState(j){
 if(j.status==='released')return {label:'Возвращено в очередь',color:'#ffbd70',kind:'released'};
 if(j.remotePrint?.status)return epsonRemoteStatus(j.remotePrint.status);
 if(j.status==='printed')return {label:'Напечатано (отмечено вручную)',color:'#74dba4',kind:'manual'};
 if(j.status==='accepted')return {label:'Принято Epson · результат не проверен',color:'#86b5ff',kind:'sent'};
 return {label:'Статус отправки неизвестен',color:'#ffbd70',kind:'unknown'};
}
function epsonHistoryMatches(j,query){
 const hay=[j.article,j.jobId,j.id,...j.lines.map(l=>l.posting)].map(x=>String(x||'').toLowerCase()).join(' ');
 return String(query||'').trim().toLowerCase().split(/\s+/).filter(Boolean).every(q=>hay.includes(q));
}
function epsonCanCheck(j){return ['accepted','uncertain'].includes(j.status)||j.status==='printed'&&!!j.jobId}
async function epsonReconcile(c,j,suppliedPassword,deferBackup=false){
 const sellerToken=$('sellerToken').value.trim();
 const password=suppliedPassword||epsonSavedPassword()||prompt('Пароль администратора Worker');if(!password)throw Error('Проверка отменена');
 try{
 const res=await fetch('https://ozon-epson-print.purgenpurga.workers.dev/api/ozon/status?requestId='+encodeURIComponent(j.id),{headers:{Authorization:'Basic '+btoa('admin:'+password)},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!res.ok){const err=Error('Сервер не подтвердил задание (HTTP '+res.status+'). Повтор не разрешён автоматически.');err.httpStatus=res.status;throw err;}
 const data=await res.json(),e=data.entry;
 if(!e||e.requestId!==j.id||String(e.printer)!==String(j.printer)||(e.copies!=null&&Number(e.copies)!==j.copies))throw Error('Запись сервера не совпадает с заданием');
 if(c!==ptClient()||sellerToken!==$('sellerToken').value.trim()||window.backupRestoring)throw Error('Магазин изменился или идёт восстановление');
 const latest=epsonJournal(c).find(x=>x.id===j.id);
 if(!latest||latest.status!==j.status)throw Error('Статус изменился');
 if(latest.jobId&&e.jobId&&String(latest.jobId)!==String(e.jobId))throw Error('ID задания Epson не совпадает');
 const patch={remoteCheckedAt:Date.now(),workerStatus:typeof e.status==='string'&&/^[a-z_]{1,32}$/.test(e.status)?e.status:null,remoteCheckHttp:res.status};
 const http=Number(data.epsonHttpStatus),remote=data.epson;
 const code=typeof remote?.status==='string'?remote.status.trim().toLowerCase().slice(0,80):'';
 if(http>=200&&http<300&&code){
  patch.remotePrint={status:code,checkedAt:patch.remoteCheckedAt};
  if(typeof remote.updateDate==='string')patch.remotePrint.updateDate=remote.updateDate.slice(0,80);
 }else patch.remoteCheckError='Epson не вернул статус'+(http?' (HTTP '+http+')':'');
 if(patch.remotePrint)patch.remoteCheckError='';
 if(e.status==='submitted'&&String(e.jobId||'').trim()&&latest.status==='uncertain')Object.assign(patch,{status:'accepted',jobId:e.jobId,acceptedAt:Date.now()});
 else if(e.jobId)patch.jobId=e.jobId;
 epsonUpdate(c,j.id,patch,!deferBackup);
 return patch.remotePrint?epsonRemoteStatus(code).label:patch.remoteCheckError;
 }catch(err){
  if(c===ptClient()&&sellerToken===$('sellerToken').value.trim()&&!window.backupRestoring){try{const current=epsonJournal(c).find(x=>x.id===j.id);if(current&&current.status===j.status)epsonUpdate(c,j.id,{remoteCheckedAt:Date.now(),remoteCheckHttp:err.httpStatus||null,remoteCheckError:err.httpStatus?'Проверка Worker: HTTP '+err.httpStatus:err.name==='TimeoutError'?'Истекло время проверки статуса':err instanceof TypeError?'Нет связи с Worker':'Не удалось подтвердить соответствие записи'},!deferBackup)}catch(_){}}
  throw err;
 }
}
let epsonHistoryOpen=null;
// A mixed set may contain different PNGs, so one article can have multiple Epson jobs.
function epsonHistoryScope(journal,id){
 const selected=journal.find(j=>j.id===id);if(!selected)return [];
 const part=epsonPartInfo(selected);if(!part)return [selected];
 return journal.filter(j=>{const p=epsonPartInfo(j);return j.id===id||p&&p.group===part.group&&p.signature===part.signature}).sort((a,b)=>Math.min(...a.rowIds)-Math.min(...b.rowIds)||a.at-b.at);
}
// One card per verified print run, never merge unrelated orders or retries.
function epsonHistoryCards(matches,journal){
 const groups=new Map();
 for(const j of matches){
  const part=epsonPartInfo(j),k=part?JSON.stringify(['part',part.group,part.signature]):JSON.stringify(['job',j.id]);
  if(!groups.has(k))groups.set(k,j);
 }
 return [...groups.values()].map(j=>{
  const scope=epsonHistoryScope(journal,j.id),part=epsonPartInfo(j),active=scope.filter(x=>['accepted','uncertain','printed'].includes(x.status));
  const group=part?epsonPartGroups(scope).get(part.group):null;
  const valid=!!group&&!group.invalid;
  const total=valid?group.first.totalRows:part?null:j.copies;
  const accepted=valid?[...group.rows.values()].filter(x=>x==='accepted'||x==='printed').length:!part&&['accepted','printed'].includes(j.status)?j.copies:0;
  const uncertain=valid?[...group.rows.values()].filter(x=>x==='uncertain').length:!part&&j.status==='uncertain'?j.copies:0;
  return {id:j.id,scope,active,total,accepted,uncertain,invalid:!!part&&!valid,printers:[...new Set(active.map(x=>String(x.printer||epsonDefaults[x.route])))].sort()};
 });
}
function epsonPrinterPlan(batches,ids,mixedArticles){
 const loads=Object.fromEntries(ids.map(id=>[id,0])),groups=new Map(),assign=new Map();
 for(const batch of batches){const a=batch[0].article;if(mixedArticles.has(a))groups.set(a,(groups.get(a)||0)+batch.length)}
 const jobs=[];
 for(const batch of batches){const a=batch[0].article,mixed=mixedArticles.has(a);let kind=assign.get(a);
  if(!kind){kind=ids.reduce((x,y)=>loads[x]<=loads[y]?x:y);if(mixed){assign.set(a,kind);loads[kind]+=groups.get(a)}else loads[kind]+=batch.length}
  jobs.push({batch,kind});
 }
 return jobs;
}
function epsonHistoryDialog(c,onlyId=null){
 if(epsonHistoryOpen||!c)return;
 const d=E('dialog','',document.body);d.className='fbsLibraryDialog';epsonHistoryOpen=d;
 d.style.overflowX='hidden';d.style.overflowWrap='anywhere';
 const header=E('div','',d);header.className='fbsBulkHead';E('h3',onlyId?'Эскизы и действия · тираж':'История Epson',header);const close=B(header,'Закрыть ×',()=>d.close());
 E('small','Очередь закрывается при приёме задания. Статус Epson проверяется отдельно; повтор не меняет количество заказа.',d);
 let running=false,checking=false,stopCheck=false,urls=[],limit=30,renderVersion=0;
 const tools=E('div','',d);tools.className='fbsActions';
 const search=E('input','',tools);search.type='search';search.placeholder='Артикул или номер заказа';search.setAttribute('aria-label','Поиск в истории Epson');search.style='width:100%;min-width:0;box-sizing:border-box';search.hidden=!!onlyId;
 const all=B(tools,'Проверить статусы всех заданий',checkAll);all.hidden=!!onlyId&&epsonHistoryScope(epsonJournal(c),onlyId).length<2;
 const stop=B(tools,'Остановить проверку',()=>{stopCheck=true;stop.disabled=true});stop.hidden=true;
 const status=E('p','',d);status.setAttribute('role','status');status.style.overflowWrap='anywhere';
 const progress=E('progress','',d);progress.style.width='100%';progress.hidden=true;
 const summary=E('small','',d),body=E('div','',d);
 const more=B(d,'Показать ещё задания',()=>{limit+=30;refresh()});more.hidden=true;
 const valid=()=>d.open&&c===ptClient()&&c===viewClient&&!window.backupRestoring;
 const filtered=()=>{const journal=epsonJournal(c);return onlyId?epsonHistoryScope(journal,onlyId):journal.filter(j=>epsonHistoryMatches(j,search.value))};
 search.oninput=()=>{if(!running&&!checking){limit=30;refresh()}};
 async function checkAll(){
  if(running||checking||!valid())return;
  const jobs=filtered().filter(epsonCanCheck);
  if(!jobs.length){status.textContent='Нет заданий для проверки';return}
  const password=epsonSavedPassword()||prompt('Пароль администратора Worker');if(!password)return;
  checking=true;stopCheck=false;all.disabled=search.disabled=more.disabled=true;stop.hidden=false;stop.disabled=false;progress.hidden=false;progress.max=jobs.length;progress.value=0;
  let done=0,ok=0,failed=0,lastError='';
  try{
   for(const j of jobs){
    if(stopCheck||!valid())break;
    status.textContent='Проверяем '+(done+1)+' из '+jobs.length+' · '+j.article;
    let halt=false;
    try{const latest=epsonJournal(c).find(x=>x.id===j.id);if(!latest||!epsonCanCheck(latest))throw Error('Задание изменилось');await epsonReconcile(c,latest,password,true);const checked=epsonJournal(c).find(x=>x.id===j.id);if(checked?.remoteCheckError)throw Error(checked.remoteCheckError);ok++}
    catch(e){failed++;lastError=e.message;halt=[401,403,429].includes(e.httpStatus)}
    done++;progress.value=done;if(halt)break;
    if(!stopCheck&&valid()&&done<jobs.length)await new Promise(resolve=>setTimeout(resolve,250));
   }
  }finally{
   checking=false;stop.hidden=true;all.disabled=search.disabled=more.disabled=false;if(done)try{scheduleAutoBackup()}catch{}
   if(valid()){status.textContent=(done===jobs.length?'Проверка завершена':'Проверка остановлена')+' · '+done+'/'+jobs.length+' · получено статусов: '+ok+' · ошибок: '+failed+(lastError?' · '+lastError:'');show();refresh()}
  }
 }
 function refresh(){const version=++renderVersion,autoPreviews=[];for(const url of urls)URL.revokeObjectURL(url);urls=[];body.replaceChildren();const st=states(c),list=filtered();
 all.textContent=search.value.trim()?'Проверить найденные задания':'Проверить статусы всех заданий';all.disabled=running||checking||!list.some(epsonCanCheck);
 const group=onlyId&&list.length?epsonPartGroups(list).get(JSON.stringify([list[0].partyId,list[0].article])):null;
 summary.textContent=(group&&!group.invalid?'Тираж: '+group.first.totalRows+' листов · принято/подтверждено '+[...group.rows.values()].filter(x=>x==='accepted'||x==='printed').length+' · на проверке '+[...group.rows.values()].filter(x=>x==='uncertain').length+' · без задания '+(group.first.totalRows-group.rows.size)+' · ':'')+'Найдено заданий: '+list.length+' · завершено по Epson: '+list.filter(j=>epsonHistoryState(j).kind==='completed').length+' · ошибок: '+list.filter(j=>epsonHistoryState(j).kind==='error').length;
 if(!list.length)E('p','Нет подходящих заданий.',body);
 if(onlyId&&list.length){const edit=B(body,'Оригинал и редактирование',()=>{if(!running&&!checking&&valid())quickOriginal(c,{article:list[0].article})});E('small','Текущий оригинал не заменяет сохранённые листы истории. Повтор печати выполняется отдельно для каждого задания.',body)}
 const visible=list.filter((j,i)=>onlyId||i<limit||epsonOutstanding(c,j,st));more.hidden=!!onlyId||visible.length>=list.length;
 for(const j of visible){
  const row=E('div','',body);row.className='fbsLine';const outstanding=epsonOutstanding(c,j,st);
  const remote=epsonHistoryState(j);
  E('strong',j.article+' · '+j.copies+' листов '+j.sheet+' · принтер №'+(j.printer||epsonDefaults[j.route]),row);
  if(j.totalRows>j.copies)E('small','Часть тиража: '+j.copies+' из '+j.totalRows+' листов · ID листов партии: '+(j.rowIds||[]).join(', '),row);
  const badge=E('p',(j.remoteCheckError&&j.remotePrint&&j.status!=='released'?'Последний известный статус: ':'')+remote.label,row);badge.style='color:'+remote.color+';font-weight:600;margin:6px 0';
  E('small',time(j.at)+' · '+j.dpi+' DPI',row);
  if(j.remotePrint?.checkedAt)E('small','Проверено: '+time(j.remotePrint.checkedAt),row);
  if(j.remotePrint?.updateDate)E('small','Обновление Epson: '+j.remotePrint.updateDate,row);
  if(j.remoteCheckError)E('small','Последняя проверка: '+j.remoteCheckError,row);
   if(j.duplicateConflict&&j.status==='uncertain')E('small','Сервер отклонил повторную отправку: возможный дубль. Сверьте прежнее задание в панели Epson; это не подтверждает печать.',row);
   if(j.lastTransfer){const t=j.lastTransfer;E('small','Передача: '+t.stage+' / '+t.reason+(t.httpStatus?' · HTTP '+t.httpStatus:'')+(t.loaded!=null?' · '+t.loaded+' / '+(t.total??'?')+' байт':'')+(t.workerCode?' · '+t.workerCode:''),row)}
  if(j.status==='accepted')E('small',outstanding?'Тираж принят частично':'В локальной очереди закрыто',row);
  E('small',j.manual?'Ручная печать без привязки к заказу':'Заказ: '+j.lines.map(l=>l.posting+' ('+l.quantity+' компл.)').join(', '),row);
  const image=E('img','',row);image.alt='Сохранённый лист '+j.article;image.loading='lazy';image.classList.add('fbsSheetPreview');image.style.maxHeight='240px';image.hidden=true;
  const actions=E('div','',row);actions.className='fbsActions';
  if(j.jobId)E('small','ID Epson: '+j.jobId,row);
  const serverLink=E('a','Проверить историю на сервере Epson',actions);serverLink.style.color='#9dbbff';serverLink.href='https://ozon-epson-print.purgenpurga.workers.dev/panel';serverLink.target='_blank';serverLink.rel='noopener noreferrer';
  if(epsonCanCheck(j))B(actions,'Проверить статус',async()=>{if(running||checking||!valid())return;checking=true;all.disabled=search.disabled=more.disabled=true;try{status.textContent='Проверяем '+j.article+'…';status.textContent=j.article+' · '+await epsonReconcile(c,j);if(valid())show()}catch(e){status.textContent=e.message}finally{checking=false;all.disabled=search.disabled=more.disabled=false;if(valid())refresh()}});

  if(!onlyId){B(actions,'Оригинал и редактирование',()=>{if(running||checking||!valid())return;quickOriginal(c,{article:j.article})});E('small','Оригинал — текущая версия товара. Повтор из истории использует прежний сохранённый лист.',row)}
  const previewNote=E('small','',row);let previewLoading=false;
  async function loadPreview(){if(previewLoading||!image.hidden||!valid()||version!==renderVersion)return;previewLoading=true;preview.disabled=true;previewNote.textContent='Читаем эскиз…';
   try{const v=await smallCacheRead(epsonImageKey(c,j.id));if(!valid()||version!==renderVersion||!image.isConnected)return;if(!v?.blob)throw Error('Эскиз отсутствует на этом устройстве');const url=URL.createObjectURL(v.blob);urls.push(url);image.src=url;image.hidden=false;preview.textContent='Эскиз открыт';previewNote.textContent=''}catch(e){if(valid()&&version===renderVersion)previewNote.textContent=e.message}finally{previewLoading=false;if(valid()&&version===renderVersion)preview.disabled=!image.hidden}}
  const preview=B(actions,'Показать эскиз',loadPreview);
  if(onlyId&&j.status!=='released'&&autoPreviews.length<6)autoPreviews.push(loadPreview);
  if(outstanding&&j.status==='uncertain'){
   B(actions,'Подтвердить: напечатано',()=>{if(running||checking||!valid()||!confirm('Все '+j.copies+' листов физически распечатаны?'))return;
    try{status.textContent=confirmEpsonSheets(c,j);show();refresh()}catch(e){status.textContent=e.message}});

   if(j.status!=='printed')B(actions,'Вернуть в очередь',()=>{if(running||checking||!valid()||!confirm('Проверьте панель Epson и принтер. Вы уверены, что ни один из этих листов не был напечатан и задание не будет выполнено?'))return;try{if(epsonJournal(c).find(x=>x.id===j.id)?.status!==j.status)throw Error('Статус изменился');epsonUpdate(c,j.id,{status:'released'});show();refresh()}catch(e){status.textContent=e.message}});
  }
  const repeatStatus=E('div','',row);repeatStatus.hidden=true;repeatStatus.setAttribute('role','status');repeatStatus.style='padding:12px;margin:8px 0;border:1px solid #666;border-radius:10px';
  if(j.status!=='released'&&j.status!=='uncertain')B(actions,'Напечатать заново',async()=>{
   if(running||checking||!valid())return;const latest=epsonJournal(c).find(x=>x.id===j.id);if(latest?.lastRepeatStatus==='uncertain'&&!confirm('Предыдущий повтор не подтверждён. Вы проверили Epson и уверены, что повторная отправка нужна?'))return;const answer=prompt('Сколько листов напечатать повторно?',String(j.copies));if(answer===null||!/^\d+$/.test(answer))return;const copies=Number(answer);if(!Number.isSafeInteger(copies)||copies<1||copies>50)return;
   if(!confirm('Повторно отправить '+copies+' листов? Количество в заказах не изменится.'))return;
   running=true;close.disabled=all.disabled=search.disabled=more.disabled=true;const buttons=[...body.querySelectorAll('button')],disabled=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);repeatStatus.hidden=false;repeatStatus.replaceChildren();const heading=E('strong','Повторная печать · '+copies+' листов · принтер №'+(j.printer||epsonDefaults[j.route]),repeatStatus);const detail=E('p','',repeatStatus),meter=E('progress','',repeatStatus);meter.max=4;meter.style='width:100%';const step=(n,msg)=>{meter.value=n;detail.textContent=msg;status.textContent=msg};step(0,'Чтение сохранённого эскиза…');repeatStatus.scrollIntoView({block:'nearest'});let sent=false;
   try{const v=await smallCacheRead(epsonImageKey(c,j.id));if(!valid()||!v?.blob)throw Error('Сохранённый эскиз недоступен');const password=epsonSavedPassword()||prompt('Пароль администратора Worker');if(!password||!valid())return;
    const form=new FormData();form.append('file',v.blob,'sheet.jpg');form.append('productKind',j.route);form.append('copies',String(copies));form.append('postingNumber','REPRINT '+j.id);form.append('offerId',j.article);form.append('dryRun','false');
    step(1,'Проверка маршрута · '+librarySize(v.blob.size));await epsonVerifyRoute(form,j.route,j.printer||epsonDefaults[j.route],password);if(!valid())return;
    form.set('requestId',crypto.randomUUID());epsonUpdate(c,j.id,{lastRepeatRequest:form.get('requestId'),lastRepeatAt:Date.now(),lastRepeatStatus:'uncertain',lastRepeatCopies:copies});
    sent=true;status.textContent='Отправка повторного задания…';const response=await epsonUpload(form,password,meter,detail,()=>{status.textContent='Ожидаем подтверждение Epson'});detail.textContent='Получен ответ сервера · проверяем результат…';const raw=await response.text();
    if(response.status===401&&raw.trim()==='Login required'){epsonUpdate(c,j.id,{lastRepeatStatus:'rejected'});try{if(epsonSavedPassword()===password)window.appSecrets.removeItem(epsonPasswordKey)}catch{}sent=false;throw Error('Пароль отклонён. Введите новый при следующем повторе.')}
    const data=JSON.parse(raw);validateEpsonReply(response,data,j.printer||epsonDefaults[j.route],true,form.get('requestId'),Number(form.get('copies')));epsonUpdate(c,j.id,{lastRepeatJobId:data.jobId});
    epsonUpdate(c,j.id,{lastRepeatStatus:'accepted'});step(100,'Epson принял повторное задание: '+copies+' листов · ID '+data.jobId+'. Физическая печать не подтверждена.');
   }catch(e){meter.hidden=true;detail.textContent=status.textContent='Повтор: '+e.message+(sent?'. Статус неизвестен — проверьте историю Epson перед повтором.':'. Отправка не подтверждена.');}
   finally{running=false;close.disabled=all.disabled=search.disabled=more.disabled=false;buttons.forEach((b,i)=>b.disabled=disabled[i]);if(valid()){const latest=epsonJournal(c).find(x=>x.id===j.id);if(latest?.lastRepeatAt){const note=E('small','Последний повтор: '+time(latest.lastRepeatAt)+' · '+({accepted:'принят',rejected:'отклонён',uncertain:'не подтверждён'}[latest.lastRepeatStatus]||''),repeatStatus);note.style.display='block'}}}
  });
  if(j.lastRepeatAt)E('small','Последний повтор: '+time(j.lastRepeatAt)+' · '+j.lastRepeatCopies+' листов · '+({accepted:'принят',rejected:'отклонён',uncertain:'не подтверждён'}[j.lastRepeatStatus]||''),row);
 }
 if(autoPreviews.length)(async()=>{for(const open of autoPreviews){if(!valid()||version!==renderVersion)break;await open()}})();
 }
 d.addEventListener('cancel',e=>{if(running)e.preventDefault()});d.addEventListener('close',()=>{stopCheck=true;for(const url of urls)URL.revokeObjectURL(url);epsonHistoryOpen=null;d.remove()},{once:true});d.showModal();refresh();
}

// Full packs share one layout. Partial packs keep per-order rounding.
// General queue uses the same durable Epson party and order allocation as small labels.
function buildGeneralPrintBatch(lines){
 const profiles=new Map(),groups=new Map(),seen=new Set();let sheets=0,route='';
 if(!Array.isArray(lines)||!lines.length)throw Error('Нет новых заказов к печати');
 for(const l of lines){
  if(!l.ready||!l.m||!l.left||l.post?.status!=='awaiting_packaging'||l.m.article!==l.p?.offer_id||seen.has(l.key))throw Error('Некорректная или повторная позиция очереди');
  seen.add(l.key);
  const p=planLine(l.left,l.r),kind=epsonItemKind(l);
  if(!p||!p.sheets||p.sheets!==l.plan?.sheets||p.pieces!==l.plan?.pieces)throw Error('Расчёт листов изменился');
  if(!kind)throw Error('Для этого формата не настроена серверная печать Epson');
  if(route&&route!==kind)throw Error('Разные типы бумаги или маршруты Epson: печатайте отдельными партиями');
  route=kind;
  const article=l.m.article,sig=JSON.stringify([smallRuleKey(l.r),l.m.sha256||'',printTransformSignature(l.m)]);
  if(profiles.has(article)&&profiles.get(article)!==sig)throw Error('У артикула '+article+' разные правила или оригиналы. Напечатайте позиции отдельно.');
  profiles.set(article,sig);
  // Never combine partial packs or mixed-set filler allocations across orders.
  const k=JSON.stringify(!l.m.mixedSet&&l.r.pack%l.r.perSheet===0?['full',article]:['separate',l.key]);
  if(!groups.has(k))groups.set(k,{m:l.m,r:l.r,q:0,sheets:0});
  const g=groups.get(k);g.q+=l.left;g.sheets+=p.sheets;sheets+=p.sheets;
 }
 const items=[...groups.values()];
 if(items.some(g=>planLine(g.q,g.r)?.sheets!==g.sheets))throw Error('Количество листов не совпадает с заказами');
 if(sheets>200)throw Error('Предел сохранённой партии — 200 листов. Выберите отдельные артикулы или отправления.');
 return {route,sheets,items:items.map(({m,r,q})=>({m,r,q}))};
}
async function openGeneralQueuePrint(c,selected=null){
 if(generalPrintOpening||libraryPrintDialog)return;
 generalPrintOpening=true;
 try{
  const token=$('sellerToken').value.trim();
  const guard=()=>{if(!c||c!==ptClient()||c!==viewClient||token!==$('sellerToken').value.trim()||window.backupRestoring)throw Error('Магазин изменился или идёт восстановление');if(libraryPrintDialog||libraryWriting||bindingOriginals.size||smallTestDialog)throw Error('Закройте другую операцию с оригиналами или печатью')};
  guard();
  if(smallRun?.automatic){smallRun.cancel=true;setStatus('Останавливаем автоподготовку перед печатью…');for(let n=0;smallRun&&n<60;n++){await new Promise(ok=>setTimeout(ok,250));guard()}}
  if(smallRun)throw Error('Дождитесь окончания подготовки листов');
  const saved=await epsonPartyRead(c);guard();
  if(saved){
   if(selected&&groupSnapshot(selected)!==groupSnapshot(saved.orderLines)&&!confirm('На устройстве уже есть сохранённая партия Epson ('+saved.rows.length+' листов). Открыть её для продолжения? Выбранная новая партия пока не будет отправлена.'))return;
   openLibraryPrint(c,saved.items,saved.orderLines,show,true,saved);return;
  }
  if(!selected){setStatus('Нет незавершённой сохранённой партии Epson. Выберите товар или группу для печати.');alert('Нет сохранённой партии для продолжения.');return}
  const snapshot=groupSnapshot(selected);
  if(!token)throw Error('Подключите Ozon Seller');
  if(!fresh(c)){
   setStatus('Проверяем актуальные заказы перед печатью…');
   for(let n=0;busy&&n<120;n++){await new Promise(ok=>setTimeout(ok,500));guard()}
   if(!fresh(c)&&!busy)await sync(false);
  }
  guard();if(!fresh(c))throw Error('Не удалось обновить заказы. Повторите после загрузки Ozon.');
  await refreshRegistry(c);guard();
  const latest=new Map(epsonNewLines(c).map(l=>[l.key,l])),lines=selected.map(l=>latest.get(l.key));
  if(lines.some(l=>!l?.ready||!l.left)||groupSnapshot(lines)!==snapshot)throw Error('Состав заказов, оригиналы или настройки изменились. Выберите актуальные позиции заново.');
  const batch=buildGeneralPrintBatch(lines);
  if(await epsonPartyRead(c))throw Error('Появилась другая сохранённая партия. Откройте её для продолжения.');
  guard();if(!fresh(c)||smallRun||groupSnapshot(epsonNewLines(c).filter(l=>lines.some(o=>o.key===l.key)))!==snapshot)throw Error('Очередь изменилась перед подготовкой. Повторите выбор.');
  openLibraryPrint(c,batch.items,lines,show,true,null,true);
 }catch(e){if(c===viewClient){setStatus('Epson: '+e.message);alert('Epson: '+e.message);show()}}
 finally{generalPrintOpening=false;smallAutoSchedule()}
}
function generalEpsonButton(parent,c,lines,label='Печать через Epson'){
 if(!lines.length||!lines.every(l=>l.ready&&l.left&&epsonItemKind(l)))return null;
 const button=B(parent,label,()=>openGeneralQueuePrint(c,lines));button.className='primary';button.style='width:100%;margin:4px 0;white-space:normal;overflow-wrap:anywhere';return button;
}

function buildSmallBatch(lines){
 const profiles=new Map(),groups=new Map(),seen=new Set();let sheets=0;
 for(const l of lines){
  if(seen.has(l.key))throw Error('Повтор позиции '+l.key);seen.add(l.key);
  if(!l.ready||!l.m||!l.left||!smallLayoutRule(l.r)||l.m.article!==l.p.offer_id)throw Error('Некорректная позиция очереди');
  const p=planLine(l.left,l.r);if(!p||p.sheets!==l.plan?.sheets||p.pieces!==l.plan?.pieces)throw Error('Расчёт листов изменился');
  const article=l.m.article,sig=JSON.stringify([smallRuleKey(l.r),l.m.sha256||'',printTransformSignature(l.m)]);
  if(profiles.has(article)&&profiles.get(article)!==sig)throw Error('У артикула '+article+' разные правила или оригиналы. Напечатайте позиции отдельно.');
  profiles.set(article,sig);
  const k=JSON.stringify(smallRule(l.r)?['full',article]:['partial',l.key]);
  if(!groups.has(k))groups.set(k,{m:l.m,r:l.r,q:0,sheets:0});
  const g=groups.get(k);g.q+=l.left;g.sheets+=p.sheets;sheets+=p.sheets;
 }
 const items=[...groups.values()];
 if(items.some(g=>planLine(g.q,g.r)?.sheets!==g.sheets))throw Error('Количество копий не совпадает с заказами');
 return {items:items.map(({m,r,q})=>({m,r,q})),sheets};
}
function smallGroups(c,lines=currentLines(c),journal=epsonJournal(c)){return productionGroups(lines.filter(l=>epsonLineStatus(l,journal)==='new')).flatMap(g=>g.products).filter(g=>g.items.every(l=>smallRule(l.r))).sort((a,b)=>a.deadline-b.deadline||a.key.localeCompare(b.key))}
function smallCurrent(c,g){if(c!==ptClient()||c!==viewClient||window.backupRestoring)return null;const p=smallGroups(c).find(x=>x.key===g.key);return p&&groupSnapshot(p.items)===groupSnapshot(g.items)?p:null}
function smallScriptUrl(){const script=[...document.scripts].find(s=>s.src&&new URL(s.src).pathname.endsWith('/sticker-layout.js'));if(!script)throw Error('Модуль раскладки не найден');return script.src}
function smallDpi(){try{const d=Number(localStorage.getItem('fbsPrintDpi'));return [300,360,400,600].includes(d)?d:400}catch{return 400}}
function smallCacheKey(c,a,cut,dpi,r){return JSON.stringify(['fbs-layout-v3',c,a,cut,dpi,smallRuleKey(r)])}
function smallPixels(dpi){return Math.trunc(210*(dpi/25.4))+'×'+Math.trunc(297*(dpi/25.4))}
function smallTimed(label,fn,ms=20000){
 let timer;
 return Promise.race([Promise.resolve().then(fn),new Promise((ok,no)=>{timer=setTimeout(()=>no(Error(label+': превышено время ожидания. Повторите тест.')),ms)})]).finally(()=>clearTimeout(timer));
}
function smallCacheDb(){
 if(!smallDbPromise){
  const opening=new Promise((ok,no)=>{
   const r=indexedDB.open('OzonFbsPreparedSheets',1);let ended=false;
   const finish=(err,db)=>{if(ended){if(db)db.close();return}ended=true;clearTimeout(timer);if(err)no(err);else ok(db)};
   const timer=setTimeout(()=>finish(Error('Открытие базы готовых листов: превышено время ожидания')),15000);
   r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('sheets'))r.result.createObjectStore('sheets')};
   r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();smallDbPromise=null};db.onclose=()=>{smallDbPromise=null};finish(null,db)};
   r.onerror=()=>finish(r.error||Error('Не удалось открыть базу листов'));
   r.onblocked=()=>finish(Error('База готовых листов занята другой вкладкой'));
  });
  smallDbPromise=opening.catch(e=>{smallDbPromise=null;throw e});
 }
 return smallDbPromise;
}
async function smallCacheTransaction(mode,k,v){
 const db=await smallCacheDb();
 return new Promise((ok,no)=>{
  const tx=db.transaction('sheets',mode),store=tx.objectStore('sheets'),req=mode==='readonly'?store.get(k):store.put(v,k);
  let ended=false;
  const finish=(err,value)=>{if(ended)return;ended=true;clearTimeout(timer);if(err)no(err);else ok(value)};
  const timer=setTimeout(()=>{finish(Error((mode==='readonly'?'Чтение':'Запись')+' базы готовых листов: превышено время ожидания'));try{tx.abort()}catch{}},20000);
  tx.oncomplete=()=>finish(null,req.result);
  tx.onabort=tx.onerror=()=>finish(tx.error||req.error||Error('Ошибка базы готовых листов'));
 });
}
const smallCacheRead=k=>smallCacheTransaction('readonly',k);
const smallCacheWrite=(k,v)=>smallCacheTransaction('readwrite',k,v);
function smallValidCache(v,hash,engine){return !!(v&&hash&&v.hash===hash&&v.engine===engine&&v.blob?.type==='image/png'&&v.blob.size>0&&typeof v.sheetSha==='string'&&/^[a-f0-9]{64}$/.test(v.sheetSha))}
async function smallRender(source,r,cut,progress=()=>{},dpi=smallDpi()){
 // Reuse the loaded layout engine directly, with an explicit built-in mode.
 // No iframe, no manual-tab controls or temporary overrides are touched.
 if(typeof window.stickerRenderFbs!=='function')throw Error('Механизм раскладки не загрузился');
 let result=null,callbacks=0,active=true,stage='Формирование листа';
 const report=msg=>{stage=msg;if(!active)throw Error('Подготовка остановлена');progress(msg)};
 try{
  await smallTimed('Формирование PNG',()=>window.stickerRenderFbs(new File([source],'original',{type:source.type}),r,r.perSheet,async(blob,i)=>{if(!active)throw Error('Подготовка остановлена');if(++callbacks!==1||i!==1)throw Error('Раскладка вернула лишний лист');result=blob},{cut,progress:report,dpi}),90000);
 }catch(e){throw Error(stage+' '+e.message)}finally{active=false}
 if(callbacks!==1||!result?.size||result.type!=='image/png')throw Error('Не получен печатный лист PNG');
 progress('Проверяем размеры готового PNG…');
 await smallCheckPng(result,dpi);
 return result;
}
async function smallCheckPng(blob,dpi=smallDpi()){
 // Read IHDR instead of decoding a second 35-megapixel bitmap.
 const header=new Uint8Array(await smallTimed('Чтение заголовка PNG',()=>blob.slice(0,24).arrayBuffer()));
 const signature=[137,80,78,71,13,10,26,10];
 if(header.length!==24||signature.some((n,i)=>header[i]!==n)||String.fromCharCode(...header.slice(12,16))!=='IHDR')throw Error('Некорректный PNG');
 const d=new DataView(header.buffer);
 if(d.getUint32(16)!==Math.trunc(210*(dpi/25.4))||d.getUint32(20)!==Math.trunc(297*(dpi/25.4)))throw Error('Неверные размеры листа А4');
}
async function smallReadOriginal(c,article){
 if(!c||c!==ptClient()||window.backupRestoring)throw Error('Магазин изменился или идёт восстановление');
 const k=key(c,article),meta=await dbRead('meta',k),source=await dbRead('images',k);
 if(!meta||!source?.size||!source.type.startsWith('image/'))throw Error('Нет сохранённого оригинала: '+article);
 const hash=await originalHash(source);
 if(meta.key!==k||String(meta.client)!==c||String(meta.article)!==article||meta.sha256&&meta.sha256!==hash||meta.size!=null&&Number(meta.size)!==source.size)throw Error('Оригинал не соответствует сохранённой записи: '+article);
 if(c!==ptClient()||window.backupRestoring)throw Error('Магазин изменился или идёт восстановление');
 return {article,source,hash:await printSourceHash(meta,hash),meta};
}
async function smallGetOriginal(c,g){
 const o=await smallReadOriginal(c,g.items[0].p.offer_id);
 if(!smallCurrent(c,g))throw Error('Очередь изменилась');
 return o;
}
async function smallPrepareOriginal(c,o,r,cut,guard,progress=()=>{},dpi=smallDpi()){
 if(o.meta.mixedSet||!smallRule(r)||!normalizeCutColor(cut))throw Error('Некорректное правило раскладки или цвет линий');
 const {article,source,hash}=o,engine=smallScriptUrl(),k=smallCacheKey(c,article,cut,dpi,r);
 guard();
 progress('Проверяем базу готовых листов…');
 let saved=await smallCacheRead(k),reused=smallValidCache(saved,hash,engine);
 if(reused){progress('Проверяем контрольную сумму готового PNG…');if(await smallTimed('Проверка контрольной суммы PNG',()=>originalHash(saved.blob))!==saved.sheetSha)reused=false;}
 if(!reused){
  const corrected=await correctedPrintSource(source,o.meta,r,dpi);guard();
  const blob=await smallRender(corrected,r,cut,progress,dpi);
  guard();
  progress('Вычисляем контрольную сумму PNG…');
  saved={hash,engine,blob,sheetSha:await smallTimed('Контрольная сумма PNG',()=>originalHash(blob)),at:Date.now()};
  guard();progress('Сохраняем готовый PNG на телефоне…');await smallCacheWrite(k,saved);
  progress('Проверяем сохранённый PNG…');
  const check=await smallCacheRead(k);if(!smallValidCache(check,hash,engine)||check.sheetSha!==saved.sheetSha||await smallTimed('Проверка сохранённого PNG',()=>originalHash(check.blob))!==saved.sheetSha)throw Error('Не подтверждено сохранение листа');
  saved=check;
 }
 guard();
 return {saved,reused};
}

function mixedQueueGroups(c,lines=currentLines(c),journal=epsonJournal(c)){
 return lines.filter(l=>l.post.status==='awaiting_packaging'&&l.ready&&l.left&&l.m?.mixedSet&&smallLayoutRule(l.r)&&epsonLineStatus(l,journal)==='new').map(l=>({key:JSON.stringify(['mixed-order',l.key]),items:[l],units:l.left,pieces:l.plan.pieces,sheets:l.plan.sheets,deadline:deadlineValue(l.post.shipment)}));
}
function mixedCacheKey(c,m,r,q,cut,dpi){return JSON.stringify(['mixed-layout-v1',c,m.article,smallRuleKey(r),q,cut,dpi])}
async function mixedCachedPages(c,o,r,q,cut,dpi,guard,progress=()=>{}){
 const m=o.meta,p=mixedSetPlan(m,q,r),k=mixedCacheKey(c,m,r,q,cut,dpi),engine=smallScriptUrl();
 const list=[...m.mixedSet.parts,...(m.mixedSet.fill.mode==='other'?[m.mixedSet.fill.part]:[])];
 for(const part of list){guard();await setPartBlob(c,m,part)}guard();
 const valid=async v=>{if(!v||v.hash!==o.hash||v.engine!==engine||!Array.isArray(v.pages)||v.pages.length!==p.sheets)return false;for(const x of v.pages){guard();if(!smallValidCache({...x,hash:v.hash,engine:v.engine},o.hash,engine))return false;try{await smallCheckPng(x.blob,dpi);if(await originalHash(x.blob)!==x.sheetSha)return false}catch{return false}}return true};
 let saved=await smallCacheRead(k);if(await valid(saved))return {saved,reused:true};
 const pages=[];let bytes=0;
 await renderMixedSet(c,o,r,p.pieces,async(blob,i)=>{guard();if(i!==pages.length+1||pages.length>=p.sheets)throw Error('Неверный порядок листов набора');await smallCheckPng(blob,dpi);bytes+=blob.size;if(bytes>1024*1024*1024)throw Error('Предел 1 ГиБ готовых PNG');pages.push({blob,sheetSha:await originalHash(blob)});progress('Набор: '+i+' / '+p.sheets+' листов');guard()},{cut,dpi,progress});
 if(pages.length!==p.sheets)throw Error('Не все листы набора сформированы');guard();await smallCacheWrite(k,{hash:o.hash,engine,pages,at:Date.now()});saved=await smallCacheRead(k);if(!await valid(saved))throw Error('Не подтверждено сохранение листов набора');guard();return {saved,reused:false};
}
function mixedCurrent(c,g){if(c!==ptClient()||c!==viewClient||window.backupRestoring)return null;const p=mixedQueueGroups(c).find(x=>x.key===g.key);return p&&groupSnapshot(p.items)===groupSnapshot(g.items)?p:null}
async function mixedPrepareOne(c,g,cut,dpi){
 const l=g.items[0],guard=()=>{if(!mixedCurrent(c,g)||smallDpi()!==dpi||smallRun?.cancel)throw Error('Очередь или DPI изменились')};
 guard();const o=await smallReadOriginal(c,l.p.offer_id);guard();if(o.meta.sha256!==l.m.sha256||printTransformSignature(o.meta)!==printTransformSignature(l.m))throw Error('Состав набора изменился');
 return mixedCachedPages(c,o,l.r,l.left,articleCut(o.meta),dpi,guard);
}

async function smallPrepareOne(c,g,cut,dpi){
 if(g.items[0].m?.mixedSet)return mixedPrepareOne(c,g,cut,dpi);
 const o=await smallGetOriginal(c,g),guard=()=>{if(!smallCurrent(c,g)||smallDpi()!==dpi)throw Error('Очередь или DPI изменились при подготовке')};
 return smallPrepareOriginal(c,o,g.items[0].r,articleCut(o.meta),guard,undefined,dpi);
}
function smallSay(c,msg){smallMessageClient=c;smallMessage=msg;if(smallPanel&&c===viewClient)smallPanel.status.textContent=msg}

const smallAutoKey=c=>'fbsSmallAuto:v1:'+c;
let smallAutoTimer=null,smallAutoScanning=false,smallAutoAgain=false;
const smallAutoFailures=new Map();
const SMALL_AUTO_RETRY=5*60*1000;
function smallAutoEnabled(c){try{return !!c&&localStorage.getItem(smallAutoKey(c))!=='0'}catch{return false}}
function smallAutoSet(c,on){localStorage.setItem(smallAutoKey(c),on?'1':'0');try{scheduleAutoBackup()}catch{}}
function smallAutoFailureKey(c,g,cut,dpi){return JSON.stringify([c,g.items[0].p.offer_id,cut,dpi,g.items[0].m?.sha256||'',groupSnapshot(g.items)])}
function smallAutoNote(c,msg){if(smallPanel&&c===viewClient)smallPanel.autoStatus.textContent=msg}
function smallAutoContext(c,cut,dpi){return !!c&&c===viewClient&&c===ptClient()&&!window.backupRestoring&&!document.hidden&&smallAutoEnabled(c)&&!libraryWriting&&!libraryPrintDialog&&!generalPrintOpening&&['white','black'].includes(cut)&&smallCut(c)===cut&&smallDpi()===dpi&&!!lastRun&&Date.now()-lastRun<=120000&&!!$('sellerToken').value.trim()}
function smallAutoSchedule(){
 if(!smallAutoEnabled(viewClient)||document.hidden)return;
 if(smallAutoScanning){smallAutoAgain=true;return}
 if(smallAutoTimer!==null||smallRun||smallTestDialog)return;
 smallAutoTimer=setTimeout(()=>{smallAutoTimer=null;smallAutoTick().catch(e=>smallAutoNote(viewClient,'Автоподготовка: '+e.message))},350);
}
async function smallAutoTick(){
 const c=viewClient,cut=smallCut(c),dpi=smallDpi();
 if(!smallAutoEnabled(c)||smallAutoScanning||smallRun||smallTestDialog||busy||document.hidden)return;
 if(!cut){smallAutoNote(c,'Выберите белые или чёрные линии реза один раз, чтобы включить автоматическую подготовку.');return}
 if(!smallAutoContext(c,cut,dpi)){smallAutoNote(c,'Ожидаем актуальную загрузку заказов Ozon.');return}
 smallAutoScanning=true;smallAutoAgain=false;
 try{
  const groups=[...smallGroups(c),...mixedQueueGroups(c)],engine=smallScriptUrl(),todo=[],seen=new Set();let ready=0,deferred=0;
  for(const [k,v] of smallAutoFailures)if(v<=Date.now())smallAutoFailures.delete(k);
  if(!groups.length){smallAutoNote(c,'Нет заказов мелких наклеек, готовых к расчёту.');return}
  smallAutoNote(c,'Проверяем сохранённые листы · '+groups.length+' партий…');
  for(const g of groups){
   if(!smallAutoContext(c,cut,dpi)||smallRun||smallTestDialog||busy)return;
   const l=g.items[0],article=l.p.offer_id,k=l.m?.mixedSet?mixedCacheKey(c,l.m,l.r,l.left,articleCut(l.m),dpi):smallCacheKey(c,article,articleCut(l.m),dpi,l.r);
   if(seen.has(k))continue;seen.add(k);
   const fk=smallAutoFailureKey(c,g,cut,dpi);
   try{
    const v=await smallCacheRead(k);
    if(!smallAutoContext(c,cut,dpi)||smallRun||smallTestDialog||busy)return;
    if(!(l.m?.mixedSet?mixedCurrent(c,g):smallCurrent(c,g)))continue;
    if(l.m?.mixedSet){const hash=await printSourceHash(l.m);if(v?.hash===hash&&v.engine===engine&&Array.isArray(v.pages)&&v.pages.length===l.plan.sheets&&v.pages.every(x=>smallValidCache({...x,hash,engine},hash,engine))){ready++;continue}if(smallAutoFailures.has(fk)){deferred++;continue}todo.push(g);continue}
    let hash=await printSourceHash(l.m);
    if(v&&!hash){const o=await smallReadOriginal(c,article);hash=o.hash}
    if(smallValidCache(v,hash,engine)){
     try{await smallCheckPng(v.blob,dpi);ready++;smallAutoFailures.delete(fk);continue}catch{}
    }
    if(smallAutoFailures.has(fk)){deferred++;continue}
    todo.push(g);
   }catch(e){smallAutoFailures.set(fk,Date.now()+SMALL_AUTO_RETRY);deferred++;smallAutoNote(c,'Ошибка чтения листа '+article+': '+e.message+' · повтор через 5 минут.')}
  }
  if(!smallAutoContext(c,cut,dpi)||smallRun||smallTestDialog||busy)return;
  if(todo.length){
   smallAutoNote(c,'Сохранено '+ready+' · автоматически готовим '+todo.length+(deferred?' · ожидают повтора '+deferred:'')+'.');
   await smallRunGroups(c,todo,cut,true);
  }else smallAutoNote(c,deferred?'Готовых PNG: '+ready+' · ошибок/ожидают повтора: '+deferred+'. Повтор при следующей сверке после 5 минут. Можно подготовить вручную.':'Все нужные PNG сохранены ('+ready+'). Новые заказы будут обработаны автоматически.');
 }finally{smallAutoScanning=false;if(smallAutoAgain){smallAutoAgain=false;smallAutoSchedule()}}
}

async function smallRunGroups(c,groups,cut,automatic=false){
 if(smallRun||smallTestDialog||libraryWriting||libraryPrintDialog||generalPrintOpening||!fresh(c)||!['white','black'].includes(cut)||cut!==smallCut(c)||!groups.length)return;
 const dpi=smallDpi(),job={c,cut,dpi,cancel:false,automatic};smallRun=job;let made=0,reused=0,errors=[];
 smallSay(c,(automatic?'Автоподготовка: ':'Подготовка: ')+'0 / '+groups.length);showSmallQueue();
 try{
  for(const g of groups){
   if(job.cancel||c!==viewClient||c!==ptClient()||smallCut(c)!==cut||smallDpi()!==dpi||window.backupRestoring||automatic&&(!smallAutoContext(c,cut,dpi)||busy))break;
   const article=g.items[0].p.offer_id;smallSay(c,'Подготовка '+article+' · '+(made+reused+errors.length+1)+' / '+groups.length);
   try{if(!(g.items[0].m?.mixedSet?mixedCurrent(c,g):smallCurrent(c,g)))throw Error('Заказы изменились');const r=await smallPrepareOne(c,g,cut,dpi);smallAutoFailures.delete(smallAutoFailureKey(c,g,cut,dpi));if(r.reused)reused++;else made++}catch(e){errors.push(article+': '+e.message);if(automatic)smallAutoFailures.set(smallAutoFailureKey(c,g,cut,dpi),Date.now()+SMALL_AUTO_RETRY)}
  }
 }finally{
  smallRun=null;smallSay(c,'Новых листов: '+made+' · Из сохранённых: '+reused+(job.cancel?' · Остановлено':'')+(errors.length?' · Ошибок: '+errors.length+' — '+errors.join('; '):'')+'. Печатные статусы не изменены.');showSmallQueue();
 }
}
async function smallOpen(c,g,cut){
 const dpi=smallDpi();try{
  if(smallRun||!fresh(c)||cut!==smallCut(c)||!smallCurrent(c,g))throw Error('Обновите заказы и выберите актуальную партию');
  const {article,hash,meta}=await smallGetOriginal(c,g),actualCut=articleCut(meta),v=await smallCacheRead(smallCacheKey(c,article,actualCut,dpi,g.items[0].r));
  if(!smallValidCache(v,hash,smallScriptUrl())||await originalHash(v.blob)!==v.sheetSha)throw Error('Лист отсутствует или устарел. Подготовьте его заново.');
  await smallCheckPng(v.blob,dpi);if(!fresh(c)||cut!==smallCut(c)||smallDpi()!==dpi||!smallCurrent(c,g))throw Error('Очередь или DPI изменились');
  const dlg=E('dialog','',document.body);dlg.style='width:min(92vw,720px);max-height:85vh;overflow:auto;background:#20232e;color:#eef0fa;border:1px solid #555;border-radius:12px;padding:16px';
  const url=URL.createObjectURL(v.blob);dlg.addEventListener('close',()=>{URL.revokeObjectURL(url);dlg.remove()},{once:true});
  B(dlg,'Закрыть',()=>{if(!serverBusy)dlg.close()});E('h3','Готовый лист А4 · '+article+' · '+dpi+' DPI',dlg);
  E('p',g.units+' комплектов · '+g.pieces+' наклеек · '+g.sheets+' копий одного листа',dlg);
  const im=E('img','',dlg);im.src=url;im.classList.add('fbsSheetPreview');im.style.maxHeight='420px';
  const printName='FBS_'+article.replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]/g,'_')+'_A4_копий-'+g.sheets+'_'+actualCut+'_'+dpi+'dpi.png';
  const printFile=new File([v.blob],printName,{type:'image/png'});
  const send=B(dlg,'Отправить в Epson · '+g.sheets+' копий',async()=>{
   try{
    if(!dlg.open||!fresh(c)||cut!==smallCut(c)||smallDpi()!==dpi||!smallCurrent(c,g))throw Error('Очередь изменилась. Откройте актуальный лист.');
    if(!navigator.share||!navigator.canShare?.({files:[printFile]}))throw Error('Передача PNG недоступна в этом браузере. Используйте скачивание.');
    send.disabled=true;
    // Keep the native share call in the click gesture; the PNG was verified before opening.
    await navigator.share({files:[printFile]});
    if(dlg.open)msg.textContent='Файл передан в системное меню. В Epson укажите '+g.sheets+' копий А4. Печать не подтверждена.';
   }catch(e){if(dlg.open)msg.textContent=e.name==='AbortError'?'Передача отменена.':e.message}
   finally{send.disabled=false}
  });
  send.className='primary';
  E('small','Выберите Epson в системном меню. Передаётся один готовый лист; количество копий задайте в Epson.',dlg);
  let serverBusy=false,serverLocked=false;
  const server=B(dlg,'Печать через сервер Epson · '+g.sheets+' копий',async()=>{
   if(serverBusy||serverLocked)return;
   const guard=()=>{if(!dlg.open||!fresh(c)||cut!==smallCut(c)||smallDpi()!==dpi||!smallCurrent(c,g))throw Error('Очередь изменилась. Откройте актуальный лист.')};
   let saved=null;
   try{
    guard();if(g.sheets>50)throw Error('Более 50 листов. Нажмите «Подготовить и отправить в Epson» в очереди для автоматического разделения.');
    const printer=epsonChoosePrinter('labels_a4');if(!printer||!confirm('Отправить '+g.sheets+' копий А4 на принтер №'+printer+' (самоклейка)?'))return;
    let password=epsonSavedPassword()||prompt('Пароль администратора Worker');if(!password)return;
    serverBusy=true;server.disabled=send.disabled=b.disabled=true;msg.textContent='Подготовка файла для сервера…';
    const bitmap=await createImageBitmap(v.blob),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
    let jpeg=null;try{const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0);
     for(const quality of [0.98,0.95,0.92,0.88,0.84,0.8,0.75,0.7]){jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(jpeg&&jpeg.size<=4000000)break}
     if(!jpeg||jpeg.size>4000000)throw Error('JPEG превышает предел 4 МБ без уменьшения разрешения');
    }finally{bitmap.close();canvas.width=canvas.height=1}
    const form=new FormData();form.append('file',jpeg,'sheet.jpg');form.append('productKind','labels_a4');form.append('copies',String(g.sheets));form.append('postingNumber',g.items.map(l=>l.post.posting_number).join(', ').slice(0,150));form.append('offerId',article);form.append('dryRun','false');
    for(;;){
     guard();await epsonVerifyRoute(form,'labels_a4',printer,password);guard();saved=await epsonRemember(c,g.items,{article,sheet:'A4'},'labels_a4',jpeg,g.sheets,dpi,guard,printer);
     form.set('requestId',saved.id);serverLocked=true;msg.textContent='Отправляем '+g.sheets+' копий через сервер Epson…';
     const response=await fetch('https://ozon-epson-print.purgenpurga.workers.dev/api/ozon/print',{method:'POST',headers:{Authorization:'Basic '+btoa('admin:'+password)},body:form,redirect:'error',signal:AbortSignal.timeout(120000)});const raw=await response.text();
     if(response.status===401&&raw.trim()==='Login required'){
      epsonUpdate(c,saved.id,{status:'released'});saved=null;serverLocked=false;
      try{if(epsonSavedPassword()===password)window.appSecrets.removeItem(epsonPasswordKey)}catch{}
      password=prompt('Пароль отклонён. Введите новый пароль Worker');if(!password)throw Error('Авторизация отменена');continue;
     }
     let data;try{data=JSON.parse(raw)}catch{throw Error('Worker HTTP '+response.status+' · '+raw.slice(0,160))}
     validateEpsonReply(response,data,printer,true,saved.id,g.sheets);

     epsonUpdate(c,saved.id,{status:'accepted',acceptedAt:Date.now(),jobId:data.jobId||null});
     if(!epsonSavedPassword()&&confirm('Запомнить пароль Epson в этой вкладке?'))try{window.appSecrets.setItem(epsonPasswordKey,password)}catch{}
     msg.textContent='Epson принял '+g.sheets+' листов. Заказы закрыты в очереди печати автоматически. Допечатка доступна в истории.';break;
    }
   }catch(e){if(saved&&e.code==='DUPLICATE_PRINT')try{epsonUpdate(c,saved.id,{duplicateConflict:true,conflictAt:Date.now()})}catch{}msg.textContent=e.message+(serverLocked?' · Проверьте историю Epson перед повторной отправкой.':'')}
   finally{serverBusy=false;server.disabled=send.disabled=b.disabled=serverLocked;if(c===viewClient)show()}
  });server.className='primary';
  dlg.addEventListener('cancel',e=>{if(serverBusy)e.preventDefault()});

  const b=B(dlg,'Скачать PNG · '+g.sheets+' копий',async()=>{
   try{b.disabled=true;if(!fresh(c)||cut!==smallCut(c)||smallDpi()!==dpi||!smallCurrent(c,g))throw Error('Очередь изменилась. Откройте актуальный лист.');const now=await smallGetOriginal(c,g);if(now.hash!==hash||!fresh(c)||cut!==smallCut(c)||smallDpi()!==dpi||!smallCurrent(c,g)||!dlg.open)throw Error('Оригинал или очередь изменились');const a=E('a','');a.href=url;a.download='FBS_'+article.replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]/g,'_')+'_A4_копий-'+g.sheets+'_'+actualCut+'_'+dpi+'dpi.png';a.click()}catch(e){msg.textContent=e.message}finally{b.disabled=false}
  });
  const msg=E('p','Печать вручную. В программе принтера укажите '+g.sheets+' копий.',dlg);
  E('h4','Распределение по отправлениям',dlg);
  for(const l of g.items)E('p',l.post.posting_number+' · '+l.left+' комплектов · '+l.plan.sheets+' листов',dlg);
  dlg.showModal();
 }catch(e){smallSay(c,e.message)}
}
// Test uses the actual local registry, category rule and production cache, never an Ozon posting.
let smallTestDialog=null,smallTestBusy=false;
function smallTestRule(c,meta){
 const r=setRule(meta,readRules(c)[categoryKey(meta.category||'')]);
 if(!meta.category)throw Error('У оригинала не назначена категория');
 if(!validRule(r))throw Error('Для категории «'+meta.category+'» не сохранено правило печати. Настройте её в разделе «Настройки печати по категориям».');
 if(!smallRule(r))throw Error('Категория «'+meta.category+'»: '+smallRuleReason(r));
 return r;
}
function smallTestPlan(raw,r){
 const v=String(raw).trim();if(!/^\d+$/.test(v))throw Error('Введите целое количество комплектов от 1 до 999');
 const q=Number(v);if(!Number.isSafeInteger(q)||q<1||q>999||!smallRule(r))throw Error('Введите от 1 до 999 комплектов мелких наклеек');
 const p=planLine(q,r);return {units:q,pieces:p.pieces,sheets:p.sheets};
}
async function smallTestOpen(){
 if(smallTestDialog||smallRun||smallTestBusy)return;
 const c=ptClient();if(!c){smallSay(viewClient,'Выберите магазин в настройках.');return}
 if(window.backupRestoring){smallSay(viewClient,'Идёт восстановление резервной копии.');return}
 const dlg=E('dialog','',document.body);smallTestDialog=dlg;dlg.style='box-sizing:border-box;width:min(92vw,720px);max-width:92vw;max-height:88dvh;overflow:auto;background:#20232e;color:#eef0fa;border:1px solid #555;border-radius:12px;padding:16px;overflow-wrap:anywhere';
 const dpi=smallDpi();let url='',last=null;
 const close=B(dlg,'Закрыть',()=>{if(!smallTestBusy)dlg.close()});
 dlg.addEventListener('cancel',e=>{if(smallTestBusy)e.preventDefault()});
 dlg.addEventListener('close',()=>{if(url)URL.revokeObjectURL(url);smallTestDialog=null;dlg.remove();showSmallQueue()},{once:true});
 E('h3','Тестовая раскладка по артикулу · Мелкие наклейки',dlg);E('small',dpi+' DPI · '+smallPixels(dpi)+' px',dlg);
 E('p','Проверяем один выбранный артикул без настоящего заказа. Для одинаковых наклеек создаётся один PNG листа А4 по правилу категории, количество копий рассчитывается отдельно. Тест не меняет остатки или отметки печати.',dlg);
 const sourceCount=E('p','Загружаем список оригиналов…',dlg);
 const recent=addField(dlg,'Недавние сохранённые оригиналы','select',[['','Выберите товар или введите артикул ниже']]);
 const article=addField(dlg,'Артикул');article.type='text';article.placeholder='Точный артикул из Ozon';
 const qty=addField(dlg,'Количество комплектов');qty.type='number';qty.min='1';qty.max='999';qty.step='1';qty.value='1';
 const cut=addField(dlg,'Линии реза','select',[['auto','По настройкам артикулов'],['white','Все белые'],['black','Все чёрные']]);cut.value='auto';
 const formFields=[recent,article,qty,cut];
 for(const field of formFields){field.style='box-sizing:border-box;width:100%;max-width:100%;min-width:0';field.parentElement.style='display:flex;flex-direction:column;align-items:stretch;gap:4px;width:100%;box-sizing:border-box;margin:8px 0'}
 const status=E('p','Загружаем список сохранённых оригиналов…',dlg);status.setAttribute('role','status');
 const info=E('p','',dlg);
 const plan=E('p','',dlg);plan.style='font-weight:bold;overflow-wrap:anywhere';
 const preview=E('img','',dlg);preview.alt='Тестовый лист А4';preview.classList.add('fbsSheetPreview');preview.style.maxHeight='420px';preview.hidden=true;
 const result=E('p','',dlg);
 function reset(){last=null;download.disabled=true;if(url)URL.revokeObjectURL(url);url='';preview.removeAttribute('src');preview.hidden=true;info.textContent='';plan.textContent='';result.textContent=''}
 function guard(){if(!dlg.open||smallTestDialog!==dlg||ptClient()!==c||window.backupRestoring)throw Error('Магазин изменился или тест закрыт')}
 function lock(v){smallTestBusy=v;close.disabled=v;run.disabled=v;for(const f of formFields)f.disabled=v;download.disabled=v||!last}
 async function runTest(){
  if(smallTestBusy||smallRun)return;reset();lock(true);
  try{
   guard();const a=article.value.trim();if(!a)throw Error('Введите артикул');
   status.textContent='Проверка: ищем оригинал по артикулу…';
   const o=await smallReadOriginal(c,a);guard();const color=articleCut(o.meta,cut.value);info.textContent=(o.meta.name||a)+' · '+o.meta.filename+' · '+(o.source.size/1048576).toFixed(2)+' МБ · '+(o.meta.category||'без категории');
   status.textContent='Проверка: читаем правила категории…';
   const r=smallTestRule(c,o.meta),p=smallTestPlan(qty.value,r);const ruleSnapshot=JSON.stringify(r);
   plan.textContent=p.units+' компл. = '+p.pieces+' наклеек = '+p.sheets+' листов А4 (по '+r.perSheet+' наклеек).';
   status.textContent='Подготавливаем PNG одного листа А4…';
   const prepared=await smallPrepareOriginal(c,o,r,color,guard,msg=>{guard();status.textContent=msg},dpi);
   status.textContent='Проверяем сохранённый PNG и исходник…';
   const now=await smallTimed('Повторная проверка оригинала',()=>smallReadOriginal(c,a));guard();
   if(now.hash!==o.hash||JSON.stringify(smallTestRule(c,now.meta))!==ruleSnapshot)throw Error('Исходник или правило изменились. Повторите тест.');
   await smallCheckPng(prepared.saved.blob,dpi);
   guard();url=URL.createObjectURL(prepared.saved.blob);preview.src=url;preview.hidden=false;
   last={a,hash:o.hash,ruleSnapshot,color,p,blob:prepared.saved.blob};
   status.textContent='✓ Тест пройден: оригинал найден, правило верно, PNG сохранён и проверен'+(prepared.reused?' (использован готовый лист).':'.');
   result.textContent='Готов один PNG А4 · '+dpi+' DPI · '+smallPixels(dpi)+' px · '+r.perSheet+' наклеек на листе. При печати укажите '+p.sheets+' копий. Ничего не отправлено на Ozon и не напечатано.';
  }catch(e){status.textContent='Тест остановлен: '+e.message;reset()}finally{lock(false)}
 }
 const run=B(dlg,'Запустить тест',runTest);
 const download=B(dlg,'Скачать тестовый PNG',async()=>{
  if(!last||smallTestBusy)return;const v=last;lock(true);
  try{guard();const o=await smallReadOriginal(c,v.a);guard();if(o.hash!==v.hash||JSON.stringify(smallTestRule(c,o.meta))!==v.ruleSnapshot||last!==v)throw Error('Исходник или правило изменились. Запустите тест снова');const a=E('a','');a.href=url;a.download='TEST_'+v.a.replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]/g,'_')+'_A4_копий-'+v.p.sheets+'_'+v.color+'_'+dpi+'dpi.png';a.click()}catch(e){status.textContent=e.message;reset()}finally{lock(false)}
 });download.disabled=true;
 recent.onchange=()=>{article.value=recent.value;reset();status.textContent='Готово к тесту'};
 for(const f of [article,qty,cut])f.oninput=()=>{reset();status.textContent='Готово к тесту'};
 dlg.showModal();
 try{
  const entries=await dbRead('meta',c,true);guard();
  const allEntries=(entries||[]).slice().sort((a,b)=>(Number(b.created)||0)-(Number(a.created)||0));
  const recentEntries=allEntries.slice(0,50);
  sourceCount.textContent='Сохранено оригиналов в этом магазине: '+allEntries.length+'. В списке: '+recentEntries.length+'.'+(allEntries.length>50?' Остальные можно найти по артикулу.':'');
  for(const m of recentEntries)E('option',m.article+' · '+(m.name||m.filename||'')+' · '+(m.category||'без категории'),recent).value=m.article;
  if(!smallTestBusy&&!last&&!article.value){if(recentEntries.length===1){recent.value=recentEntries[0].article;article.value=recent.value}status.textContent=recentEntries.length>1?'Выберите нужный артикул из списка. Товары проверяются отдельно.':recentEntries.length===1?'Найден один сохранённый оригинал. Проверьте артикул.':'В базе пока нет оригиналов. Создайте новый товар или восстановите резервную копию.'}
 }catch(e){if(dlg.open){sourceCount.textContent='Количество оригиналов не удалось определить.';if(!smallTestBusy&&!last)status.textContent='Не удалось загрузить список: '+e.message+'. Можно ввести артикул вручную.'}}
}

 // A synthetic order uses production grouping but never enters records or print state.
function smallMultiGroups(entries){
 const lines=entries.map((e,i)=>{
  const p=smallTestPlan(e.qty,e.r),a=String(e.article).trim();
  if(!a)throw Error('Не указан артикул в позиции '+(i+1));
  return {ready:true,left:p.units,plan:p,r:e.r,p:{offer_id:a,sku:a,name:e.name||a,quantity:p.units},post:{posting_number:'TEST',shipment:''}};
 });
 return productionGroups(lines).flatMap(g=>g.products);
}
async function smallMultiOpen(){
 if(smallTestDialog||smallRun||smallTestBusy)return;
 const c=ptClient();if(!c){smallSay(viewClient,'Выберите магазин.');return}
 if(window.backupRestoring){smallSay(viewClient,'Идёт восстановление резервной копии.');return}
 const dlg=E('dialog','',document.body);smallTestDialog=dlg;dlg.style='box-sizing:border-box;width:min(92vw,720px);max-width:92vw;max-height:88dvh;overflow:auto;background:#20232e;color:#eef0fa;border:1px solid #555;border-radius:12px;padding:16px;overflow-wrap:anywhere';
 const dpi=smallDpi();let entries=[],rows=[],urls=[],loading=true,finished=[],previewUrl='',previewArticle='';
 const close=B(dlg,'Закрыть',()=>{if(!smallTestBusy)dlg.close()});
 function clearPreview(){if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl='';previewArticle='';previewBox.replaceChildren()}
 dlg.addEventListener('cancel',e=>{if(smallTestBusy)e.preventDefault()});
 dlg.addEventListener('close',()=>{clearPreview();for(const u of urls)URL.revokeObjectURL(u);urls=[];smallTestDialog=null;dlg.remove();showSmallQueue()},{once:true});
 E('h3','Тестовый заказ · несколько мелких наклеек',dlg);E('small',dpi+' DPI · '+smallPixels(dpi)+' px',dlg);
 E('p','Имитация одного заказа FBS. Выберите товары и количество комплектов. Реальный заказ не создаётся; остатки и статусы печати не изменяются.',dlg);
 const count=E('p','Загружаем оригиналы…',dlg);
 const fields=E('div','',dlg);
 const add=B(dlg,'+ Добавить товар',()=>{if(rows.length<10){addRow();invalidate()}});
 const cut=addField(dlg,'Линии реза','select',[['auto','По настройкам артикулов'],['white','Все белые'],['black','Все чёрные']]);cut.value='auto';styleField(cut);
 const status=E('p','',dlg);status.setAttribute('role','status');
 const total=E('p','',dlg);total.style='font-weight:bold';
 const run=B(dlg,'Запустить тестовый заказ',runTest);
 const output=E('div','',dlg),previewBox=E('div','',dlg);
 function styleField(f){f.style='box-sizing:border-box;width:100%;max-width:100%;min-width:0';f.parentElement.style='display:flex;flex-direction:column;align-items:stretch;gap:4px;width:100%;box-sizing:border-box;margin:8px 0'}
 function guard(){if(!dlg.open||smallTestDialog!==dlg||ptClient()!==c||window.backupRestoring)throw Error('Магазин изменился или тест закрыт')}
 function lock(v){smallTestBusy=v;close.disabled=v;run.disabled=v||loading;add.disabled=v||loading||rows.length>=10;cut.disabled=v;for(const x of rows){x.select.disabled=v;x.article.disabled=v;x.qty.disabled=v;x.remove.disabled=v||rows.length<=1}for(const b of output.querySelectorAll('button'))b.disabled=v}
 function invalidate(){finished=[];clearPreview();output.replaceChildren();total.textContent='';status.textContent='Готово к тесту';lock(false)}
 function addRow(a='',q=1){
  const box=E('div','',fields);box.style='border:1px solid #555;border-radius:10px;padding:10px;margin:10px 0';
  const select=addField(box,'Сохранённый оригинал','select',[['','Выберите товар']]);styleField(select);
  for(const m of entries)E('option',m.article+' · '+(m.name||m.filename||'')+' · '+(m.category||'без категории'),select).value=m.article;
  const article=addField(box,'Артикул');article.type='text';article.placeholder='Можно ввести вручную';article.value=a;select.value=a;styleField(article);
  const qty=addField(box,'Количество комплектов');qty.type='number';qty.min='1';qty.max='999';qty.step='1';qty.value=String(q);styleField(qty);
  const remove=B(box,'Удалить позицию',()=>{if(rows.length>1){rows=rows.filter(x=>x.box!==box);box.remove();invalidate()}});
  const row={box,select,article,qty,remove};rows.push(row);
  select.onchange=()=>{article.value=select.value;invalidate()};
  article.oninput=()=>{select.value=article.value.trim();invalidate()};qty.oninput=invalidate;
 }
 cut.onchange=invalidate;
 async function checkedResult(v){
  guard();if(!finished.includes(v))throw Error('Запустите тест снова');
  const o=await smallTimed('Чтение оригинала',()=>smallReadOriginal(c,v.a));guard();
  if(o.hash!==v.hash||JSON.stringify(smallTestRule(c,o.meta))!==v.ruleSnapshot)throw Error('Оригинал или правило изменились. Повторите тест.');
  const saved=await smallCacheRead(smallCacheKey(c,v.a,v.color,dpi,JSON.parse(v.ruleSnapshot)));
  if(!smallValidCache(saved,v.hash,smallScriptUrl())||saved.sheetSha!==v.sheetSha||await smallTimed('Проверка PNG',()=>originalHash(saved.blob))!==v.sheetSha)throw Error('Готовый PNG отсутствует или изменился. Повторите тест.');
  await smallCheckPng(saved.blob,dpi);guard();return saved.blob;
 }
 function showResult(v,parent){
  E('p','✓ Готов PNG · '+v.p.sheets+' копий А4'+(v.reused?' · из сохранённых':''),parent);
  B(parent,'Показать лист',async()=>{
   if(smallTestBusy)return;lock(true);
   try{if(previewArticle===v.a){clearPreview();return}const blob=await checkedResult(v);clearPreview();previewUrl=URL.createObjectURL(blob);previewArticle=v.a;E('h4','Лист А4 · '+v.a,previewBox);E('p',JSON.parse(v.ruleSnapshot).perSheet+' наклеек · '+v.p.sheets+' копий',previewBox);const im=E('img','',previewBox);im.alt='Тестовый лист А4';im.classList.add('fbsSheetPreview');im.style.maxHeight='420px';im.src=previewUrl;previewBox.scrollIntoView({block:'nearest'});}catch(e){status.textContent=e.message}finally{lock(false)}
  });
  B(parent,'Скачать PNG · '+v.p.sheets+' копий',async()=>{
   if(smallTestBusy)return;lock(true);
   try{const blob=await checkedResult(v),u=URL.createObjectURL(blob);urls.push(u);const a=E('a','');a.href=u;a.download='TEST_'+v.a.replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]/g,'_')+'_A4_копий-'+v.p.sheets+'_'+v.color+'_'+dpi+'dpi.png';a.click();setTimeout(()=>{URL.revokeObjectURL(u);urls=urls.filter(x=>x!==u)},30000)}catch(e){status.textContent=e.message}finally{lock(false)}
  });
 }
 async function runTest(){
  if(smallTestBusy||smallRun||loading)return;
  invalidate();lock(true);
  try{
   guard();const override=cut.value,inputs=rows.map(x=>({article:x.article.value.trim(),qty:x.qty.value})),validated=[],byArticle=new Map();let invalid=0;
   for(const [idx,x] of inputs.entries()){
    try{
     if(!x.article)throw Error('Введите артикул');
     status.textContent='Проверяем позицию '+(idx+1)+' из '+inputs.length+'…';
     let meta=byArticle.get(x.article);
     if(!meta){const o=await smallTimed('Чтение оригинала',()=>smallReadOriginal(c,x.article));guard();meta={hash:o.hash,r:smallTestRule(c,o.meta),name:o.meta.name||x.article};byArticle.set(x.article,meta)}
     smallTestPlan(x.qty,meta.r);validated.push({...x,...meta});
    }catch(e){guard();invalid++;E('p','Ошибка позиции '+(idx+1)+' ('+(x.article||'нет артикула')+'): '+e.message,output)}
   }
   const groups=smallMultiGroups(validated);
   const units=sum(groups,g=>g.units),pieces=sum(groups,g=>g.pieces),sheets=sum(groups,g=>g.sheets);
   total.textContent=(invalid?'По корректным позициям: ':'Итого заказ: ')+groups.length+' артикулов · '+units+' комплектов · '+pieces+' наклеек · '+sheets+' листов А4.';
   let failed=0;
   for(const [idx,g] of groups.entries()){
    guard();const a=g.items[0].p.offer_id,meta=byArticle.get(a),r=meta.r,ruleSnapshot=JSON.stringify(r);
    const card=E('div','',output);card.style='border:1px solid #555;border-radius:10px;padding:10px;margin:10px 0';
    E('strong',meta.name,card);E('p','Артикул '+a+' · '+g.units+' компл. · '+g.pieces+' наклеек · '+g.sheets+' листов А4',card);
    const message=E('p','Подготовка…',card);
    try{
     const o=await smallTimed('Чтение оригинала',()=>smallReadOriginal(c,a));guard();
     if(o.hash!==meta.hash||JSON.stringify(smallTestRule(c,o.meta))!==ruleSnapshot)throw Error('Оригинал или правило изменились');
     const color=articleCut(o.meta,override);const p=await smallPrepareOriginal(c,o,r,color,guard,msg=>{guard();message.textContent=msg;status.textContent='Артикул '+(idx+1)+' из '+groups.length+': '+msg},dpi);
     const now=await smallTimed('Проверка оригинала',()=>smallReadOriginal(c,a));guard();
     if(now.hash!==meta.hash||JSON.stringify(smallTestRule(c,now.meta))!==ruleSnapshot)throw Error('Оригинал или правило изменились');
     await smallCheckPng(p.saved.blob,dpi);guard();
     const v={a,hash:meta.hash,ruleSnapshot,color,p:{units:g.units,pieces:g.pieces,sheets:g.sheets},sheetSha:p.saved.sheetSha,reused:p.reused};
     finished.push(v);message.remove();showResult(v,card);
    }catch(e){guard();failed++;message.textContent='Ошибка: '+e.message}
   }
   status.textContent=(invalid||failed?'Тест завершён с ошибками. ':'✓ Тестовый заказ проверен. ')+'Готово PNG: '+finished.length+' из '+groups.length+' · готовых к печати листов: '+sum(finished,v=>v.p.sheets)+' из '+sheets+(invalid?' · некорректных позиций: '+invalid:'')+'. Ничего не отправлено на Ozon и не напечатано.';
  }catch(e){status.textContent='Тест остановлен: '+e.message}finally{lock(false)}
 }
 lock(false);dlg.showModal();
 try{
  const list=await smallTimed('Загрузка списка оригиналов',()=>dbRead('meta',c,true));guard();
  const all=(list||[]).slice().sort((a,b)=>(Number(b.created)||0)-(Number(a.created)||0));
  const eligible=all.filter(m=>{try{smallTestRule(c,m);return true}catch{return false}});
  entries=eligible.slice(0,100);
  count.textContent='Оригиналы мелких наклеек с настроенными правилами: '+eligible.length+' из '+all.length+'.'+(eligible.length>100?' Остальные можно ввести по артикулу.':'');
  addRow(entries[0]?.article||'',3);addRow(entries[1]?.article||'',2);status.textContent='Проверьте выбранные позиции или измените количество.';
 }catch(e){if(dlg.open&&smallTestDialog===dlg){count.textContent=e.message;addRow('',3);addRow('',2)}}
 finally{loading=false;if(dlg.open&&smallTestDialog===dlg)lock(false)}
}

const epsonPasswordKey='epsonWorkerLocalPassword';
const epsonRouteKey='epsonPrinterRoutes:v1';
const epsonDefaults={labels_a4:'1',poster_a4:'2',poster_a3:'3'};
const epsonKinds={labels_a4:'Наклейки А4',poster_a4:'Постеры А4',poster_a3:'Постеры А3'};
function epsonRoutes(){const saved=loadJSON(epsonRouteKey,{}),out={...epsonDefaults};for(const k of Object.keys(out))if(['1','2','3'].includes(saved?.[k]))out[k]=saved[k];return out}
function epsonChoosePrinter(kind){const id=epsonRoutes()[kind];if(!id)throw Error('Неизвестный тип товара');if(localStorage.getItem('epsonAskPrinter')!=='1')return id;const answer=prompt('Принтер для '+epsonKinds[kind]+': 1, 2 или 3',id);return ['1','2','3'].includes(answer)?answer:null}
function epsonItemKind(x){if(x.r.sheet==='A3')return 'poster_a3';if(x.r.sheet!=='A4')return '';if(smallLayoutRule(x.r)||/самокле|наклей|этикет/i.test(x.r.paper||""))return 'labels_a4';if(/глянц|фото|постер|матов/i.test(x.r.paper||"")&&x.r.pack===1&&x.r.perSheet===1)return 'poster_a4';return ''}
async function epsonVerifyRoute(form,kind,id,password){
 form.set('targetPrinter',id);
 if(id===epsonDefaults[kind])return;
 const probe=new FormData();for(const [k,v] of form.entries())probe.append(k,v);probe.set('dryRun','true');
 const res=await fetch('https://ozon-epson-print.purgenpurga.workers.dev/api/ozon/print',{method:'POST',headers:{Authorization:'Basic '+btoa('admin:'+password)},body:probe,redirect:'error',signal:AbortSignal.timeout(120000)});const raw=await res.text();
 if(res.status===401&&raw.trim()==='Login required'){try{if(epsonSavedPassword()===password)window.appSecrets.removeItem(epsonPasswordKey)}catch{}throw Error('Пароль Worker отклонён. Повторите с новым паролем.')}
 let data;try{data=JSON.parse(raw)}catch{throw Error('Не удалось проверить принтер: HTTP '+res.status)}
 if(!res.ok||data.status!=='preview'||String(data.printer)!==id)throw Error('Назначение не подтверждено сервером. Проверьте, что установлен Worker 3.0.2 или новее. '+(data.error||''));
}
window.epsonChoosePrinter=epsonChoosePrinter;window.epsonVerifyRoute=epsonVerifyRoute;
function epsonSavedPassword(){try{return window.appSecrets.getItem(epsonPasswordKey)||''}catch{return ''}}
function mountEpsonPaperReference(settings){
 const api=window.epsonPaperRules,d=E('details','',settings);E('summary','Справочник Epson · 110 форматов / 440 профилей',d);
 E('small','Данные Smart Panel 5.5.0, не настройки облачного принтера. Сетка Epson не равна DPI изображения. Поворот — ориентация листа, не поворот фотографии.',d);
 const paper=E('select','',d),dpi=E('select','',d),turn=E('select','',d);for(const p of api.all().filter(x=>x.dpi===360))E('option',p.name+' · '+p.paperMm.map(v=>v.toFixed(1)).join(' × ')+' мм',paper).value=String(p.id);
 for(const n of [360,300,720,600])E('option',n+' dpi · сетка Epson',dpi).value=String(n);
 for(const [v,t] of [[0,'Как в таблице'],[270,'90° влево'],[180,'180°'],[90,'90° вправо']])E('option',t,turn).value=String(v);
 const out=E('pre','',d);out.style='white-space:pre-wrap;overflow-wrap:anywhere';let imported=null;
 function draw(){const q=api.get(Number(paper.value),Number(dpi.value),Number(turn.value));if(!q)return;const names=['Слева','Сверху','Справа','Снизу'];let lines=[q.name+' · '+q.paperDots.join(' × ')+' точек','Расширенная область: '+q.expandedDots.join(' × ')+' точек',...names.map((n,i)=>n+': '+q.bleed[i].toFixed(3)+' мм ('+(-q.signed[i])+' точек) · с полями '+(q.bordered[i]*25.4/q.dpi).toFixed(3)+' мм'),'Центр X/Y: '+q.center.map(v=>v.toFixed(3)).join(' / ')+' мм'];if(imported){const base=api.get(q.id,q.dpi),v=imported.find(x=>x.id===q.id);lines.push(v?'DAT: '+(v.paperDots.join(',')===base.paperDots.join(',')?'размер в точках совпадает':'размер отличается; уточните сетку')+' · '+JSON.stringify(v.modes):'DAT: формат отсутствует')}out.textContent=lines.join('\n')}
 paper.onchange=dpi.onchange=turn.onchange=draw;draw();
 E('small','Сверка area_info.dat — только чтение на устройстве, не подмена профиля. Выбирайте файл после подключения нужного принтера в Smart Panel.',d);
 const file=E('input','',d);file.type='file';file.accept='.dat';const status=E('small','',d);file.onchange=async()=>{try{const f=file.files[0];if(!f)return;if(f.size>1000000)throw Error('Файл слишком большой');imported=api.parseDat(await f.arrayBuffer());status.textContent='Прочитано форматов: '+imported.length;draw()}catch(e){imported=null;status.textContent=e.message;draw()}};
 B(d,'Сбросить сравнение DAT',()=>{imported=null;file.value='';status.textContent='';draw()});
 const ipp=E('details','',d);E('summary','L8180 · результаты PrintDesk / IPP',ipp);
 E('p','A5: 148 × 210 мм, нулевые поля отклонены (0x040E); 210 × 148 мм, нулевые поля приняты (0x0000) во всех четырёх проверенных комбинациях. orientation-requested отклонён (0x040B). Это Validate-Job, не физическая печать. 150 × 210 мм — отдельный размер, не A5.',ipp);
 E('small','При прямой IPP проверять media-col в сотых долях мм, все четыре поля, media-type/source и ipp-attribute-fidelity=true; не переносить IPP настройки на Epson Connect без проверки.',ipp);
 const details=E('pre',JSON.stringify(api.ipp,null,2),ipp);details.style='white-space:pre-wrap;overflow-wrap:anywhere;max-height:45vh;overflow:auto';
}
function initEpsonSettings(){
 const settings=$('epsonSettingsBody');if(!settings||settings.dataset.ready)return;settings.dataset.ready='1';
 if(window.epsonPaperRules)mountEpsonPaperReference(settings);
 const pass=E('input','',settings);pass.type='password';pass.autocomplete='off';pass.placeholder='Пароль администратора Worker';pass.setAttribute('aria-label','Пароль Epson Worker');
 const passStatus=E('small','',settings);
 const refreshPass=()=>{passStatus.textContent=epsonSavedPassword()?'Пароль доступен в этой вкладке':'Пароль не сохранён'};
 $('settings-epson').addEventListener('toggle',refreshPass);refreshPass();
 E('small','Новый пароль действует до закрытия вкладки. Управление прежними ключами находится в настройках Ozon.',settings);
 B(settings,'Сохранить пароль',()=>{if(!pass.value)return;try{window.appSecrets.setItem(epsonPasswordKey,pass.value);pass.value='';refreshPass()}catch(e){passStatus.textContent='Не удалось сохранить: '+e.message}});
 B(settings,'Удалить пароль',()=>{try{window.appSecrets.removeItem(epsonPasswordKey);pass.value='';refreshPass()}catch(e){passStatus.textContent=e.message}});
 E('h3','Назначение принтеров',settings);
 E('small','Для изменённых назначений требуется Worker 3.0. Формат и тип бумаги должны соответствовать профилю выбранного принтера на сервере.',settings);
 const fields={};for(const [k,name] of Object.entries(epsonKinds)){const label=E('label',name,settings);const select=E('select','',label);for(const id of ['1','2','3'])E('option','Принтер №'+id,select).value=id;select.value=epsonRoutes()[k];fields[k]=select}
 const askLabel=E('label','',settings),ask=E('input','',askLabel);ask.type='checkbox';ask.checked=localStorage.getItem('epsonAskPrinter')==='1';E('span','Спрашивать номер принтера перед отправкой',askLabel);
 const routeStatus=E('p','',settings);routeStatus.setAttribute('role','status');
 B(settings,'Сохранить назначения',()=>{try{localStorage.setItem(epsonRouteKey,JSON.stringify(Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]))));localStorage.setItem('epsonAskPrinter',ask.checked?'1':'0');scheduleAutoBackup();routeStatus.textContent='Назначения сохранены.'}catch(e){routeStatus.textContent=e.message}});
 B(settings,'Восстановить стандартные назначения',()=>{try{localStorage.removeItem(epsonRouteKey);localStorage.removeItem('epsonAskPrinter');for(const k of Object.keys(fields))fields[k].value=epsonDefaults[k];ask.checked=false;scheduleAutoBackup();routeStatus.textContent='Стандартные назначения восстановлены.'}catch(e){routeStatus.textContent=e.message}});
}
initEpsonSettings();
function ensureSmallPanel(){
 if(smallPanel)return smallPanel;
 const panel=E('details','');panel.className='panel fbsCompactGroup';panel.id='fbsSmallGroup';$('fbsQueue').parentElement.before(panel);
 const summary=E('summary','',panel);E('strong','Подготовка к печати · Мелкие наклейки',summary);const count=E('small','Мелкие наклейки',summary);
 E('small','А4 · размер, комплект и раскладка из правил категории',panel);
 const autoBox=E('div','',panel);autoBox.className='fbsSmallAutoBox';const autoLabel=E('label','',autoBox),auto=E('input','',autoLabel);auto.type='checkbox';auto.setAttribute('aria-label','Автоматически готовить мелкие наклейки');E('strong','Автоподготовка листов',autoLabel);const autoStatus=E('p','',autoBox);autoStatus.setAttribute('role','status');
 auto.onchange=()=>{const c=viewClient;try{smallAutoSet(c,auto.checked);if(!auto.checked&&smallRun?.automatic){smallRun.cancel=true;smallSay(c,'Автоподготовка остановится после текущего листа.')}if(auto.checked){smallAutoFailures.clear();smallAutoNote(c,'Автоподготовка включена.');}showSmallQueue()}catch(e){auto.checked=smallAutoEnabled(c);smallAutoNote(c,e.message)}};
 const status=E('p','',panel);status.setAttribute('role','status');const body=E('div','',panel);
 const tests=E('details','');tests.className='panel fbsCompactGroup';tests.id='fbsTests';$('fbsRuleGroup').after(tests);
 const ts=E('summary','',tests);E('strong','Тестирование',ts);E('small','Проверка раскладки без настоящих заказов',ts);
 const actions=E('div','',tests);actions.className='fbsTestActions';
 const test=B(actions,'Тестовая раскладка по артикулу',smallTestOpen);
 const multi=B(actions,'Тестовый заказ · несколько товаров',smallMultiOpen);
 smallPanel={panel,count,status,body,test,multi,auto,autoStatus,autoClient:''};return smallPanel;
}
function showSmallQueue(){
 const dpi=smallDpi();$('fbsPrintDpi').value=String(dpi);$('fbsPrintDpi').disabled=!!smallRun||!!smallTestDialog;
 const ui=ensureSmallPanel(),c=viewClient,cut=smallCut(c),lines=currentLines(c),journal=epsonJournal(c),groups=smallGroups(c,lines,journal),unconfigured=lines.filter(l=>l.left&&!l.ready);
 const partial=lines.filter(l=>l.left&&l.ready&&smallLayoutRule(l.r)&&!smallRule(l.r)&&epsonLineStatus(l,journal)==='new');
 ui.body.replaceChildren();ui.test.disabled=ui.multi.disabled=!!smallRun||!!smallTestDialog;
 ui.auto.checked=smallAutoEnabled(c);ui.auto.disabled=!c||window.backupRestoring;
 if(ui.autoClient!==c){ui.autoClient=c;ui.autoStatus.textContent=''}
 if(!ui.auto.checked)smallAutoNote(c,'Автоподготовка выключена. Готовые листы сохранены.');else if(!cut)smallAutoNote(c,'Выберите цвет линий реза один раз.');else if(!ui.autoStatus.textContent)smallAutoNote(c,'Ожидаем проверку очереди…');ui.status.textContent=smallMessageClient===c?smallMessage:'';
 ui.count.textContent=(groups.length+partial.length)+' партий · '+(sum(groups,g=>g.units)+sum(partial,l=>l.left))+' компл. · '+(sum(groups,g=>g.sheets)+sum(partial,l=>l.plan.sheets))+' листов А4'+(smallRun?' · подготовка…':'');
 const dashboard=E('div','',ui.body);dashboard.style='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0';
 const primary=E('div','',ui.body);primary.style='display:grid;gap:8px;margin:12px 0';
 const settings=E('details','',ui.body);settings.style='margin:10px 0;padding:10px;border:1px solid #485164;border-radius:12px';E('summary','Настройки и диагностика · '+dpi+' DPI',settings);
 const controls=E('div','',settings);controls.className='fbsActions';
 E('small','Линии реза: белые по умолчанию. Индивидуальный цвет — в базе оригиналов.',controls);
 const mixed=mixedQueueGroups(c,lines,journal);const start=B(controls,'Подготовить листы и наборы',()=>smallRunGroups(c,[...groups,...mixed],cut));start.disabled=!!smallRun||!cut||!groups.length&&!mixed.length;
 const batchPrint=B(primary,'Подготовить и отправить в Epson',async()=>{
  try{const saved=await epsonPartyRead(c);if(saved){openLibraryPrint(c,saved.items,saved.orderLines,()=>show(),true,saved);return}}catch(e){smallSay(c,'Не удалось прочитать очередь: '+e.message);return}
  const ready=epsonNewLines(c).filter(l=>l.post.status==='awaiting_packaging'&&l.left&&l.ready&&smallLayoutRule(l.r));
  if(!ready.length)return;
  try{const batch=buildSmallBatch(ready);openLibraryPrint(c,batch.items,ready,()=>show(),true)}catch(e){smallSay(c,e.message)}
 });batchPrint.disabled=true;
 if(c)epsonPartyRead(c).then(saved=>{
  if(!batchPrint.isConnected||c!==viewClient)return;
  batchPrint.disabled=!!smallRun||(!saved&&(!cut||!groups.length&&!partial.length));
  if(saved){
   const progress=epsonPartyProgress(saved.rows,saved.orderLines,saved.id,epsonJournal(c),states(c));
    batchPrint.textContent='Продолжить сохранённую партию Epson · '+progress.pending+' к отправке'+(progress.uncertain?' · '+progress.uncertain+' к проверке':'');
    const partyInfo=E('div','',primary);partyInfo.className='fbsLine';E('strong','Сохранённая партия',partyInfo);E('p',epsonProgressText(progress),partyInfo);
    B(partyInfo,'Диагностика партии · JSON',async()=>{try{const current=await epsonPartyRead(c);if(!current||current.id!==saved.id||c!==ptClient()||c!==viewClient)throw Error('Партия изменилась');downloadEpsonDiagnostic(current,epsonJournal(c),states(c));smallSay(c,'Запрошено скачивание отчёта. В нём нет паролей, ключей API и изображений.')}catch(e){smallSay(c,e.message)}});
    const details=E('details','',partyInfo);E('summary','Состояние по артикулам',details);
    for(const a of progress.articles)E('p',a.article+' · '+epsonProgressText(a),details);
    const closePrinted=B(primary,'Вся сохранённая партия уже напечатана — завершить',async()=>{
    if(libraryPrintDialog||c!==ptClient()||c!==viewClient||window.backupRestoring)return;
    if(!confirm('Все '+saved.rows.length+' листов именно этой партии уже физически напечатаны? Только её позиции будут закрыты; новые заказы останутся к печати. История Epson сохранится.'))return;
    closePrinted.disabled=true;batchPrint.disabled=true;
    try{
     const current=await epsonPartyRead(c);
     if(!current||current.id!==saved.id||c!==ptClient()||c!==viewClient||window.backupRestoring)throw Error('Партия изменилась. Обновите очередь.');
     const st=states(c);
     for(const l of current.orderLines){const target=l.done+l.left;if((Number(st[l.key]?.printed)||0)<target)st[l.key]={printed:target,rule:l.r,at:Date.now(),source:'party-confirmed'};}
     localStorage.setItem(stateKey(c),JSON.stringify(st));
     const journal=epsonJournal(c);for(const j of journal)if(j.partyId===current.id&&['accepted','uncertain'].includes(j.status)){j.status='printed';j.printedAt=Date.now();}
     epsonWrite(c,journal);
     await smallCacheWrite(epsonPartyKey(c),{active:false});scheduleAutoBackup();show();smallSay(c,'Партия завершена. Можно печатать новые заказы.');
    }catch(e){smallSay(c,e.message);if(closePrinted.isConnected){closePrinted.disabled=false;batchPrint.disabled=false}}
   });closePrinted.style='width:100%;white-space:normal';
   const oldKeys=new Set(saved.orderLines.map(l=>l.key));const newLines=epsonNewLines(c).filter(l=>!oldKeys.has(l.key)&&l.ready&&smallLayoutRule(l.r));
   if(newLines.length)E('p','Новые заказы вне сохранённой партии: '+newLines.length+' позиций · '+sum(newLines,l=>l.plan.sheets)+' листов. Для печати используйте «Открыть готовый лист» у нового заказа ниже.',controls);
   B(controls,'Удалить сохранённую партию',async()=>{if(epsonJournal(c).some(j=>j.partyId===saved.id&&j.totalRows>j.copies&&epsonOutstanding(c,j)))return smallSay(c,'Есть частично отправленный тираж. Сначала сверьте его в истории Epson.');if(libraryPrintDialog||c!==viewClient||!confirm('Удалить готовые листы партии? Отправленные задания останутся в истории Epson.'))return;try{await smallCacheWrite(epsonPartyKey(c),{active:false});scheduleAutoBackup();showSmallQueue()}catch(e){smallSay(c,e.message)}});
  }
 }).catch(e=>{if(batchPrint.isConnected)smallSay(c,'Ошибка чтения очереди: '+e.message)});
 const queueState=states(c);
 const sent=journal.filter(j=>j.status==='uncertain'&&epsonOutstanding(c,j,queueState));
 B(primary,'История Epson · '+journal.length+' заданий'+(sent.length?' · '+sent.length+' к проверке':''),()=>epsonHistoryDialog(c));
 const eligible=lines.filter(l=>l.post.status==='awaiting_packaging'&&l.ready&&smallLayoutRule(l.r));
 const counts=epsonSheetCounts(eligible,journal);
 const sections={};const colors={new:'#b4a5ff',accepted:'#86b5ff',uncertain:'#ffbd70',printed:'#74dba4'};
 for(const [state,label] of [['new','К печати'],['accepted','Отправлено'],['uncertain','К проверке'],['printed','Напечатано / принято']]){
  const n=counts[state];
  const tile=B(dashboard,'',()=>{const section=sections[state];if(section){section.open=true;section.scrollIntoView({block:'nearest',behavior:'smooth'})}});
  tile.style='display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;padding:12px;border:1px solid #485164;border-radius:12px;text-align:left;background:#272e3e;color:#eef0fa';
  const number=E('strong',String(n),tile);number.style='font-size:28px;line-height:1.1;color:'+colors[state];E('span',label,tile);E('small','листов',tile);
 }
 function queueCard(state,label){const section=E('details','',ui.body);sections[state]=section;section.style='margin:10px 0;padding:12px;border:1px solid #485164;border-radius:12px;background:#272e3e;color:#eef0fa';const header=E('summary',label,section);header.style='font-weight:600;line-height:1.4;color:'+colors[state];return section}
 batchPrint.style='width:100%;min-height:48px;background:#6750c9;color:white';
 B(controls,'Почему заказ не в очереди?',()=>epsonQueueDiagnostic(c));
 E('small','Принятые Epson задания автоматически считаются выполненными. При необходимости допечатайте из истории. Неопределённая отправка не закрывается автоматически.',settings);
 if(smallRun)B(controls,'Остановить после текущего листа',()=>{smallRun.cancel=true;if(smallRun.automatic){try{smallAutoSet(c,false);ui.auto.checked=false;smallAutoNote(c,'Автоподготовка выключена.')}catch(e){smallAutoNote(c,e.message)}}smallSay(c,'Остановка после текущего листа…')});
 if(!counts.new)E('small','Нет новых листов к отправке.',primary);
 if(unconfigured.length)E('small','Без оригинала или правил: '+unconfigured.length+' позиций всех форматов.',settings);


 const newSection=queueCard('new','Новые заказы · '+counts.new+' листов');newSection.open=groups.length+partial.length>0;if(!groups.length&&!partial.length)E('small',counts.new?'Продолжите сохранённую партию.':'Нет новых заказов',newSection);
 for(const l of partial){
  const box=E('div','',newSection);box.className='fbsLine';
  E('strong',l.p.offer_id+' · '+l.post.posting_number,box);
  B(box,'Оригинал и редактирование',()=>quickOriginal(c,{article:l.p.offer_id,name:l.p.name,sku:l.p.sku}));
  const rest=l.plan.pieces%l.r.perSheet;
  E('small',l.plan.sheets+' листов · на последнем '+(rest||l.r.perSheet)+' из '+l.r.perSheet,box);
  if(l.m?.mixedSet){const tag=E('small','Проверяем готовые листы набора…',box);const g=mixed.find(x=>x.items[0].key===l.key);const prepare=B(box,'Подготовить набор',()=>{if(g)smallRunGroups(c,[g],cut)});prepare.disabled=!!smallRun||!g;const open=B(box,'Открыть набор для печати',()=>openLibraryPrint(c,[{m:l.m,r:l.r,q:l.left}],[l],show,true));open.disabled=!!smallRun;smallCacheRead(mixedCacheKey(c,l.m,l.r,l.left,articleCut(l.m),dpi)).then(async v=>{const hash=await printSourceHash(l.m);if(tag.isConnected)tag.textContent=v?.hash===hash&&v.engine===smallScriptUrl()&&v.pages?.length===l.plan.sheets?'Листы набора сохранены · '+l.plan.sheets+' шт.':'Набор ожидает подготовки'}).catch(e=>{if(tag.isConnected)tag.textContent=e.message})}else B(box,'Сформировать без лишних наклеек',()=>openLibraryPrint(c,[{m:l.m,r:l.r,q:l.left}],[l],show,true));
 }
 for(const g of groups){
  const l=g.items[0],article=l.p.offer_id,row=E('div','',newSection);row.className='fbsLine';
  const content=E('div','',row);content.className='fbsProduct';thumb(content,c,article);const info=E('div','',content);
  E('strong',l.p.name,info);E('small','К печати: '+g.units+' новых/оставшихся комплектов · '+g.pieces+' наклеек · артикул '+article,info);E('strong',g.sheets+' копий А4 · '+l.r.width+'×'+l.r.height+' см · '+l.r.perSheet+' на листе · '+l.r.pack+' в комплекте',info);
  const tag=E('small',cut?'Проверяем сохранённый лист…':'Выберите линии реза',info);
  const actions=E('div','',row);actions.className='fbsActions';
  B(actions,'Оригинал и редактирование',()=>quickOriginal(c,{article,name:l.p.name,sku:l.p.sku}));
  const prepare=B(actions,'Подготовить лист',()=>smallRunGroups(c,[g],cut));prepare.disabled=!!smallRun||!cut;
  const open=B(actions,'Открыть готовый лист',()=>smallOpen(c,g,cut));open.disabled=true;
  const mark=B(actions,'Отметить партию напечатанной',async()=>{mark.disabled=true;try{await markGroupPrinted(c,g,true)}finally{if(mark.isConnected)mark.disabled=!!smallRun}});mark.disabled=!!smallRun;
  const detail=E('details','',row);E('summary','Отправления: '+new Set(g.items.map(x=>x.post.posting_number)).size,detail);for(const x of g.items)E('small',x.post.posting_number+' · '+x.left+' компл. · '+x.plan.sheets+' листов',detail);
  if(cut)smallCacheRead(smallCacheKey(c,article,articleCut(l.m),dpi,l.r)).then(async v=>{
   if(!tag.isConnected||c!==viewClient||cut!==smallCut(c)||dpi!==smallDpi())return;
   let hash=await printSourceHash(l.m);if(!hash&&v){const source=await dbRead('images',key(c,article));if(source)hash=await printSourceHash(l.m,await originalHash(source))}
   if(!tag.isConnected||c!==viewClient||cut!==smallCut(c)||dpi!==smallDpi())return;
   const ready=smallValidCache(v,hash,smallScriptUrl());tag.textContent=ready?'Лист сохранён · '+dpi+' DPI · '+cutLabel(articleCut(l.m))+' линия':'Лист ещё не подготовлен';open.disabled=!ready||!!smallRun;
   if(ready)prepare.textContent='Проверить / использовать лист';
  }).catch(e=>{if(tag.isConnected)tag.textContent='Не удалось проверить лист: '+e.message});
 }
 for(const [state,label] of [['accepted','Отправленные в Epson'],['uncertain','Ошибки / неизвестный статус'],['printed','Завершённые заказы']]){
  const entries=eligible.filter(l=>epsonLineStatus(l,journal)===state);
  const section=queueCard(state,label+' · '+entries.length+' позиций'+(' · '+counts[state]+' листов'));
  if(!entries.length)E('small','Нет позиций',section);
  for(const l of entries){
   const row=E('div','',section);row.className='fbsLine';
   const product=E('div','',row);product.className='fbsProduct';thumb(product,c,l.p.offer_id);const info=E('div','',product);E('strong',l.p.name+' · '+l.p.offer_id,info);E('small',l.post.posting_number+' · '+(state==='printed'?l.done:l.left)+' компл.',info);
   const matches=journal.filter(j=>j.lines.some(a=>a.key===l.key)&&(state==='printed'?['printed','accepted'].includes(j.status):(j.status===state||state==='uncertain'&&['accepted','printed'].includes(j.status))&&j.lines.some(a=>a.key===l.key&&Number(a.target)>l.done)));
   for(const run of epsonHistoryCards(matches,journal)){
    const block=E('div','',row);
    E('small',time(Math.max(...run.scope.map(j=>j.at)))+' · '+(run.printers.length>1?'принтеры №'+run.printers.join(', №'):'принтер №'+(run.printers[0]||'—'))+' · '+(run.invalid?'Тираж требует сверки':run.total+' листов в тираже'),block);
    if(run.scope.length>1||run.total!==run.active[0]?.copies)E('small','Заданий: '+run.active.length+' · принято: '+run.accepted+' · проверить: '+run.uncertain+(run.total!==null?' · без задания: '+Math.max(0,run.total-run.accepted-run.uncertain):''),block);
    const actions=E('div','',block);actions.className='fbsActions';
    B(actions,run.scope.length>1||run.total>1?'Эскизы и действия · '+(run.total??'проверить')+' л.':'Эскиз и действия',()=>epsonHistoryDialog(c,run.id));
    // Keep individual recovery controls in the full dialog rather than duplicate them here.
   }
  }
 }
 smallAutoSchedule();
}
function smallQueueButton(parent){B(parent,'В очередь мелких наклеек',()=>{const ui=ensureSmallPanel();ui.panel.open=true;ui.panel.scrollIntoView({behavior:'smooth',block:'start'})})}

// A single setup task per article in the current shop; no guessing from file names.
function setupGroups(lines){
 const groups=new Map();
 for(const l of lines){
  if(l.post.status!=='awaiting_packaging'||!l.left||l.ready)continue;
  const article=String(l.p.offer_id);
  if(!groups.has(article))groups.set(article,{article,items:[],postings:new Set(),units:0,deadline:Infinity,reasons:new Set()});
  const g=groups.get(article);g.items.push(l);g.postings.add(l.post.posting_number);g.units+=l.left;g.deadline=Math.min(g.deadline,deadlineValue(l.post.shipment));g.reasons.add(l.problem||'Требует настройки');
 }
 return [...groups.values()].sort((a,b)=>a.deadline===b.deadline?a.article.localeCompare(b.article):a.deadline<b.deadline?-1:1);
}

let bulkOriginalDialog=null;
function bulkOriginalTargets(lines){return setupGroups(lines).filter(g=>g.items.some(l=>!l.m))}
function bulkOriginalStem(name){return String(name||'').replace(/\.[^.]+$/,'').normalize('NFC').trim().toLowerCase()}
function bulkOriginalMatch(file,groups,history=[]){
 const stem=bulkOriginalStem(file.name);if(!stem)return {article:'',hint:'Выберите товар вручную'};
 const norm=x=>String(x||'').normalize('NFC').trim().toLowerCase();
 const exact=groups.filter(g=>norm(g.article)===stem);
 if(exact.length===1)return {article:exact[0].article,hint:'Имя файла совпадает с артикулом'};
 const parts=stem.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
 const byToken=groups.filter(g=>norm(g.article).length>=4&&parts.includes(norm(g.article)));
 if(byToken.length===1)return {article:byToken[0].article,hint:'Артикул найден в имени файла'};
 if(exact.length>1||byToken.length>1)return {article:'',hint:'В имени несколько возможных артикулов'};
 const found=groups.filter(g=>g.items.some(l=>norm(l.p.name)===stem)||history.some(h=>String(h.article)===g.article&&(norm(h.name)===stem||h.filename&&bulkOriginalStem(h.filename)===stem)));
 if(found.length===1)return {article:found[0].article,hint:'Совпадение имени файла с названием или историей — проверьте'};
 return {article:'',hint:found.length>1?'Несколько совпадений — выберите вручную':'Нет точного совпадения — выберите вручную'};
}
function bulkOriginalCheck(rows){
 const counts=new Map();for(const r of rows)if(r.article)counts.set(r.article,(counts.get(r.article)||0)+1);
 return rows.map(r=>!r.article?'Не выбран товар':counts.get(r.article)>1?'Артикул выбран несколько раз':!r.category?'Не выбрана категория':'');
}
async function bulkOriginalWrite(c,l,file,cat){
 const article=String(l.p.offer_id),k=key(c,article);
 if(bindingOriginals.has(k))throw Error('Артикул уже обрабатывается');
 bindingOriginals.add(k);
 const guard=()=>{if(c!==ptClient()||c!==viewClient||window.backupRestoring)throw Error('Магазин изменился или идёт восстановление');if(!currentLines(c).some(x=>String(x.p.offer_id)===article&&x.left>0&&!x.m))throw Error('Товар уже настроен или больше не ожидает печати');if(!printCategories(c).includes(cat))throw Error('Категория больше недоступна')};
 try{
  guard();if(!file?.size||!file.type.startsWith('image/'))throw Error('Некорректный файл изображения');
  const im=await createImageBitmap(file);im.close();guard();
  const sha=await originalHash(file),prior=await dbRead('meta',k),old=await dbRead('images',k);guard();
  // Batch binding is for missing originals only. Never replace anything already on disk.
  if(prior||old)throw Error('Оригинал или запись уже существует. Проверьте одиночную привязку.');
  const meta={key:k,client:c,article,name:l.p.name,category:cat,filename:file.name,created:Date.now(),size:file.size,mime:file.type,sha256:sha,lastModified:file.lastModified,storage:'local'};
  const db=await openDb();guard();
  await new Promise((ok,no)=>{
   const tx=db.transaction(['meta','images'],'readwrite'),ms=tx.objectStore('meta'),bs=tx.objectStore('images');let reason;
   const abort=msg=>{reason=Error(msg);tx.abort()};
   const r=ms.get(k);r.onsuccess=()=>{if(r.result){abort('Запись появилась в другой вкладке');return}const b=imageGet(bs,k);b.onsuccess=()=>{try{guard()}catch(e){abort(e.message);return}if(b.result){abort('Файл появился в другой вкладке');return}ms.add(meta);imagePut(bs,file,k,sha)}};
   tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(reason||tx.error||Error('Не удалось записать оригинал'));
  });
  const saved=await dbRead('images',k),m=await dbRead('meta',k);
  if(!saved||saved.size!==file.size||m?.sha256!==sha||await originalHash(saved)!==sha)throw Error('Не подтверждена контрольная сумма сохранённого файла; проверьте реестр');
  return meta;
 }finally{bindingOriginals.delete(k)}
}

function bulkProductSearch(groups,query){
 const words=String(query||'').trim().toLowerCase().split(/\s+/).filter(Boolean);
 return groups.filter(g=>{const fields=[g.article,...g.items.flatMap(l=>[l.p.name,l.p.sku,l.post.order_number,l.post.posting_number])].map(v=>String(v??'').toLowerCase()).join(' ');return words.every(word=>fields.includes(word))});
}
function openBulkProductPicker(c,original,current,used,choose){
 if(c!==ptClient()||c!==viewClient||window.backupRestoring||document.querySelector('.fbsBulkPicker[open]'))return;
 const dlg=E('dialog','',document.body);dlg.className='fbsBulkPicker';dlg.setAttribute('aria-label','Выбор товара для оригинала');
 const top=E('div','',dlg);top.className='fbsBulkPickerTop';
 const head=E('div','',top);head.className='fbsBulkHead';E('h3','Выберите товар',head);B(head,'Закрыть ×',()=>dlg.close());
 const reference=E('div','',top);reference.className='fbsBulkReference';const preview=E('img','',reference);preview.src=original.url;preview.alt='Оригинал для сравнения';const desc=E('div','',reference);E('small','Подбираем товар для файла',desc);E('strong',original.file.name,desc);
 const field=E('div','',top);field.className='fbsBulkSearch';const search=E('input','',field);search.type='text';search.placeholder='Название, артикул, номер заказа';search.setAttribute('aria-label','Поиск по названию, артикулу, заказу или отправлению');search.autocomplete='off';const clear=B(field,'×',()=>{search.value='';render(true);search.focus()});clear.setAttribute('aria-label','Очистить поиск');clear.hidden=true;
 const count=E('small','',top);count.setAttribute('role','status');
 const list=E('div','',dlg);list.className='fbsBulkPickerRows';
 const bottom=E('div','',dlg);bottom.className='fbsBulkPickerFoot';const more=B(bottom,'Показать ещё',()=>{limit+=24;render(false)});const reset=B(bottom,'Снять выбор товара',()=>{if(live()){choose('');dlg.close()}});reset.hidden=!current;
 let limit=24;
 const live=()=>dlg.open&&c===ptClient()&&c===viewClient&&!window.backupRestoring;
 function render(resetPage){
  if(resetPage){limit=24;dlg.scrollTop=0}
  clear.hidden=!search.value;list.replaceChildren();
  if(!live()){count.textContent='Магазин изменился. Закройте окно.';more.hidden=true;return}
  const groups=bulkOriginalTargets(currentLines(c)),matches=bulkProductSearch(groups,search.value),claimed=used();
  count.textContent='Найдено: '+matches.length+' из '+groups.length+' · показано '+Math.min(limit,matches.length);
  if(!matches.length)E('p','Нет товаров по запросу. Проверьте номер или название.',list);
  for(const g of matches.slice(0,limit)){
   const l=g.items[0],row=E('div','',list);row.className='fbsBulkPickerRow';row.dataset.selected=String(g.article===current);
   const img=E('img','',row);img.className='fbsBulkPickerThumb';img.alt='Фото…';img.loading='lazy';img.dataset.fbsClient=c;img.dataset.fbsArticle=g.article;
   img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-label','Увеличить фото '+g.article);
   const zoom=()=>showCardPhoto(c,g.article,false);img.onclick=zoom;img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();zoom()}};
   paintPhoto(img,photoEntry(c,g.article));if(!photoEntry(c,g.article))enqueuePhoto(c,g.article);
   const info=E('div','',row);info.className='fbsBulkPickerInfo';E('strong',l.p.name,info);E('small','Артикул: '+g.article,info);E('small',g.postings.size+' отправл. · '+g.units+' компл./шт.',info);
   const matching=g.items.find(x=>search.value.trim()&&[x.post.order_number,x.post.posting_number].some(v=>String(v||'').toLowerCase().includes(search.value.trim().toLowerCase())));
   const post=(matching||l).post;E('small','Отправление: '+post.posting_number,info);if(post.order_number)E('small','Заказ: '+post.order_number,info);
   const occupied=claimed.has(g.article)&&g.article!==current;
   const pick=B(info,occupied?'Выбран для другого файла':g.article===current?'Выбран ✓':'Выбрать',()=>{
    if(!live())return;
    if(used().has(g.article)&&g.article!==current){render(false);return}
    if(!bulkOriginalTargets(currentLines(c)).some(x=>x.article===g.article)){render(false);return}
    choose(g.article);dlg.close();
   });pick.disabled=occupied;pick.className=g.article===current?'':'primary';
  }
  more.hidden=matches.length<=limit;
 }
 let filterTimer;const delayedFilter=()=>{clearTimeout(filterTimer);filterTimer=setTimeout(()=>{if(search.isConnected)render(true)},180)};
 search.oninput=()=>delayedFilter();search.onkeydown=e=>{if(e.key==='Escape'&&search.value){e.preventDefault();e.stopPropagation();search.value='';render(true)}};
 dlg.addEventListener('close',()=>dlg.remove(),{once:true});
 dlg.showModal();render(true);
}

function openBulkOriginals(c){
 if(bulkOriginalDialog||c!==ptClient()||c!==viewClient||window.backupRestoring)return;
 const groups=bulkOriginalTargets(currentLines(c)),cats=printCategories(c);
 if(!groups.length){setStatus('Нет недостающих оригиналов');return}
 if(!cats.length){setStatus('Создайте категорию печати сначала');return}
 const history=[loadJSON('ptBatchImport:'+c,null),...loadJSON('ptBatchHistory:'+c,[])].flatMap(h=>Array.isArray(h?.items)?h.items:[]);
 const dlg=E('dialog','',document.body);dlg.className='fbsBulkDialog';dlg.setAttribute('aria-label','Массовая привязка оригиналов');bulkOriginalDialog=dlg;
 const head=E('div','',dlg);head.className='fbsBulkHead';E('h3','Массовая привязка',head);const close=B(head,'Закрыть ×',()=>{if(!saving)dlg.close()});
 E('p','Выберите оригинальные файлы. Сверьте каждый с главным фото Ozon, назначьте категорию и сохраните подтверждённые связи.',dlg);
 const picker=E('input','',dlg);picker.type='file';picker.accept='image/*';picker.multiple=true;picker.setAttribute('aria-label','Выберите оригиналы');
 const groupTools=E('div','',dlg);groupTools.className='fbsBulkTools';const catAll=E('select','',groupTools);catAll.setAttribute('aria-label','Категория для нескольких товаров');E('option','Общая категория',catAll).value='';for(const cat of cats)E('option',cat,catAll).value=cat;
 const apply=B(groupTools,'Заполнить пустые категории',()=>{if(saving||!catAll.value)return;for(const r of rows)if(!r.saved&&r.article&&!r.category){r.category=catAll.value;r.catSelect.value=r.category}update()});apply.disabled=true;catAll.onchange=()=>{apply.disabled=saving||!catAll.value};
 const summary=E('p','Файлы не выбраны. Без оригинала: '+groups.length,dlg);summary.setAttribute('role','status');
 const list=E('div','',dlg);list.className='fbsBulkRows';
 const bottom=E('div','',dlg);bottom.className='fbsBulkBottom';const save=B(bottom,'Сохранить подтверждённые связи',run);save.className='primary';save.disabled=true;
 const status=E('p','',dlg);status.setAttribute('role','status');let rows=[],saving=false,closed=false;
 const live=()=>!closed&&dlg.open&&c===ptClient()&&c===viewClient&&!window.backupRestoring;
 function clearRows(){for(const r of rows){URL.revokeObjectURL(r.url);r.seq++}rows=[];list.replaceChildren()}
 dlg.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
 dlg.addEventListener('close',()=>{closed=true;clearRows();bulkOriginalDialog=null;dlg.remove()},{once:true});
 function update(){
  const todo=rows.filter(r=>!r.saved),problems=bulkOriginalCheck(todo);
  todo.forEach((r,j)=>{r.note.textContent=problems[j]||r.error||'Готово к подтверждению';r.note.dataset.ready=String(!problems[j]&&!r.error);r.articleSelect.disabled=saving;r.catSelect.disabled=saving||!r.article;r.remove.disabled=saving});
  const ready=todo.filter((r,j)=>!problems[j]).length;
  summary.textContent='Выбрано '+rows.length+' · Готово к сохранению '+ready+' · Требуют выбора '+(todo.length-ready)+' · Сохранено '+(rows.length-todo.length);
  save.textContent='Сохранить готовые ('+ready+')';save.disabled=saving||!ready||!live();
  close.disabled=saving;picker.disabled=saving;catAll.disabled=saving;apply.disabled=saving||!catAll.value;
 }
 function drawRow(file,match){
  const row=E('div','',list);row.className='fbsBulkRow';
  const heading=E('div','',row);heading.className='fbsBulkHead';E('strong',file.name,heading);
  const r={file,article:match.article,category:'',saved:false,url:URL.createObjectURL(file),seq:0};rows.push(r);
  r.remove=B(heading,'Убрать',()=>{if(saving)return;URL.revokeObjectURL(r.url);r.seq++;rows=rows.filter(x=>x!==r);row.remove();update()});
  const pictures=E('div','',row);pictures.className='fbsBulkPictures';
  const left=E('div','',pictures);E('small','Оригинал',left);const src=E('img','',left);src.src=r.url;src.alt='Выбранный оригинал';src.loading='lazy';
  const right=E('div','',pictures);E('small','Карточка Ozon',right);const photo=E('img','',right);photo.alt='Фото недоступно';photo.hidden=true;const msg=E('small','Выберите товар',right);
  const sel=B(row,'Выберите товар',()=>{if(saving||r.saved||!live())return;openBulkProductPicker(c,r,r.article,()=>new Set(rows.filter(x=>x!==r&&x.article).map(x=>x.article)),article=>{hint.textContent='Товар выбран вручную';selectArticle(article)})});r.articleSelect=sel;sel.className='fbsBulkProductButton';sel.setAttribute('aria-label','Выберите товар для '+file.name);sel.setAttribute('aria-haspopup','dialog');
  const cat=E('select','',row);r.catSelect=cat;cat.setAttribute('aria-label','Категория печати');E('option','Выберите категорию',cat).value='';for(const name of cats)E('option',name+(validRule(readRules(c)[categoryKey(name)])?'':' · нет правила'),cat).value=name;
  const hint=E('small',match.hint,row);r.note=E('small','',row);r.note.className='fbsBulkNote';
  function selectArticle(article=r.article){
   r.error='';r.article=article;r.category=categoryEvidence(c,r.article,cats);cat.value=r.category;
   const g=bulkOriginalTargets(currentLines(c)).find(x=>x.article===article);
   sel.textContent=g?g.article+' · '+g.items[0].p.name+' ▾':'Выберите товар ▾';
   const seq=++r.seq;photo.hidden=true;photo.dataset.fbsClient=c;photo.dataset.fbsArticle=r.article;photo.removeAttribute('src');msg.textContent=r.article?'Загружаем фото…':'Выберите товар';
   if(r.article)(async()=>{
    try{const entry=await getCardEntry(c,r.article);if(!live()||seq!==r.seq)return;
     if(entry.url){photo.src=entry.url;photo.hidden=false;msg.textContent='Главное фото';photo.onerror=()=>{photo.hidden=true;msg.textContent='Фото не загрузилось'}}else msg.textContent='Фото недоступно';
     if(!saving&&!r.saved&&!r.category){const suggested=modelCategory(c,entry.model,cats);if(suggested){r.category=suggested;cat.value=suggested;hint.textContent='Категория предложена по модели Ozon — проверьте'}}
    }catch{if(live()&&seq===r.seq)msg.textContent='Фото недоступно'}finally{if(live()&&seq===r.seq&&!saving)update()}
   })();
   update();
  }
  cat.onchange=()=>{r.error='';r.category=cat.value;update()};
  selectArticle();
 }
 picker.onchange=()=>{
  if(saving||!live())return;const files=[...picker.files];picker.value='';if(!files.length)return;
  if(rows.length+files.length>30){status.textContent='До 30 файлов в одном окне. Уберите лишние или сохраните текущую партию.';return}
  status.textContent='';for(const file of files)drawRow(file,bulkOriginalMatch(file,groups,history));update();
 };
 async function run(){
  if(saving||!live())return;
  const todo=rows.filter(r=>!r.saved),issues=bulkOriginalCheck(todo),selected=todo.filter((r,j)=>!issues[j]);
  if(!selected.length||!confirm('Сохранить '+selected.length+' проверенных связей? Остальные останутся в списке. Проверьте соответствие эскизов товарам Ozon.'))return;
  saving=true;update();let done=0,errors=[],savedMetas=[],backed=false;
  try{
   for(const r of selected){
    if(!live())break;
    status.textContent='Сохранение '+(done+errors.length+1)+' / '+selected.length+' · '+r.article;
    try{
     const g=bulkOriginalTargets(currentLines(c)).find(g=>g.article===r.article);if(!g)throw Error('Товар больше не требует привязки');
     const meta=await bulkOriginalWrite(c,g.items[0],r.file,r.category);r.saved=true;done++;savedMetas.push(meta);
     if(live())registry.set(meta.article,meta);
     r.note.textContent='Сохранено';r.note.dataset.ready='true';r.articleSelect.disabled=r.catSelect.disabled=r.remove.disabled=true;
    }catch(e){errors.push(r.article+': '+e.message);r.error=e.message;r.note.textContent=e.message}
   }
  }finally{
   if(done){try{backed=await confirmOriginalBackup(c,savedMetas)}catch(e){errors.push('Резервная копия: '+e.message)}}
   if(live()){try{await refreshRegistry(c);show()}catch(e){errors.push('Обновление списка: '+e.message)}}
   status.textContent='Сохранено '+done+' из '+selected.length+(backed?' · Резервная копия подтверждена':done?' · Копия не подтверждена':'')+(errors.length?' · Ошибки: '+errors.join('; '):' · Очередь печати пересчитана.');
   if(!live())status.textContent+=' · Магазин изменился; закройте окно.';
   saving=false;update();
  }
 }
 dlg.showModal();update();
}

function showSetup(c,lines){
 const groups=setupGroups(lines),body=$('fbsSetupRows');
 const opened=new Set([...body.querySelectorAll('details[data-setup-article][open]')].map(e=>e.dataset.setupArticle));
 body.replaceChildren();
 const noOriginal=groups.filter(g=>g.items.some(l=>!l.m)).length;
 $('fbsBulkOriginals').disabled=!noOriginal||!c; $('fbsBulkOriginals').onclick=()=>openBulkOriginals(c);
 const posts=new Set(groups.flatMap(g=>[...g.postings])).size;
 $('fbsSetupSummary').textContent=groups.length?groups.length+' артикулов · '+posts+' отправлений · '+noOriginal+' без оригинала':lastRun?'Нет позиций, требующих настройки':'Загрузите заказы';
 if(!groups.length){E('p',lastRun?'Все текущие незавершённые позиции имеют оригиналы и правила печати.':'Сначала загрузите заказы из Ozon.',body);return}
 for(const g of groups){
  const l=g.items.find(x=>!x.m)||g.items[0],row=E('div','',body);row.className='fbsLine fbsSetupRow';
  const content=E('div','',row);content.className='fbsProduct';thumb(content,c,g.article,!!l.m);const info=E('div','',content);
  E('strong',l.p.name,info);E('small','Артикул '+g.article,info);E('small',g.postings.size+' отправлений · '+g.units+' компл./шт.',info);
  if(Number.isFinite(g.deadline))E('small','Ближайшая отгрузка: '+time(g.deadline),info);
  const warn=E('small',[...g.reasons].join(' · '),info);warn.className='fbsWarn';
  if(l.m?.category)E('small','Категория: '+l.m.category,info);
  const actions=E('div','',row);actions.className='fbsActions';
  if(!l.m){E('small','Выберите оригинальный эскиз для этого артикула.',actions);attachOriginal(c,l,actions)}
  else{B(actions,'Правила печати',()=>openRule(l.m.category));B(actions,'Назначить категорию',()=>assignCategory(c,l))}
  const sub=E('details','',row);sub.dataset.setupArticle=g.article;sub.open=opened.has(g.article);E('summary','Отправления: '+g.postings.size,sub);
  for(const posting of g.postings){const items=g.items.filter(x=>x.post.posting_number===posting);E('small',posting+' · '+sum(items,x=>x.left)+' компл./шт.',sub)}
 }
}


 // On-demand original-library print jobs: bind Epson attempts to the order and persist resumable jobs.
 const libraryHistoryKey=c=>'fbsLibraryPrintHistory:v1:'+c;
 function libraryHistory(c){const x=loadJSON(libraryHistoryKey(c),[]);return Array.isArray(x)?x:[]}
 function librarySaveHistory(c,job){
  const next=[job,...libraryHistory(c).filter(x=>x.id!==job.id)].slice(0,100);
  localStorage.setItem(libraryHistoryKey(c),JSON.stringify(next));scheduleAutoBackup();
 }
 function libraryOrderMatches(q,posts){const s=String(q||'').trim().toLowerCase();return s?posts.filter(p=>[p.order_number,p.posting_number].some(n=>String(n||'').toLowerCase()===s)):[]}
 function libraryJobLines(c,posts,entries){
  const meta=new Map(entries.map(m=>[m.article,m])),st=states(c),rules=readRules(c);
  return pendingLines(posts,meta,st).filter(l=>l.left>0).map(l=>enrich(l,rules,st));
 }
 function libraryPrintHistoryDialog(c){
  const d=E('dialog','',document.body);d.className='fbsLibraryDialog';E('h3','История печати из базы',d);B(d,'Закрыть ×',()=>d.close());
  E('small','Последние 100 заданий. Передача файлов не подтверждает физическую печать.',d);
  const items=libraryHistory(c);if(!items.length)E('p','История пока пуста.',d);
  for(const j of items){const row=E('div','',d);row.className='fbsLine';E('strong',j.title,row);E('small',time(j.at)+' · '+j.sheets+' листов · '+j.dpi+' DPI',row);E('small','Передано: '+(j.shared||0)+' · Запрошено/сохранено: '+(j.downloaded||0)+' · '+(j.printed?'Печать подтверждена вручную':'Печать не подтверждена'),row)}
  d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
 }
 let libraryPrintDialog=null;
 const epsonPartyKey=c=>JSON.stringify(['epson-pending-party',c]);
window.fbsBackupWork=async (root,settings)=>{
 const work=[],missing=[],dir=await root.getDirectoryHandle('OzonPrintJobs',{create:true});
 const clients=new Set([ptClient()]);
 for(const key of Object.keys(settings))if(/^fbs.*:v1:\d+$/.test(key))clients.add(key.split(':').pop());
 async function store(blob,article){
  if(!(blob instanceof Blob)||!['image/png','image/jpeg'].includes(blob.type)||!blob.size)throw Error('Неверный файл задания '+article);
  const a={article,sha256:await originalHash(blob),mime:blob.type,size:blob.size};
  a.file=packedBackupName(a);
  let file=await backupFile(dir,a.file);
  if(!file){await backupWriteFile(dir,a.file,packBackup(blob));file=await backupFile(dir,a.file)}
  await unpackBackup(file,a);return a;
 }
 for(const c of clients){
  if(!/^\d+$/.test(c))continue;
  const journal=JSON.parse(settings[epsonJournalKey(c)]||'[]');
  for(const j of journal){
   const image=await smallCacheRead(epsonImageKey(c,j.id));
   if(image?.blob)work.push({c,id:j.id,image:await store(image.blob,j.article)});
   else missing.push(j.article+' · '+j.id);
  }
  const party=await epsonPartyRead(c);
  if(!party)continue;
  const refs=new Map(),layouts=[],rows=[];
  for(const {blob,...ref} of party.rows){
   if(!refs.has(blob)){refs.set(blob,layouts.length);layouts.push(await store(blob,ref.article))}
   rows.push({...ref,layoutId:refs.get(blob)});
  }
  work.push({c,party:{...party,layoutVersion:1,rows,layouts}});
 }
 return {work,missing};
};
window.fbsStageWork=async (root,work=[],settings={})=>{
 if(!Array.isArray(work))throw Error('Повреждён список заданий Epson');
 const dir=work.length?await root.getDirectoryHandle('OzonPrintJobs'):null;
 const next=new Map(),before=new Map();
 async function load(a,mime){
  if(a?.mime!==mime||!Number.isSafeInteger(a.size)||a.size<=0||!/^[a-f0-9]{64}$/.test(a.sha256)||a.file!==packedBackupName(a))throw Error('Неверный файл в очереди печати');
  return unpackBackup(await backupFile(dir,a.file),a);
 }
 for(const {c,id,image,party} of work){
  if(typeof c!=='string'||!/^\d+$/.test(c))throw Error('Неверный магазин');
  if(party){
   if(!party.active||!party.id||!Array.isArray(party.layouts)||!party.layouts.length||!Array.isArray(party.orderLines)||!Array.isArray(party.items)||!Array.isArray(party.rows)||!party.rows.length||party.rows.length>200||!party.job)throw Error('Повреждена партия Epson');
   const old=await epsonPartyRead(c);
   if(old&&old.id!==party.id)throw Error('Сначала завершите другую локальную партию Epson');
   const layouts=[];for(const ref of party.layouts)layouts.push(await load(ref,'image/png'));
   if(party.rows.some(x=>!Number.isSafeInteger(x.layoutId)||!layouts[x.layoutId]))throw Error('Нет эскиза партии');
   validatePartyRows(party,party.rows.map(r=>({...r,blob:layouts[r.layoutId]})));
   next.set(epsonPartyKey(c),{...party,layouts});
  }else{
   if(!id||!JSON.parse(settings[epsonJournalKey(c)]||'[]').some(j=>j.id===id))throw Error('Нет записи в журнале Epson');
   next.set(epsonImageKey(c,id),{blob:await load(image,'image/jpeg')});
  }
 }
 for(const k of next.keys())before.set(k,await smallCacheRead(k));
 async function write(values){
  if(!values.size)return;
  const db=await smallCacheDb();
  await new Promise((ok,no)=>{
   const t=db.transaction('sheets','readwrite'),s=t.objectStore('sheets');
   for(const [k,v] of values)if(v===undefined)s.delete(k);else s.put(v,k);
   t.oncomplete=ok;t.onabort=t.onerror=()=>no(t.error||Error('Не удалось восстановить эскизы'));
  });
 }
 return {commit:()=>write(next),rollback:()=>write(before)};
};

// Recovery only trusts exact row identity and consistent order allocations.
function recoveryAllocation(j,lines){
 if(!Array.isArray(j.lines)||j.lines.length!==lines.length)return false;
 const byKey=new Map(j.lines.map(a=>[a.key,a]));
 if(byKey.size!==lines.length)return false;
 return lines.every(l=>{const a=byKey.get(l.key);return !!a&&a.target===l.done+l.left&&a.quantity===l.left&&!!a.rule&&smallRuleKey(a.rule)===smallRuleKey(l.r)});
}
function recoveryRows(rows,orderLines,partyId,journal,st,track){
 const result=new Map(),parts=epsonPartGroups(journal);
 const byArticle=new Map();for(const l of orderLines){const a=l.m.article;if(!byArticle.has(a))byArticle.set(a,[]);byArticle.get(a).push(l)}
 const rowIds=new Map();for(const r of rows){if(!rowIds.has(r.article))rowIds.set(r.article,new Set());rowIds.get(r.article).add(r.id)}
 for(const row of rows){
  const lines=byArticle.get(row.article)||[];let state='new';
  if(track&&lines.length&&lines.every(l=>(Number(st[l.key]?.printed)||0)>=l.done+l.left)){result.set(row.id,'accepted');continue}
  const jobs=journal.filter(j=>['accepted','uncertain','printed'].includes(j.status)&&j.article===row.article);
  if(!track){
   const own=jobs.filter(j=>j.manual&&j.partyId===partyId&&j.rowIds?.includes(row.id));
   state=own.length===1&&own[0].status!=='uncertain'?'accepted':own.length?'uncertain':'new';
  }else if(!lines.length)state='uncertain';
  else{
   const related=jobs.filter(j=>!j.manual&&j.lines.some(a=>lines.some(l=>l.key===a.key&&a.target>l.done)));
   const own=jobs.filter(j=>!j.manual&&j.partyId===partyId&&(j.rowIds||j.totalRows));
   const other=related.filter(j=>!own.includes(j));
   const group=parts.get(JSON.stringify([partyId,row.article]));
   const valid=own.every(j=>recoveryAllocation(j,lines)&&j.totalRows===rowIds.get(row.article).size&&Array.isArray(j.rowIds)&&j.rowIds.every(id=>rowIds.get(row.article).has(id)))&&(!group||!group.invalid);
   if(other.length||!valid)state='uncertain';
   else if(group?.rows.has(row.id))state=group.rows.get(row.id)==='uncertain'?'uncertain':'accepted';
  }
  result.set(row.id,state);
 }
 return result;
}
// Distinguish accepted rows, ambiguous rows, withheld rows of the same article and fresh work.
function epsonPartyProgress(rows,orderLines,partyId,journal,st,track=true){
 const statesByRow=recoveryRows(rows,orderLines,partyId,journal,st,track);
 const accepted=new Set(),uncertain=new Set();
 for(const [id,state] of statesByRow){if(state==='accepted')accepted.add(id);else if(state==='uncertain')uncertain.add(id)}
 const {pending}=epsonPendingRows(rows,accepted,uncertain);
 const pendingIds=new Set(pending.map(r=>r.id));
 const articles=new Map();
 for(const row of rows){
  if(!articles.has(row.article))articles.set(row.article,{article:row.article,total:0,accepted:0,uncertain:0,held:0,pending:0});
  const a=articles.get(row.article);a.total++;
  a[accepted.has(row.id)?'accepted':uncertain.has(row.id)?'uncertain':pendingIds.has(row.id)?'pending':'held']++;
 }
 return {total:rows.length,accepted:accepted.size,uncertain:uncertain.size,pending:pending.length,held:rows.length-accepted.size-uncertain.size-pending.length,articles:[...articles.values()]};
}
function epsonProgressText(p){return 'Всего '+p.total+' · принято '+p.accepted+' · можно отправить '+p.pending+' · проверить '+p.uncertain+(p.held?' · отложено '+p.held:'')}
function epsonPartyDiagnostic(party,journal,st){
 const p=epsonPartyProgress(party.rows,party.orderLines,party.id,journal,st);
 return {format:'ozon-epson-party-diagnostic-v1',generatedAt:new Date().toISOString(),readOnly:true,partyId:party.id,dpi:party.dpi,counts:p,orders:party.orderLines.map(l=>({posting:l.post.posting_number,article:l.m.article,ordered:l.p.quantity,previouslyCompleted:l.done,inParty:l.left,sheets:l.plan.sheets,rule:{sheet:l.r.sheet,width:l.r.width,height:l.r.height,pack:l.r.pack,perSheet:l.r.perSheet,orientation:l.r.orientation}})),
 jobs:journal.filter(j=>!j.manual&&j.lines.some(a=>party.orderLines.some(l=>l.key===a.key&&a.target>l.done))).map(j=>({requestId:j.id,partyId:j.partyId,article:j.article,printer:j.printer,copies:j.copies,status:j.status,duplicateConflict:j.duplicateConflict===true,at:j.at,jobId:j.jobId||null,rowIds:j.rowIds||null,totalRows:j.totalRows||null,remoteStatus:j.remotePrint?.status||null,remoteCheckedAt:j.remoteCheckedAt||null,workerStatus:j.workerStatus||null,remoteCheckHttp:j.remoteCheckHttp||null,lastTransfer:j.lastTransfer?epsonTransferInfo(j.lastTransfer.stage,j.lastTransfer.reason,j.lastTransfer,j.lastTransfer.httpStatus,j.lastTransfer.workerCode):null,lastRecovery:j.lastRecovery?{action:['accepted','hold','wait','auth'].includes(j.lastRecovery.action)?j.lastRecovery.action:null,httpStatus:j.lastRecovery.httpStatus||null,attempt:j.lastRecovery.attempt,at:j.lastRecovery.at}:null,orders:j.lines.map(l=>({posting:l.posting,target:l.target,quantity:l.quantity}))}))};
}
function downloadEpsonDiagnostic(party,journal,st){
 const report=epsonPartyDiagnostic(party,journal,st),url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
 const a=E('a','');a.href=url;a.download='epson-party-diagnostic-'+Date.now()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function validatePartyRows(v,rows){
 if(!v||typeof v.id!=='string'||!v.id||!Array.isArray(v.items)||!v.items.length||!Array.isArray(v.orderLines)||!Array.isArray(rows)||!rows.length||rows.length>200||![300,360,400,600].includes(v.dpi))throw Error('Повреждена сохранённая партия Epson');
 const seen=new Set(),counts=new Map(),expected=new Map(),lineKeys=new Set(),orders=new Map();
 for(const r of rows){
  if(!Number.isSafeInteger(r.id)||r.id<1||r.id>200||seen.has(r.id)||typeof r.article!=='string'||!r.article||!(r.blob instanceof Blob)||r.blob.type!=='image/png'||!r.blob.size)throw Error('Некорректный лист сохранённой партии');
  seen.add(r.id);const k=JSON.stringify([r.article,r.sheet]);counts.set(k,(counts.get(k)||0)+1);
 }
 for(const x of v.items){const p=planLine(x.q,x.r);if(!p||!p.sheets||!x.m?.article)throw Error('Некорректные параметры партии');
  const k=JSON.stringify([x.m.article,x.r.sheet]);expected.set(k,(expected.get(k)||0)+p.sheets);
 }
 for(const l of v.orderLines){
  if(!l.m?.article||lineKeys.has(l.key)||!Number.isSafeInteger(l.done)||l.done<0||!Number.isSafeInteger(l.left)||l.left<1||l.done+l.left!==l.p?.quantity||l.key!==lineKey(l.post,l.p))throw Error('Некорректное распределение заказа');
  const p=planLine(l.left,l.r);if(!p||p.sheets!==l.plan?.sheets)throw Error('Расчёт заказа не совпадает');
  lineKeys.add(l.key);const k=JSON.stringify([l.m.article,l.r.sheet]);orders.set(k,(orders.get(k)||0)+p.sheets);
 }
 const same=(a,b)=>a.size===b.size&&[...a].every(([k,n])=>b.get(k)===n);
 if(!same(counts,expected)||v.orderLines.length&&!same(counts,orders))throw Error('Количество листов сохранённой партии не совпадает с заказами');
 return true;
}

async function epsonPartyRead(c){
 const v=await smallCacheRead(epsonPartyKey(c));if(!v?.active)return null;
 if(v.layoutVersion!==1){validatePartyRows(v,v.rows);return v}
 if(!Array.isArray(v.layouts)||!Array.isArray(v.rows))throw Error('Повреждена сохранённая партия Epson');
 const rows=v.rows.map(r=>{const blob=v.layouts[r.layoutId];if(!Number.isSafeInteger(r.layoutId)||!(blob instanceof Blob)||blob.type!=='image/png'||!blob.size)throw Error('Отсутствует лист сохранённой партии');return {...r,blob}});
 validatePartyRows(v,rows);
 const state=states(c);if(v.orderLines?.length&&v.orderLines.every(l=>Number(state[l.key]?.printed||0)>=l.done+l.left))return null;
 return {...v,rows};
}
function openLibraryPrint(c,items,orderLines=[],onChange=()=>{},queueOnly=false,restored=null,autoStart=false){
  const trackEpson=queueOnly||orderLines.length>0;
  if(libraryPrintDialog||c!==ptClient()||window.backupRestoring)return;
  if(!items.length||items.some(x=>!x.m||!validRule(x.r)||!Number.isSafeInteger(x.q)||x.q<1)){alert('Нет оригинала или не настроено правило печати. Проверьте раздел «Заказы».');return}
  if(!restored&&orderLines.length&&!fresh(c)){alert('Сначала обновите заказы из Ozon в базе оригиналов.');return}
  const alreadySent=epsonBlocked(c);if(!restored&&orderLines.some(l=>alreadySent.has(l.key))){alert('Эти позиции уже отправлялись в Epson. Проверьте историю печати.');return}
  const snapshot=orderLines.length?groupSnapshot(orderLines):'';
  const d=E('dialog','',document.body);d.className='fbsLibraryDialog';libraryPrintDialog=d;
  const h=E('div','',d);h.className='fbsBulkHead';E('h3',queueOnly?'Партия печати Epson':'Печать из базы оригиналов',h);B(h,'Закрыть ×',()=>{if(!working||confirm('Остановить подготовку или закрыть задание?'))d.close()});
  const title=orderLines.length?'FBS '+[...new Set(orderLines.map(l=>l.post.posting_number))].join(', '):items[0].m.name||items[0].m.article;
  E('p',title,d);
  const qty=E('input','',d);qty.type='number';qty.min='1';qty.max='10000';qty.step='1';qty.value=String(items[0].q);qty.setAttribute('aria-label','Количество комплектов');qty.hidden=!!orderLines.length||items.length!==1;
  if(!qty.hidden)E('small','Количество комплектов / товаров',d);
  const dpi=restored?.dpi||smallDpi();E('small','Разрешение FBS: '+dpi+' DPI. Настраивается в разделе «Заказы».',d);
  const cut=E('select','',d);cut.setAttribute('aria-label','Линии реза');
  for(const [v,t] of [['auto','По настройкам артикулов'],['white','Все белые линии (только эта партия)'],['black','Все чёрные линии (только эта партия)']])E('option',t,cut).value=v;
   cut.value=restored?.cut||'auto';cut.hidden=!items.some(x=>smallLayoutRule(x.r));
  const plan=E('p','',d),status=E('p','',d);status.setAttribute('role','status');
  const controls=E('div','',d);controls.className='fbsActions';
  let working=false,closed=false,complete=false,job=null,rows=[],bytes=0,shared=new Set(),downloaded=new Set();
  const openedToken=$('sellerToken').value.trim();
   const live=()=>!closed&&d.open&&c===ptClient()&&c===viewClient&&openedToken===$('sellerToken').value.trim()&&!window.backupRestoring;
  const guard=()=>{if(!live())throw Error('Задание остановлено или магазин изменился')};
  function requested(){return items.map(x=>({...x,q:qty.hidden?x.q:Number(qty.value)}))}
  function getPlan(){const a=requested(),p=a.map(x=>planLine(x.q,x.r));if(a.some(x=>!Number.isSafeInteger(x.q)||x.q<1||x.q>10000)||p.some(x=>!x))return null;return {a,p,total:sum(p,x=>x.sheets)}}
  const generate=B(controls,'Сформировать листы',prepare);generate.className='primary';
  const allShare=B(controls,'Передать все листы',()=>share(rows));
  const allDownload=B(controls,'Скачать все PNG',downloadAll);
  const mark=B(controls,'Подтвердить: распечатано',markDone);
  allShare.hidden=allDownload.hidden=mark.hidden=true;

  const cloud=B(controls,'Облачная печать Epson',cloudPrint);cloud.hidden=true;
  let recoveryAvailable=false;
  const rebuild=B(controls,'Подготовить актуальные заказы заново',rebuildParty);rebuild.hidden=true;
  async function rebuildParty(){
   if(!queueOnly||!live()||working||!complete)return;
   if(!confirm('Удалить только сохранённые листы этой партии и вернуться к актуальным заказам? История Epson и отметки печати сохранятся.'))return;
   working=true;refreshButtons();
   try{
    const saved=await epsonPartyRead(c);guard();
    if(saved?.id!==partyId)throw Error('Партия изменилась. Закройте окно и откройте очередь заново.');
    if(epsonJournal(c).some(j=>j.partyId===partyId&&j.totalRows>j.copies&&epsonOutstanding(c,j)))throw Error('Есть частично отправленный тираж. Сначала сверить его в истории Epson; остальные неизменённые позиции можно продолжить.');
    await smallCacheWrite(epsonPartyKey(c),{active:false});scheduleAutoBackup();guard();d.close();show();
   }catch(e){if(live())status.textContent='Не удалось пересобрать: '+e.message;}
   finally{working=false;if(live())refreshButtons()}
  }
  const cloudAccepted=new Set(),cloudUncertain=new Set();let cloudAttempted=!!restored,partyId=restored?.id||crypto.randomUUID();
  function reconcileParty(){
   cloudAccepted.clear();cloudUncertain.clear();
   const statesByRow=recoveryRows(rows,orderLines,partyId,epsonJournal(c),states(c),trackEpson);
   for(const [id,state] of statesByRow){if(state==='accepted')cloudAccepted.add(id);else if(state==='uncertain')cloudUncertain.add(id)}
  }
  async function saveParty(){
   if(!trackEpson)return;
   const prior=await epsonPartyRead(c);
   if(prior&&prior.id!==partyId)throw Error('Сначала завершите сохранённую партию Epson.');
   const layouts=[],ids=new Map();
   const refs=rows.map(({id,name,blob,sheet,article})=>{if(!ids.has(blob)){ids.set(blob,layouts.length);layouts.push(blob)}return {id,name,sheet,article,layoutId:ids.get(blob)}});
   validatePartyRows({id:partyId,items,orderLines,dpi},rows);guard();
    const value={active:true,id:partyId,items,orderLines,dpi,cut:cut.value,job,layoutVersion:1,layouts,rows:refs,at:Date.now()};
    const db=await smallCacheDb();guard();
    await new Promise((ok,no)=>{const tx=db.transaction('sheets','readwrite'),s=tx.objectStore('sheets'),q=s.get(epsonPartyKey(c));let reason;
     q.onsuccess=()=>{try{guard();if(q.result?.active&&q.result.id!==partyId){const old=q.result,st=states(c);if(!old.orderLines?.length||!old.orderLines.every(l=>Number(st[l.key]?.printed||0)>=l.done+l.left))throw Error('Другая партия уже сохранена в браузере')}s.put(value,epsonPartyKey(c))}catch(e){reason=e;tx.abort()}};
     tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(reason||tx.error||Error('Не удалось сохранить партию'))});scheduleAutoBackup();
  }
  async function finishParty(){
   if(!trackEpson)return;
   reconcileParty();
   if((await smallCacheRead(epsonPartyKey(c)))?.id===partyId&&!epsonJournal(c).some(j=>!j.manual&&j.partyId===partyId&&j.totalRows>j.copies&&epsonOutstanding(c,j))&&rows.length&&cloudAccepted.size===rows.length){await smallCacheWrite(epsonPartyKey(c),{active:false});scheduleAutoBackup()}
  }
  const partySummary=E('p','',d);partySummary.hidden=true;partySummary.setAttribute('role','status');
   const partyReport=B(controls,'Диагностика партии · JSON',()=>{try{if(!live()||!complete||working)return;downloadEpsonDiagnostic({rows,orderLines,id:partyId,dpi},epsonJournal(c),states(c))}catch(e){status.textContent=e.message}});partyReport.hidden=true;
   const cloudProgress=E('div','',d);cloudProgress.hidden=true;cloudProgress.setAttribute('aria-live','polite');
  function chooseCloud(batches,route){
   return new Promise(resolve=>{
    const dlg=E('dialog','',document.body);dlg.className='fbsLibraryDialog';dlg.style='box-sizing:border-box;width:min(92vw,600px);max-height:85dvh;overflow:auto;background:#20232e;color:#eef0fa;border:1px solid #555;border-radius:14px;padding:16px';
    E('h3','Облачная печать Epson',dlg);E('p',epsonKinds[route]+' · '+batches.reduce((n,b)=>n+b.length,0)+' листов',dlg);
    const multi=route==='labels_a4'&&trackEpson,fields={};let result=null;
    const last=[epsonRoutes()[route]];E('small','Назначение в настройках — принтер №'+last[0],dlg);

    for(const id of ['1','2','3']){
     const label=E('label','',dlg);label.style='display:flex;align-items:center;gap:12px;padding:14px;margin:8px 0;border:1px solid #555;border-radius:10px';
     const input=E('input','',label);input.type=multi?'checkbox':'radio';input.name='epsonTarget';input.checked=multi?last.includes(id):id===last[0];fields[id]=input;E('strong','Принтер №'+id,label);
    }
    const preview=E('div','',dlg);E('small','На всех выбранных принтерах должна быть подходящая бумага. Не более 50 копий в одном задании.',dlg);
    const print=B(dlg,'Отправить на печать',()=>finish(true));print.className='primary';const test=B(dlg,'Тест без печати',()=>finish(false));B(dlg,'Отмена',()=>dlg.close());
    const selected=()=>Object.keys(fields).filter(id=>fields[id].checked);
    const mixedArticles=new Set(items.filter(x=>x.m?.mixedSet).map(x=>x.m.article));
    if(mixedArticles.size)E('small','Разные листы одного набора будут отправлены на один принтер; другие товары распределяются по нагрузке.',dlg);
    function plan(ids){return epsonPrinterPlan(batches,ids,mixedArticles)}
    function update(){const ids=selected();preview.replaceChildren();print.disabled=test.disabled=!ids.length;if(!ids.length)return;const jobs=plan(ids);for(const id of ids){const own=jobs.filter(j=>j.kind===id);E('p','Принтер №'+id+' · '+own.length+' заданий · '+own.reduce((n,j)=>n+j.batch.length,0)+' листов',preview)}}
    function finish(real){const ids=selected();if(!ids.length)return;result={real,printers:ids,jobs:plan(ids)};dlg.close()}
    for(const field of Object.values(fields))field.onchange=update;
    dlg.addEventListener('close',()=>{dlg.remove();resolve(result)},{once:true});dlg.showModal();update();
   });
  }
  async function cloudPrint(){
   if(!live()||!complete||working)return;
   working=true;refreshButtons();let current=null,real=false;
   try{
   reconcileParty();
   if(cloudUncertain.size){
    const uncertain=epsonJournal(c).filter(j=>j.status==='uncertain'&&j.partyId===partyId&&rows.some(r=>cloudUncertain.has(r.id)&&r.article===j.article&&j.rowIds?.includes(r.id)));
    const checkPassword=uncertain.length?(epsonSavedPassword()||prompt('Пароль Worker для проверки предыдущих заданий')):'';
    if(checkPassword){
     status.textContent='Проверяем ранее отправленные задания на сервере…';
     for(const j of uncertain){guard();try{await epsonReconcile(c,j,checkPassword)}catch(e){status.textContent='Не удалось подтвердить '+j.article+': '+e.message}}
     guard();reconcileParty();
    }
   }
   if(cloudUncertain.size){
    const affected=rows.filter(r=>cloudUncertain.has(r.id));
    const links=epsonJournal(c).filter(j=>j.status==='uncertain'&&j.partyId===partyId&&affected.some(r=>r.article===j.article&&j.rowIds?.includes(r.id)));
    const decision=await new Promise(resolve=>{
     const dlg=E('dialog','',document.body);dlg.className='fbsLibraryDialog';
     E('h3','Не подтверждена отправка Epson',dlg);
     E('p',affected.length+' листов требуют проверки. Ошибка сети или сообщение о дубле не подтверждают, что прежнее задание было напечатано.',dlg);
     for(const j of links)E('p',j.article+' · '+j.copies+' листов · принтер №'+j.printer+' · '+time(j.at),dlg);
     const link=E('a','Открыть панель Epson',dlg);link.href='https://ozon-epson-print.purgenpurga.workers.dev/panel';link.target='_blank';link.rel='noopener noreferrer';
     let answer='cancel';B(dlg,'Продолжить только новые листы',()=>{answer='skip';dlg.close()});
     B(dlg,'Не принято Epson — повторить',()=>{if(confirm('Вы проверили сервер и принтер: ни одно из неопределённых заданий не принято и не будет напечатано?')){answer='retry';dlg.close()}});
     B(dlg,'Отмена',()=>dlg.close());dlg.addEventListener('close',()=>{dlg.remove();resolve(answer)},{once:true});dlg.showModal();
    });
    if(!live()||decision==='cancel')return;
    if(decision==='retry'){
     if((!links.length||affected.some(r=>!links.some(j=>j.article===r.article&&(!j.rowIds||j.rowIds.includes(r.id)))))){status.textContent='Не удалось однозначно связать неопределённые листы с журналом. Проверьте историю Epson.';return}
     try{for(const j of links){
       const current=epsonJournal(c).find(x=>x.id===j.id);
       if(current?.status!=='uncertain'||current.partyId!==partyId||Date.now()-current.at<150000)throw Error('Статус изменился или задание ещё может отправляться. Повторите проверку позднее.');
       epsonUpdate(c,j.id,{status:'released'});
      }cloudUncertain.clear();reconcileParty()}catch(e){status.textContent=e.message;return}
    }
   }
   let {blockedArticles,pending}=epsonPendingRows(rows,cloudAccepted,cloudUncertain);
   let deferredArticles=[];
   if(!pending.length){status.textContent=cloudUncertain.size?'Остались задания с неизвестным статусом. Нажмите продолжить для проверки или повторной отправки.':'Все листы уже приняты Epson.';if(!cloudUncertain.size)await finishParty();return}
   const types=[...new Set(items.map(epsonItemKind))];if(types.length>1){status.textContent='Разные типы товаров: отправьте их отдельными партиями.';return}
   const route=types[0]||({'1':'labels_a4','2':'poster_a4','3':'poster_a3'}[prompt('Тип бумаги: 1 — А4 самоклейка, 2 — А4 постеры, 3 — А3 постеры','1')]);if(!route)return;
   if(pending.some(r=>String(r.sheet).toUpperCase()!==(route==='poster_a3'?'A3':'A4'))){status.textContent='Формат партии не совпадает с принтером.';return}
   cloudProgress.hidden=false;cloudProgress.replaceChildren();
    status.textContent='Группировка одинаковых листов…';
    let refreshTask=null;
    async function ensureFresh(){
     guard();
     if(!fresh(c)){
      status.textContent='Автоматически проверяем актуальность оставшихся заказов Ozon…';
      if(!refreshTask)refreshTask=(async()=>{
       for(let n=0;busy&&n<120;n++){await new Promise(ok=>setTimeout(ok,500));guard()}
       if(!fresh(c))await sync(false);
       guard();
       if(!fresh(c))throw Error('Не удалось автоматически проверить Ozon. Готовые листы сохранены; нажмите «Продолжить печать Epson» позже.');
      })().finally(()=>{refreshTask=null});
      await refreshTask;guard();
     }
    }
    function pendingIssues(lines){
     const latest=new Map(currentLines(c).map(l=>[l.key,l])),blocked=epsonBlocked(c,partyId),issues=[];
     for(const old of lines){
      const now=latest.get(old.key);let why='';
      if(blocked.has(old.key))why='есть другое задание Epson';
      else if(!now)why='заказ больше не ожидает сборки';
      else if(!now.ready)why=now.problem||'нет актуального оригинала или правила';
      else if(groupSnapshot([now])!==groupSnapshot([old]))why='изменилось количество, состояние печати, оригинал или правило';
      if(why)issues.push({article:old.m.article,posting:old.post.posting_number,why});
     }
     return issues;
    }
    const explain=issues=>issues.map(x=>x.article+' / '+x.posting+': '+x.why).join('; ');
    async function verifyPending(lines){
     if(!lines.length)return;
     await ensureFresh();
     const issues=pendingIssues(lines);
     if(issues.length){recoveryAvailable=true;throw Error('Изменённые позиции: '+explain(issues)+'. Не отправлены.');}
    }
    const remainingLines=trackEpson?orderLines.filter(l=>pending.some(r=>r.article===l.m.article)):orderLines;
    if(remainingLines.length){
     await ensureFresh();const issues=pendingIssues(remainingLines);
     if(issues.length){
      recoveryAvailable=true;
      if(!queueOnly)throw Error('Изменённые позиции: '+explain(issues));
      deferredArticles=[...new Set(issues.map(x=>x.article))];
      const valid=pending.filter(r=>!deferredArticles.includes(r.article));
      const message='Изменённые позиции: '+explain(issues)+'. Пропущено '+(pending.length-valid.length)+' листов; доступно '+valid.length+' неизменённых.';
      status.textContent=message;
      if(!valid.length||!confirm(message+'\n\nПродолжить только неизменённые листы?'))return;
      pending=valid;
     }
    }
    if(orderLines.some(l=>epsonBlocked(c).has(l.key))&&!trackEpson)throw Error('Позиции уже отправлялись. Проверьте историю Epson.');
    const batches=new Map(),hashes=new WeakMap();
    for(const row of pending){
     guard();
     let hash=hashes.get(row.blob);if(!hash){hash=await originalHash(row.blob);hashes.set(row.blob,hash)}
     const key=JSON.stringify([row.sheet,row.article,hash]);
     if(!batches.has(key))batches.set(key,[]);
     batches.get(key).push(row);
    }
    const choice=await chooseCloud([...batches.values()].flatMap(batch=>Array.from({length:Math.ceil(batch.length/50)},(_,i)=>batch.slice(i*50,i*50+50))).sort((a,b)=>b.length-a.length),route);if(!choice){status.textContent='Отправка отменена.';return}
    const {printers,jobs}=choice;real=choice.real;guard();

    let password=epsonSavedPassword()||prompt('Пароль администратора Cloudflare Worker');if(!password)return;
    if(real&&trackEpson){
     if(!queueOnly)await saveParty();
     const saved=await epsonPartyRead(c);
     if(saved?.id!==partyId)throw Error('Сохранённая партия изменилась. Откройте очередь повторно.');
    }
    cloudAttempted=true;
    const overall=E('p','',cloudProgress),bar=E('progress','',cloudProgress);bar.max=pending.length;bar.value=0;bar.style='width:100%';
    const panels={};for(const id of printers){const panel=E('div','',cloudProgress);panel.style='border:1px solid #555;border-radius:10px;padding:10px;margin:8px 0';E('strong','Принтер №'+id,panel);const info=E('p','',panel),meter=E('progress','',panel);meter.style='width:100%';const own=jobs.filter(j=>j.kind===id);meter.max=Math.max(1,own.reduce((n,j)=>n+j.batch.length,0));meter.value=0;panels[id]={info,meter};for(const j of own){j.state='Ожидает';j.label=E('small','',panel);j.label.style.display='block';j.uploadMeter=E('progress','',panel);j.uploadMeter.max=100;j.uploadMeter.value=0;j.uploadMeter.style='width:100%;height:8px';j.uploadInfo=E('small','Ожидает загрузки',panel);j.uploadInfo.style='display:block;margin-bottom:10px'}}
    function paint(){const done=jobs.filter(j=>j.done).reduce((n,j)=>n+j.batch.length,0);bar.value=done;overall.textContent=(real?'Принято сервером':'Проверено')+' '+done+' / '+pending.length+' листов текущей попытки'+(real?' · Всего принято: '+cloudAccepted.size+'/'+rows.length:'')+' · '+Math.floor(done/pending.length*100)+'% · заданий '+jobs.filter(j=>j.done).length+'/'+jobs.length;for(const id of printers){const own=jobs.filter(j=>j.kind===id),n=own.filter(j=>j.done).reduce((a,j)=>a+j.batch.length,0),total=own.reduce((a,j)=>a+j.batch.length,0);panels[id].meter.value=n;panels[id].info.textContent=n+' / '+total+' листов · '+own.filter(j=>j.done).length+'/'+own.length+' заданий';for(const j of own)j.label.textContent=j.batch[0].article+' · '+j.batch.length+' коп. · '+j.state}}
    paint();
    const failures=[];let authRejected=false,encodeTail=Promise.resolve();
    const sendGuard=()=>{guard();if(authRejected)throw Error('Авторизация Worker отклонена. Введите новый пароль при продолжении.')};
    // Keep only one full-resolution canvas in memory, but upload to different printers concurrently.
    function encodeJpeg(r){
     const task=encodeTail.then(async()=>{
      sendGuard();const bitmap=await createImageBitmap(r.blob);let canvas;
      try{
       canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
       const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0);
       for(const quality of [0.98,0.95,0.92,0.88,0.84,0.8,0.75,0.7]){
        const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
        if(jpeg&&jpeg.size<=4000000)return jpeg;
       }
       throw Error('JPEG превышает безопасный предел 4 МБ без уменьшения разрешения');
      }finally{bitmap.close();if(canvas)canvas.width=canvas.height=1}
     });
     encodeTail=task.catch(()=>{});return task;
    }
    function rejectAuth(){
     authRejected=true;
     try{if(epsonSavedPassword()===password)window.appSecrets.removeItem(epsonPasswordKey)}catch{}
    }
    async function runPrinter(kind){
     const own=jobs.filter(j=>j.kind===kind);
     for(let i=0;i<own.length;i++){
      const entry=own[i],{batch}=entry;let saved=null,started=false,responseInfo=null;
       const article=batch[0].article;
       if(blockedArticles.has(article)){entry.state='Отложено до сверки артикула';paint();continue}
      try{
       sendGuard();
       const batchLines=trackEpson?orderLines.filter(l=>l.m.article===batch[0].article):orderLines;
       await verifyPending(batchLines);sendGuard();
       entry.state='Подготовка JPEG';paint();
       const r=batch[0],jpeg=await encodeJpeg(r);sendGuard();
       const form=new FormData();form.append('file',jpeg,'sheet.jpg');form.append('productKind',route);form.append('copies',String(batch.length));
       form.append('postingNumber',trackEpson?'FBS '+await originalHash(new Blob([JSON.stringify(batchLines.map(l=>[l.key,l.done,l.left]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))))])):title.slice(0,150));
       form.append('offerId',(r.article+' / '+r.id).slice(0,150));form.append('dryRun',String(!real));
       for(let attempt=1;;attempt++){
        sendGuard();entry.state='Проверка маршрута · попытка '+attempt+'/3';paint();
        try{await epsonVerifyRoute(form,route,kind,password);break}catch(e){
         if(/Пароль Worker отклонён/.test(e.message))rejectAuth();
         if(attempt>=3||!(e instanceof TypeError)&&e.name!=='TimeoutError'&&e.name!=='AbortError')throw e;
         await new Promise(ok=>setTimeout(ok,attempt*1500));
        }
       }
       sendGuard();await verifyPending(batchLines);sendGuard();
        if(blockedArticles.has(article)){entry.state='Отложено до сверки артикула';paint();continue}
        if(real&&trackEpson){
        if(!batchLines.length||sum(batchLines,l=>l.plan.sheets)!==rows.filter(row=>row.article===r.article).length)throw Error('Не удалось однозначно связать листы с заказами');
        saved=await epsonRemember(c,batchLines,r,route,jpeg,batch.length,dpi,sendGuard,kind,{partyId,rowIds:batch.map(x=>x.id),totalRows:rows.filter(x=>x.article===r.article).length});
        form.set('requestId',saved.id);
       }else if(real){
        saved=await epsonRemember(c,[],r,route,jpeg,batch.length,dpi,sendGuard,kind,{manual:true,partyId,rowIds:batch.map(x=>x.id)});
        form.set('requestId',saved.id);
       }
       sendGuard();
        if(blockedArticles.has(article)){if(saved)epsonUpdate(c,saved.id,{status:'released'});entry.state='Отложено до сверки артикула';paint();continue}
        if(real)for(const row of batch)cloudUncertain.add(row.id);
       entry.state='Отправка '+librarySize(jpeg.size);paint();
       if(saved)epsonUpdate(c,saved.id,{lastTransfer:epsonTransferInfo('upload','started')});
        started=true;
        const response=await epsonUpload(form,password,entry.uploadMeter,entry.uploadInfo,t=>{if(saved)try{epsonUpdate(c,saved.id,{lastTransfer:epsonTransferInfo('upload','awaiting-response',t)})}catch(_){}entry.state='Ожидаем подтверждение Epson';paint()});responseInfo=response;
       const raw=await response.text();
       if(response.status===401&&raw.trim()==='Login required'){
        rejectAuth();
        if(saved){epsonUpdate(c,saved.id,{status:'released',lastTransfer:epsonTransferInfo('response','rejected',response.transfer,response.status)});saved=null}
        for(const row of batch)cloudUncertain.delete(row.id);
        throw Error('Пароль Worker отклонён. Продолжите с новым паролем.');
       }
       let data;try{data=JSON.parse(raw)}catch{const err=Error('Worker HTTP '+response.status+' · некорректный ответ');err.httpStatus=response.status;err.invalidResponse=true;throw err}
        validateEpsonReply(response,data,kind,real,form.get('requestId'),batch.length);

       if(saved)epsonUpdate(c,saved.id,{status:'accepted',acceptedAt:Date.now(),jobId:data.jobId,lastTransfer:epsonTransferInfo('response','accepted',response.transfer,response.status)});
       if(real)for(const row of batch){cloudUncertain.delete(row.id);cloudAccepted.add(row.id)}
       entry.done=true;entry.state=real?'Принято Epson':'Тест пройден';entry.uploadMeter.value=100;entry.uploadInfo.textContent=real?'Сервер подтвердил приём · ID '+data.jobId:'Проверка завершена';paint();
      }catch(e){
       if(saved&&!started){try{epsonUpdate(c,saved.id,{status:'released'})}catch(_){for(const row of batch)cloudUncertain.add(row.id)}}
       const msg=e?.message||String(e);
        if(saved&&started){try{epsonUpdate(c,saved.id,{lastTransfer:epsonTransferInfo(responseInfo?'response':'upload',e.code==='DUPLICATE_PRINT'?'duplicate':e.invalidResponse?'invalid-response':e.transferReason||'http',e.transfer||responseInfo?.transfer,e.httpStatus||responseInfo?.status,e.code||e.workerCode)})}catch(_){}}
        if(real&&saved&&started&&epsonTransient(e)&&live()&&!authRejected){
         blockedArticles.add(article);
         entry.state='Связь прервана · ждём восстановление';paint();
         let action='wait';
         for(let attempt=1;attempt<=3;attempt++){
          if(!live()||authRejected)break;
          for(let n=0;n<30&&navigator.onLine===false;n++){entry.uploadInfo.textContent='Нет сети · ожидаем подключения';await new Promise(ok=>setTimeout(ok,1000));if(!live()||authRejected)break}
          if(!live()||authRejected||navigator.onLine===false)break;
          if(attempt>1)await new Promise(ok=>setTimeout(ok,attempt*1500));
          if(!live()||authRejected)break;
          entry.state='Проверка прежнего запроса · '+attempt+'/3';paint();
          let http=null;
          try{const prior=epsonJournal(c).find(x=>x.id===saved.id);if(!prior)break;
           if(prior.status==='accepted'||prior.status==='printed')action='accepted';
           else if(prior.status!=='uncertain')break;
           else{await epsonReconcile(c,prior,password);http=200;action=epsonRecoveryAction(epsonJournal(c).find(x=>x.id===saved.id)?.status,http)}
          }catch(err){http=err.httpStatus||null;action=epsonRecoveryAction(null,http)}
          try{epsonUpdate(c,saved.id,{lastRecovery:{action,httpStatus:http,attempt,at:Date.now()}})}catch(_){}
          if(action==='accepted'||action==='auth')break;
         }
         if(action==='auth'){rejectAuth()}
         if(action==='accepted'&&live()&&!authRejected){
          reconcileParty();if(!rows.some(r=>r.article===article&&cloudUncertain.has(r.id)))blockedArticles.delete(article);
          if(batch.every(r=>cloudAccepted.has(r.id))){entry.done=true;entry.state='Принято Epson · подтверждено после сбоя';entry.uploadMeter.value=100;entry.uploadInfo.textContent='Прежнее задание найдено, повтор не отправлялся';paint();continue}
         }
         if(action==='hold'&&live()&&!authRejected){
          failures.push('№'+kind+' / '+article+': приём '+batch.length+' листов не подтверждён');
          entry.state='К проверке · связь восстановлена';entry.uploadInfo.textContent='Спорный файл не отправляется повторно. Продолжаем остальные артикулы.';paint();continue;
         }
        }
         if(real&&e.code==='DUPLICATE_PRINT'&&saved&&started){
         blockedArticles.add(article);
         try{epsonUpdate(c,saved.id,{duplicateConflict:true,conflictAt:Date.now()})}catch(_){}
         failures.push('№'+kind+' / '+article+': возможный дубль — '+batch.length+' листов требуют сверки');
         entry.state='Возможный дубль · к проверке';entry.uploadInfo.textContent='Worker 409: прежнее задание необходимо сверить. Остальные артикулы продолжаются.';paint();continue;
        }
        failures.push('№'+kind+': '+msg);
       entry.state=(batch.some(r=>cloudUncertain.has(r.id))?'Статус неизвестен':'Остановлено')+' · '+msg;
       for(const next of own.slice(i+1))next.state='Ожидает продолжения';
       paint();return;
      }
     }
    }
    status.textContent=(real?'Параллельная отправка':'Параллельная проверка')+' · принтеры № '+printers.join(', ');
    const results=await Promise.allSettled(printers.map(runPrinter));
    for(let i=0;i<results.length;i++)if(results[i].status==='rejected')failures.push('№'+printers[i]+': '+String(results[i].reason));
    if(!live())return;
    if(!authRejected&&real&&jobs.some(j=>j.done)&&!epsonSavedPassword()&&confirm('Запомнить пароль Epson в этой вкладке?')){try{window.appSecrets.setItem(epsonPasswordKey,password)}catch{}}
    if(failures.length||cloudUncertain.size||blockedArticles.size){status.textContent='Требуют проверки: '+(failures.join(' | ')||[...blockedArticles].join(', '))+' · Принято '+cloudAccepted.size+'/'+rows.length+' листов · неопределённые '+cloudUncertain.size+'. Не повторяйте спорные задания без сверки. Нажмите «Продолжить печать Epson» для оставшихся артикулов.';return;}
    if(real)await finishParty();
    status.textContent=(real?'Epson принял '+cloudAccepted.size+' листов. Полностью отправленные позиции закрыты автоматически. Допечатка доступна в истории.':'Тест пройден: '+pending.length+' листов, принтеры № '+printers.join(', ')+'. Печать не запускалась.')+(deferredArticles.length?' · Не отправлены изменённые артикулы: '+deferredArticles.join(', ')+'. Подготовьте актуальные заказы заново.':'');
   }catch(e){if(current?.label){current.label.textContent=current.batch[0].article+' · '+(current.batch.some(r=>cloudUncertain.has(r.id))?'Статус неизвестен':'Остановлено')+' · '+e.message}status.textContent='Остановка: '+e.message+(cloudUncertain.size?' · Есть лист с неопределённым статусом. Проверьте историю Epson перед повтором.':'')}
   finally{working=false;if(live())refreshButtons();if(c===viewClient)show()}
  }
  const output=E('div','',d);
  function showPlan(){const v=getPlan();plan.replaceChildren();if(!v){plan.textContent='Укажите целое количество комплектов.';generate.disabled=true;return}
   for(let n=0;n<v.a.length;n++){const x=v.a[n],p=v.p[n];E('small',x.m.article+' · '+x.q+' компл./шт. · '+p.pieces+' изделий · '+p.sheets+' листов '+x.r.sheet+' · '+x.r.paper,plan).style.display='block'}
   E('strong','Всего: '+v.total+' листов',plan).style.display='block';if(v.total>200)E('small','За одну партию допускается до 200 листов. Разделите печать.',plan);
   generate.disabled=working||complete||v.total>200||(!cut.hidden&&!cut.value);
  }
  qty.oninput=cut.onchange=showPlan;
  function persist(){if(!job)return;job.shared=shared.size;job.downloaded=downloaded.size;try{librarySaveHistory(c,job)}catch(e){status.textContent+=' · История не сохранена: '+e.message}}
  function refreshButtons(){
   const unavailable=working||!complete||!live();
   allShare.hidden=allDownload.hidden=!complete||rows.length<2||queueOnly||cloudAccepted.size>0||cloudUncertain.size>0;allShare.disabled=unavailable||rows.length>10||bytes>50*1024*1024||!navigator.share||!navigator.canShare;allDownload.disabled=unavailable;
   mark.hidden=!complete||queueOnly||cloudAccepted.size>0||cloudUncertain.size>0;mark.disabled=unavailable||!!job?.printed||cloudUncertain.size>0||cloudAccepted.size>0;
   cloud.hidden=!complete;cloud.disabled=unavailable||!!job?.printed;cloud.textContent=cloudAttempted?'Продолжить печать Epson':'Облачная печать Epson';
    partySummary.hidden=!complete||!trackEpson;partyReport.hidden=!complete||!trackEpson;partyReport.disabled=unavailable;
    if(complete&&trackEpson){try{partySummary.textContent=epsonProgressText(epsonPartyProgress(rows,orderLines,partyId,epsonJournal(c),states(c)))}catch(e){partySummary.textContent='Не удалось сверить партию: '+e.message}}
   rebuild.hidden=!queueOnly||!complete||!recoveryAvailable;rebuild.disabled=unavailable;
   for(const r of rows){r.shareBtn.disabled=unavailable||queueOnly||cloudAccepted.size>0||cloudUncertain.size>0;r.downloadBtn.disabled=unavailable||queueOnly||cloudAccepted.size>0||cloudUncertain.size>0}
  }
  function clear(){for(const r of rows)URL.revokeObjectURL(r.url);rows=[];bytes=0;output.replaceChildren()}
  d.addEventListener('close',()=>{closed=true;clear();libraryPrintDialog=null;d.remove();smallAutoSchedule()},{once:true});
  async function prepare(){
   if(working||complete)return;
   const v=getPlan();if(!v||v.total>200||(!cut.hidden&&!cut.value))return;
   if(orderLines.length&&(!fresh(c)||groupSnapshot(currentLines(c).filter(l=>orderLines.some(o=>o.key===l.key)))!==snapshot)){status.textContent='Заказ изменился или устарел. Обновите заказы и откройте задание заново.';return}
   if(!trackEpson&&epsonJournal(c).some(j=>j.manual&&j.status==='uncertain'&&items.some(x=>x.m.article===j.article)))throw Error('По этому артикулу есть неясный результат ручной отправки. Сверьте его в истории Epson.');
   const recent=!trackEpson&&libraryHistory(c).find(j=>j.printed&&Date.now()-j.at<86400000&&j.title===title);
   if(recent&&!confirm('Похожее задание уже отмечалось напечатанным за последние сутки. Подготовить повторно?'))return;
   working=true;qty.disabled=cut.disabled=true;generate.disabled=true;clear();shared.clear();downloaded.clear();job=null;
   try{
    if(queueOnly&&await epsonPartyRead(c))throw Error('Сначала завершите сохранённую партию Epson.');
    guard();if(typeof window.stickerRenderFbs!=='function')throw Error('Механизм раскладки не загрузился');
    let index=0;
    for(let n=0;n<v.a.length;n++){
     const x=v.a[n],p=v.p[n];guard();status.textContent='Проверяем оригинал '+x.m.article+'…';
     const original=await smallReadOriginal(c,x.m.article);guard();
     if(original.meta.sha256!==x.m.sha256||original.meta.category!==x.m.category||printTransformSignature(original.meta)!==printTransformSignature(x.m))throw Error('Оригинал или категория изменились: '+x.m.article);
     const add=async(blob,page,copies=1)=>{
      guard();if(!blob?.size||blob.type!=='image/png')throw Error('Не получен PNG');
      const extra=rows.some(r=>r.blob===blob)?0:blob.size;
      if(!Number.isSafeInteger(copies)||copies<1||rows.length+copies>200||bytes+extra>1024*1024*1024)throw Error('Предел партии: 200 листов или 1 ГиБ уникальных PNG. Разделите партию.');
      bytes+=extra;const id=index+1,name=String(x.m.article).replace(/[^a-zA-Z0-9_-]/g,'_')+'_'+id+'.png',url=URL.createObjectURL(blob);
      const box=E('div','',output);box.className='fbsLine';E('p',x.m.article+(smallLayoutRule(x.r)?' · линия: '+cutLabel(articleCut(original.meta,cut.value)):'')+' · '+(copies>1?'Один эскиз · '+copies+' копий':'Лист '+page)+' · '+x.r.sheet+' · '+dpi+' DPI · '+librarySize(blob.size),box);
      if((fullA3Position(x.r)||smartSheetPosition(x.r))&&original.meta.printPosition){const pos=normalizePrintPosition(original.meta.printPosition);E('small',printPositionGuardLabel(pos,x.r)+' · итоговый PNG',box)}
      const im=E('img','',box);im.src=url;im.loading='lazy';im.alt='Лист '+id;im.classList.add('fbsSheetPreview');im.style.maxHeight='420px';
      const actions=E('div','',box);actions.className='fbsActions';
      const row={id,name,blob,url,sheet:x.r.sheet,article:x.m.article};
      row.shareBtn=B(actions,'Передать лист',()=>share([row]));row.shareBtn.className='primary';
      row.downloadBtn=B(actions,'Скачать PNG',()=>{if(complete&&live()&&!working){libraryDownload(row.blob,row.name);downloaded.add(row.id);status.textContent='Запрошено скачивание '+row.name;persist()}});
      row.shareBtn.disabled=row.downloadBtn.disabled=true;
      for(let j=0;j<copies;j++){const copy={...row,id:++index,name:String(x.m.article).replace(/[^a-zA-Z0-9_-]/g,'_')+'_'+index+'.png'};rows.push(copy)}
      status.textContent='Подготовлено '+index+' из '+v.total+' листов';
     };
     const progress=msg=>{guard();status.textContent='Лист '+(index+1)+' / '+v.total+' · '+msg};
     if(original.meta.mixedSet){const {saved}=await mixedCachedPages(c,original,x.r,x.q,articleCut(original.meta,cut.value),dpi,guard,progress);for(let page=0;page<saved.pages.length;page++)await add(saved.pages[page].blob,page+1)}else if(smallRule(x.r)){
      // Full packs use one verified cached layout, including later orders for this article.
       const {saved}=await smallPrepareOriginal(c,original,x.r,articleCut(original.meta,cut.value),guard,progress,dpi);
       const blob=saved.blob;
       if(queueOnly)await add(blob,1,p.sheets);else for(let page=1;page<=p.sheets;page++)await add(blob,page);
     }else await renderArticle(c,original,x.r,p.pieces,add,{dpi,progress,...(smallLayoutRule(x.r)?{cut:articleCut(original.meta,cut.value)}:{})});
    }
    guard();if(rows.length!==v.total)throw Error('Количество сформированных листов не совпало с расчётом');
    job={id:Date.now()+'-'+Math.random().toString(36).slice(2),at:Date.now(),title,articles:v.a.map(x=>({article:x.m.article,quantity:x.q})),sheets:rows.length,dpi,printed:false,shared:0,downloaded:0};if(queueOnly)await saveParty();guard();complete=true;
    status.textContent='Готово: '+new Set(rows.map(r=>r.blob)).size+' уникальных эскизов · '+rows.length+' листов с учётом копий · '+librarySize(bytes)+(queueOnly?'. Партия сохранена на устройстве.':'. Выберите облачную печать Epson или передачу PNG.')+(rows.length>10||bytes>50*1024*1024?' Для всей партии используйте скачивание или передачу по одному.':'');persist();
   }catch(e){if(live()){clear();status.textContent='Не удалось подготовить задание: '+e.message;qty.disabled=cut.disabled=false}}
   finally{working=false;if(live()){showPlan();refreshButtons()}}
  }
  async function share(batch){
   if(!live()||!complete||working||!batch.length)return;
   try{
    const files=batch.map(r=>new File([r.blob],r.name,{type:'image/png'}));
    if(batch.length>10||batch.reduce((s,r)=>s+r.blob.size,0)>50*1024*1024||!navigator.share||!navigator.canShare||!navigator.canShare({files})){status.textContent='Передача не поддерживается для этой партии. Скачайте PNG или передайте по одному.';return}
    working=true;refreshButtons();await navigator.share({files});
    if(!live())return;for(const r of batch)shared.add(r.id);status.textContent='Передача файлов в системное меню завершена. Проверьте количество страниц в Epson. Печать не подтверждена.';persist();
   }catch(e){if(live())status.textContent=e.name==='AbortError'?'Передача отменена.':'Не удалось передать: '+e.message+'. Скачайте PNG.'}
   finally{working=false;if(live())refreshButtons()}
  }
  async function downloadAll(){
   if(!live()||!complete||working)return;working=true;refreshButtons();let n=0;
   try{
    if(typeof window.showDirectoryPicker==='function'){
     const root=await window.showDirectoryPicker({mode:'readwrite'});guard();const dir=await root.getDirectoryHandle('OzonPrint_'+Date.now(),{create:true});
     for(const r of rows){guard();const handle=await dir.getFileHandle(r.name,{create:true}),writer=await handle.createWritable();try{await writer.write(r.blob);await writer.close()}catch(e){try{await writer.abort()}catch{}throw e}if((await handle.getFile()).size!==r.blob.size)throw Error('Размер файла не совпадает');downloaded.add(r.id);n++}
     status.textContent='Сохранено '+n+' PNG. Откройте папку '+dir.name+' в Epson.';
    }else{for(const r of rows){libraryDownload(r.blob,r.name);downloaded.add(r.id);n++}status.textContent='Запрошено '+n+' скачиваний. Разрешите множественные загрузки и проверьте файлы.'}
   }catch(e){if(live())status.textContent='Сохранение прервано · '+n+' файлов: '+e.message}
   finally{working=false;if(live()){persist();refreshButtons()}}
  }
  async function markDone(){
   if(!live()||!complete||working||job.printed||!confirm('Подтвердить, что ВСЕ '+rows.length+' листов физически распечатаны?'))return;
   working=true;refreshButtons();
   try{
    if(orderLines.length){
     if(!fresh(c)){await sync(true);guard()}
     if(!fresh(c))throw Error('Не удалось получить актуальные заказы');
     const latest=currentLines(c).filter(l=>orderLines.some(o=>o.key===l.key));
     if(groupSnapshot(latest)!==snapshot)throw Error('Заказ или правила изменились. Отметьте печать в разделе «Заказы» вручную.');
      if(orderLines.some(l=>epsonBlocked(c).has(l.key)))throw Error('Подтвердите отправленные листы через историю Epson.');
     const st=states(c);for(const l of latest)st[l.key]={printed:l.done+l.left,rule:l.r,at:Date.now()};
     localStorage.setItem(stateKey(c),JSON.stringify(st));

     scheduleAutoBackup();show();onChange();
    }
    job.printed=true;job.printedAt=Date.now();status.textContent='Печать подтверждена вручную.';persist();
   }catch(e){if(live())status.textContent='Не удалось подтвердить: '+e.message}
   finally{working=false;if(live())refreshButtons()}
  }
  d.showModal();
  if(restored){
   job=restored.job;complete=true;qty.disabled=cut.disabled=true;
   const previews=new Map();
   for(const saved of restored.rows){
    let preview=previews.get(saved.blob);
    if(!preview){
     const url=URL.createObjectURL(saved.blob),box=E('div','',output);box.className='fbsLine';const label=E('p','',box);
     const im=E('img','',box);im.src=url;im.loading='lazy';im.classList.add('fbsSheetPreview');im.style.maxHeight='420px';
     const shareBtn=B(box,'Передать лист',()=>{}),downloadBtn=B(box,'Скачать PNG',()=>{});shareBtn.hidden=downloadBtn.hidden=true;
     preview={url,label,shareBtn,downloadBtn,count:0};previews.set(saved.blob,preview);bytes+=saved.blob.size;
    }
    preview.count++;preview.label.textContent=saved.article+' · Один эскиз · '+preview.count+' копий';
    rows.push({...saved,url:preview.url,shareBtn:preview.shareBtn,downloadBtn:preview.downloadBtn});
   }
   reconcileParty();status.textContent='Восстановлено: '+rows.length+' листов · принято '+cloudAccepted.size+' · требуют проверки '+cloudUncertain.size+' · осталось '+(rows.length-cloudAccepted.size-cloudUncertain.size);
  }
  showPlan();refreshButtons();
  if(autoStart&&!restored)(async()=>{try{await prepare();if(live()&&complete&&!working)await cloudPrint()}catch(e){if(live())status.textContent='Epson: '+e.message}})();
 }

let originalLibraryDialog=null,libraryWriting=false;
const libraryArchiveKey=(c,a,sha)=>JSON.stringify(['original-history',c,a,sha]);
function librarySize(n){return n>=1048576?(n/1048576).toFixed(1)+' МБ':Math.ceil((n||0)/1024)+' КБ'}
function libraryFilter(entries,query,category,sort){
 const words=String(query||'').trim().toLowerCase().split(/\s+/).filter(Boolean);
 const result=entries.filter(m=>(category==='*'||(m.category||'')===category)&&words.every(v=>[m.article,m.name,m.filename,m.category].join(' ').toLowerCase().includes(v)));
 return result.sort((a,b)=>sort==='name'?String(a.name||a.article).localeCompare(String(b.name||b.article),'ru')||a.article.localeCompare(b.article):sort==='size'?(Number(b.size)||0)-(Number(a.size)||0)||a.article.localeCompare(b.article):(Number(b.created)||0)-(Number(a.created)||0)||a.article.localeCompare(b.article));
}
function libraryBackupState(m,manifest){
 if(!manifest)return 'Копия не проверена';
 const entry=manifest.get(m.key);
 return !entry?'Нет в реестре копии':entry.sha256===m.sha256&&entry.size===m.size&&printSettingsKey(entry)===printSettingsKey(m)?'Есть в реестре копии':'Копия другой версии';
}
async function libraryThumbnail(blob){
 if(typeof createImageBitmap!=='function')return blob;
 let im,canvas;
 try{
  im=await createImageBitmap(blob,{resizeWidth:180,resizeQuality:'medium'});
  const scale=Math.min(1,180/Math.max(im.width,im.height));canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(im.width*scale));canvas.height=Math.max(1,Math.round(im.height*scale));
  const x=canvas.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,canvas.width,canvas.height);x.drawImage(im,0,0,canvas.width,canvas.height);
  return await new Promise(ok=>canvas.toBlob(b=>ok(b||blob),'image/jpeg',.78));
 }catch{return blob}finally{im?.close();if(canvas)canvas.width=canvas.height=1}
}
function libraryDownload(blob,filename){const url=URL.createObjectURL(blob),a=E('a','');a.href=url;a.download=filename||'original.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
async function libraryReady(m,rules=readRules(m.client)){
 const c=m.client,cut=articleCut(m),dpi=smallDpi(),r=setRule(m,rules[categoryKey(m.category||'')]);if(m.mixedSet)return r?'Набор · '+r.pack+' шт. · раскладка по запросу':'Ошибка состава набора';
 if(!validRule(r))return 'Нет правила печати';
 if(!smallRule(r))return 'Правило сохранено · PNG по запросу';
 if(!cut)return 'Выберите линии реза';
 const v=await smallCacheRead(smallCacheKey(c,m.article,cut,dpi,r));
 return smallValidCache(v,await printSourceHash(m),smallScriptUrl())?'PNG сохранён · '+dpi+' DPI':'PNG ещё не подготовлен';
}
async function libraryReadManifest(folder){
 if(!folder)throw Error('Папка резервного копирования не выбрана');
 const raw=await readFolderManifest(folder);
 if(!raw||raw.format!=='ozon-backup'||![2,3].includes(raw.version))throw Error('Нет полной резервной копии оригиналов');
 return {date:raw.date,entries:new Map(validateBackupEntries(raw.fbsOriginals).map(m=>[m.key,m]))};
}
// A print mark belongs to an order, not to the original file. Only a still
// unresolved split submission must retain its original until the rest is sent.
function originalReplacePendingSplit(article,lines,journal,st){
 const active=new Set(lines.filter(l=>l.p.offer_id===article&&l.left>0).map(l=>l.key));
 const accepted=epsonAcceptedTargets(journal);
 return journal.some(j=>!j.manual&&j.article===article&&j.partyId&&Number.isSafeInteger(j.totalRows)&&j.totalRows>j.copies&&['accepted','printed','uncertain'].includes(j.status)&&j.lines.some(l=>active.has(l.key)&&Math.max(Number(st[l.key]?.printed)||0,accepted.get(l.key)?.target||0)<l.target));
}
async function saveArticlePrintSettings(c,m,settings,guard){
 const k=key(c,m.article);
 if(libraryWriting||bindingOriginals.has(k)||smallRun||smallTestDialog||libraryPrintDialog)throw Error('Закройте текущую подготовку или отправку листов');
 const next={...m,...settings,printCut:normalizeCutColor(settings.printCut??m.printCut),printColor:normalizePrintColor(settings.printColor??m.printColor),printCrop:normalizePrintCrop(Object.prototype.hasOwnProperty.call(settings,'printCrop')?settings.printCrop:m.printCrop),printPosition:normalizePrintPosition(Object.prototype.hasOwnProperty.call(settings,'printPosition')?settings.printPosition:m.printPosition)};
 const categoryChanged=next.category!==m.category;
 if(categoryChanged&&!printCategories(c).includes(next.category))throw Error('Категория больше недоступна');
 if(printSettingsKey(m)===printSettingsKey(next))return {meta:m,changed:false};
 libraryWriting=true;bindingOriginals.add(k);
 try{
  const check=()=>{guard();if(categoryChanged&&!printCategories(c).includes(next.category))throw Error('Категория больше недоступна');if(originalReplacePendingSplit(m.article,currentLines(c),epsonJournal(c),states(c)))throw Error('Сначала завершите незавершённый разделённый тираж этого артикула')};
  check();await verifyLocalOriginal(m);check();
  next.printSettingsUpdated=Date.now();if(categoryChanged)next.categoryChangedAt=next.printSettingsUpdated;
  const db=await openDb();check();
  await new Promise((ok,no)=>{
   const tx=db.transaction('meta','readwrite'),ms=tx.objectStore('meta'),req=ms.get(k);let error;
   req.onsuccess=()=>{try{check();if(JSON.stringify(req.result)!==JSON.stringify(m))throw Error('Оригинал изменился в другой вкладке');ms.put(next)}catch(e){error=e;tx.abort()}};
   tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(error||tx.error||Error('Не удалось сохранить настройки печати'));
  });
  const saved=await dbRead('meta',k);
  if(!saved||printSettingsKey(saved)!==printSettingsKey(next))throw Error('Настройки не подтверждены');
  await verifyLocalOriginal(next);
  await refreshRegistry(c);
  const backed=await confirmOriginalBackup(c,[next]);guard();
  return {meta:next,changed:true,backed};
 }finally{libraryWriting=false;bindingOriginals.delete(k)}
}
async function libraryReplace(c,m,file,old,guard){
 if(m.mixedSet||m.setParent)throw Error('Редактируйте состав набора через базу оригиналов');
 const k=key(c,m.article);
 if(bindingOriginals.has(k)||smallRun||smallTestDialog||libraryPrintDialog||libraryWriting)throw Error('Дождитесь окончания текущей подготовки или отправки листов');
 libraryWriting=true;bindingOriginals.add(k);
 try{
  guard();if(!file?.size||!file.type.startsWith('image/'))throw Error('Выберите изображение');
  const bitmap=await createImageBitmap(file);bitmap.close();
  const sha=await originalHash(file),oldHash=await originalHash(old);guard();
  if(m.sha256&&m.sha256!==oldHash)throw Error('Контрольная сумма старого оригинала не совпадает');
  if(sha===oldHash)return m;
  const checkSplit=()=>{if(originalReplacePendingSplit(m.article,currentLines(c),epsonJournal(c),states(c)))throw Error('У этого артикула есть незавершённый разделённый тираж Epson. Завершите только его оставшиеся листы или проверьте историю. Уже напечатанные заказы замену не блокируют.')};
  checkSplit();
  const previousHashes=[...new Set([...(Array.isArray(m.previousHashes)?m.previousHashes.filter(h=>/^[a-f0-9]{64}$/.test(h)):[]),oldHash])].filter(h=>h!==sha);
  const archive={sha256:oldHash,filename:m.filename||m.article,mime:old.type,size:old.size,at:Date.now()};
  const history=[archive,...(Array.isArray(m.previousOriginals)?m.previousOriginals:m.previousOriginal?[m.previousOriginal]:[])].filter((v,j,arr)=>v&&/^[a-f0-9]{64}$/.test(v.sha256)&&v.sha256!==sha&&arr.findIndex(x=>x?.sha256===v.sha256)===j);
  const next={...m,filename:file.name,relativePath:'',lastModified:file.lastModified,size:file.size,mime:file.type,sha256:sha,updated:Date.now(),printCrop:null,printPosition:null,previousHashes,previousOriginal:archive,previousOriginals:history};
  const db=await openDb();guard();
  await new Promise((ok,no)=>{
   const tx=db.transaction(['meta','images'],'readwrite'),ms=tx.objectStore('meta'),bs=tx.objectStore('images');let reason;
   const abort=msg=>{reason=Error(msg);tx.abort()};
   const req=ms.get(k);req.onsuccess=()=>{
    try{guard()}catch(e){abort(e.message);return}
    if(JSON.stringify(req.result)!==JSON.stringify(m)){abort('Запись оригинала изменилась в другой вкладке');return}
    const image=imageGet(bs,k);image.onsuccess=()=>{
     try{guard();checkSplit()}catch(e){abort(e.message);return}
     if(!image.result||image.result.size!==old.size||image.result.type!==old.type){abort('Старый файл изменился');return}
     imagePut(bs,old,libraryArchiveKey(c,m.article,oldHash),oldHash);imagePut(bs,file,k,sha);ms.put(next);
    }
   };tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(reason||tx.error||Error('Не удалось заменить оригинал'));
  });
  const saved=await dbRead('images',k),previous=await dbRead('images',libraryArchiveKey(c,m.article,oldHash));
  if(!saved||!previous||await originalHash(saved)!==sha||await originalHash(previous)!==oldHash)throw Error('Не удалось подтвердить замену; проверьте реестр');
  await confirmOriginalBackup(c,[next]);return next;
 }finally{libraryWriting=false;bindingOriginals.delete(k)}
}
async function recoverLibraryOriginals(c,folder,select,guard=()=>{}){
 guard();const {entries}=await libraryReadManifest(folder),dir=await folder.getDirectoryHandle(backupImageDir);
 let restored=0,errors=[];
 for(const entry of entries.values()){
  if(entry.client!==c||!select(entry))continue;
  guard();if(folder!==backupFolder)throw Error('Папка копии изменилась');
  if(bindingOriginals.has(entry.key))continue;
  bindingOriginals.add(entry.key);
  try{
   const prior=await dbRead('meta',entry.key),existing=await dbRead('images',entry.key);
   if(existing&&prior)continue;
   if(prior?.sha256&&prior.sha256!==entry.sha256||existing&&await originalHash(existing)!==entry.sha256)throw Error('Локальная версия отличается; перезапись запрещена');
   const blob=await unpackBackup(await backupFile(dir,entry.file),entry);
   const {file,...fromCopy}=entry,meta=prior?{...fromCopy,...prior}:fromCopy;
   const history=[];
   for(const p of priorVersions(meta)){
    const a=priorEntry(meta,p),k=libraryArchiveKey(c,meta.article,p.sha256);
    const old=await dbRead('images',k);
    if(old){if(await originalHash(old)!==p.sha256)throw Error('Повреждена локальная история');continue}
    history.push({k,blob:await unpackBackup(await backupFile(dir,a.file),a),sha:p.sha256});
   }
   const db=await openDb();guard();
   await new Promise((ok,no)=>{
    const tx=db.transaction(['meta','images'],'readwrite'),ms=tx.objectStore('meta'),bs=tx.objectStore('images');
    const q=ms.get(entry.key);q.onsuccess=()=>{
     try{guard();if(folder!==backupFolder||JSON.stringify(q.result??null)!==JSON.stringify(prior??null))throw Error('Локальные данные изменились')}catch{tx.abort();return}
     const b=imageGet(bs,entry.key);b.onsuccess=()=>{
      try{guard();if(folder!==backupFolder||!!b.result!==!!existing)throw Error('Локальные данные изменились')}catch{tx.abort();return}
      ms.put(meta);if(!existing)imagePut(bs,blob,entry.key,entry.sha256);
      for(const h of history){const v=imageGet(bs,h.k);v.onsuccess=()=>{if(!v.result)imagePut(bs,h.blob,h.k,h.sha)}}
     };
    };tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(tx.error||Error('Восстановление прервано'));
   });
   await verifyLocalOriginal(meta);restored++;
  }catch(e){errors.push(entry.article+': '+e.message)}
  finally{bindingOriginals.delete(entry.key)}
 }
 return {restored,errors};
}
function catalogOriginalMatch(data,article){
 const items=data?.items??data?.result?.items;
 if(!Array.isArray(items))throw Error('Ozon не вернул список товаров');
 const exact=items.filter(x=>String(x?.offer_id??'')===article);
 if(exact.length>1)throw Error('Ozon вернул несколько товаров с этим артикулом');
 if(!exact.length)return null;
 const item=exact[0];
 return {article,name:String(item.name||article),productId:String(item.id??item.product_id??''),photo:selectCardPhoto(item),model:String(item.model_info?.model_id??'')};
}
async function fetchCatalogOriginal(c,article,token){
 photoGuard(c,token);
 if(!token)throw Error('Подключите Ozon Seller в настройках');
 const data=await catalogApi('/v3/product/info/list',{offer_id:[article]},{client:c,key:token},AbortSignal.timeout(30000));
 photoGuard(c,token);
 return catalogOriginalMatch(data,article);
}
function openOriginalLibrary(){
 changeClient();const c=viewClient;
 if(!c||c!==ptClient()){setStatus('Сначала подключите магазин Ozon');return}
 if(originalLibraryDialog||window.backupRestoring)return;
 const dlg=E('dialog','',document.body);dlg.className='fbsLibraryDialog fbsLibraryCompact';dlg.setAttribute('aria-label','База оригиналов');originalLibraryDialog=dlg;
 const top=E('div','',dlg);top.className='fbsLibraryTop';const head=E('div','',top);head.className='fbsBulkHead';E('h3','База оригиналов',head);B(head,'Закрыть ×',()=>dlg.close());
 const manage=E('dialog','',document.body);manage.className='fbsLibraryDialog';manage.setAttribute('aria-label','Управление базой');
 const manageHead=E('div','',manage);manageHead.className='fbsBulkHead';E('h3','Управление базой',manageHead);B(manageHead,'Закрыть ×',()=>manage.close());
 const stats=E('p','Читаем локальную базу…',manage);stats.setAttribute('role','status');
 function reportWindow(title,message,locked=false){
  const panel=E('dialog','',document.body);panel.className='fbsLibraryDialog';panel.setAttribute('aria-label',title);
  Object.assign(panel.style,{display:'flex',flexDirection:'column',width:'min(94vw,720px)',maxHeight:'85dvh',overflow:'hidden',boxSizing:'border-box'});
  const header=E('div','',panel);header.className='fbsBulkHead';header.style.flexShrink='0';E('h3',title,header);
  const close=B(header,'Закрыть ×',()=>{if(!locked)panel.close()});close.disabled=locked;
  const body=E('div','',panel);Object.assign(body.style,{minHeight:'0',overflowY:'auto',overscrollBehavior:'contain',touchAction:'pan-y'});
  const report=E('p',message,body);report.style.whiteSpace='pre-wrap';report.setAttribute('role','status');
  panel.addEventListener('cancel',e=>{if(locked)e.preventDefault()});
  panel.addEventListener('close',()=>panel.remove(),{once:true});panel.showModal();
  return {panel,report,unlock(){locked=false;close.disabled=false}};
 }
 const searchWrap=E('div','',top);searchWrap.className='fbsBulkSearch';const search=E('input','',searchWrap);search.type='text';search.placeholder='Название, артикул или заказ';search.setAttribute('aria-label','Поиск оригиналов');search.autocomplete='off';const clear=B(searchWrap,'×',()=>{search.value='';resetCatalogSearch();render(true);search.focus()});clear.setAttribute('aria-label','Очистить поиск');clear.hidden=true;
 const toolbar=E('div','',top);toolbar.className='fbsLibraryFilters';
 const filterToggle=B(toolbar,'Фильтры и сортировка',()=>{filters.hidden=!filters.hidden;filterToggle.setAttribute('aria-expanded',String(!filters.hidden))});
 filterToggle.setAttribute('aria-expanded','false');
 B(toolbar,'+ Набор наклеек',()=>openMixedSet(c,null,()=>load()));
 B(toolbar,'Управление базой',()=>{if(live()&&!manage.open){manage.showModal();updateStorage()}});
 const filters=E('div','',top);filters.className='fbsLibraryFilters';filters.hidden=true;
 const cat=E('select','',filters);cat.setAttribute('aria-label','Категория');E('option','Все категории',cat).value='*';
 const order=E('select','',filters);order.setAttribute('aria-label','Сортировка');for(const [v,t] of [['recent','Сначала новые'],['name','По названию'],['size','По размеру']])E('option',t,order).value=v;
 const count=E('small','Читаем оригиналы…',top);count.setAttribute('role','status');
 const saveNotice=E('small',originalBackupNotices.get(c)||'',top);saveNotice.setAttribute('role','status');
 const tools=E('div','',manage);tools.className='fbsLibraryFilters';const reload=B(tools,'Обновить список',load);const check=B(tools,'Проверить копию',checkBackup);
 const backupInfo=E('p','Резервная копия: не проверена',manage);
 const mismatch=E('details','',manage);mismatch.hidden=true;
 const mismatchTitle=E('summary','Несовпадения резервной копии',mismatch),mismatchRows=E('div','',mismatch);
 const supplement=B(manage,'Дополнить резервную копию',async()=>{
  if(backupBusyLocal||!live())return;
  supplement.disabled=true;
  try{
   if(!backupFolder)throw Error('Выберите папку копии в настройках');
   if(await backupFolder.requestPermission({mode:'readwrite'})!=='granted')throw Error('Нет разрешения на запись');
   backupInfo.textContent='Обновляем резервную копию…';
   await writeAutoBackup(true);
   await load();await checkBackup();
  }catch(e){backupInfo.textContent='Ошибка копирования: '+e.message}finally{supplement.disabled=false}
 });
 const restoreMissing=B(manage,'Восстановить недостающие оригиналы из копии',async()=>{
  if(backupBusyLocal||!live())return;
  backupBusyLocal=true;restoreMissing.disabled=true;
  try{
   const folder=backupFolder;if(!folder)throw Error('Сначала подключите резервную папку');
   if(await folder.requestPermission({mode:'read'})!=='granted')throw Error('Нет доступа к копии');
   backupInfo.textContent='Восстанавливаем только отсутствующие оригиналы…';
   const result=await recoverLibraryOriginals(c,folder,()=>true,()=>{if(!live())throw Error('Операция остановлена')});
   originalBackupNotices.set(c,'Восстановлено из копии: '+result.restored+(result.errors.length?' · Ошибок: '+result.errors.length:''));
   backupInfo.textContent=originalBackupNotices.get(c)+(result.errors.length?' · '+result.errors.join('; '):'');
   await refreshRegistry(c);show();await load();
  }catch(e){backupInfo.textContent=e.message}finally{backupBusyLocal=false;restoreMissing.disabled=false}
 });
 const storageInfo=E('p','Проверяем лимит хранилища…',manage);
 const extra=E('div','',manage);extra.className='fbsLibraryFilters';
 const audit=B(extra,'Анализ базы',async()=>{
  audit.disabled=true;const {panel,report}=reportWindow('Анализ базы','Анализ всех магазинов…');
  try{
   const snap=await sourceSnapshot(),unique=new Map(),physical=new Map();let total=0,missing=0,bad=0,logical=0;
   for(const m of snap.meta){
    if(!live()||!panel.open)return;
    const b=snap.blobs.get(m.key),raw=snap.raw.get(m.key);total++;
    if(!(b instanceof Blob)||!b.size){missing++;continue}
    const h=await originalHash(b);logical+=b.size;
    if(m.sha256&&m.sha256!==h)bad++;
    unique.set(sharedImageKey(h,b.size,b.type),b.size);
    physical.set(imageAlias(raw)?raw.sharedImage:m.key,b.size);
    report.textContent='Проверено '+total+' / '+snap.meta.length;
   }
   const actual=sum([...physical.values()],x=>x),minimum=sum([...unique.values()],x=>x);
   report.textContent=['Все магазины · диагностика без изменений','Привязок: '+snap.meta.length,'Физических файлов: '+physical.size,'Уникальных: '+unique.size,'Повторов: '+(physical.size-unique.size),'Объём файлов: '+librarySize(actual),'Объём всех привязок: '+librarySize(logical),'Потенциальная экономия: '+librarySize(Math.max(0,actual-minimum)),'Отсутствуют: '+missing,'Несовпадение контрольной суммы: '+bad,'История версий и кэш печати не учитываются.'].join('\n');
  }catch(e){report.textContent='Ошибка анализа: '+e.message}finally{audit.disabled=false}
 });
 const storageAudit=B(extra,'Управление хранилищем',async()=>{
  storageAudit.disabled=true;
  const {panel,report}=reportWindow('Управление хранилищем','Анализируем хранилище без удаления данных…');
  try{
   const snap=await sourceSnapshot(),current=new Set(snap.meta.map(m=>m.key)),used=new Set(),archive=new Set(),other=new Set();
   const target=(k,v)=>imageAlias(v)?v.sharedImage:k;
   for(const [k,v] of snap.raw){
    if(current.has(k))used.add(target(k,v));
    else if(!String(k).startsWith('@shared:')){
     let type;try{type=JSON.parse(k)[0]}catch{}
     (type==='original-history'?archive:other).add(target(k,v));
    }
   }
   const totals=new Map(),add=(name,n)=>{const a=totals.get(name)||{bytes:0,count:0};a.bytes+=n;a.count++;totals.set(name,a)};
   for(const [k,v] of snap.raw)if(v instanceof Blob)add(used.has(k)?'Текущие оригиналы':archive.has(k)?'Дополнительные файлы истории версий':other.has(k)?'Прочие связанные изображения':'Файлы без обнаруженной привязки',v.size);
   const db=await smallCacheDb();
   await new Promise((ok,no)=>{
    const tx=db.transaction('sheets','readonly'),r=tx.objectStore('sheets').openCursor();
    r.onsuccess=()=>{const c=r.result;if(!c)return;let type;try{type=JSON.parse(c.key)[0]}catch{}
     const name=type==='epson-history'?'Эскизы истории Epson':type==='epson-pending-party'?'Сохранённые партии':String(type).startsWith('fbs-layout-')?'Кэш готовых листов':'Прочие записи печати';
     const v=c.value;let bytes=v?.blob instanceof Blob?v.blob.size:0;for(const row of v?.rows||[])if(row.blob instanceof Blob)bytes+=row.blob.size;for(const blob of Array.isArray(v?.layouts)?v.layouts:[])if(blob instanceof Blob)bytes+=blob.size;add(name,bytes);c.continue()};
    tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(tx.error||Error('Не удалось прочитать базу листов'));
   });
   let cacheBytes=0,cacheUnknown=0;
   if(window.caches)for(const name of await caches.keys()){
    if(!live()||!panel.open)return;
    const store=await caches.open(name);
    for(const req of await store.keys()){
     const res=await store.match(req);if(!res)continue;
     if(res.type==='opaque'){cacheUnknown++;continue}
     try{const b=await res.blob();cacheBytes+=b.size;add(name===PHOTO_STORE?'Миниатюры товаров':'Кэш сайта',b.size)}catch{cacheUnknown++}
    }
   }
   let localBytes=0;for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);localBytes+=2*(k.length+(localStorage.getItem(k)||'').length)}
   add('Настройки, заказы и журналы (оценка)',localBytes);
   const estimate=await navigator.storage?.estimate?.(),known=[...totals.values()].reduce((n,v)=>n+v.bytes,0);
   report.textContent=['Управление хранилищем · только диагностика',...Array.from(totals,([name,v])=>name+': '+librarySize(v.bytes)+' · записей '+v.count),'Всего измерено: '+librarySize(known),'Оценка браузера: '+(estimate?.usage!=null?librarySize(estimate.usage):'недоступна'),'Разница включает служебные данные и другие хранилища.','Непрозрачных или недоступных ответов кэша: '+cacheUnknown,'Файлы без обнаруженной привязки не считаются безопасными для удаления автоматически.','Ничего не удалено.'].join('\n');
  }catch(e){report.textContent='Ошибка диагностики: '+e.message}finally{storageAudit.disabled=false}
 });
 const printAudit=B(extra,'Подробно: память печати',async()=>{
  printAudit.disabled=true;
  const panel=E('dialog','',document.body);
  panel.className='fbsLibraryDialog';panel.setAttribute('aria-label','Память печати');
  Object.assign(panel.style,{display:'flex',flexDirection:'column',width:'min(94vw,720px)',height:'85dvh',maxHeight:'85dvh',overflow:'hidden',boxSizing:'border-box'});
  const header=E('div','',panel);header.style.flexShrink='0';
  B(header,'Закрыть отчёт ×',()=>panel.close());
  const status=E('p','Читаем записи печати…',header);status.setAttribute('role','status');
  const body=E('div','',panel);Object.assign(body.style,{flex:'1 1 0',minHeight:'0',overflowY:'auto',overscrollBehavior:'contain',touchAction:'pan-y'});
  panel.addEventListener('close',()=>panel.remove(),{once:true});
  panel.showModal();
  const eligible=(key,v,kind)=>{
   let p;try{p=JSON.parse(key)}catch{return false}
   if(!Array.isArray(p)||!v||!smallValidCache(v,v.hash,v.engine)||!/^([a-f0-9]{64})$/.test(v.hash)||typeof v.engine!=='string'||!v.engine||!Number.isFinite(v.at)||v.at<=0)return false;
   if(Object.keys(v).some(k=>!['hash','engine','blob','sheetSha','at'].includes(k)))return false;
   const old=p.length===4&&/^\d+$/.test(String(p[0]))&&typeof p[1]==='string'&&['white','black'].includes(p[2])&&[300,360,400,600].includes(p[3]);
   const versioned=p.length===6&&typeof p[1]==='string'&&typeof p[2]==='string'&&['white','black'].includes(p[3])&&[300,360,400,600].includes(p[4])&&typeof p[5]==='string';
   return kind==='legacy'?old||(versioned&&p[0]==='fbs-layout-v2'):versioned&&p[0]==='fbs-layout-v3';
  };
  let cleaning=false;
  const blocked=()=>libraryPrintDialog||epsonHistoryOpen||smallRun||smallTestDialog||smallAutoScanning||window.backupRestoring;
  async function scan(kind,remove=false,approved=null){
   const db=await smallCacheDb();
   return new Promise((ok,no)=>{
    const tx=db.transaction('sheets',remove?'readwrite':'readonly'),store=tx.objectStore('sheets'),r=store.openCursor(),keys=[],records=[];let bytes=0,active=false;
    r.onsuccess=()=>{const c=r.result;if(c){
     let p;try{p=JSON.parse(c.key)}catch{}if(!Array.isArray(p))p=[];
     const v=c.value;if(p[0]==='epson-pending-party'&&v?.active)active=true;
     let size=v?.blob instanceof Blob?v.blob.size:0;for(const row of Array.isArray(v?.rows)?v.rows:[])if(row.blob instanceof Blob)size+=row.blob.size;for(const blob of Array.isArray(v?.layouts)?v.layouts:[])if(blob instanceof Blob)size+=blob.size;
     const legacy=eligible(c.key,v,'legacy'),current=eligible(c.key,v,'current');
     records.push({type:legacy?'Устаревший кеш PNG':current?'Готовые листы v3':String(p[0]??'Неизвестный ключ'),article:legacy&&p.length===4?p[1]:typeof p[2]==='string'&&/^\d+$/.test(p[2])?p[2]:'',bytes:size,at:Number(v?.at)||0,fields:Object.keys(v||{}).join(', ')});
     if(kind&&eligible(c.key,v,kind)){keys.push([c.key,v.sheetSha,v.at,v.blob.size]);bytes+=v.blob.size}c.continue();return}
     if(remove){if(active||blocked()||!live()||!panel.open||JSON.stringify(keys)!==JSON.stringify(approved)){tx.abort();return}for(const [k] of keys)store.delete(k)}
    };
    tx.oncomplete=()=>ok({count:keys.length,bytes,active,keys,records});tx.onabort=tx.onerror=()=>no(tx.error||Error('Очистка отменена: данные изменились или идёт подготовка печати. Повторите после её завершения.'));
   });
  }
  async function refreshReport(note=''){
   const data=await scan(null);if(!live()||!panel.open)return;
   body.replaceChildren();
   const records=data.records,groups=new Map();
   status.textContent=(note?note+' · ':'')+'Записей: '+records.length+' · '+librarySize(records.reduce((n,r)=>n+r.bytes,0));
   for(const [kind,label] of [['legacy','Очистить весь устаревший кеш PNG'],['current','Очистить текущий кеш листов']]){
    const preview=await scan(kind);if(!panel.open)return;
    const btn=B(body,label+' · '+librarySize(preview.bytes)+' · '+preview.count,async()=>{
     if(cleaning)return;cleaning=true;btn.disabled=true;
     try{
      if(blocked())throw Error('Дождитесь окончания подготовки печати');
      const p=await scan(kind);if(p.active)throw Error('Сначала завершите сохранённые партии печати');
      if(!p.count){await refreshReport('Нет подходящих записей');return}
      if(!confirm('Удалить '+p.count+' записей кеша ('+librarySize(p.bytes)+')? Оригиналы, история Epson и заказы сохраняются.'))return;
      const result=await scan(kind,true,p.keys);
      await refreshReport('Удалено '+result.count+' · '+librarySize(result.bytes));await updateStorage();showSmallQueue();
     }catch(e){status.textContent=e.message}finally{cleaning=false;if(btn.isConnected)btn.disabled=false}
    });btn.disabled=!preview.count||preview.active;
   }
   for(const r of records){if(!groups.has(r.type))groups.set(r.type,[]);groups.get(r.type).push(r)}
   for(const [type,rows] of [...groups].sort((a,b)=>b[1].reduce((n,r)=>n+r.bytes,0)-a[1].reduce((n,r)=>n+r.bytes,0))){
    const d=E('details','',body);E('summary',type+' · '+rows.length+' · '+librarySize(rows.reduce((n,r)=>n+r.bytes,0)),d);
    for(const r of rows.sort((a,b)=>b.bytes-a.bytes))E('p',[r.article?'Артикул '+r.article:'Запись',librarySize(r.bytes),r.at?new Date(r.at).toLocaleString():'Дата не сохранена','Поля: '+r.fields].join(' · '),d);
   }
  }
  try{await refreshReport('Ничего не удалено')}catch(e){status.textContent='Ошибка диагностики: '+e.message}finally{printAudit.disabled=false}

 });
 const optimize=B(extra,'Оптимизировать базу',async()=>{
  if(backupBusyLocal||!live())return;backupBusyLocal=true;optimize.disabled=true;
  const {report,unlock}=reportWindow('Оптимизация базы','Проверяем резервную копию всех магазинов…',true);
  try{
   const folder=backupFolder;if(!folder||await folder.requestPermission({mode:'read'})!=='granted')throw Error('Нет доступа к резервной копии');
   const manifest=(await libraryReadManifest(folder)).entries,dir=await folder.getDirectoryHandle(backupImageDir),snap=await sourceSnapshot(),groups=new Map();
   let n=0;
   for(const m of snap.meta){
    if(!live())throw Error('Операция отменена');
    const blob=snap.blobs.get(m.key),entry=manifest.get(m.key);
    if(!(blob instanceof Blob)||!entry)throw Error('Нет файла или копии: '+m.article);
    const hash=await originalHash(blob);
    if(hash!==entry.sha256||blob.size!==entry.size||(m.sha256&&m.sha256!==hash))throw Error('Несовпадение: '+m.article);
    await unpackBackup(await backupFile(dir,entry.file),entry);
    const id=sharedImageKey(hash,blob.size,blob.type);
    if(!groups.has(id))groups.set(id,[]);groups.get(id).push({m,blob});
    report.textContent='Проверено '+(++n)+' / '+snap.meta.length;
   }
   const plans=Array.from(groups).filter(([id,g])=>g.some(p=>!imageAlias(snap.raw.get(p.m.key))||snap.raw.get(p.m.key).sharedImage!==id));
   if(!plans.length){report.textContent='Все текущие оригиналы уже в едином хранилище';return}
   if(!confirm('Перевести оригиналы всех магазинов в единое хранилище? Проверено '+n+' привязок; все артикулы и исходные байты сохранятся.')){report.textContent='Оптимизация отменена пользователем';return}
   if(!live()||folder!==backupFolder)throw Error('Операция отменена');
   const saved=await migrateOriginalGroups(await openDb(),plans,snap.raw,()=>live()&&folder===backupFolder,report);
   const after=await sourceSnapshot();for(const [id,g] of plans)for(const p of g){const b=after.blobs.get(p.m.key);if(!b||await originalHash(b)!==id.split(':')[1])throw Error('Не пройдена итоговая проверка; используйте резервную копию')}
   report.textContent='Оптимизация завершена. Привязок: '+after.meta.length+' · освобождено данных оригиналов: '+librarySize(saved);
   await load();await updateStorage();
  }catch(e){report.textContent='Ошибка оптимизации: '+e.message}finally{backupBusyLocal=false;optimize.disabled=false;unlock()}
 });
 B(extra,'История печати',()=>libraryPrintHistoryDialog(c));
 const refreshOrders=B(extra,'Обновить заказы',async()=>{refreshOrders.disabled=true;try{await sync(true);if(live())await load()}finally{refreshOrders.disabled=false}});
 async function updateStorage(){try{const e=await navigator.storage?.estimate?.();if(!live())return;if(!e||!e.quota){storageInfo.textContent='Лимит браузера недоступен';return}const usage=e.usage||0,percent=Math.round(100*usage/e.quota);storageInfo.textContent='Хранилище сайта: '+librarySize(usage)+' / '+librarySize(e.quota)+' · '+percent+'%'+(percent>=80?' · Внимание: мало места, проверьте резервную копию.':'')+' (оценка браузера)'}catch{if(live())storageInfo.textContent='Не удалось оценить хранилище'}}
 const catalogBox=E('div','',dlg);catalogBox.className='fbsLine';catalogBox.hidden=true;
 const rows=E('div','',dlg);rows.className='fbsLibraryRows';const more=B(dlg,'Показать ещё',()=>{limit+=24;render(false)});more.hidden=true;
 let entries=[],manifest=null,limit=24,seq=0,urls=[],loading=false,closed=false,backupBusyLocal=false,manifestFolder=null;
 let catalogSeq=0,catalogTimer=null,catalogQuery='',catalogResult=null,catalogMessage='',catalogPending=false,catalogAttaching=false,catalogAttachError='';
 const live=()=>!closed&&dlg.open&&c===ptClient()&&c===viewClient&&!window.backupRestoring;
 function clearUrls(){for(const url of urls)URL.revokeObjectURL(url);urls=[]}
 function resetCatalogSearch(){
  clearTimeout(catalogTimer);catalogSeq++;catalogQuery='';catalogResult=null;catalogMessage='';catalogPending=false;catalogAttachError='';
 }
 function catalogEligible(q){return !!q&&!libraryOrderMatches(q,records).length&&!entries.some(m=>m.article===q)}
 function renderCatalog(){
  const q=search.value.trim();
  if(!live()||!catalogEligible(q)){catalogBox.hidden=true;catalogBox.replaceChildren();return}
  catalogBox.hidden=false;
  if(catalogAttaching)return;
  catalogBox.replaceChildren();
  if(catalogResult&&catalogQuery===q){
   const item=catalogResult;
   E('strong','Товар найден в каталоге Ozon',catalogBox);
   E('p',item.name,catalogBox);
   E('small','Артикул: '+item.article+(item.productId?' · Product ID: '+item.productId:'')+' · Нет оригинала в локальной базе',catalogBox);
   if(item.photo){const im=E('img','',catalogBox);im.src=item.photo;im.alt='Первый слайд товара Ozon';im.referrerPolicy='no-referrer';im.loading='lazy';im.style='display:block;max-width:130px;max-height:160px;object-fit:contain;margin:8px 0';im.onerror=()=>{im.hidden=true}}
   const note=E('p',catalogAttachError||'Можно добавить оригинал заранее, не дожидаясь заказа. Фото карточки не будет использовано для печати.',catalogBox);
   const line={p:{offer_id:item.article,name:item.name}};
   attachOriginal(c,line,catalogBox,async()=>{
    if(!live())return;
    catalogAttaching=false;resetCatalogSearch();manifest=null;backupInfo.textContent='База изменилась. Проверьте копию.';await load();
   },e=>{catalogAttaching=false;catalogAttachError='Ошибка: '+e.message;note.textContent=catalogAttachError});
   const input=catalogBox.querySelector('input[type=file]');input.hidden=true;
   const originalChange=input.onchange;
   input.onchange=async()=>{if(!input.files?.length)return;catalogAttaching=true;catalogAttachError='';try{await originalChange()}finally{catalogAttaching=false;if(live())renderCatalog()}};
   const add=B(catalogBox,'Добавить оригинал заранее',()=>{if(live()&&!input.disabled)input.click()});add.className='primary';
   return;
  }
  E('small',catalogQuery===q&&catalogMessage?catalogMessage:'Нет точного совпадения в базе? Найдите товар по артикулу в каталоге Ozon.',catalogBox);
  const button=B(catalogBox,catalogPending?'Ищем товар…':'Найти товар на Ozon',()=>{clearTimeout(catalogTimer);void searchCatalog()});button.disabled=catalogPending;button.className='primary';
 }
 async function searchCatalog(){
  const q=search.value.trim();
  if(!live()||!catalogEligible(q)||catalogAttaching)return;
  if(catalogPending&&catalogQuery===q)return;
  const pass=++catalogSeq,token=$('sellerToken').value.trim();
  catalogQuery=q;catalogResult=null;catalogMessage='Ищем точный артикул в каталоге Ozon…';catalogPending=true;renderCatalog();
  const current=()=>live()&&pass===catalogSeq&&search.value.trim()===q&&catalogEligible(q);
  try{
   const item=await fetchCatalogOriginal(c,q,token);
   if(!current())return;
   catalogResult=item;catalogMessage=item?'':'Товар с таким артикулом не найден. Проверьте именно артикул продавца, а не SKU или Product ID.';
  }catch(e){if(current())catalogMessage='Поиск Ozon: '+e.message}
  finally{if(pass===catalogSeq){catalogPending=false;if(live())renderCatalog()}}
 }
 function scheduleCatalogSearch(){
  clearTimeout(catalogTimer);
  if(catalogAttaching)return;
  resetCatalogSearch();renderCatalog();
  const q=search.value.trim();
  // Automatic exact lookup for likely article codes; names use explicit lookup.
  if(catalogEligible(q)&&/^[0-9]{6,}$/.test(q))catalogTimer=setTimeout(()=>{if(live()&&search.value.trim()===q)void searchCatalog()},750);
 }
 dlg.addEventListener('close',()=>{closed=true;seq++;resetCatalogSearch();clearUrls();if(manage.open)manage.close();manage.remove();originalLibraryDialog=null;dlg.remove()},{once:true});
 function render(reset){
  if(reset){limit=24;if(document.activeElement!==search)dlg.scrollTop=0}const pass=++seq;clearUrls();rows.replaceChildren();clear.hidden=!search.value;
  if(!live()){count.textContent='Магазин изменился. Закройте окно.';more.hidden=true;return}
  if(manifestFolder&&manifestFolder!==backupFolder){manifest=null;manifestFolder=null;backupInfo.textContent='Папка изменилась. Проверьте копию повторно.'}
  const libraryRules=readRules(c),posts=libraryOrderMatches(search.value,records),lines=posts.length?libraryJobLines(c,posts,entries):[];
  const fullLines=posts.flatMap(post=>post.products.map(p=>{const m=entries.find(x=>x.article===p.offer_id),r=libraryRules[categoryKey(m?.category||'')];return {m,r,q:p.quantity,p,ready:!!m&&validRule(r)&&Number.isSafeInteger(p.quantity)&&p.quantity>0}}));
  const found=posts.length?libraryFilter(entries.filter(m=>posts.some(p=>p.products.some(x=>x.offer_id===m.article))),'','*',order.value):libraryFilter(entries,search.value,cat.value,order.value);
  if(posts.length){
   const orderBox=E('div','',rows);orderBox.className='fbsLine';
   E('strong','FBS: '+posts.map(p=>p.posting_number).join(', '),orderBox);
   E('small',lastRun?'Последняя сверка: '+time(lastRun):'Данные из сохранённого списка. Обновите заказы.',orderBox);
   for(const l of lines)E('small',l.p.name+' · осталось '+l.left+' компл./шт.'+(l.ready?' · '+l.plan.sheets+' листов':' · '+l.problem),orderBox);
   if(!lines.length)E('small','Нет позиций в активной очереди. Доступна повторная печать по полному количеству заказа без изменения его статуса.',orderBox);
   const whole=B(orderBox,'Распечатать весь заказ',()=>openLibraryPrint(c,lines.map(l=>({m:l.m,r:l.r,q:l.left})),lines,()=>render(false)));
   whole.className='primary';whole.disabled=!lines.length||lines.some(l=>!l.ready);
   if(!lines.length){whole.hidden=true}
   const repeat=B(orderBox,lines.length?'Повторно распечатать весь заказ':'Распечатать весь заказ',()=>{if(confirm('Подготовить полное количество заказа? Статусы заказа не изменятся.'))openLibraryPrint(c,fullLines.map(({m,r,q})=>({m,r,q})))});
   repeat.className='primary';repeat.disabled=!fullLines.length||fullLines.some(l=>!l.ready);
   const missing=new Set();
   for(const l of fullLines.filter(l=>!l.ready)){
    if(missing.has(l.p.offer_id))continue;missing.add(l.p.offer_id);
    const box=E('div','',orderBox);box.className='fbsLibraryInfo';
    E('strong',l.p.name||l.p.offer_id,box);
    E('small',l.p.offer_id+' · '+(!l.m?'Нет оригинала':'Нет правила печати или неверное количество'),box);
    if(!l.m){
     const note=E('small','Выберите исходное изображение с телефона.',box);
     attachOriginal(c,l,box,async()=>{if(live()){manifest=null;backupInfo.textContent='База изменилась. Проверьте копию.';await load();}},e=>{note.textContent='Ошибка: '+e.message});
     const input=box.querySelector('input[type=file]');input.hidden=true;
     const add=B(box,'Добавить оригинал',()=>{if(live()&&!input.disabled)input.click()});add.className='primary';
    }
   }
  }
  saveNotice.textContent=originalBackupNotices.get(c)||'';
  count.textContent='В базе оригиналов: '+found.length+' из '+entries.length+(found.length>limit?' · показано '+limit:'');
  filterToggle.textContent='Фильтры'+(cat.value!=='*'||order.value!=='recent'?' · выбраны':'');
  stats.textContent=entries.length+' оригиналов · '+librarySize(entries.reduce((n,m)=>n+(Number(m.size)||0),0))+' по привязкам (фактический объём — в анализе базы)';
  if(!found.length&&!posts.length&&!catalogEligible(search.value.trim()))E('p',entries.length?'Нет совпадений по фильтру.':'В этом магазине ещё нет сохранённых оригиналов.',rows);
  const jobs=[];
  for(const m of found.slice(0,limit)){
   const row=E('div','',rows);row.className='fbsLibraryRow';const pic=E('img','',row);pic.className='fbsLibraryThumb';pic.alt='Оригинал…';pic.loading='lazy';pic.tabIndex=0;pic.setAttribute('role','button');pic.setAttribute('aria-label','Открыть оригинал '+m.article);
   const detail=()=>openLibraryOriginal(c,m,()=>{manifest=null;backupInfo.textContent='Данные изменились. Проверьте копию повторно.';load()});
   pic.onclick=detail;pic.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();detail()}};
   const info=E('div','',row);info.className='fbsLibraryInfo';E('strong',m.name||m.filename||m.article,info);E('small',m.article+' · '+(m.category||'Без категории'),info);
   const presence=E('small','Проверяем файл…',info),print=E('small','Проверяем PNG…',info);if(manifest&&libraryBackupState(m,manifest)!=='Есть в реестре копии')E('small',libraryBackupState(m,manifest),info);
   B(info,'Открыть',detail);
   const related=lines.filter(l=>l.p.offer_id===m.article),r=libraryRules[categoryKey(m.category||'')];
   const printButton=B(info,'Распечатать',()=>{if(posts.length){openLibraryPrint(c,related.map(l=>({m:l.m,r:l.r,q:l.left})),related,()=>render(false))}else openLibraryPrint(c,[{m,r:setRule(m,readRules(c)[categoryKey(m.category||'')]),q:1}])});
   printButton.className='primary';printButton.disabled=posts.length?(!related.length||related.some(l=>!l.ready)):!validRule(r);
   if(posts.length){const full=fullLines.filter(l=>l.p.offer_id===m.article);if(!related.length)printButton.hidden=true;
    const again=B(info,related.length?'Повторная печать':'Распечатать',()=>{if(confirm('Подготовить полное количество товара из заказа? Статус заказа не изменится.'))openLibraryPrint(c,[{m,r,q:full.reduce((n,l)=>n+l.q,0)}])});again.className='primary';again.disabled=!full.length||full.some(l=>!l.ready);
    if(again.disabled)E('small','Проверьте правило печати категории и количество товара.',info);
   }
   if(!posts.length&&!validRule(r))E('small','Настройте правило категории в разделе «Заказы».',info);
   jobs.push({m,pic,presence,print});
  }
  more.hidden=found.length<=limit;renderCatalog();
  let index=0;
  async function worker(){
   while(index<jobs.length&&live()&&pass===seq){
    const {m,pic,presence,print}=jobs[index++];
    try{
     const blob=await dbRead('images',m.key);if(!live()||pass!==seq)return;
     if(!blob?.size){presence.textContent='Файл отсутствует';pic.alt='Нет оригинала';print.textContent='Печать недоступна';continue}
     presence.textContent=blob.size===m.size?'✓ Оригинал сохранён':'Размер файла отличается';
     const thumb=await libraryThumbnail(blob);if(!live()||pass!==seq)return;
     const url=URL.createObjectURL(thumb);urls.push(url);pic.src=url;pic.onerror=()=>{pic.alt='Не удалось открыть оригинал'};
     try{const message=await libraryReady(m,libraryRules);if(live()&&pass===seq)print.textContent=message}catch(e){if(live()&&pass===seq)print.textContent='Проверка PNG: '+e.message}
    }catch(e){if(live()&&pass===seq){presence.textContent='Ошибка чтения: '+e.message;print.textContent=''}}
   }
  }
  Promise.all([worker(),worker()]).catch(()=>{});
 }
 async function load(){
  if(loading||!live())return;loading=true;reload.disabled=true;
  try{
   const all=await dbRead('meta',c,true);if(!live())return;
   entries=all.filter(m=>m.client===c&&m.key===key(c,m.article)&&!m.setParent);updateStorage();
   const previous=cat.value;cat.replaceChildren();E('option','Все категории',cat).value='*';for(const name of [...new Set(entries.map(m=>m.category||''))].sort((a,b)=>a.localeCompare(b,'ru')))E('option',name||'Без категории',cat).value=name;cat.value=[...cat.options].some(o=>o.value===previous)?previous:'*';
   render(false);
  }catch(e){if(live())count.textContent=stats.textContent='Не удалось прочитать базу: '+e.message}finally{loading=false;reload.disabled=false}
 }
 async function checkBackup(){
  if(backupBusyLocal||!live())return;backupBusyLocal=true;check.disabled=true;
  const folder=backupFolder;
  try{
   if(!folder)throw Error('Сначала выберите папку резервного копирования в настройках');
   if(await folder.requestPermission({mode:'read'})!=='granted')throw Error('Нет доступа к папке');
   const result=await libraryReadManifest(folder);
   if(!live()||folder!==backupFolder)return;
   manifest=result.entries;manifestFolder=folder;
   const verified=new Map(),dir=await folder.getDirectoryHandle(backupImageDir);
   for(const m of entries){
    const entry=manifest.get(m.key);if(!entry)continue;
    const blob=await dbRead('images',m.key);if(!blob)continue;
    try{
     const hash=await originalHash(blob);
     if(hash!==entry.sha256||blob.size!==entry.size||printSettingsKey(entry)!==printSettingsKey(m))continue;
     await unpackBackup(await backupFile(dir,entry.file),entry);
     verified.set(m.key,{...entry,sha256:m.sha256,size:m.size});
    }catch(e){continue}
   }
   if(!live()||folder!==backupFolder)return;
   manifest=verified;const n=verified.size;
   const differences=entries.filter(m=>libraryBackupState(m,manifest)!=='Есть в реестре копии');
   mismatchRows.replaceChildren();mismatch.hidden=!differences.length;mismatchTitle.textContent='Несовпадения: '+differences.length;
   for(const m of differences){const row=E('div','',mismatchRows);row.className='fbsLine';E('strong',m.article+' · '+(m.name||m.filename),row);E('small',result.entries.has(m.key)?'Файл копии не подтверждён: содержимое отличается, отсутствует или повреждено':'Нет записи в реестре',row);}
   mismatch.open=!!differences.length;
   backupInfo.textContent='Реестр копии от '+time(result.date)+' · подтверждено '+n+' из '+entries.length+' · без подтверждённой копии: '+(entries.length-n)+'. Проверены содержимое локальных файлов и файлы копии.';originalBackupNotices.set(c,'Копия проверена: '+n+' / '+entries.length+' · без подтверждения: '+(entries.length-n));render(false);
  }catch(e){if(live()){manifest=null;manifestFolder=null;backupInfo.textContent=e.message;render(false)}}finally{backupBusyLocal=false;check.disabled=false}
 }
 let filterTimer,recoverSeq=0;
 async function recoverSearch(){
  const q=search.value.trim(),folder=backupFolder,pass=++recoverSeq;
  if(!q||!folder||!live()||backupBusyLocal)return;
  const guard=()=>{if(!live()||pass!==recoverSeq||search.value.trim()!==q)throw Error('Поиск изменился')};
  try{
   if(await folder.queryPermission({mode:'read'})!=='granted')return;
   const articles=new Set(libraryOrderMatches(q,records).flatMap(p=>p.products.map(x=>x.offer_id)));
   const result=await recoverLibraryOriginals(c,folder,m=>articles.has(m.article)||libraryFilter([m],q,'*','recent').length>0,guard);
   guard();if(result.restored){originalBackupNotices.set(c,'Восстановлено из резервной копии: '+result.restored);await refreshRegistry(c);show();await load()}
   if(result.errors.length&&live())saveNotice.textContent='Не удалось восстановить: '+result.errors.join('; ');
  }catch(e){if(live()&&pass===recoverSeq&&search.value.trim()===q)saveNotice.textContent='Поиск в копии: '+e.message}
 }
 const delayedFilter=()=>{clearTimeout(filterTimer);recoverSeq++;filterTimer=setTimeout(()=>{if(search.isConnected){render(true);void recoverSearch()}},180)};
 search.oninput=()=>{filters.hidden=true;filterToggle.setAttribute('aria-expanded','false');delayedFilter();scheduleCatalogSearch()};cat.onchange=order.onchange=()=>render(true);search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(catalogTimer);void searchCatalog()}else if(e.key==='Escape'&&search.value){e.preventDefault();e.stopPropagation();search.value='';resetCatalogSearch();render(true)}};
 dlg.showModal();load();
}

let quickOriginalOpening=false;
function quickOriginalIdentity(c,article,meta){
 return !!meta&&meta.client===c&&meta.article===article&&meta.key===key(c,article)&&!meta.setParent;
}
async function quickOriginal(c,ref,onChange=()=>{}){
 if(quickOriginalOpening||document.querySelector('.fbsLibraryDetail[open],.fbsSetEditor[open],.fbsQuickOriginal[open]'))return;
 if(!c||c!==ptClient()||window.backupRestoring){alert('Магазин изменился или идёт восстановление.');return}
 quickOriginalOpening=true;
 try{
  changeClient();const token=$('sellerToken').value.trim(),guard=()=>photoGuard(c,token);
  guard();let article=String(ref?.article??'').trim(),name=String(ref?.name??'');
  if(article.startsWith('@set-part:'))throw Error('Это служебный файл набора, откройте основной артикул.');
  if(!article){
   if(!token)throw Error('Подключите Ozon Seller');
   const id=String(ref?.productId??''),sku=String(ref?.sku??'');
   const filter=/^[0-9]+$/.test(id)?{product_id:[id]}:/^[0-9]+$/.test(sku)?{sku:[sku]}:null;
   if(!filter)throw Error('Не указан артикул, Product ID или SKU');
   const data=await catalogApi('/v3/product/info/list',filter,{client:c,key:token},AbortSignal.timeout(30000));guard();
   const items=data?.items??data?.result?.items;
   if(!Array.isArray(items))throw Error('Ozon не вернул список товаров');
   const matches=items.filter(x=>filter.product_id?String(x.id??x.product_id??'')===id:ptCsvSkus(x).includes(sku));
   if(matches.length!==1||!matches[0].offer_id)throw Error('Не удалось однозначно определить артикул');
   article=String(matches[0].offer_id);name=String(matches[0].name||article);
  }
  if(article.startsWith('@set-part:'))throw Error('Служебный артикул');
  const k=key(c,article),m=await dbRead('meta',k);guard();
  const changed=()=>{if(c!==ptClient()||c!==viewClient)return;smallAutoSchedule();onChange()};
  if(m){if(!quickOriginalIdentity(c,article,m))throw Error('Запись оригинала не соответствует товару');await openLibraryOriginal(c,m,changed);return}
  // Do not bind a historical or manual print label to a new article without verifying it in Ozon.
  const product=await fetchCatalogOriginal(c,article,token);guard();
  if(!product)throw Error('Товар не найден в Ozon. Проверьте артикул.');
  if(ref?.productId&&String(product.productId)!==String(ref.productId))throw Error('Артикул и Product ID не совпадают');
  const d=E('dialog','',document.body);d.className='fbsLibraryDialog fbsQuickOriginal';
  E('h3','Оригинал товара',d);const close=B(d,'Закрыть ×',()=>{if(!bindingOriginals.has(k))d.close()});
  E('p',product.name+' · '+article,d);E('p','Оригинал ещё не привязан. Добавьте исходное изображение для печати или создайте набор.',d);
  const msg=E('p','',d),actions=E('div','',d);
  attachOriginal(c,{p:{offer_id:article,name:product.name}},actions,async()=>{if(!d.open)return;const saved=await dbRead('meta',k);guard();if(!quickOriginalIdentity(c,article,saved))throw Error('Не подтверждена привязка');d.close();changed();await openLibraryOriginal(c,saved,changed)},e=>{if(d.open)msg.textContent=e.message});
  B(d,'Добавить набор наклеек',()=>{if(bindingOriginals.has(k))return;d.close();openMixedSet(c,null,changed,article)});
  d.addEventListener('cancel',e=>{if(bindingOriginals.has(k))e.preventDefault()});
  d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
 }catch(e){alert('Оригинал: '+e.message)}finally{quickOriginalOpening=false}
}
window.fbsQuickOriginal=(c,ref)=>quickOriginal(c,ref);

async function openLibraryOriginal(c,initial,onChange=()=>{}){
 if(c!==ptClient()||c!==viewClient||document.querySelector('.fbsLibraryDetail[open]'))return;
 const dlg=E('dialog','',document.body);dlg.className='fbsLibraryDialog fbsLibraryDetail';dlg.setAttribute('aria-label','Оригинал '+initial.article);
 const head=E('div','',dlg);head.className='fbsBulkHead';E('h3','Оригинал товара',head);const close=B(head,'Закрыть ×',()=>{if(!working)dlg.close()});
 const title=E('p',initial.name||initial.article,dlg),metaInfo=E('p','Артикул '+initial.article,dlg);const setEdit=B(dlg,initial.mixedSet?'Редактировать состав набора':'Создать набор из разных оригиналов',()=>{if(working||!blob||!live())return;dlg.close();openMixedSet(c,m,onChange)});setEdit.disabled=true;
 const pictures=E('div','',dlg);pictures.className='fbsBulkPictures fbsLibraryCompare';
 const left=E('div','',pictures);E('small','Оригинал для печати',left);const original=E('img','',left);original.hidden=true;original.alt='Оригинальный эскиз';
 const right=E('div','',pictures);E('small','Первый слайд Ozon',right);const photo=E('img','',right);photo.hidden=true;photo.alt='Карточка Ozon';photo.dataset.fbsClient=c;photo.dataset.fbsArticle=initial.article;B(right,'Открыть фото Ozon',()=>showCardPhoto(c,initial.article,false));
 const photoStatus=E('small','Читаем миниатюру…',right);photoStatus.className='fbsLibraryPhotoStatus';photo.onclick=()=>showCardPhoto(c,initial.article,false);
 const status=E('p','Читаем оригинал…',dlg);status.setAttribute('role','status');
 const download=B(dlg,'Скачать оригинал',()=>{if(blob&&live())libraryDownload(blob,m.filename)});download.disabled=true;
 const printInfo=E('p','',dlg),backupStatus=E('p','',dlg);
 E('small','Изменения применяются к новым раскладкам. Уже сохранённая партия Epson и эскизы истории не заменяются автоматически. Для ещё не отправленных листов используйте подготовку актуальных заказов заново.',dlg);
 const categoryInfo=E('small','Категория печати: —',dlg);
 const categoryButton=B(dlg,'Изменить категорию печати',changeCategory);categoryButton.disabled=true;
 const colorInfo=E('small','Цветокоррекция: выключена',dlg);
 const colorButton=B(dlg,'Настройки цвета для печати',changeColor);colorButton.disabled=true;
 const cutInfo=E('small','Линия реза: белая',dlg),cutButton=B(dlg,'Цвет линии реза',changeCut);cutButton.disabled=true;
  const cropInfo=E('small','Обрезка: не задана',dlg);
 const cropButton=B(dlg,'Обрезать оригинал для печати',changeCrop);cropButton.disabled=true;
 const positionInfo=E('small','Положение: стандартное',dlg),positionButton=B(dlg,'Положение и масштаб для печати',changePosition);positionButton.disabled=true;
 const verify=B(dlg,'Проверить файл в резервной копии',verifyCopy);verify.disabled=true;
 const historyBox=E('details','',dlg);historyBox.className='fbsLibraryReplace';E('summary','Предыдущие версии оригинала',historyBox);
 const historyPick=E('select','',historyBox);historyPick.setAttribute('aria-label','Предыдущая версия');historyBox.hidden=true;
 const oldDownload=B(historyBox,'Скачать выбранную версию',async()=>{try{
  const p=(m.previousOriginals||[m.previousOriginal]).find(x=>x?.sha256===historyPick.value);if(!p)throw Error('Выберите версию');
  let b=await dbRead('images',libraryArchiveKey(c,m.article,p.sha256));if(!live())return;
  if(!b){const folder=backupFolder;if(!folder)throw Error('Версия отсутствует в браузере');if(await folder.requestPermission({mode:'read'})!=='granted')throw Error('Нет доступа к папке');const dir=await folder.getDirectoryHandle(backupImageDir);const entry={...p,file:packedBackupName(p)};let saved=await backupFile(dir,entry.file);if(!saved){entry.file=legacyBackupName(p);saved=await backupFile(dir,entry.file)}b=await unpackBackup(saved,entry)}
  if(!live())return;if(!b||await originalHash(b)!==p.sha256)throw Error('Предыдущая версия отсутствует или повреждена');libraryDownload(b,p.filename)
 }catch(e){if(live())status.textContent=e.message}});
 const replaceBox=E('details','',dlg);replaceBox.className='fbsLibraryReplace';E('summary','Заменить оригинал (осторожно)',replaceBox);E('p','Новый файл будет использован при следующей подготовке листов. Обрезка и положение сбросятся для нового файла. Старый оригинал останется в архиве; история Epson, отметки печати и карточка Ozon не изменятся. Если сохранённая партия содержит старый эскиз, подготовьте её изменённые позиции заново.',replaceBox);
 const picker=E('input','',replaceBox);picker.type='file';picker.accept='image/*';picker.setAttribute('aria-label','Новый оригинал');picker.disabled=true;const newPreview=E('img','',replaceBox);newPreview.hidden=true;newPreview.alt='Новый оригинал';
 const replace=B(replaceBox,'Заменить после проверки',replaceNow);replace.disabled=true;
 let m=initial,blob=null,url='',newUrl='',selected=null,working=false,closed=false;
 const live=()=>!closed&&dlg.open&&c===ptClient()&&c===viewClient&&!window.backupRestoring;
 const guard=()=>{if(!live())throw Error('Магазин изменился или окно закрыто')};
 dlg.addEventListener('cancel',e=>{if(working)e.preventDefault()});
 dlg.addEventListener('close',()=>{closed=true;if(url)URL.revokeObjectURL(url);if(newUrl)URL.revokeObjectURL(newUrl);dlg.remove()},{once:true});
 function lock(on){working=on;close.disabled=on;setEdit.disabled=on||!blob;picker.disabled=on||!blob||!!m.mixedSet;download.disabled=on||!blob;verify.disabled=on||!blob;replace.disabled=on||!blob||!selected||!!m.mixedSet;oldDownload.disabled=on;colorButton.disabled=on||!blob||!!m.mixedSet;cropButton.disabled=on||!blob||!!m.mixedSet;positionButton.disabled=on||!blob||!!m.mixedSet;categoryButton.disabled=on||!blob||!!m.mixedSet;cutButton.disabled=on||!blob}
 async function load(){
  lock(true);
  try{
   m=await dbRead('meta',initial.key);blob=await dbRead('images',initial.key);guard();
   if(!m||m.client!==c||!blob?.size)throw Error('Оригинал отсутствует');
   if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);original.src=url;original.hidden=false;original.onclick=()=>{const p=E('dialog','',document.body);p.className='fbsPhotoDialog';B(p,'Закрыть ×',()=>p.close());const im=E('img','',p);im.src=url;im.alt='Оригинал';p.addEventListener('close',()=>p.remove(),{once:true});p.showModal()};
   const sha=await originalHash(blob);guard();if(m.sha256&&sha!==m.sha256)throw Error('Контрольная сумма не совпадает');
   metaInfo.textContent='Артикул: '+m.article+' · '+(m.category||'Без категории')+' · '+m.filename+' · '+librarySize(blob.size)+' · Добавлен: '+time(m.created)+(m.updated?' · Изменён: '+time(m.updated):'');
   categoryInfo.textContent='Категория печати: '+(m.category||'Не назначена')+' · '+categoryPrintDescription(setRule(m,readRules(c)[categoryKey(m.category||'')]));
   colorInfo.textContent=printColorSignature(m.printColor)?'Цветокоррекция: применяется при печати':normalizePrintColor(m.printColor).enabled?'Цветокоррекция: включена, значения нейтральные':'Цветокоррекция: выключена';
   cutInfo.textContent='Линия реза: '+cutLabel(articleCut(m))+(normalizeCutColor(m.printCut)?' · индивидуальная':' · стандарт');
    const crop=normalizePrintCrop(m.printCrop);cropInfo.textContent=crop?'Обрезка: '+(crop.w-crop.left-crop.right)+' × '+(crop.h-crop.top-crop.bottom)+' px · исходник сохранён':'Обрезка: не задана';
   const pos=normalizePrintPosition(m.printPosition);positionInfo.textContent=pos?'Положение: '+Math.round(pos.scale*100)+'% · '+pos.rotation+'° · применяется при печати':'Положение: стандартное';
   status.textContent='✓ Оригинал сохранён, контрольная сумма проверена';const versions=(m.previousOriginals||[m.previousOriginal]).filter(Boolean);historyBox.hidden=!versions.length;historyPick.replaceChildren();for(const p of versions)E('option',time(p.at)+' · '+p.filename,historyPick).value=p.sha256;
   try{printInfo.textContent=await libraryReady(m)}catch(e){printInfo.textContent='Проверка PNG: '+e.message}guard();
  }catch(e){if(live()){status.textContent=e.message;blob=null}}finally{lock(false)}
 }
 async function changeCategory(){
  if(working||!blob||!live())return;lock(true);
  try{
   const cat=await choosePrintCategory(c,{p:{offer_id:m.article,name:m.name}},m.category||'','Изменится категория только этого артикула. Уже отправленные листы и отметки печати сохранятся.');guard();
   if(!cat||cat===m.category)return;
   const result=await saveArticlePrintSettings(c,m,{category:cat},guard);guard();m=result.meta;
   await refreshRegistry(c);show();onChange();await load();
   if(live()&&result.changed){status.textContent='✓ Категория изменена. Новые листы будут сформированы по её правилу.';backupStatus.textContent=result.backed?'✓ Категория сохранена в резервной копии':'Категория пока только в браузере. Дополните резервную копию.'}
  }catch(e){if(live())status.textContent='Категория: '+e.message}
  finally{lock(false);smallAutoSchedule()}
 }
 async function changeColor(){
  if(working||!blob||!live())return;lock(true);
  try{
   const color=await editPrintColor(blob,m.printColor,'Цветокоррекция · '+m.article,m.printCrop);guard();if(color===null)return;
   const result=await saveArticlePrintSettings(c,m,{printColor:color},guard);guard();m=result.meta;
   await refreshRegistry(c);show();onChange();await load();
   if(live()&&result.changed){
    status.textContent='✓ Настройки цвета сохранены. Исходное изображение не изменено.';
    backupStatus.textContent=result.backed?'✓ Настройки сохранены в резервной копии':'Настройки пока только в браузере. Дополните резервную копию.';
   }
  }catch(e){if(live())status.textContent='Цветокоррекция: '+e.message}
  finally{lock(false);smallAutoSchedule()}
 }
 async function changeCut(){
   if(working||!blob||!live())return;lock(true);
   try{
    const choice=await new Promise(resolve=>{
     const d=E('dialog','',document.body);d.className='fbsLibraryDialog';E('h3','Линия реза · '+m.article,d);
     const sel=E('select','',d);for(const [v,t] of [['','Стандарт — белая'],['white','Белая'],['black','Чёрная'],['custom','Другой цвет']])E('option',t,sel).value=v;
     const current=normalizeCutColor(m.printCut);sel.value=current.startsWith('#')?'custom':current;
     const p=E('input','',d);p.type='color';p.value=current.startsWith('#')?current:'#ff0000';p.hidden=sel.value!=='custom';sel.onchange=()=>{p.hidden=sel.value!=='custom'};
     let result=null;B(d,'Сохранить',()=>{result=sel.value==='custom'?normalizeCutColor(p.value):sel.value;d.close()});B(d,'Отмена',()=>d.close());d.addEventListener('close',()=>{d.remove();resolve(result)},{once:true});d.showModal();
    });guard();if(choice===null)return;
    const result=await saveArticlePrintSettings(c,m,{printCut:choice},guard);guard();m=result.meta;await refreshRegistry(c);show();onChange();await load();
    if(live()&&result.changed){status.textContent='✓ Цвет линии реза сохранён. Новые листы будут сформированы с этим цветом.';backupStatus.textContent=result.backed?'✓ Настройки сохранены в резервной копии':'Настройки пока только в браузере. Дополните резервную копию.'}
   }catch(e){if(live())status.textContent=e.message}finally{lock(false);smallAutoSchedule()}
  }
 async function changePosition(){
  if(working||!blob||!live()||m.mixedSet)return;lock(true);
  try{const r=readRules(c)[categoryKey(m.category||'')];if(!validRule(r))throw Error('Сначала назначьте категорию печати');
   const edit=await editPrintPosition(blob,m,r,'Положение · '+m.article);guard();if(edit===null)return;
   const result=await saveArticlePrintSettings(c,m,{printPosition:edit.position},guard);guard();m=result.meta;show();onChange();await load();
   if(live()&&result.changed){status.textContent='✓ Положение сохранено. Исходник не изменён. Новые раскладки будут пересчитаны.';backupStatus.textContent=result.backed?'✓ Настройки в резервной копии':'Настройки пока только в браузере'}
  }catch(e){if(live())status.textContent='Положение: '+e.message}finally{lock(false);smallAutoSchedule()}
 }
  async function changeCrop(){
  if(working||!blob||!live())return;lock(true);
  try{
   const edit=await editPrintCrop(blob,m.printCrop,'Обрезка · '+m.article);guard();if(edit===null)return;
   const result=await saveArticlePrintSettings(c,m,{printCrop:edit.crop},guard);guard();m=result.meta;
   await refreshRegistry(c);show();onChange();await load();
   if(live()&&result.changed){
    status.textContent='✓ Обрезка сохранена. Исходное изображение не изменено. Новые листы будут подготовлены заново.';
    backupStatus.textContent=result.backed?'✓ Обрезка сохранена в резервной копии':'Обрезка пока только в браузере. Дополните резервную копию.';
   }
  }catch(e){if(live())status.textContent='Обрезка: '+e.message}
  finally{lock(false);smallAutoSchedule()}
 }
 async function verifyCopy(){
  if(working||!blob||!live())return;lock(true);
  try{
   const folder=backupFolder;if(!folder)throw Error('Папка резервного копирования не выбрана');
   if(await folder.requestPermission({mode:'read'})!=='granted')throw Error('Нет доступа к папке');
   const result=await libraryReadManifest(folder);guard();if(folder!==backupFolder)throw Error('Папка изменилась');
   const entry=result.entries.get(m.key);if(!entry||entry.sha256!==await originalHash(blob)||printSettingsKey(entry)!==printSettingsKey(m))throw Error('Текущая версия оригинала или настроек печати отсутствует в резервной копии');
   const dir=await folder.getDirectoryHandle(backupImageDir);await unpackBackup(await backupFile(dir,entry.file),entry);guard();backupStatus.textContent='✓ Файл в резервной копии проверен по SHA-256 · '+time(result.date);
  }catch(e){if(live())backupStatus.textContent=e.message}finally{lock(false)}
 }
 picker.onchange=()=>{if(newUrl)URL.revokeObjectURL(newUrl);selected=picker.files[0]||null;newUrl=selected?URL.createObjectURL(selected):'';newPreview.hidden=!selected;if(selected)newPreview.src=newUrl;else newPreview.removeAttribute('src');replace.disabled=!selected||!blob};
 async function replaceNow(){
  if(working||!selected||!blob||!live())return;
  const cfile=selected;
  if(smallRun||smallTestDialog){status.textContent='Дождитесь окончания подготовки листов';return}
  if(!confirm('Заменить оригинал артикула '+m.article+'?\n\nНовый файл: '+cfile.name+'\nСтарый оригинал сохранится в архиве. Обрезка и положение сбросятся. Новые листы будут формироваться из нового файла. История Epson и отметки уже выполненных заказов не изменятся.'))return;
  lock(true);try{
   guard();const next=await libraryReplace(c,m,cfile,blob,guard);guard();
   const changed=next.sha256!==m.sha256;m=next;selected=null;picker.value='';if(newUrl)URL.revokeObjectURL(newUrl);newUrl='';newPreview.hidden=true;backupStatus.textContent=changed?(originalBackupNotices.get(c)||'Проверьте резервное копирование нового оригинала.'):'Изменений нет.';
   await refreshRegistry(c);show();onChange();await load();if(blob&&live())status.textContent=changed?'✓ Новый оригинал сохранён. Предыдущий доступен для скачивания.':'Выбранный файл совпадает с текущим оригиналом. Изменений нет.';
  }catch(e){if(live())status.textContent='Замена: '+e.message}finally{lock(false);smallAutoSchedule()}
 }
 dlg.showModal();load();
 (async()=>{try{const entry=await getCardEntry(c,initial.article);if(!live())return;if(entry?.url){photo.src=entry.url;photo.hidden=false;photoStatus.textContent=entry.cached?'Из кэша · '+time(entry.updated):'Фото Ozon';photo.onerror=()=>{photo.hidden=true;photoStatus.textContent='Фото не загрузилось'}}else photoStatus.textContent='Фото недоступно'}catch{if(live())photoStatus.textContent='Фото недоступно'}})();
}

function show(){
 $('fbsSearchClear').hidden=!$('fbsSearch').value;
 changeClient();try{epsonApplyAccepted(viewClient)}catch(e){setStatus('Не удалось обновить отметки Epson: '+e.message)}if(!ruleUI)makeRulesUI();const p=$('fbsRows'),q=$('fbsQueue'),metrics=$('fbsMetrics'),c=viewClient,packed=readPacked(c),lines=currentLines(c),waiting=lines.filter(x=>x.left>0),history=epsonJournal(c),ready=waiting.filter(x=>x.ready&&epsonLineStatus(x,history)==='new'),missing=waiting.filter(x=>!x.ready),active=records.filter(x=>x.status==='awaiting_packaging');
 const openQueue=new Map([...q.querySelectorAll('details[data-group-key]')].map(x=>[x.dataset.groupKey,x.open]));
 const openOrders=new Map([...p.querySelectorAll('details[data-posting-key]')].map(x=>[x.dataset.postingKey,x.open]));
 const priorMetrics=new Map([...metrics.children].map(x=>[x.querySelector('small')?.textContent,x.querySelector('strong')?.textContent]));
 updateRuleCats(c);photoObserver?.disconnect();for(const url of thumbUrls)URL.revokeObjectURL(url);thumbUrls=[];for(const x of [p,q,metrics])x.replaceChildren();
 showSetup(c,lines);
 const byPost=new Map();for(const l of lines){const k=l.post.posting_number;if(!byPost.has(k))byPost.set(k,[]);byPost.get(k).push(l)}
 const stages=new Map(records.map(x=>[x.posting_number,stage(x,byPost.get(x.posting_number)||[],packed)]));
 const counts=epsonSheetCounts(lines.filter(l=>l.ready),history);
 const summaryState=states(c);
 for(const [title,value] of [['Активные FBS',active.length],['Всего товаров',sum(active,x=>sum(x.products,p=>Math.max(0,Number(p.quantity)||0)))],['Листов к печати',counts.new],['Отправлено листов',counts.accepted],['Проверить листов',counts.uncertain],['Напечатано листов',counts.printed],['К сборке',active.filter(x=>stages.get(x.posting_number)==='assembly').length],['К отгрузке Ozon',records.filter(x=>x.status==='awaiting_deliver').length],['Требуют настройки',active.filter(x=>stages.get(x.posting_number)==='blocked').length],['Собрано локально',active.filter(x=>stages.get(x.posting_number)==='packed').length]]){const e=E('div','',metrics);const number=E('strong',String(value),e);if(priorMetrics.has(title)&&priorMetrics.get(title)!==String(value))number.classList.add('metricChanged');E('small',title,e)}
 const mode=$('fbsFilter').value,search=$('fbsSearch').value.toLowerCase();
 const filtered=records.filter(x=>(mode==='all'||mode===x.status||mode==='local:'+stages.get(x.posting_number))&&(x.posting_number+' '+x.order_number+' '+x.products.map(p=>p.offer_id+' '+p.name).join(' ')).toLowerCase().includes(search));
 $('fbsOrderSummary').textContent=filtered.length+' по фильтру · '+active.length+' активных FBS';
 $('fbsPrintSummary').textContent=sum(ready,l=>l.plan.sheets)+' к отправке · '+counts.accepted+' передано · '+counts.uncertain+' на проверку · '+waiting.length+' позиций'+(missing.length?' · '+missing.length+' без расчёта':'');
 if(!filtered.length)E('p',lastRun?'Нет заказов по выбранному фильтру.':'Загрузите заказы из Ozon.',p);
 for(const x of filtered.sort((a,b)=>(a.shipment||'9999').localeCompare(b.shipment||'9999'))){
 const list=byPost.get(x.posting_number)||[],status=stages.get(x.posting_number),d=E('details','',p);d.className='fbsOrder';d.dataset.postingKey=JSON.stringify([c,x.posting_number]);d.open=openOrders.get(d.dataset.postingKey)??false;const h=E('summary','',d),head=E('span','',h);head.className='fbsHead';E('strong',x.posting_number,head);const badge=E('span',stageLabels[status]||labels[x.status]||x.status,head);badge.className='fbsTag';badge.dataset.stage=status;if(status==='blocked'){const reasons=[...new Set(list.filter(l=>l.left&&!l.ready).map(l=>l.problem).filter(Boolean))];if(reasons.length===1)badge.textContent=reasons[0];else if(reasons.length>1)badge.title=reasons.join(' · ')}
 const mini=E('span','',h);mini.className='fbsOrderMini';for(const product of x.products.slice(0,3))thumb(mini,c,product.offer_id,false);if(x.products.length>3)E('small','+'+(x.products.length-3),mini);
 const planned=sum(list.filter(l=>l.left&&l.ready&&epsonLineStatus(l,history)==='new'),l=>l.plan.sheets),blocked=list.filter(l=>l.left&&!l.ready).length;E('small',x.products.length+' позиций · '+sum(x.products,v=>v.quantity)+' товаров/комплектов'+(list.length?' · '+planned+' к отправке'+(blocked?' + '+blocked+' без расчёта':''):''),h);
 E('p','Заказ: '+(x.order_number||'—')+' · Отгрузить: '+time(x.shipment)+(x.warehouse?' · '+x.warehouse:''),d);
 for(const product of x.products){const l=list.find(y=>y.p===product),row=E('div','',d);row.className='fbsLine';const body=E('div','',row);body.className='fbsProduct';thumb(body,c,product.offer_id,!!l?.m);const info=E('div','',body);E('strong',product.name,info);E('small','Артикул '+product.offer_id+' · Заказано: '+product.quantity+' компл./шт.',info);if(!l){B(row,'Оригинал и редактирование',()=>quickOriginal(c,{article:product.offer_id,name:product.name,sku:product.sku}));continue}
 if(l.done)E('small','Отмечено напечатанным: '+l.done+' из '+product.quantity+(summaryState[l.key]?.rule?'':' · отметка прежней версии'),info);
 if(l.plan&&l.m){E('small',l.m.category+' · '+l.r.pack+' шт. в комплекте · '+l.r.perSheet+' на листе',info);E('strong',({new:'К отправке',accepted:'Передано',uncertain:'Проверить',printed:'Напечатано'})[epsonLineStatus(l,history)]+': '+(l.left?l.plan.pieces:l.done*l.r.pack)+' изделий · '+(l.left?l.plan.sheets:Math.ceil(l.done*l.r.pack/l.r.perSheet))+' листов '+l.r.sheet,info);E('small',l.r.paper+' · '+(l.r.orientation==='portrait'?'вертикально':'горизонтально'),info)}
 else if(l.left){const w=E('small','⚠ '+l.problem,info);w.className='fbsWarn'}
 const actions=E('div','',row);actions.className='fbsActions';if(l.m){B(actions,'Оригинал и редактирование',()=>quickOriginal(c,{article:product.offer_id,name:product.name,sku:product.sku}));if(l.left&&epsonLineStatus(l,history)!=='new'){B(actions,'Сверить в истории Epson',()=>epsonHistoryDialog(c));continue}if(l.ready){if(l.left)generalEpsonButton(actions,c,[l],'Печать через Epson · '+l.plan.sheets+' л.');layoutButton(actions,c,[l],!l.left);}if(l.left&&!l.ready){B(actions,'Правила печати',()=>openRule(l.m.category))}if(l.left&&l.ready)B(actions,'Отметить напечатанным',()=>markPrinted(c,l))}else if(l.left){B(actions,'Добавить оригинал / набор',()=>quickOriginal(c,{article:product.offer_id,name:product.name,sku:product.sku}));}
 }
 if(list.length){const total=E('div','К отправке: '+planned+(blocked?' · '+blocked+' позиций требуют настройки':''),d);total.className='fbsTotals';if(status==='assembly')B(d,'Отметить собранным',()=>markPacked(c,x));if(status==='packed')E('small','Локальная отметка. Статус Ozon меняется отдельно.',d)}
 }
 const resumeEpson=B(q,'Продолжить сохранённую партию Epson',()=>openGeneralQueuePrint(c));resumeEpson.style='width:100%;margin:4px 0';
 if(!waiting.length)E('p','Нет незавершённых заданий на печать.',q);
 const groups=productionGroups(ready);
 for(const g of groups){const d=E('details','',q);d.className='fbsOrder';d.dataset.groupKey=g.key;d.open=openQueue.get(g.key)??false;E('summary',g.sheet+' · '+g.paper+' · '+g.sheets+' листов',d);E('small',g.postings+' отправлений · '+g.products.length+' заданий по артикулам · '+g.pieces+' изделий',d);
 const byRoute=new Map();for(const l of g.products.flatMap(p=>p.items)){const route=epsonItemKind(l);if(!route)continue;if(!byRoute.has(route))byRoute.set(route,[]);byRoute.get(route).push(l)}
 for(const [route,batch] of byRoute){const n=sum(batch,l=>l.plan.sheets);if(n<=200)generalEpsonButton(d,c,batch,'Печать через Epson · '+n+' л.'+(byRoute.size>1?' · '+epsonKinds[route]:''));else E('small','Партия '+n+' листов превышает лимит 200. Выберите отдельные артикулы ниже.',d)}
 for(const group of g.products){const first=group.items[0],row=E('div','',d);row.className='fbsLine';const body=E('div','',row);body.className='fbsProduct';thumb(body,c,first.p.offer_id);const info=E('div','',body);E('strong',first.p.name,info);E('small','Артикул '+first.p.offer_id+' · '+group.units+' компл./шт. · '+group.pieces+' изделий',info);E('strong',group.sheets+' листов '+g.sheet,info);if(Number.isFinite(group.deadline))E('small','Ближайшая отгрузка: '+time(group.deadline),info);
 generalEpsonButton(row,c,group.items,'Печать через Epson · '+group.sheets+' л.');
 const actions=E('div','',row);actions.style='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px';const originalBtn=B(actions,'Оригинал',()=>quickOriginal(c,{article:first.p.offer_id,name:first.p.name,sku:first.p.sku}));originalBtn.title='Оригинал и редактирование';layoutButton(actions,c,group.items);for(const b of actions.querySelectorAll('button'))b.style='width:100%;min-width:0;margin:0;white-space:normal;overflow-wrap:anywhere';
 const manual=E('details','',row);manual.dataset.groupKey='manual:'+group.key;manual.open=openQueue.get(manual.dataset.groupKey)??false;E('summary','Ручная отметка печати',manual);B(manual,'Отметить всю партию напечатанной',()=>markGroupPrinted(c,group));
 const sub=E('details','',row);sub.dataset.groupKey='product:'+group.key;sub.open=openQueue.get(sub.dataset.groupKey)??false;E('summary','Распределение: '+new Set(group.items.map(l=>l.post.posting_number)).size+' отправлений',sub);for(const l of group.items){const part=E('div','',sub);part.className='fbsLine';E('strong',l.post.posting_number,part);E('small',l.left+' компл./шт. · '+l.plan.pieces+' изделий · '+l.plan.sheets+' листов · отгрузить '+time(l.post.shipment),part);generalEpsonButton(part,c,[l],'Печать отправления · '+l.plan.sheets+' л.');B(part,'Отметить по отправлению',()=>markPrinted(c,l))}}
 }
 if(missing.length){const d=E('div','',q);d.className='fbsLine';E('p',missing.length+' позиций без расчёта не включены в очередь печати.',d);B(d,'Открыть список недостающих оригиналов',()=>{const group=$('fbsSetupGroup');group.open=true;group.scrollIntoView({behavior:'smooth',block:'start'})})}
 showSmallQueue();
 $('fbsCount').textContent='Отправлений: '+records.length+' · '+(lastRun?'Последняя сверка: '+time(lastRun):'ещё не загружены');
}
async function sync(manual=false){
 if(busy||window.backupRestoring)return;changeClient();const client=ptClient(),token=$('sellerToken').value.trim();if(!client||!token){if(manual)setStatus('Подключите Ozon Seller в настройках.');return}
 busy=true;$('fbsRefresh').disabled=true;setStatus('Получаем заказы FBS…');
 try{const days=Number($('fbsDays').value),now=Date.now();const result=await fetchOrders((path,body)=>{if(client!==ptClient()||token!==$('sellerToken').value.trim())throw Error('Магазин изменился');return catalogApi(path,body,{client,key:token},AbortSignal.timeout(60000))},now,days);
 if(client!==ptClient()||token!==$('sellerToken').value.trim())throw Error('Магазин изменился');
 const changed=JSON.stringify(records)!==JSON.stringify(result.records);records=result.records;lastRun=Date.now();let storageError='';try{localStorage.setItem(cacheKey(client),JSON.stringify({records,at:lastRun}));if(changed)scheduleAutoBackup()}catch(e){storageError=' · Не удалось сохранить кэш: '+e.message}
 await refreshRegistry(client);setStatus('Обновлено: '+time(lastRun)+(result.excluded?' · Исключено не-FBS / неопределённых: '+result.excluded:'')+storageError);show();
 }catch(e){setStatus('Ошибка получения заказов: '+e.message+' · прежние данные не являются актуальными.');lastRun=0;show()}finally{busy=false;$('fbsRefresh').disabled=false;smallAutoSchedule()}
}
window.fbsOpen=()=>{changeClient();show();refreshRegistry(viewClient).then(show).catch(e=>setStatus('База оригиналов: '+e.message));sync(true)};
window.fbsRefresh=()=>sync(true);
$('fbsPrintDpi').value=String(smallDpi());$('fbsPrintDpi').onchange=()=>{if(smallRun||smallTestDialog){$('fbsPrintDpi').value=String(smallDpi());return}try{localStorage.setItem('fbsPrintDpi',String(Number($('fbsPrintDpi').value)));scheduleAutoBackup();smallSay(viewClient,'Разрешение изменено. Подготовьте листы заново.')}catch(e){setStatus(e.message)}showSmallQueue()};
$('fbsOriginalLibrary').onclick=openOriginalLibrary;
$('fbsPhotoRefreshAll').onclick=refreshAllPhotos;
$('fbsFilter').onchange=show;let searchTimer;$('fbsSearch').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(show,180)};
$('fbsSearchClear').onclick=()=>{$('fbsSearch').value='';show()};
$('fbsSearch').addEventListener('keydown',e=>{if(e.key==='Escape'&&$('fbsSearch').value){e.preventDefault();$('fbsSearch').value='';show()}});
$('fbsDays').onchange=()=>sync(true);
$('fbsAuto').checked=localStorage.getItem('fbsAuto')!=='0';$('fbsAuto').onchange=()=>{localStorage.setItem('fbsAuto',$('fbsAuto').checked?'1':'0');scheduleAutoBackup();if($('fbsAuto').checked)sync(true)};
setInterval(()=>{if($('fbsAuto').checked&&!document.hidden&&ptClient()&&$('sellerToken').value.trim())sync()},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if($('fbsAuto').checked&&$('fbsSection').classList.contains('active'))sync();smallAutoSchedule()}});
$('sellerClient').addEventListener('change',()=>{changeClient();show()});

// FBS 84: isolated read-only label audit.
(function mount10x7(classify){
function auditAttributeExport(a,defs){
 return (Array.isArray(a?.attributes)?a.attributes:[]).map(x=>({id:String(x.id??''),name:defs?.get(String(x.id))||'',complex_id:x.complex_id??null,values:(Array.isArray(x.values)?x.values:[]).map(v=>({value:String(v?.value??''),dictionary_value_id:v?.dictionary_value_id??null}))}));
}
function auditProductExport(x){
 return {product_id:x.id,offer_id:x.article,name:x.name,description_category_id:x.cat??null,type_id:x.type??null,model_id:x.model??null,attributes_received:x.attributesReceived,attribute_schema_received:x.schemaReceived,attributes:x.exportAttrs,complex_attributes:x.complexAttrs,dimensions_from_ozon:x.ozonDimensions,local_original_record:x.original,local_category:x.localCategory,local_print_rule:x.localRule,classification:{kind:x.kind,reason:x.why,counts:x.counts??[],sizes:x.sizes??[]}};
}

 const anchor=$('fbsOriginalLibrary');if(!anchor)return;
 const launch=E('button','Подготовка оригиналов · тест');launch.type='button';launch.className='fbsLibraryLaunch';anchor.after(launch);
 launch.onclick=()=>{
 const dlg=E('dialog','',document.body);dlg.style='position:fixed;inset:0;margin:auto;width:min(95vw,760px);max-height:84dvh;overflow:auto;color:inherit;background:var(--app-panel,#20232e);border:1px solid #8885;border-radius:14px;padding:14px;box-sizing:border-box';
 const head=E('div','',dlg);head.style='position:sticky;top:0;z-index:2;background:var(--app-panel,#20232e);display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0';E('strong','Подготовка оригиналов · ТЕСТ',head);B(head,'Закрыть',()=>dlg.close());

 const note=E('small','Тест · проверенные исходники хранятся отдельно. Перенос в рабочую базу требует отдельного подтверждения.',dlg);note.style='display:block;margin:4px 0 8px';
 const controls=E('div','',dlg);controls.style='display:flex;gap:6px;flex-wrap:wrap';
 const start=B(controls,'Проверить каталог',()=>void run());start.className='primary';start.style='flex:1';
 const stop=B(controls,'Стоп',()=>controller?.abort());stop.hidden=true;stop.disabled=true;
 const status=E('small','Нажмите «Проверить каталог».',dlg);status.setAttribute('role','status');status.style='display:block;margin:8px 0';
 const summary=E('div','',dlg);summary.style='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px';
 const filter=E('select','',dlg);filter.hidden=true;filter.style='display:none';for(const [v,t] of [['missingExact','10×7 / 16 шт.'],['missingLikely','16 шт. без размера'],['missingSmallExact','9×6,5 / 18 шт.'],['missingSmallLikely','18 шт. без размера'],['missingReview','Спорные'],['missingDifferent','Другой размер'],['missing','Все без оригинала'],['all','Весь каталог']])E('option',t,filter).value=v;
 const query=E('input','',dlg);query.placeholder='Название или артикул';query.style='width:100%;box-sizing:border-box;margin:8px 0';query.hidden=true;
 const hideDone=E('input');hideDone.type='checkbox';hideDone.checked=true;hideDone.style='width:auto;min-height:0;margin:0 5px 0 0';const hideLabel=E('label','',dlg);hideLabel.append(hideDone,document.createTextNode('Скрыть проверенные'));hideLabel.hidden=true;
 const progress=E('small','',dlg);progress.style='display:block;margin:5px 0';
 const rows=E('div','',dlg);const more=B(dlg,'Показать ещё',()=>{limit+=20;render()});more.hidden=true;
 const advanced=E('details','',dlg);E('summary','Диагностика и экспорт',advanced);const exportButton=B(advanced,'Скачать все характеристики (JSON)',()=>downloadAudit());exportButton.disabled=true;E('small','Выгрузка всего каталога, без ключей, заказов и файлов оригиналов.',advanced).style='display:block';
 let controller=null,all=[],limit=20,closed=false,owner='',ownerKey='',exportReady=false,exportSummary=null;
 const reviewed=new Map();let draftDialog=null,printOptions=[];


 // FBS 92: explicit bridge from isolated staging to the existing original registry.
 let auditGeneration=0;
 function auditProfiles(client){
  if(client!==ptClient())return [];
  const rules=readRules(client),cats=new Set(printCategories(client));
  for(const k of Object.keys(rules)){try{const a=JSON.parse(k);if(Array.isArray(a)&&a.length===1&&typeof a[0]==='string'&&a[0])cats.add(a[0])}catch{}}
  return [...cats].sort((a,b)=>a.localeCompare(b,'ru')).flatMap(category=>{
   const r=rules[categoryKey(category)];if(!smallRule(r))return [];
   const grid=window.stickerFbsGrid(r);
   return [{category,rule:{...r},grid,valid:true,signature:JSON.stringify([smallRuleKey(r),grid])}];
  });
 }
 function auditImportDecision(meta,blob,next){
  if(!meta&&!blob)return 'new';
  if(meta&&blob&&meta.sha256===next.sha256&&meta.category===next.category&&meta.size===next.size&&blob.size===next.size&&(!meta.product_id||String(meta.product_id)===next.product_id))return 'already';
  return 'conflict';
 }
 async function auditApply(client,entries,getRecord,checkContext,progress){
  if(libraryWriting||bindingOriginals.size||smallRun||smallTestDialog||smallAutoScanning||libraryPrintDialog||window.backupRestoring||busy)throw Error('Закончите другие операции с оригиналами и печатью');
  const keys=entries.map(e=>key(client,e.offer_id));if(new Set(keys).size!==keys.length)throw Error('Повтор артикула');
  const guard=()=>{checkContext();if(client!==ptClient()||window.backupRestoring||smallRun||smallTestDialog||libraryPrintDialog)throw Error('Магазин изменился или началась другая операция')};
  guard();libraryWriting=true;for(const k of keys)bindingOriginals.add(k);
  let added=0,already=0,conflict=0,failed=0,done=0,metas=[],errors=[],stopped='';
  try{
   const db=await openDb();
   for(const e of entries){
    guard();
    try{
     const r=await getRecord(e);guard();
     const p=auditProfiles(client).find(p=>p.category===e.category&&p.signature===e.signature);
     if(!p||window.OzonAuditStagingTest.matchingProfiles(e.geometry,[p]).length!==1)throw Error('Правило печати изменилось');
     if(r.offer_id!==e.offer_id||r.product_id!==e.product_id||r.client!==client||r.ready_for_autoprint!==false||!(r.blob instanceof Blob)||r.blob.size!==r.size||!['image/png','image/jpeg','image/webp'].includes(r.blob.type)||await originalHash(r.blob)!==e.sha256)throw Error('Некорректный оригинал');
     guard();const k=key(client,e.offer_id);
     const next={key:k,client,article:e.offer_id,product_id:e.product_id,name:e.name||e.offer_id,category:e.category,filename:r.name,created:Date.now(),size:r.blob.size,mime:r.blob.type,sha256:e.sha256,storage:'local'};
     const state=await new Promise((ok,no)=>{
      const tx=db.transaction(['meta','images'],'readwrite'),ms=tx.objectStore('meta'),bs=tx.objectStore('images');let reason,state;
      const fail=err=>{reason=err;try{tx.abort()}catch{}};
      const q=ms.get(k);q.onsuccess=()=>{const b=imageGet(bs,k);b.onerror=()=>fail(Error('Не удалось прочитать старый оригинал'));b.onsuccess=()=>{try{
       guard();state=auditImportDecision(q.result,b.result,next);
       if(state==='new'){ms.add(next);imagePut(bs,r.blob,k,next.sha256)}
      }catch(err){fail(err)}}};
      tx.oncomplete=()=>ok(state);tx.onabort=tx.onerror=()=>no(reason||tx.error||Error('Не удалось записать оригинал'));
     });
     if(state==='conflict'){conflict++;errors.push(e.offer_id+': рабочий оригинал или категория уже отличаются')}
     else{
      const meta=await dbRead('meta',k);if(!meta||auditImportDecision(meta,await dbRead('images',k),next)!=='already')throw Error('Запись не подтверждена');
      await verifyLocalOriginal(meta);metas.push(meta);
      if(state==='new')added++;else already++;
     }
    }catch(err){guard();failed++;errors.push(e.offer_id+': '+String(err.message||err))}
    done++;progress('Обработано '+done+' / '+entries.length+' · добавлено '+added+' · уже было '+already+' · конфликтов '+conflict+' · ошибок '+failed);
   }
  }catch(err){stopped=String(err.message||err)}
  try{
   let backed=false,backupError='';
   if(metas.length&&client===ptClient()&&!window.backupRestoring){
    try{backed=await confirmOriginalBackup(client,metas)}catch(err){backupError=String(err.message||err)}
   }
   if(client===ptClient()){try{await refreshRegistry(client);show()}catch(err){backupError+=(backupError?'; ':'')+'Обновление очереди: '+String(err.message||err)}}
   return (stopped?'Остановлено: '+stopped+'. ':'Готово. ')+'Добавлено: '+added+'; уже было: '+already+'; конфликтов: '+conflict+'; ошибок: '+failed+'; обработано '+done+' / '+entries.length+'. '+(metas.length?(backed?'Резервная копия подтверждена.':'Резервная копия не подтверждена: проверьте папку резервирования. '):'Нет записей для резервирования. ')+(backupError?backupError+'\n':'')+(errors.length?'\n'+errors.join('\n'):'')+'\nОригиналы добавлены без отправки заданий Epson. Обычная очередь FBS использует сохранённые категории.';
  }finally{libraryWriting=false;for(const k of keys)bindingOriginals.delete(k);smallAutoSchedule()}
 }

 // FBS 92: safe, read-only comparison of final manual-review JSON with the live catalog snapshot.
 const stagingPreview=E('details','',advanced);
 E('summary','Загрузить итоговый JSON · тестовое сравнение',stagingPreview);
 if(window.OzonAuditStagingTest)window.OzonAuditStagingTest.mount(stagingPreview,()=>({
  ready:!closed&&exportReady&&!controller&&owner===$('sellerClient').value.trim()&&ownerKey===$('sellerToken').value.trim(),
  client:owner,generation:auditGeneration,
  products:all.map(x=>({offer_id:String(x.article),product_id:String(x.id)}))
 }),photoZip,{profiles:auditProfiles,apply:auditApply});
 else E('small','Модуль сравнения JSON недоступен. Перезагрузите страницу.',stagingPreview);

 // FBS 91: sequential local ZIP downloads; original image bytes preserved.
 const photoPanel=E('details');status.after(photoPanel);photoPanel.hidden=true;
 E('summary','Выгрузка фотографий для проверки',photoPanel);
 E('small','Выберите товары и размер партии. Архивы будут подготовлены и переданы браузеру на скачивание по порядку.',photoPanel).style='display:block';
 const photoScope=E('select','',photoPanel);photoScope.style='width:100%';
 for(const [v,t] of [['missingLabels','Этикетки без оригинала'],['allLabels','Все бутылочные этикетки'],['all','Весь каталог']])E('option',t,photoScope).value=v;
 const photoSize=E('select','',photoPanel);for(const n of [20,50,100])E('option',n+' товаров в партии',photoSize).value=String(n);
 const photoMsg=E('small','',photoPanel);photoMsg.style='display:block;margin:6px 0';photoMsg.setAttribute('role','status');
 const photoProgress=E('progress','',photoPanel);photoProgress.style='width:100%';photoProgress.hidden=true;
 const photoAll=B(photoPanel,'Скачать всё',()=>void downloadPhotoBatches(true));photoAll.classList.add('primary');
 const photoCancel=B(photoPanel,'Стоп',()=>photoAbort?.abort());photoCancel.hidden=true;
 const photoExtra=E('details','',photoPanel);E('summary','Отдельная партия / повторное скачивание',photoExtra);
 const photoPart=E('select','',photoExtra);photoPart.style='width:100%';
 const photoOne=B(photoExtra,'Скачать выбранную партию',()=>void downloadPhotoBatches(false));
 const photoSave=B(photoExtra,'Повторить скачивание последнего ZIP',()=>{if(photoValid()&&!photoAbort&&photoBlob)savePhotoFile(photoBlob,photoFileName)});photoSave.hidden=true;
 const photoLinks=B(photoExtra,'Скачать ссылки и характеристики (JSON)',()=>{if(!photoValid()||photoAbort)return;const n=Number(photoSize.value),p=Number(photoPart.value),b=photoList().slice((p-1)*n,p*n);if(!b.length)return;savePhotoFile(new Blob([JSON.stringify({format:'ozon-image-audit-links-v1',scope:photoScope.value,part:p,products:b.map(x=>({...auditProductExport(x),image_url:x.photo||null}))},null,2)],{type:'application/json'}),photoName(photoScope.value,n,p,1,'json'));});
 E('small','Если браузер спросит разрешение на скачивание нескольких файлов, разрешите. При блокировке повторите нужную партию. При ошибках CDN доступны ссылки в manifest.json.',photoPanel).style='display:block';
 let photoAbort=null,photoBlob=null,photoFileName='';
 function photoValid(){return !closed&&exportReady&&!controller&&owner===$('sellerClient').value.trim()&&ownerKey===$('sellerToken').value.trim();}
 function photoList(){return all.filter(x=>photoScope.value==='all'||(!['other','unread'].includes(x.kind)&&(photoScope.value==='allLabels'||x.original===false))).sort((a,b)=>a.id.localeCompare(b.id,'en',{numeric:true}));}
 function photoName(scope,n,p,volume,ext){return 'ozon-images-'+scope+'-'+n+'-part-'+String(p).padStart(3,'0')+(volume>1?'-vol-'+String(volume).padStart(2,'0'):'')+'.'+ext;}
 function clearPhotoZip(){photoBlob=null;photoFileName='';photoSave.hidden=true;photoSave.disabled=true;}
 function photoSync(){const ok=photoValid(),busy=!!photoAbort,has=!!photoPart.options.length;photoPanel.hidden=!ok&&!busy;photoAll.disabled=photoOne.disabled=photoLinks.disabled=!ok||busy||!has;photoSave.disabled=!ok||busy||!photoBlob;photoScope.disabled=photoSize.disabled=photoPart.disabled=busy;photoCancel.hidden=!busy;}
 function photoReset(){photoAbort?.abort();clearPhotoZip();photoPanel.hidden=true;photoPart.replaceChildren();photoMsg.textContent='';photoProgress.hidden=true;}
 function photoOptions(){clearPhotoZip();photoPart.replaceChildren();const l=photoList().length,n=Number(photoSize.value),count=Math.ceil(l/n);for(let i=1;i<=count;i++)E('option','Партия '+i+' · '+((i-1)*n+1)+'–'+Math.min(i*n,l)+' из '+l,photoPart).value=String(i);photoMsg.textContent='Товаров: '+l+' · архивов: '+count+' (доп. тома при большом размере)';photoProgress.hidden=true;photoSync();}
 photoScope.onchange=photoSize.onchange=photoOptions;photoPart.onchange=()=>{photoSync()};
 function savePhotoFile(blob,name){const url=URL.createObjectURL(blob),a=E('a','',document.body);a.href=url;a.download=name;try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}}
 function photoZip(entries){
 const enc=new TextEncoder(),table=new Uint32Array(256);for(let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[i]=c>>>0;}
 const chunks=[],central=[];let offset=0,centralSize=0;
 for(const entry of entries){const name=enc.encode(entry.name),data=entry.data;let crc=0xffffffff;for(const b of data)crc=table[(crc^b)&255]^(crc>>>8);crc=(crc^0xffffffff)>>>0;
 const l=new Uint8Array(30+name.length),d=new DataView(l.buffer);d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x800,true);d.setUint16(12,0x21,true);d.setUint32(14,crc,true);d.setUint32(18,data.length,true);d.setUint32(22,data.length,true);d.setUint16(26,name.length,true);l.set(name,30);
 const c=new Uint8Array(46+name.length),v=new DataView(c.buffer);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint16(14,0x21,true);v.setUint32(16,crc,true);v.setUint32(20,data.length,true);v.setUint32(24,data.length,true);v.setUint16(28,name.length,true);v.setUint32(42,offset,true);c.set(name,46);chunks.push(l,data);central.push(c);offset+=l.length+data.length;centralSize+=c.length;}
 const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);return new Blob([...chunks,...central,end],{type:'application/zip'});
 }
 async function downloadPhotoBatches(every){
 if(!photoValid()||photoAbort)return;
 const list=photoList(),n=Number(photoSize.value),scope=photoScope.value,total=Math.ceil(list.length/n),first=every?1:Number(photoPart.value),last=every?total:first;
 if(!total||first<1||first>total)return;
 clearPhotoZip();const ac=new AbortController();photoAbort=ac;const signal=ac.signal;
 const guard=()=>{if(signal.aborted||!photoValid())throw Error('Выгрузка остановлена или магазин изменился');};
 const wanted=Math.min(last*n,list.length)-(first-1)*n;
 let processed=0,downloaded=0,failed=0,issued=0,complete=0,active=first;
 photoProgress.max=wanted;photoProgress.value=0;photoProgress.hidden=false;photoSync();start.disabled=true;
 const pause=()=>new Promise(resolve=>setTimeout(resolve,650));
 try{
 for(let part=first;part<=last;part++){
 guard();active=part;photoPart.value=String(part);
 const batch=list.slice((part-1)*n,part*n);let entries=[],products=[],bytes=0,ok=0,volume=1;
 async function flush(finalVolume){
 guard();const manifest={format:'ozon-image-audit-batch-v1',created_at:new Date().toISOString(),scope,part,total_parts:total,volume,final_volume:finalVolume,batch_size:n,catalog_count:all.length,product_count:products.length,downloaded_count:ok,missing_count:products.length-ok,products};
 entries.push({name:'manifest.json',data:new TextEncoder().encode(JSON.stringify(manifest,null,2))});
 const blob=photoZip(entries),name=photoName(scope,n,part,volume,'zip');
 guard();savePhotoFile(blob,name);photoBlob=blob;photoFileName=name;photoSave.hidden=false;issued++;volume++;entries=[];products=[];bytes=0;ok=0;
 photoMsg.textContent='Передано браузеру архивов: '+issued+' · партия '+part+' / '+total+' · фото '+downloaded+' / '+wanted;
 await pause();
 }
 for(let index=0;index<batch.length;index++){
 guard();const x=batch[index],record={...auditProductExport(x),image_url:x.photo||null,image_file:null,image_width:null,image_height:null,image_bytes:null,image_error:null};
 photoMsg.textContent='Партия '+part+' / '+total+' · товар '+(index+1)+' / '+batch.length+' · всего '+processed+' / '+wanted+' · архивов: '+issued;
 if(!x.photo)record.image_error='Нет ссылки на главное фото';
 else {const single=new AbortController(),abort=()=>single.abort(),timer=setTimeout(abort,20000);signal.addEventListener('abort',abort,{once:true});try{
 const res=await fetch(x.photo,{signal:single.signal,credentials:'omit',referrerPolicy:'no-referrer',mode:'cors'});if(!res.ok)throw Error('HTTP '+res.status);
 const blob=await res.blob();guard();if(!blob.size||blob.size>40*1024*1024)throw Error('Недопустимый размер файла');
 const data=new Uint8Array(await blob.arrayBuffer());guard();let ext='';
 if(data[0]===255&&data[1]===216&&data[2]===255)ext='jpg';else if(data[0]===137&&data[1]===80&&data[2]===78&&data[3]===71)ext='png';else if(String.fromCharCode(...data.slice(0,4))==='RIFF'&&String.fromCharCode(...data.slice(8,12))==='WEBP')ext='webp';else if(String.fromCharCode(...data.slice(0,3))==='GIF')ext='gif';else if(String.fromCharCode(...data.slice(4,12)).includes('ftypavif'))ext='avif';else throw Error('Ответ не является поддерживаемым изображением');
 if(bytes+data.length>38*1024*1024&&products.length){guard();await flush(false);guard();}
 try{const bitmap=await createImageBitmap(blob);record.image_width=bitmap.width;record.image_height=bitmap.height;bitmap.close();}catch{ /* original bytes remain available */ }
 guard();const article=String(x.article||'').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,80)||'article';const file='images/'+article+'_'+x.id+'.'+ext;entries.push({name:file,data});record.image_file=file;record.image_bytes=data.length;bytes+=data.length;ok++;
 }catch(e){guard();record.image_error=e.name==='AbortError'?'Тайм-аут скачивания':String(e.message||e); }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}}

 products.push(record);processed++;if(record.image_file)downloaded++;else failed++;photoProgress.value=processed;
 }
 guard();if(products.length)await flush(true);guard();complete++;
 }
 photoMsg.textContent='Готово: партий '+complete+' / '+(last-first+1)+' · архивов передано браузеру '+issued+' · фото '+downloaded+' / '+wanted+' · ошибок '+failed+'. Проверьте папку загрузок.'+(failed?' Сведения об ошибках в manifest.json.':'');
 }catch(e){if(!closed&&photoValid())photoMsg.textContent='Остановлено: '+complete+' завершённых партий, '+issued+' архивов передано браузеру. Текущая партия '+active+'; её можно скачать повторно. '+String(e.message||e);}
 finally{photoAbort=null;if(!closed){start.disabled=!!controller;if(!photoValid()){clearPhotoZip();photoProgress.hidden=true;}photoSync();}}
 }

 function resetExport(){auditGeneration++;exportReady=false;exportSummary=null;exportButton.disabled=true;photoReset();}
 function clearDrafts(){reviewed.clear();if(draftDialog?.open)draftDialog.close();printOptions=[];}
 function downloadAudit(){if(!exportReady||controller||!all.length||owner!==$('sellerClient').value.trim()||ownerKey!==$('sellerToken').value.trim())return;try{const payload={format:'ozon-catalog-audit-v1',created_at:new Date().toISOString(),scope:'ALL (без отдельного поиска архива)',...exportSummary,products:all.map(auditProductExport)};const blob=new Blob([JSON.stringify(payload)],{type:'application/json;charset=utf-8'});const url=URL.createObjectURL(blob);const a=E('a','',document.body);a.href=url;a.download='ozon-catalog-audit-'+new Date().toISOString().slice(0,10)+'.json';a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){status.textContent='Ошибка формирования файла: '+e.message;}}
 const names={exact:'10×7 / 16 шт.',likely:'16 шт. · размер неизвестен',smallExact:'9×6,5 / 18 шт.',smallLikely:'18 шт. · размер неизвестен',review:'Нужно проверить',different:'Другой размер',other:'Не относится',unread:'Нет данных'};
 const buckets=[['exact','10×7 · 16 шт.','missingExact'],['likely','16 шт. · ? см','missingLikely'],['smallExact','9×6,5 · 18 шт.','missingSmallExact'],['smallLikely','18 шт. · ? см','missingSmallLikely'],['review','Спорные','missingReview'],['different','Другой размер','missingDifferent']];
 const kindByFilter=Object.fromEntries(buckets.map(([k,l,v])=>[v,k]));
 function matches(x,f){return f==='all'||x.original===false&&(f==='missing'?buckets.some(([k])=>x.kind===k):x.kind===kindByFilter[f]);}
 function groups(){summary.replaceChildren();if(!all.length)return;for(const [k,label,value] of buckets){const n=all.filter(x=>x.kind===k&&x.original===false).length;const b=B(summary,label+' · '+n,()=>{filter.value=value;query.value='';limit=20;render()});b.style='margin:0;padding:8px 5px;min-width:0;white-space:normal;font-size:13px';b.dataset.auditFilter=value;}const b=B(summary,'Все без оригинала',()=>{filter.value='missing';query.value='';limit=20;render()});b.dataset.auditFilter='missing';const b2=B(summary,'Весь каталог',()=>{filter.value='all';query.value='';limit=20;render()});b2.dataset.auditFilter='all';}
 function img(parent,src,alt){const im=E('img','',parent);im.alt=alt;im.style='display:block;width:100%;height:190px;object-fit:contain;border-radius:7px;background:#8881';im.referrerPolicy='no-referrer';if(src)im.src=src;else im.hidden=true;return im;}
 function openDraft(x){
 if(draftDialog||controller||closed||x.original!==false||!all.includes(x)||owner!==$('sellerClient').value.trim()||ownerKey!==$('sellerToken').value.trim())return;
 const d=E('dialog','',document.body);draftDialog=d;d.style='position:fixed;inset:0;margin:auto;width:min(94vw,650px);max-height:86dvh;overflow:auto;color:inherit;background:var(--app-panel,#20232e);border:1px solid #8885;border-radius:14px;padding:12px;box-sizing:border-box';
 const top=E('div','',d);top.style='display:flex;justify-content:space-between;align-items:center;gap:6px';E('strong','Сравнение · ТЕСТ',top);B(top,'Закрыть',()=>d.close());E('p',x.name+' · '+x.article,d);
 const pair=E('div','',d);pair.style='display:grid;grid-template-columns:1fr 1fr;gap:8px';const left=E('div','',pair),right=E('div','',pair);E('small','Карточка Ozon',left);img(left,x.photo,'Фото Ozon');E('small','Выбранный оригинал',right);const preview=img(right,'','Предпросмотр оригинала');const empty=E('p','Выберите файл',right);
 const file=E('input','',d);file.type='file';file.accept='image/*';file.style='width:100%;margin:8px 0';
 E('small','Категория печати (только пробный выбор)',d);const cat=E('select','',d);cat.style='width:100%';E('option','Выберите категорию',cat).value='';
 for(const o of printOptions)E('option',o.category+' · '+o.description,cat).value=o.category;
 const target=x.kind==='exact'?[7,10,16]:x.kind==='smallExact'?[6.5,9,18]:null;
 const suggested=target?printOptions.filter(o=>o.rule.small&&Math.min(o.rule.width,o.rule.height)===target[0]&&Math.max(o.rule.width,o.rule.height)===target[1]&&o.rule.pack===target[2]):[];
 if(suggested.length===1)cat.value=suggested[0].category;const previous=reviewed.get(x.id);if(previous&&printOptions.some(o=>o.category===previous.category))cat.value=previous.category;
 const hint=E('small',suggested.length===1?'Предложена существующая категория. Сверьте с изображением.':'Категорию необходимо выбрать вручную.',d);hint.style='display:block';
 const msg=E('p','Файл не будет записан в базу или резервную копию.',d);msg.setAttribute('role','status');
 const confirm=B(d,'Отметить проверенным (тест)',()=>{if(!ready||!cat.value||!printOptions.some(o=>o.category===cat.value)||closed||owner!==$('sellerClient').value.trim()||ownerKey!==$('sellerToken').value.trim()||!all.includes(x))return;reviewed.set(x.id,{category:cat.value});d.close();render()});confirm.className='primary';confirm.disabled=true;const undo=B(d,'Снять тестовую отметку',()=>{reviewed.delete(x.id);d.close();render()});undo.hidden=!previous;
 let url='',seq=0,ready=false;const sync=()=>{confirm.disabled=!ready||!cat.value;};cat.onchange=sync;
 file.onchange=()=>{const token=++seq;ready=false;sync();if(url){URL.revokeObjectURL(url);url=''}preview.hidden=true;preview.removeAttribute('src');empty.hidden=false;const chosen=file.files?.[0];if(!chosen)return;if(chosen.size>40*1024*1024){msg.textContent='Для теста выберите изображение до 40 МБ.';return}url=URL.createObjectURL(chosen);preview.onload=()=>{if(seq!==token||!d.open)return;ready=true;empty.hidden=true;preview.hidden=false;msg.textContent=preview.naturalWidth+' × '+preview.naturalHeight+' px · только предпросмотр';sync()};preview.onerror=()=>{if(seq!==token||!d.open)return;ready=false;msg.textContent='Не удалось открыть изображение';sync()};preview.src=url;};
 d.addEventListener('close',()=>{seq++;if(url)URL.revokeObjectURL(url);draftDialog=null;d.remove()},{once:true});d.showModal();
 }
 function render(){rows.replaceChildren();const f=filter.value,q=query.value.toLowerCase().trim();for(const b of summary.querySelectorAll('button')){const active=b.dataset.auditFilter===f;b.classList.toggle('primary',active);b.setAttribute('aria-pressed',String(active));}query.hidden=!all.length;hideLabel.hidden=!all.length;const subset=all.filter(x=>matches(x,f));const done=subset.filter(x=>reviewed.has(x.id)).length;const list=subset.filter(x=>(!hideDone.checked||!reviewed.has(x.id))&&(!q||(x.name+' '+x.article).toLowerCase().includes(q)));progress.textContent=all.length?'Проверено в группе: '+done+' / '+subset.length+' · Показано: '+Math.min(limit,list.length)+' из '+list.length+' · Всего тестовых отметок: '+reviewed.size:'';for(const x of list.slice(0,limit)){const r=E('div','',rows);r.style='border-top:1px solid #8885;padding:10px 0;overflow-wrap:anywhere';const top=E('div','',r);top.style='display:grid;grid-template-columns:105px minmax(0,1fr);gap:10px;align-items:start';if(x.photo){const im=img(top,x.photo,'Карточка Ozon');im.style.height='135px';im.loading='lazy';im.onerror=()=>{im.alt='Фото недоступно'};}else E('small','Нет фото',top);const info=E('div','',top);E('strong',x.name||'(без названия)',info);E('small','Арт. '+(x.article||'—'),info).style='display:block';E('small',names[x.kind]+' · '+(x.original===false?'нет оригинала':x.original===true?'оригинал есть':'база не проверена'),info).style='display:block;margin:5px 0';if(reviewed.has(x.id))E('small','✓ Тест: '+reviewed.get(x.id).category,info).style='display:block';if(x.original===false){const b=B(r,reviewed.has(x.id)?'Посмотреть / изменить тест':'Выбрать оригинал (тест)',()=>openDraft(x));b.style='display:block;width:100%;margin:6px 0';}const detail=E('details','',r);E('summary','Подробнее',detail);E('small',x.why+' · ID: '+x.id+' · Категория Ozon: '+(x.cat||'—')+' · Тип: '+(x.type||'—'),detail).style='display:block';if(x.localCategory)E('small',x.localCategory+' · '+x.localDescription,detail).style='display:block';for(const a of x.attrs||[])E('small',(a.name||'Атрибут '+a.id)+': '+a.values.join(', '),detail).style='display:block';}
 if(all.length&&!list.length)E('p','Нет товаров по выбранному фильтру.',rows);more.hidden=list.length<=limit;more.textContent='Показать ещё ('+Math.min(20,Math.max(0,list.length-limit))+')';}
 query.oninput=hideDone.onchange=()=>{limit=20;render()};
 const invalidate=()=>{if(owner&&($('sellerClient').value.trim()!==owner||$('sellerToken').value.trim()!==ownerKey)){controller?.abort();clearDrafts();resetExport();all=[];groups();render();status.textContent='Магазин или ключ изменился. Запустите проверку заново.';owner='';ownerKey=''}};
 for(const id of ['sellerClient','sellerToken'])$(id).addEventListener('input',invalidate);
 dlg.addEventListener('close',()=>{closed=true;controller?.abort();photoReset();clearDrafts();for(const id of ['sellerClient','sellerToken'])$(id).removeEventListener('input',invalidate);ownerKey='';dlg.remove()},{once:true});
  async function run(){
 if(controller||photoAbort||closed)return;const client=$('sellerClient').value.trim(),key=$('sellerToken').value.trim();if(!client||!key){status.textContent='Введите ключи Ozon в настройках.';return}
 owner=client;ownerKey=key;controller=new AbortController();const signal=controller.signal;start.disabled=true;stop.hidden=false;stop.disabled=false;clearDrafts();resetExport();all=[];groups();render();
 const guard=()=>{if(closed||signal.aborted||client!==$('sellerClient').value.trim()||key!==$('sellerToken').value.trim())throw Error('Проверка остановлена или магазин изменился')};
 const call=async(p,b)=>{guard();const timer=setTimeout(()=>controller?.abort(),60000);try{const d=await catalogApi(p,b,{client,key},signal);guard();return d}finally{clearTimeout(timer)}};
 try{
 const ids=new Map(),seen=new Set();let cursor='';
 for(let page=0;;page++){if(page>=1000)throw Error('Слишком много страниц');status.textContent='Получаем каталог · '+ids.size;const d=await call('/v3/product/list',{filter:{visibility:'ALL'},limit:1000,last_id:cursor});const rr=d.result;if(!Array.isArray(rr?.items))throw Error('Ozon не вернул список');for(const p of rr.items){const id=String(p.product_id??'');if(!/^\d+$/.test(id))throw Error('Некорректный ID');ids.set(id,p)}const next=rr.last_id;if(!rr.items.length||!next)break;if(seen.has(next))throw Error('Повтор страницы');seen.add(next);cursor=next}
 let originals=null;try{const meta=await dbRead('meta',client,true);originals=new Map(meta.map(x=>[String(x.article),x]))}catch{}guard();const localRules=readRules(client);const cats=new Set([...printCategories(client),...Array.from(originals?.values()||[],m=>m.category).filter(Boolean)]);for(const k of Object.keys(localRules)){try{const a=JSON.parse(k);if(Array.isArray(a)&&typeof a[0]==='string'&&a[0])cats.add(a[0])}catch{}}printOptions=[...cats].sort((a,b)=>a.localeCompare(b,'ru')).map(category=>({category,r:localRules[categoryKey(category)]})).filter(o=>validRule(o.r)).map(({category,r})=>({category,description:categoryPrintDescription(r),rule:{width:r.width,height:r.height,pack:r.pack,small:smallEnabled(r)}}));
 const list=[...ids.keys()],schema=new Map();let schemaErrors=0;
 for(let i=0;i<list.length;i+=100){
 status.textContent='Карточки и характеристики: '+i+' / '+list.length;
 const batch=list.slice(i,i+100);const d=await call('/v4/product/info/attributes',{filter:{product_id:batch,visibility:'ALL'},limit:100,last_id:''});if(!Array.isArray(d.result))throw Error('Не получены характеристики');
 const map=new Map(d.result.map(x=>[String(x.id??x.product_id),x]));
 let fallback=new Map();{const d2=await call('/v3/product/info/list',{product_id:batch});const r=d2.items??d2.result?.items;if(!Array.isArray(r))throw Error('Нет основных данных товаров');fallback=new Map(r.map(x=>[String(x.id??x.product_id),x]))}
 for(const id of batch){guard();const a=map.get(id),p=fallback.get(id),name=String(p?.name||a?.name||''),article=String(a?.offer_id??p?.offer_id??ids.get(id)?.offer_id??'');let result={kind:'unread',why:'Нет названия'};
 let auditAttrs=[];{
 const cat=a?.description_category_id??p?.description_category_id,type=a?.type_id??p?.type_id;const sk=cat&&type?cat+':'+type:'';
 if(sk&&!schema.has(sk)){try{const sc=await call('/v1/description-category/attribute',{description_category_id:cat,type_id:type,language:'DEFAULT'});if(!Array.isArray(sc.result))throw Error('Нет справочника');schema.set(sk,new Map(sc.result.map(x=>[String(x.id),x.name])))}catch(e){guard();schema.set(sk,null);schemaErrors++}}
 const defs=schema.get(sk);const attrs=auditAttributeExport(a,defs).map(x=>({id:x.id,name:x.name,values:x.values.map(v=>v.value)}));auditAttrs=attrs.filter(x=>x.values.some(Boolean));if(name){result=classify(name,attrs,cat,type);if(!a||!defs||!Array.isArray(a.attributes)){if(['exact','smallExact'].includes(result.kind))result.kind='review';result.why+=' · Характеристики не проверены'}}
 const m=originals?.get(article),localCategory=m?.category||'',r=localRules[categoryKey(localCategory)];const hasRule=!!localCategory&&validRule(r);const localProfile=hasRule?(smallEnabled(r)&&r.pack===16&&Math.min(r.width,r.height)===7&&Math.max(r.width,r.height)===10?'target':'other'):'unknown';
 const dims=Object.fromEntries(['width','height','depth','dimension_unit','weight','weight_unit'].filter(k=>a?.[k]!=null).map(k=>[k,a[k]]));const localRule=r&&typeof r==='object'?Object.fromEntries(['width','height','pack','perSheet','orientation','sheet','paper','smallLabels'].filter(k=>r[k]!=null).map(k=>[k,r[k]])):null;
 const complexAttrs=(Array.isArray(a?.complex_attributes)?a.complex_attributes:[]).map(g=>({attributes:auditAttributeExport(g,defs)}));
 all.push({id,name,article,cat,type,...result,photo:selectCardPhoto(p),attrs:auditAttrs,exportAttrs:auditAttributeExport(a,defs),complexAttrs,ozonDimensions:dims,model:a?.model_info?.model_id??p?.model_info?.model_id,attributesReceived:Array.isArray(a?.attributes),schemaReceived:!!defs,localCategory,localProfile,localRule,localDescription:hasRule?r.width+'×'+r.height+' см / '+r.pack+' шт.':'',original:originals&&article?originals.has(article):null});
 }
 }
 }
 guard();const count=k=>all.filter(x=>x.kind===k).length;status.textContent='Проверено: '+all.length+' из '+list.length+(schemaErrors?' · Ошибок справочников: '+schemaErrors:'')+(originals===null?' · База оригиналов недоступна':'');
 filter.value='missingExact';groups();limit=20;render();exportSummary={listed_count:list.length,exported_count:all.length,missing_attributes_count:all.filter(x=>!x.attributesReceived).length,missing_schema_count:all.filter(x=>!x.schemaReceived).length,original_registry_read:originals!==null};exportReady=all.length===list.length&&all.length>0;exportButton.disabled=!exportReady;
 }catch(e){clearDrafts();resetExport();all=[];groups();render();if(!closed&&owner)status.textContent='Проверка не завершена: '+(signal.aborted?'остановлена или истекло время ответа':e.message)+'. Частичные результаты не показаны.'}
 finally{controller=null;if(!closed){start.disabled=false;stop.disabled=true;stop.hidden=true;if(exportReady)photoOptions();else photoSync();}}
 }
 dlg.showModal();
 };
})(function classify10x7(name,attrs=[],cat,type){
 const norm=v=>String(v??'').toLowerCase().replace(/ё/g,'е').replace(/,/g,'.');
 const title=norm(name), bottle=String(cat)==='17029021'&&String(type)==='93328', explicit=/наклейк|наклеек|этикетк|этикеток|стикер/.test(title)&&/бутыл|банку|банки|банок/.test(title)&&!/на машину|для автомобиля|в гараж|для гаража/.test(title);
 if(!bottle&&!explicit)return {kind:'other',why:'Нет признаков бутылочной этикетки',counts:[],sizes:[]};
 const counts=new Set(),sizes=new Set(),width=new Set(),length=new Set();
 const getNumbers=(v,set)=>{const t=norm(v).trim();if(/^\d+(?:\.\d+)?$/.test(t)&&+t>0)set.add(+t)};
 const countText=v=>{for(const m of norm(v).matchAll(/(?:^|[^\d.])(\d+)\s*(?:штук(?:и|а)?|шт\.?|наклеек|этикеток)(?![а-я])/g))if(+m[1]>0)counts.add(+m[1]);};
 const addSize=(a,b,u)=>{a=+a;b=+b;if(u==='мм'||(!u&&Math.max(a,b)>=50)){a/=10;b/=10}if(a>0&&b>0)sizes.add([a,b].sort((a,b)=>b-a).join('×'))};
 const sizeText=v=>{for(const m of norm(v).matchAll(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(см|мм)?\s*[xх×*]\s*(\d+(?:\.\d+)?)\s*(см|мм)?(?![\d.])/g)){if(m[2]&&m[4]&&m[2]!==m[4])continue;const u=m[4]||m[2];if(u||[7,10,9,9.5,6.5,70,100,90,95,65].includes(+m[1])&&[7,10,9,9.5,6.5,70,100,90,95,65].includes(+m[3]))addSize(m[1],m[3],u)}};
 countText(title);sizeText(title);
 for(const a of attrs){const id=String(a.id);for(const v of a.values||[]){if(bottle&&['10273','8795'].includes(id))getNumbers(v,counts);else if(bottle&&id==='4664')getNumbers(v,width);else if(bottle&&id==='23003')getNumbers(v,length);else if(id==='4384'){countText(v);sizeText(v)}}}
 if(width.size===1&&length.size===1)addSize([...width][0],[...length][0],'см');
 const medium=/средн(?:ий|яя|ее|его|юю|ие)\s*размер|размер\s*средн/.test(title), small=/маленьк(?:ий|ая|ие)\s*размер|размер\s*маленьк/.test(title);
 const w=[...width],l=[...length];const partial=(w.length||l.length)&&!(w.length&&l.length);const conflict=counts.size>1||sizes.size>1||w.length>1||l.length>1||[...counts].some(x=>!Number.isInteger(x))||(sizes.has('10×7')&&(small||counts.size===1&&!counts.has(16)))||(sizes.has('9×6.5')&&(medium||counts.size===1&&!counts.has(18)))||(medium&&counts.has(18));
 let kind='review';if(!conflict){if(sizes.has('10×7')&&counts.has(16))kind='exact';else if(sizes.has('9×6.5')&&counts.has(18))kind='smallExact';else if(sizes.size&&!sizes.has('10×7')&&!sizes.has('9×6.5'))kind='different';else if(!sizes.size&&!partial&&counts.has(16)&&!small)kind='likely';else if(!sizes.size&&!partial&&counts.has(18)&&!medium)kind='smallLikely';}
 const why=[sizes.size?'Размер: '+[...sizes].join(', '):partial?'Неполный размер: '+(w.join('/')||'—')+' × '+(l.join('/')||'—'):'Размер не указан',counts.size?'Кол-во: '+[...counts].sort((a,b)=>a-b).join(', '):'Количество не указано',conflict?'Противоречие':null].filter(Boolean).join(' · ');
 return {kind,why,counts:[...counts],sizes:[...sizes]};
});
})();
