/* Yandex Disk backup for AI name cache. No images or credentials in backup. */
(()=>{
'use strict';
const root='https://cloud-api.yandex.net/v1/disk/',dir='app:/OzonTemplateMaker',main=dir+'/names-database.json',indexDir=dir+'/names-index-v2';
let indexBusy=false,indexBoot=Promise.resolve(),syncTimer=null;
let dirty=false,busy=false,lastSavedSignature=localStorage.getItem('ydNamesBackupSignature')||'',lastOk=Number(localStorage.getItem('ydNamesBackupAt')||0),lastChange=Number(localStorage.getItem('ydNamesChangedAt')||0),firstNotice=!lastOk;
const $id=id=>document.getElementById(id);
const token=()=>window.appSecrets.getItem('ydOAuth')||'';
function ui(message,error=false){const x=$id('ydNamesBackupStatus');if(x){x.textContent=message;x.style.color=error?'#ff9c9c':'';}}
function stamp(t){return t?new Date(t).toLocaleString('ru-RU'):'никогда';}
function state(){if(!token())return ui('Яндекс Диск не подключён. Сохраните OAuth-токен в настройках.');if(busy)return ui('Яндекс Диск: сохраняем…');if(dirty||lastChange>lastOk)return ui('Яндекс Диск: есть несохранённые изменения. Последняя копия: '+stamp(lastOk));ui(lastOk?'Яндекс Диск: сохранено '+stamp(lastOk):'Яндекс Диск: копия ещё не создана');}
async function api(endpoint,method='GET',data){const headers={Authorization:'OAuth '+token()};if(data!==undefined)headers['Content-Type']='application/json';let r=await fetch(root+endpoint,{method,headers,body:data===undefined?undefined:JSON.stringify(data),credentials:'omit',signal:AbortSignal.timeout(45000)});if(!r.ok){let e=new Error('Яндекс Диск HTTP '+r.status);e.status=r.status;throw e;}return r.status===204?{}:r.json();}
async function ensureDir(){try{await api('resources?path='+encodeURIComponent(dir),'PUT')}catch(e){if(e.status!==409)throw e;}}
async function readNames(){let db=await new Promise((resolve,reject)=>{let r=indexedDB.open('OzonAiNameCache',1);r.onupgradeneeded=()=>r.result.createObjectStore('names');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});return new Promise((resolve,reject)=>{let tx=db.transaction('names','readonly'),q=tx.objectStore('names').openCursor(),out={};q.onsuccess=()=>{let c=q.result;if(c){out[c.key]=c.value;c.continue()}else resolve(out)};q.onerror=()=>reject(q.error);tx.oncomplete=()=>db.close();});}
async function writeNames(names){let db=await new Promise((resolve,reject)=>{let r=indexedDB.open('OzonAiNameCache',1);r.onupgradeneeded=()=>r.result.createObjectStore('names');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});await new Promise((resolve,reject)=>{let tx=db.transaction('names','readwrite'),s=tx.objectStore('names');Object.entries(names).forEach(([k,v])=>s.put(v,k));tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close();}
async function upload(path,body){let u=await api('resources/upload?path='+encodeURIComponent(path)+'&overwrite=true');if(!u.href||new URL(u.href).protocol!=='https:')throw Error('Некорректный адрес загрузки');let r=await fetch(u.href,{method:'PUT',body,credentials:'omit',signal:AbortSignal.timeout(120000)});if(!r.ok)throw Error('Ошибка загрузки HTTP '+r.status);await api('resources?path='+encodeURIComponent(path));}
async function download(path){let u=await api('resources/download?path='+encodeURIComponent(path));if(!u.href||new URL(u.href).protocol!=='https:')throw Error('Некорректная ссылка скачивания');let r;try{r=await fetch(u.href,{credentials:'omit',redirect:'follow',signal:AbortSignal.timeout(90000)});}catch(e){throw Error('Не удалось скачать файл по ссылке Яндекс Диска (возможна блокировка CORS или сети): '+e.message+'. Адрес сервера: '+new URL(u.href).hostname);}if(!r.ok)throw Error('Ошибка скачивания HTTP '+r.status+' ('+new URL(u.href).hostname+')');let v;try{v=await r.json()}catch(e){throw Error('Ответ скачивания не является JSON: '+e.message)}if(v.format!=='ozon-ai-names'||v.version!==1||!v.names||typeof v.names!=='object'||Array.isArray(v.names))throw Error('Неверный формат копии');return v;}
async function save(force=false){if(busy||!token())return state();if(!force&&!dirty&&lastChange<=lastOk)return state();busy=true;let stage='чтение локальной базы',separateSaved=false;state();try{const names=await readNames(),startChange=lastChange;const signature=JSON.stringify(Object.entries(names).sort(([a],[b])=>a.localeCompare(b)));if(signature===lastSavedSignature){dirty=false;lastChange=lastOk;localStorage.setItem('ydNamesChangedAt',String(lastChange));state();return;}stage='создание папки';await ensureDir();stage='чтение предыдущей копии';let remote=null,readFailure=null;try{remote=await download(main)}catch(e){if(e.status!==404&&!/HTTP 404/.test(e.message))readFailure=e;}
if(remote){const local=names;let extra=0;for(const [k,v] of Object.entries(remote.names))if(!(k in local)){local[k]=v;extra++}if(extra){await writeNames(local);lastChange=Date.now();localStorage.setItem('ydNamesChangedAt',String(lastChange));} }
const finalSignature=JSON.stringify(Object.entries(names).sort(([a],[b])=>a.localeCompare(b)));if(finalSignature===lastSavedSignature){dirty=false;state();return;}const payload=JSON.stringify({format:'ozon-ai-names',version:1,savedAt:new Date().toISOString(),names});
if(readFailure){const suffix=new Date().toISOString().replace(/[:.]/g,'-')+'-'+Math.random().toString(36).slice(2,8);const path=dir+'/names-pending-'+suffix+'.json';stage='загрузка отдельной безопасной копии';await upload(path,payload);lastSavedSignature=finalSignature;localStorage.setItem('ydNamesBackupSignature',finalSignature);lastOk=Date.now();localStorage.setItem('ydNamesBackupAt',String(lastOk));dirty=lastChange>startChange;separateSaved=true;ui('Новая копия сохранена отдельно: '+path.split('/').pop()+'. Основная база не перезаписана. Старую копию прочитать не удалось: '+readFailure.message,true);return;}
stage='загрузка основной копии';await upload(main,payload);
const day=new Date().toISOString().slice(0,10);stage='загрузка ежедневной копии';await upload(dir+'/names-'+day+'.json',payload);
lastSavedSignature=finalSignature;localStorage.setItem('ydNamesBackupSignature',finalSignature);lastOk=Date.now();localStorage.setItem('ydNamesBackupAt',String(lastOk));dirty=lastChange>startChange;state();if(firstNotice){firstNotice=false;alert('Первая резервная копия названий успешно создана на Яндекс Диске.');}
}catch(e){ui('Яндекс Диск: ошибка на этапе «'+stage+'» — '+e.message+'. Локальные названия сохранены; повторите позже.',true)}finally{busy=false;if(!separateSaved&&!dirty&&lastChange<=lastOk)state();}}
async function restore(){if(!token())return state();if(!confirm('Восстановить названия из Яндекс Диска? Существующие локальные названия сохранятся; совпадающие ключи будут заменены данными копии.'))return;try{ui('Загружаем резервную копию…');const v=await download(main);await writeNames(v.names);lastChange=Date.now();localStorage.setItem('ydNamesChangedAt',String(lastChange));dirty=true;ui('Восстановлено названий: '+Object.keys(v.names).length+'. Перезагрузите изображения для отображения названий.');}catch(e){ui('Ошибка восстановления: '+e.message,true)}}
async function autoRestore(silent=false){if(!token()||busy)return;busy=true;let stage='список копий';try{if(!silent)ui('Проверяем резервные копии…');const all=[];let offset=0;do{const page=await api('resources?path='+encodeURIComponent(dir)+'&limit=100&offset='+offset+'&fields=_embedded.items.name,_embedded.items.type,_embedded.total');const embedded=page._embedded||{},items=embedded.items||[];all.push(...items.filter(x=>x.type==='file'&&(x.name==='names-database.json'||/^names-(?:pending-|\d{4}-\d{2}-\d{2}\.json)/.test(x.name))));offset+=items.length;if(!items.length||offset>=(embedded.total||0))break;if(offset>1000)throw Error('Слишком много копий; требуется ручная проверка');}while(true);if(!all.length){if(!silent)ui('На Яндекс Диске пока нет резервных копий.');return;}const local=await readNames(),merged={...local};let added=0,conflicts=0;for(const f of all){stage='скачивание '+f.name;const v=await download(dir+'/'+f.name);for(const [k,val] of Object.entries(v.names)){if(!/^[a-f0-9]{64}$/i.test(k)||typeof val!=='string')throw Error('Некорректная запись: '+f.name);if(!Object.prototype.hasOwnProperty.call(merged,k)){merged[k]=val;added++}else if(merged[k]!==val)conflicts++;}}if(added){stage='сохранение локальных названий';await writeNames(merged);mark()}if(!silent||added)ui('Автовосстановление: проверено файлов '+all.length+', добавлено названий '+added+', конфликтов '+conflicts+' (оставлены локальные).'+(added?' Для отображения названий заново загрузите изображения.':''));}catch(e){ui('Автовосстановление не завершено на этапе «'+stage+'»: '+e.message+'. Локальная база не изменена. Можно использовать импорт JSON.',true)}finally{busy=false;}}

/* A CORS-safe cloud index: names are metadata of private folders, not downloadable JSON. */
const validNameKey=k=>/^[a-f0-9]{64}$/i.test(k);
const indexPath=k=>indexDir+'/'+k;
async function ensureIndexDir(){
  await ensureDir();
  try{await api('resources?path='+encodeURIComponent(indexDir),'PUT')}catch(e){if(e.status!==409)throw e;}
}
async function listNameIndex(){
  const names={},invalid=[];
  let offset=0;
  while(true){
    const endpoint='resources?path='+encodeURIComponent(indexDir)+'&limit=100&offset='+offset+'&fields=_embedded.items.name,_embedded.items.type,_embedded.items.custom_properties,_embedded.total';
    let page;
    try{page=await api(endpoint)}catch(e){if(e.status===404&&offset===0)return {names,invalid};throw e;}
    const embedded=page._embedded||{},items=embedded.items||[];
    for(const entry of items){
      if(entry.type!=='dir'||!validNameKey(entry.name))continue;
      let title=entry.custom_properties?.title;
      if(typeof title!=='string'||!title.trim()){
        const resource=await api('resources?path='+encodeURIComponent(indexPath(entry.name))+'&fields=custom_properties');
        title=resource.custom_properties?.title;
      }
      if(typeof title==='string'&&title.trim())names[entry.name]=title;
      else invalid.push(entry.name);
    }
    offset+=items.length;
    if(!items.length||offset>=(embedded.total||0))break;
    if(offset>50000)throw Error('Превышено ограничение списка облачных названий');
  }
  return {names,invalid};
}
async function putIndexName(key,title,expected){
  if(!validNameKey(key)||typeof title!=='string'||!title.trim())throw Error('Неверный ключ или название');
  if(JSON.stringify({title}).length>1000)throw Error('Слишком длинное название для метаданных Яндекс Диска');
  const path=indexPath(key);
  try{await api('resources?path='+encodeURIComponent(path),'PUT')}catch(e){if(e.status!==409)throw e;}
  const existing=await api('resources?path='+encodeURIComponent(path)+'&fields=custom_properties');
  const previous=existing.custom_properties?.title;
  if(expected!==undefined&&previous!==expected)throw Error('Название на Диске изменилось. Повторите сверку.');
  if(expected===undefined&&typeof previous==='string'&&previous.trim()&&previous!==title)return false;
  await api('resources?path='+encodeURIComponent(path),'PATCH',{custom_properties:{title}});
  const confirmed=await api('resources?path='+encodeURIComponent(path)+'&fields=custom_properties');
  if(confirmed.custom_properties?.title!==title)throw Error('Яндекс Диск не подтвердил запись метаданных');
  return true;
}
function showNameConflicts(pairs){
 const panel=$id('ydNameConflicts');if(!panel)return;
 panel.replaceChildren();
 for(const [key,local,remote] of pairs){
  const row=document.createElement('div');row.className='panel';panel.append(row);
  const title=document.createElement('p');title.textContent='На устройстве — '+local+' · На Диске — '+remote;row.append(title);
  for(const [label,useLocal] of [['Оставить с устройства',true],['Взять с Диска',false]]){
   const b=document.createElement('button');b.textContent=label;row.append(b);
   b.onclick=async()=>{
    if(indexBusy||!token()||!confirm('Оставить название «'+(useLocal?local:remote)+'» в обеих копиях?'))return;
    indexBusy=true;
    try{
     if((await readNames())[key]!==local)throw Error('Локальное название изменилось. Повторите сверку.');
     if(useLocal)await putIndexName(key,local,remote);
     else{
      const latest=await api('resources?path='+encodeURIComponent(indexPath(key))+'&fields=custom_properties');
      if(latest.custom_properties?.title!==remote||(await readNames())[key]!==local)throw Error('Название изменилось. Повторите сверку.');
      await writeNames({[key]:remote});
     }
     row.remove();mark();
    }catch(e){ui(e.message,true)}
    finally{indexBusy=false}
   };
  }
 }
}

async function syncNameIndex(silent=false){
  if(indexBusy)return indexBoot;
  if(!token()){if(!silent)state();return;}
  indexBusy=true;
  const started=lastChange;
  const task=(async()=>{
    let stage='создание облачного индекса';
    try{
      if(!silent)ui('Синхронизация названий через API Яндекс Диска…');
      await ensureIndexDir();
      stage='чтение метаданных';
      const remote=await listNameIndex();
      const local=await readNames(),merged={...local};
      let recovered=0,uploaded=0,conflicts=0;const pairs=[],additions={};
      for(const [key,title] of Object.entries(remote.names)){
        if(!Object.prototype.hasOwnProperty.call(merged,key)){merged[key]=title;additions[key]=title;recovered++;}
        else if(merged[key]!==title){conflicts++;pairs.push([key,merged[key],title])}
      }
      if(recovered){stage='восстановление локальных названий';await writeNames(additions);}
      for(const [key,title] of Object.entries(merged)){
        if(!validNameKey(key)||typeof title!=='string'||!title.trim())continue;
        if(!Object.prototype.hasOwnProperty.call(remote.names,key)){
          stage='запись метаданных ('+(uploaded+1)+')';
          if(await putIndexName(key,title))uploaded++;
          else conflicts++;
        }
      }
      const savedAt=Date.now();
      showNameConflicts(pairs);
      dirty=!!(conflicts||remote.invalid.length||lastChange!==started);
      if(!dirty){lastOk=savedAt;lastChange=savedAt;localStorage.setItem('ydNamesBackupAt',String(lastOk))}
      else lastChange=Math.max(lastChange,lastOk+1,savedAt);
      localStorage.setItem('ydNamesChangedAt',String(lastChange));


      ui((dirty?'Сверка не завершена. ':'Облачный индекс готов. ')+'Названий в базе: '+Object.keys(merged).length+'. Восстановлено: '+recovered+'. Добавлено на Диск: '+uploaded+'. Конфликтов: '+conflicts+'.'+(recovered?' Перезагрузите изображения, чтобы увидеть восстановленные названия.':'')+(remote.invalid.length?' Незавершённых записей: '+remote.invalid.length+'.':''),Boolean(conflicts||remote.invalid.length));
    }catch(e){
      dirty=true;
      ui('Облачный индекс: ошибка на этапе «'+stage+'» — '+e.message+'. Локальные названия не удалены. Старые JSON-копии не затронуты.',true);
    }finally{indexBusy=false;}
  })();
  indexBoot=task;
  return task;
}
async function restoreFromFiles(files){if(!files||!files.length)return;try{const merged=await readNames();let added=0,conflicts=0,filesRead=0;for(const file of files){if(file.size>10*1024*1024)throw Error('Файл слишком большой: '+file.name);let v;try{v=JSON.parse(await file.text())}catch(e){throw Error('Некорректный JSON: '+file.name)}if(v.format!=='ozon-ai-names'||v.version!==1||!v.names||typeof v.names!=='object'||Array.isArray(v.names))throw Error('Неверный формат копии: '+file.name);for(const [key,value] of Object.entries(v.names)){if(!/^[a-f0-9]{64}$/i.test(key)||typeof value!=='string')throw Error('Некорректная запись в '+file.name);if(!Object.prototype.hasOwnProperty.call(merged,key)){merged[key]=value;added++}else if(merged[key]!==value)conflicts++;}filesRead++;}if(added){await writeNames(merged);mark()}ui('Импортировано файлов: '+filesRead+'. Добавлено названий: '+added+'. Сохранено существующих: '+(Object.keys(merged).length-added)+'. Конфликтов (оставлены локальные): '+conflicts+'. '+(added?'Нажмите «Синхронизировать названия», чтобы добавить записи в облачный индекс.':'Изменений нет.'));}catch(e){ui('Ошибка импорта: '+e.message+'. Уже обработанные файлы не записаны в базу.',true)}}
async function testConnection(){if(!token())return state();const path=dir+'/connection-test.txt';let stage='подготовка';try{ui('Проверяем соединение с Яндекс Диском…');stage='создание папки';await ensureDir();stage='получение ссылки загрузки';const u=await api('resources/upload?path='+encodeURIComponent(path)+'&overwrite=true');if(!u.href||new URL(u.href).protocol!=='https:')throw Error('Некорректная ссылка загрузки');stage='загрузка тестового файла ('+new URL(u.href).hostname+')';let response;try{response=await fetch(u.href,{method:'PUT',body:'ozon-connection-test',credentials:'omit',signal:AbortSignal.timeout(30000)})}catch(e){throw Error('Сетевой сбой или CORS: '+e.message)}if(!response.ok)throw Error('HTTP '+response.status);stage='проверка файла';await api('resources?path='+encodeURIComponent(path));ui('Тест: загрузка на Яндекс Диск работает. Скачивание старой копии по-прежнему требует отдельной проверки.');}catch(e){ui('Тест: ошибка на этапе «'+stage+'» — '+e.message,true)}finally{try{await api('resources?path='+encodeURIComponent(path),'DELETE')}catch(e){/* Не затрагиваем базу названий. */}}}
function mount(){let target=$id('backupStatus')?.parentElement||document.querySelector('main');if(!target)return;let block=document.createElement('div');block.className='panel';block.innerHTML='<h3>Яндекс Диск — база названий ИИ</h3><p id="ydNamesBackupStatus" role="status">Проверяем…</p><div id="ydNameConflicts" aria-live="polite"></div><button id="ydNamesSave">Синхронизировать названия</button><button id="ydNamesRestore">Восстановить названия</button><button id="ydNamesImport">Импорт JSON-копий</button><input id="ydNamesImportFiles" type="file" accept=".json,application/json" multiple style="display:none"><button id="ydNamesTestConnection">Проверить загрузку на Диск</button><details><summary>Старое резервное копирование JSON</summary><button id="ydNamesLegacyBackup">Создать отдельную JSON-копию</button></details><small>Автоматическая синхронизация через приватные метаданные Яндекс Диска при запуске и после изменений. Работает без скачивания файлов и без публичных ссылок. Существующие JSON-копии сохранены. Для первого переноса старых названий при необходимости используйте «Импорт JSON-копий». Картинки и токены не загружаются.</small>';target.append(block);$id('ydNamesSave').onclick=()=>syncNameIndex(false);$id('ydNamesRestore').onclick=()=>syncNameIndex(false);$id('ydNamesLegacyBackup').onclick=()=>save(true);$id('ydNamesImport').onclick=()=>$id('ydNamesImportFiles').click();$id('ydNamesImportFiles').onchange=async e=>{await restoreFromFiles(Array.from(e.target.files||[]));e.target.value='';};$id('ydNamesTestConnection').onclick=testConnection;state();}
function mark(){dirty=true;lastChange=Date.now();localStorage.setItem('ydNamesChangedAt',String(lastChange));if(syncTimer)clearTimeout(syncTimer);syncTimer=setTimeout(()=>syncNameIndex(true),15000);state();}
function hook(){if(typeof aiNameDB==='undefined')return;const original=aiNameDB.put;aiNameDB.put=async function(...args){const result=await original.apply(this,args);mark();return result;};const oldGet=aiNameDB.get;aiNameDB.get=async function(...args){await indexBoot;return oldGet.apply(this,args);};}
document.addEventListener('DOMContentLoaded',()=>{mount();hook();if(lastChange>lastOk)dirty=true;state();indexBoot=syncNameIndex(true)||Promise.resolve();setInterval(()=>syncNameIndex(true),300000);});
})();
