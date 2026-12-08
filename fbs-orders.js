/* FBS orders and local print-source registry. Read-only Seller API. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const E=(tag,text,parent)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(parent)parent.append(e);return e};
const B=(p,t,f)=>{const b=E('button',t,p);b.onclick=f;return b};
let busy=false,lastRun=0,viewClient='',records=[],registry=new Map(),dbPromise;
const key=(c,a)=>JSON.stringify([String(c),String(a)]);
const cacheKey=c=>'fbsOrders:v1:'+c;
const stateKey=c=>'fbsPrintState:v1:'+c;
const labels={awaiting_packaging:'Ожидает сборки',awaiting_deliver:'Ожидает отгрузки',delivering:'Доставляется',delivered:'Доставлен',cancelled:'Отменён',awaiting_registration:'Ожидает регистрации',awaiting_approve:'Ожидает подтверждения',arbitration:'Арбитраж',client_arbitration:'Арбитраж доставки',driver_pickup:'У водителя',acceptance_in_progress:'Приёмка',not_accepted:'Не принят',sent_by_seller:'Отправлен'};
function openDb(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{const r=indexedDB.open('OzonPrintSources',1);r.onupgradeneeded=()=>{const db=r.result;const m=db.createObjectStore('meta',{keyPath:'key'});m.createIndex('client','client');db.createObjectStore('images')};r.onsuccess=()=>resolve(r.result);r.onerror=()=>{dbPromise=null;reject(r.error)};r.onblocked=()=>reject(Error('База печати занята другой вкладкой'))});return dbPromise}
async function dbRead(store,k,index=false){const db=await openDb();return new Promise((ok,no)=>{const tx=db.transaction(store),s=tx.objectStore(store),r=index?s.index('client').getAll(k):s.get(k);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
async function saveSources(client,rows){
 const db=await openDb(),prepared=[];
 for(const row of rows){const article=String(row.article??'');if(!article||!row.source?.src)throw Error('Не найден оригинал для артикула '+article);const blob=await (await fetch(row.source.src)).blob();if(!blob.size||!blob.type.startsWith('image/'))throw Error('Некорректный оригинал '+article);
 const template=(data.productTemplates||[]).find(t=>t.id===row.templateId&&t.client===client);prepared.push({meta:{key:key(client,article),client,article,name:row.name,category:template?.category||'',filename:row.source.name||article,created:Date.now(),size:blob.size},blob});}
 await new Promise((ok,no)=>{const tx=db.transaction(['meta','images'],'readwrite');for(const p of prepared){tx.objectStore('meta').put(p.meta);tx.objectStore('images').put(p.blob,p.meta.key)}tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(tx.error||Error('Не удалось сохранить оригиналы'))});
}
window.fbsSavePrintSources=saveSources;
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
function pendingLines(rows,meta,st){const out=[];for(const post of rows){if(post.status!=='awaiting_packaging')continue;for(const p of post.products){const k=lineKey(post,p),m=meta.get(p.offer_id),done=Math.min(p.quantity,Math.max(0,Number(st[k]?.printed)||0));out.push({key:k,post,p,m,done,left:p.quantity-done})}}return out}
function time(v){const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString('ru-RU'):'—'}
function setStatus(s){$('fbsStatus').textContent=s}
async function refreshRegistry(c){const m=await dbRead('meta',c,true);if(c===ptClient()&&c===viewClient)registry=new Map(m.map(x=>[x.article,x]))}
function changeClient(){const c=ptClient();if(c!==viewClient){viewClient=c;records=[];registry=new Map();lastRun=0;const cache=loadJSON(cacheKey(c),null);if(cache&&Array.isArray(cache.records)){records=cache.records;lastRun=cache.at||0;setStatus('Сохранённые данные · '+time(lastRun)+' · обновите перед печатью.')}else setStatus('Нажмите «Загрузить заказы».');}}
function show(){
 changeClient();const p=$('fbsRows'),q=$('fbsQueue'),metrics=$('fbsMetrics'),c=viewClient,st=states(c),lines=pendingLines(records,registry,st),waiting=lines.filter(x=>x.left>0),ready=waiting.filter(x=>x.m),missing=waiting.filter(x=>!x.m);
 for(const x of [p,q,metrics])x.replaceChildren();
 for(const [title,value] of [['К сборке',records.filter(x=>x.status==='awaiting_packaging').length],['К отгрузке',records.filter(x=>x.status==='awaiting_deliver').length],['К печати, шт.',ready.reduce((a,x)=>a+x.left,0)],['Без оригинала, шт.',missing.reduce((a,x)=>a+x.left,0)]]){const e=E('div','',metrics);E('strong',String(value),e);E('small',title,e)}
 const mode=$('fbsFilter').value,search=$('fbsSearch').value.toLowerCase();
 const filtered=records.filter(x=>(mode==='all'||mode===x.status)&&(x.posting_number+' '+x.order_number+' '+x.products.map(p=>p.offer_id+' '+p.name).join(' ')).toLowerCase().includes(search));
 if(!filtered.length)E('p',lastRun?'Нет заказов по выбранному фильтру.':'Загрузите заказы из Ozon.',p);
 for(const x of filtered.sort((a,b)=>a.shipment.localeCompare(b.shipment))){const d=E('details','',p);d.className='fbsOrder';E('summary',x.posting_number+' · '+(labels[x.status]||x.status),d);E('p','Заказ: '+(x.order_number||'—')+' · Отгрузить: '+time(x.shipment)+' · '+x.warehouse,d);for(const product of x.products){const row=E('div','',d);row.className='fbsLine';E('strong',product.name,row);E('small','Артикул '+product.offer_id+' · SKU '+product.sku+' · '+product.quantity+' шт.',row)}}
 if(!waiting.length)E('p','Нет незавершённых заданий на печать.',q);
 const groups=new Map();
 for(const l of waiting){const cat=l.m?.category||'Без привязки оригинала';if(!groups.has(cat))groups.set(cat,[]);groups.get(cat).push(l)}
 for(const [cat,items] of groups){const d=E('div','',q);d.className='fbsOrder';E('h3',cat+' · '+items.reduce((a,x)=>a+x.left,0)+' шт.',d);
 for(const l of items){const row=E('div','',d);row.className='fbsLine';E('strong',l.p.name,row);E('small',l.post.posting_number+' · артикул '+l.p.offer_id+' · осталось '+l.left+' из '+l.p.quantity+' шт.',row);
 if(l.m){E('small','✓ Оригинал сохранён · '+l.m.filename,row);B(row,'Открыть оригинал',async()=>{try{const blob=await dbRead('images',key(c,l.p.offer_id));if(!blob)throw Error('Оригинал отсутствует');const url=URL.createObjectURL(blob),a=E('a','');a.href=url;a.download=l.m.filename||l.p.offer_id;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}catch(e){setStatus(e.message)}});B(row,'Отметить напечатанным',()=>{if(busy||c!==ptClient()||!lastRun||Date.now()-lastRun>120000)return setStatus('Сначала обновите заказы.');const latest=pendingLines(records,registry,states(c)).find(x=>x.key===l.key);if(!latest||!latest.left)return;const n=prompt('Сколько экземпляров фактически напечатано?',String(latest.left));if(n===null||!/^\d+$/.test(n)||Number(n)<1||Number(n)>latest.left)return;const st=states(c);st[l.key]={printed:latest.done+Number(n),at:Date.now()};try{localStorage.setItem(stateKey(c),JSON.stringify(st));show()}catch(e){setStatus('Не удалось сохранить отметку: '+e.message)}})}
 else{E('small','⚠ Нет оригинала для печати',row);const input=E('input','',row);input.type='file';input.accept='image/*';input.onchange=async()=>{const f=input.files[0];if(!f||c!==ptClient())return;try{const im=await createImageBitmap(f);im.close();const db=await openDb(),category=prompt('Категория или формат печати (например 10×7)', '');if(category===null)return;await new Promise((ok,no)=>{const tx=db.transaction(['meta','images'],'readwrite'),k=key(c,l.p.offer_id);tx.objectStore('meta').put({key:k,client:c,article:l.p.offer_id,name:l.p.name,category:category.trim(),filename:f.name,created:Date.now(),size:f.size});tx.objectStore('images').put(f,k);tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(tx.error)});await refreshRegistry(c);show()}catch(e){setStatus('Не удалось привязать оригинал: '+e.message)}}}
 }}
 $('fbsCount').textContent='Отправлений: '+records.length+' · '+(lastRun?'Последняя сверка: '+time(lastRun):'ещё не загружены');
}
async function sync(manual=false){
 if(busy)return;changeClient();const client=ptClient(),token=$('sellerToken').value.trim();if(!client||!token){if(manual)setStatus('Подключите Ozon Seller в настройках.');return}
 busy=true;$('fbsRefresh').disabled=true;setStatus('Получаем заказы FBS…');
 try{const days=Number($('fbsDays').value),now=Date.now();const result=await fetchOrders((path,body)=>{if(client!==ptClient()||token!==$('sellerToken').value.trim())throw Error('Магазин изменился');return catalogApi(path,body,{client,key:token},AbortSignal.timeout(60000))},now,days);
 if(client!==ptClient()||token!==$('sellerToken').value.trim())throw Error('Магазин изменился');
 records=result.records;lastRun=Date.now();let storageError='';try{localStorage.setItem(cacheKey(client),JSON.stringify({records,at:lastRun}))}catch(e){storageError=' · Не удалось сохранить кэш: '+e.message}
 await refreshRegistry(client);setStatus('Обновлено: '+time(lastRun)+(result.excluded?' · Исключено не-FBS / неопределённых: '+result.excluded:'')+storageError);show();
 }catch(e){setStatus('Ошибка получения заказов: '+e.message+' · прежние данные не являются актуальными.');lastRun=0;show()}finally{busy=false;$('fbsRefresh').disabled=false}
}
window.fbsOpen=()=>{changeClient();show();refreshRegistry(viewClient).then(show).catch(e=>setStatus('База оригиналов: '+e.message));sync(true)};
window.fbsRefresh=()=>sync(true);
$('fbsFilter').onchange=show;$('fbsSearch').oninput=show;$('fbsDays').onchange=()=>sync(true);
$('fbsAuto').checked=localStorage.getItem('fbsAuto')!=='0';$('fbsAuto').onchange=()=>{localStorage.setItem('fbsAuto',$('fbsAuto').checked?'1':'0');if($('fbsAuto').checked)sync(true)};
setInterval(()=>{if($('fbsAuto').checked&&!document.hidden&&ptClient()&&$('sellerToken').value.trim())sync()},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&$('fbsAuto').checked&&$('fbsSection').classList.contains('active'))sync()});
$('sellerClient').addEventListener('change',()=>{changeClient();show()});
})();
