/* Sticker sheet layout: browser-only port of the user's Telegram/Pillow workflow. */
(()=>{
'use strict';
const PAGE=[210,297], DEFAULT_DPI=400, DPI_VALUES=[300,360,400,600];
function validDpi(value){return DPI_VALUES.includes(Number(value))?Number(value):DEFAULT_DPI}
function readDpi(key){try{return validDpi(localStorage.getItem(key))}catch{return DEFAULT_DPI}}
function manualDpi(){return readDpi('stickerPrintDpi')}
const modes=[
['66×91 мм',66,91,3,3,2,.1],
['67×96 мм',67,96,3,3,2,.1],
['58×40 мм — штрихкод + товар',58,40,0,0,2,.1,'second'],
['66×91 мм — линии реза',66,91,3,3,2,.1,'black',.1],
['58×40 мм — разные наклейки Ozon',58,40,0,0,2,1,'multiple'],
['80×80 мм — 3×2',80,80,3,2,2,.1],
['50×75 мм — без линий',50,75,3,3,2.5,.1],
['50×75 мм — линии реза',50,75,3,3,2.5,.1,'black',.1],
['58×58 мм — без линий',58,58,5,3,2,.4],
['58×58 мм — чёрные линии',58,58,5,3,2,.4,'black',.12],
['58×58 мм — белые линии',58,58,5,3,2,.4,'white',.12],
['100×70 мм — поворот 90°, белые линии',100,70,4,2,2.5,0,'white',.05,90],
['100×70 мм — поворот 90°, чёрные линии',100,70,4,2,2.5,0,'black',.04,90]
];
const $=id=>document.getElementById(id);
let results=[],busy=false,cutOverrides={},cutUnlocked=null,mixedCounts=[],manualState=null,selectedSlot=null;
const px=(mm,dpi=DEFAULT_DPI)=>Math.trunc(mm*(dpi/25.4));
const ORIGINAL_MODE_COUNT=modes.length;
const CUSTOM_STORE_KEY='stickerCustomModes:v1';
let customModes=[],editingCustomId=null;
function validateCustom(raw){
if(!raw||typeof raw!=='object')throw Error('Некорректный режим');
const number=(v,label,min,max)=>{if(v===null||v===undefined||String(v).trim()==='')throw Error('Укажите '+label);const n=Number(v);if(!Number.isFinite(n)||n<min||n>max)throw Error(label+': допускается от '+min+' до '+max);return n};
const w=number(raw.w,'ширину',1,210),h=number(raw.h,'высоту',1,297);
const border=number(raw.border,'поля',0,30),gap=number(raw.gap,'промежуток',0,30);
const cut=raw.cut;if(cut!=='black'&&cut!=='gap')throw Error('Выберите режим реза');
const thickness=cut==='black'?number(raw.thickness,'толщину линии',0.01,2):0;
const rotate=Number(raw.rotate);if(rotate!==0&&rotate!==90)throw Error('Поворот может быть только 0 или 90 градусов');
const rows=number(raw.rows,'число рядов',0,100),cols=number(raw.cols,'число столбцов',0,100);
if(!Number.isInteger(rows)||!Number.isInteger(cols)||Boolean(rows)!==Boolean(cols))throw Error('Укажите оба значения сетки либо оставьте оба равными 0 (автоматически)');
const fitCols=cols||Math.floor((PAGE[0]-2*border+gap)/(w+gap));
const fitRows=rows||Math.floor((PAGE[1]-2*border+gap)/(h+gap));
if(fitCols<1||fitRows<1)throw Error('Наклейка с выбранными полями не помещается на А4');
const gridW=fitCols*w+(fitCols-1)*gap,gridH=fitRows*h+(fitRows-1)*gap;
if(gridW+2*border>PAGE[0]+1e-8||gridH+2*border>PAGE[1]+1e-8)throw Error('Сетка не помещается на А4 с заданными полями');
if(fitRows*fitCols>500)throw Error('Слишком много наклеек на листе (максимум 500). Увеличьте размер или промежуток');
return {id:String(raw.id||''),name:String(raw.name||'').trim().slice(0,70),w,h,rows,cols,border,gap,cut,thickness,rotate,fitRows,fitCols};
}
function customLabel(c){return (c.name?c.name+' · ':'')+c.w+'×'+c.h+' мм — '+(c.cut==='black'?'чёрная линия':'без линий, белый промежуток');}
function customTuple(c){return [customLabel(c),c.w,c.h,c.rows,c.cols,c.border,c.gap,c.cut==='black'?'black':undefined,c.cut==='black'?c.thickness:undefined,c.rotate];}
function reloadCustomModes(){
cutUnlocked=null;
modes.splice(ORIGINAL_MODE_COUNT);
for(const c of customModes)modes.push(customTuple(c));
for(const k of Object.keys(cutOverrides))if(Number(k)>=ORIGINAL_MODE_COUNT)delete cutOverrides[k];
}
function customModeSelected(){
const i=Number($('stickerFormat').value);return i>=ORIGINAL_MODE_COUNT?customModes[i-ORIGINAL_MODE_COUNT]||null:null;
}
function populateStickerModes(selected=0){
reloadCustomModes();
const select=$('stickerFormat');if(!select)return;
select.replaceChildren();
const base=document.createElement('optgroup');base.label='Стандартные режимы';
const own=document.createElement('optgroup');own.label='Мои режимы';
modes.forEach((m,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=(i>=ORIGINAL_MODE_COUNT?'★ ':'')+m[0];(i<ORIGINAL_MODE_COUNT?base:own).append(o);});
select.append(base);if(customModes.length)select.append(own);
select.value=String(Math.max(0,Math.min(modes.length-1,selected)));
stickerChanged();
}
function loadCustomModes(){
try{
const saved=JSON.parse(localStorage.getItem(CUSTOM_STORE_KEY)||'[]');
if(Array.isArray(saved)){for(const entry of saved.slice(0,100)){try{
const value=validateCustom(entry);
if(value.id&&!customModes.some(x=>x.id===value.id))customModes.push(value);
}catch(e){console.warn('Пропущен некорректный режим наклеек:',e.message);}}}
}catch(e){console.warn('Не удалось прочитать свои режимы:',e)}
}
function stickerCustomFormRead(){
return validateCustom({
id:editingCustomId||'',
name:$('stickerCustomName').value,
w:$('stickerCustomW').value,
h:$('stickerCustomH').value,
cut:$('stickerCustomCut').value,
gap:$('stickerCustomGap').value,
border:$('stickerCustomBorder').value,
thickness:$('stickerCustomThickness').value,
rows:$('stickerCustomRows').value,
cols:$('stickerCustomCols').value,
rotate:$('stickerCustomRotate').value
});
}
window.stickerCustomPreview=()=>{
const out=$('stickerCustomPreview');if(!out)return;
try{
const c=stickerCustomFormRead();
out.textContent='Предпросмотр: '+c.fitRows+' рядов × '+c.fitCols+' столбцов = '+(c.fitRows*c.fitCols)+' наклеек на А4. '+(c.cut==='black'?'Чёрные линии '+c.thickness+' мм.':'Без линий; белый промежуток '+c.gap+' мм.');
out.style.color='';
}catch(e){out.textContent='Проверка: '+e.message;out.style.color='#e8a08e';}
};
window.stickerCustomCutChanged=()=>{
const black=$('stickerCustomCut').value==='black';
$('stickerCustomThicknessWrap').hidden=!black;
const gap=$('stickerCustomGap');
if(black&&gap.value==='2')gap.value='0';
else if(!black&&gap.value==='0')gap.value='2';
stickerCustomPreview();
};
function stickerCustomButtons(){
const own=!!customModeSelected();
$('stickerCustomActions').hidden=!own;
$('stickerEditCustom').hidden=!own;
$('stickerDeleteCustom').hidden=!own;
}
window.stickerEditCustomMode=()=>{
const c=customModeSelected();if(!c)return;
editingCustomId=c.id;$('stickerCancelCustom').hidden=false;
for(const [field,value] of [['Name',c.name],['W',c.w],['H',c.h],['Cut',c.cut],['Gap',c.gap],['Border',c.border],['Thickness',c.thickness||0.12],['Rotate',c.rotate],['Rows',c.rows],['Cols',c.cols]]){
$('stickerCustom'+field).value=String(value);
}
$('stickerCustomEditor').open=true;
$('stickerCustomThicknessWrap').hidden=c.cut!=='black';
$('stickerCustomMessage').textContent='Редактирование режима: '+customLabel(c)+'. После сохранения он обновится в списке.';
stickerCustomPreview();
};
window.stickerCancelCustomMode=()=>{editingCustomId=null;$('stickerCancelCustom').hidden=true;$('stickerCustomMessage').textContent='Редактирование отменено. Для добавления нового режима заполните размеры.';};
window.stickerSaveCustom=()=>{
if(busy)return;
try{
const c=stickerCustomFormRead();
if(editingCustomId){
const idx=customModes.findIndex(x=>x.id===editingCustomId);
if(idx<0)throw Error('Режим для редактирования не найден');
customModes[idx]=c;
}else{
if(customModes.length>=100)throw Error('Можно создать не более 100 своих режимов');
c.id=crypto.randomUUID();
customModes.push(c);
}
localStorage.setItem(CUSTOM_STORE_KEY,JSON.stringify(customModes.map(({fitRows,fitCols,...rest})=>rest)));
const index=customModes.findIndex(x=>x.id===c.id);
editingCustomId=null;$('stickerCancelCustom').hidden=true;
populateStickerModes(ORIGINAL_MODE_COUNT+index);
$('stickerCustomMessage').textContent='✓ Режим сохранён: '+customLabel(c)+'. Его можно выбрать в списке сверху.';
}catch(e){$('stickerCustomMessage').textContent='Ошибка сохранения: '+e.message;}
};
window.stickerDeleteCustomMode=()=>{
if(busy)return;
const current=customModeSelected();if(!current)return;
if(!confirm('Удалить собственный режим «'+customLabel(current)+'»? Стандартные режимы не затрагиваются.'))return;
const nextModes=customModes.filter(x=>x.id!==current.id);
try{localStorage.setItem(CUSTOM_STORE_KEY,JSON.stringify(nextModes.map(({fitRows,fitCols,...rest})=>rest)));}catch(e){$('stickerCustomMessage').textContent='Ошибка удаления: '+e.message;return;}
customModes=nextModes;
editingCustomId=null;$('stickerCancelCustom').hidden=true;
populateStickerModes(0);
$('stickerCustomMessage').textContent='Режим удалён. Все стандартные режимы сохранены.';
};

function cfg(){
const index=Number($('stickerFormat').value)||0,m=modes[index];
const [title,w,h,rr,cc,min,spacing,line,thickness,rotate]=m;
let rows=rr,cols=cc;
if(!rows){cols=Math.floor((PAGE[0]-2*min+(index>=ORIGINAL_MODE_COUNT?spacing:0))/(w+spacing));rows=Math.floor((PAGE[1]-2*min+(index>=ORIGINAL_MODE_COUNT?spacing:0))/(h+spacing));}
const tw=cols*w+(cols-1)*spacing,th=rows*h+(rows-1)*spacing;
const border=Math.max(min,Math.min((PAGE[0]-tw)/2,(PAGE[1]-th)/2));
const override=cutOverrides[index],custom=index>=ORIGINAL_MODE_COUNT;return {title,w,h,rows,cols,border,spacing,dpi:manualDpi(),line:override?.line??line,thickness:override?.thickness??thickness,rotate,tw,th,custom,borderX:custom?(PAGE[0]-tw)/2:border,borderY:custom?(PAGE[1]-th)/2:border,second:line==='second',multiple:line==='multiple'};
}
function info(c){return c.rows+' × '+c.cols+' = '+(c.rows*c.cols)+' наклеек на листе · '+c.w+'×'+c.h+' мм'+(c.custom?' · '+(c.line==='black'?'чёрная линия '+c.thickness+' мм':'белый промежуток '+c.spacing+' мм'):'');}
function stickerDpiUi(){const dpi=manualDpi();$('stickerDpi').value=String(dpi);$('stickerDpiInfo').textContent=px(210,dpi)+' × '+px(297,dpi)+' px · А4'}
window.stickerDpiChanged=()=>{if(busy){stickerDpiUi();return}try{localStorage.setItem('stickerPrintDpi',String(validDpi($('stickerDpi').value)));if(typeof scheduleAutoBackup==='function')scheduleAutoBackup();$('stickerStatus').textContent='Разрешение изменено. Уже готовые листы не изменены; для нового качества создайте их заново.'}catch(e){$('stickerStatus').textContent=e.message}stickerDpiUi()};
window.stickerChanged=()=>{stickerDpiUi();
const index=Number($('stickerFormat').value)||0;if(cutUnlocked!==index)cutUnlocked=null;const c=cfg();const selected=customModeSelected();if(editingCustomId&&editingCustomId!==selected?.id){editingCustomId=null;$('stickerCancelCustom').hidden=true;$('stickerCustomMessage').textContent='Редактирование предыдущего режима отменено.';}$('stickerModeInfo').textContent=info(c);if(!$('stickerMixed').checked){$('stickerManual').hidden=true;$('stickerManual').open=false;}$('stickerSecondWrap').hidden=$('stickerMixed').checked||!c.second;
stickerInputMode(c);stickerLineUi();stickerCustomButtons();
};
function lineModeIndex(){return Number($('stickerFormat').value)||0;}
function stickerLineUi(){
 const index=lineModeIndex(),c=cfg(),base=modes[index],allowed=index<ORIGINAL_MODE_COUNT||!!base[8],unlocked=allowed&&cutUnlocked===index,changed=Object.hasOwn(cutOverrides,index),hasLines=!!c.thickness;
 const controls=$('stickerLineControls'),unlock=$('stickerUnlock');if(!controls)return;
 unlock.hidden=!allowed||unlocked;controls.hidden=!unlocked;
 $('stickerLockLines').hidden=!unlocked;
 $('stickerLineThickness').value=hasLines?c.thickness:(base[8]||0.1);
 $('stickerLineColor').value=hasLines?(c.line==='white'?'white':'black'):'none';
 $('stickerLineThickness').disabled=!hasLines;
 $('stickerResetLineButton').disabled=!changed;
 $('stickerLineInfo').textContent=(hasLines?'Линия: '+(c.line==='white'?'белая':'чёрная')+' · '+String(c.thickness).replace('.',',')+' мм':'Без линий реза')+(changed?' · изменено на текущий сеанс':' · стандарт')+(allowed?(unlocked?' · разблокировано':' · заблокировано'):' · измените собственный режим в его редакторе');
 $('stickerLineSummary').textContent=(hasLines?(c.line==='white'?'Белая':'Чёрная')+' · '+String(c.thickness).replace('.',',')+' мм':'Без линий')+(changed?' · изменено':'')+(unlocked?' · 🔓':' · 🔒');
}
window.stickerUnlockLines=()=>{
 if(busy)return;const index=lineModeIndex(),base=modes[index];if(index>=ORIGINAL_MODE_COUNT&&!base[8])return;
 if(!confirm('Разблокировать линии реза выбранного режима? Изменения действуют до перезагрузки страницы. Размеры, поля, промежутки и сетка останутся прежними.'))return;
 const answer=prompt('Для подтверждения введите слово РЕЗКА');
 if(answer!=='РЕЗКА')return;
 cutUnlocked=index;stickerLineUi();
};
window.stickerLockLines=()=>{cutUnlocked=null;stickerLineUi()};
window.stickerLineChange=()=>{
 const index=lineModeIndex();if(busy||cutUnlocked!==index){stickerLineUi();return}
 const line=$('stickerLineColor').value,thickness=Number($('stickerLineThickness').value);
 if(!['none','black','white'].includes(line)||line!=='none'&&(!Number.isFinite(thickness)||thickness<0.01||thickness>2)){alert('Толщина линии должна быть от 0,01 до 2 мм.');stickerLineUi();return}
 cutOverrides[index]={line,thickness:line==='none'?0:thickness};
 stickerLineUi();$('stickerLineNotice').textContent='Настройки применены к новым листам. Уже созданные PNG не меняются — при необходимости создайте листы заново.';
};
window.stickerResetLines=()=>{
 const index=lineModeIndex();if(busy||cutUnlocked!==index)return;
 if(!confirm('Вернуть стандартные линии реза для выбранного режима?'))return;
 delete cutOverrides[index];cutUnlocked=null;stickerLineUi();$('stickerLineNotice').textContent='Стандарт восстановлен. Для изменения уже созданных PNG сформируйте листы заново.';
};
function stickerInputMode(c=cfg()){
 const mixed=$('stickerMixed').checked,separate=$('stickerSeparate').checked,files=$('stickerFiles').files||[];
 $('stickerFiles').multiple=mixed||separate||c.multiple;
 $('stickerSecondWrap').hidden=mixed||!c.second;
 const n=files.length,plan=$('stickerBatchPlan');plan.hidden=!separate;
 if(separate){plan.textContent=n?n+' эскизов → '+n+' листов А4 · '+n*c.rows*c.cols+' наклеек'+(c.second?' (последняя наклейка каждого листа — общее второе изображение)':''):'Выберите несколько эскизов. Каждый займёт отдельный лист А4.'}
 $('stickerFilesInfo').textContent=n?('Загружено изображений: '+n):separate?'Выберите несколько изображений.':mixed?'Загрузите изображения и задайте количество каждого.':c.multiple?'Можно загрузить несколько разных изображений.':'Выберите одно изображение.';
 if(!mixed&&!separate&&!c.multiple&&n>1)$('stickerFilesInfo').textContent+=' · Выберите один файл или включите отдельные листы.';
}
window.stickerSeparateChanged=()=>{
 if(busy)return;
 if($('stickerSeparate').checked)$('stickerMixed').checked=false;
 stickerChanged();stickerFilesChanged();
};
window.stickerMixedChanged=()=>{
 if(busy)return;
 if($('stickerMixed').checked)$('stickerSeparate').checked=false;
 stickerChanged();stickerFilesChanged();
 if(!$('stickerMixed').checked){$('stickerManual').hidden=true;$('stickerManual').open=false;}else if(manualState){renderManual();}
};
let stickerThumbUrls=[];
function stickerClearThumbs(){for(const url of stickerThumbUrls)URL.revokeObjectURL(url);stickerThumbUrls=[];$('stickerThumbs').replaceChildren();}
window.stickerFilesChanged=()=>{
stickerClearThumbs();
const files=Array.from($('stickerFiles').files||[]),mixed=$('stickerMixed').checked;
mixedCounts=files.map(()=>1);
stickerInputMode();
for(const file of files){
const url=URL.createObjectURL(file);stickerThumbUrls.push(url);
const tile=document.createElement('div');tile.style='width:108px;max-width:calc(50% - 6px);background:#292d39;border:1px solid #41475a;border-radius:10px;padding:6px;overflow:hidden';
const im=document.createElement('img');im.src=url;im.alt=file.name;im.style='width:100%;height:90px;object-fit:contain;display:block;border-radius:5px;background:#fff';
const name=document.createElement('div');name.textContent=file.name;name.title=file.name;name.style='font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:5px;color:#eef0fa';
tile.append(im,name);
if(mixed){
const label=document.createElement('label');label.textContent='Штук:';label.style='font-size:12px;padding:4px 0';
const qty=document.createElement('input');qty.type='number';qty.min='1';qty.max='999';qty.step='1';qty.value='1';qty.style='width:90%;min-height:36px;margin:2px 0';
const index=Array.from($('stickerFiles').files).indexOf(file);
qty.onchange=()=>{const v=Number(qty.value);if(!Number.isSafeInteger(v)||v<1||v>999){qty.value=String(mixedCounts[index]);return;}mixedCounts[index]=v;};
label.append(qty);tile.append(label);
}
$('stickerThumbs').append(tile);
}
};
function clearResults(){manualState=null;selectedSlot=null;$('stickerManual').hidden=true;$('stickerManualPages').replaceChildren();for(const r of results){URL.revokeObjectURL(r.url);if(r.previewUrl)URL.revokeObjectURL(r.previewUrl)}results=[];$('stickerResults').replaceChildren();$('stickerShareStatus').textContent='';stickerBatchSaveUi();}
window.stickerClear=()=>{if(busy)return;clearResults();stickerClearThumbs();mixedCounts=[];$('stickerFiles').value='';$('stickerSecond').value='';$('stickerStatus').textContent='';stickerChanged();};
function loadImage(file){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),im=new Image();im.onload=()=>{URL.revokeObjectURL(url);resolve(im)};im.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Не удалось открыть '+file.name))};im.src=url;});}
function canvasPage(page=PAGE,dpi=DEFAULT_DPI){const c=document.createElement('canvas');c.width=px(page[0],dpi);c.height=px(page[1],dpi);const x=c.getContext('2d',{alpha:false});x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.imageSmoothingEnabled=true;x.imageSmoothingQuality='high';return [c,x];}
function paste(x,im,c,row,col){
const p=mm=>px(mm,c.dpi),iw=p(c.w),ih=p(c.h),gap=p(c.spacing),borderX=p(c.borderX??c.border),borderY=p(c.borderY??c.border),left=borderX+col*(iw+gap),top=borderY+row*(ih+gap);
if(c.rotate){x.save();x.translate(left+iw/2,top+ih/2);x.rotate(c.rotate*Math.PI/180);x.drawImage(im,-ih/2,-iw/2,ih,iw);x.restore();}
else x.drawImage(im,left,top,iw,ih);
}
function lines(x,c,canvas){
if(!c.thickness)return;
const p=mm=>px(mm,c.dpi),iw=p(c.w),ih=p(c.h),gap=p(c.spacing),b=p(c.border);
const thick=Math.max(1,Math.round(c.thickness*c.dpi/25.4));
x.fillStyle=c.line;
if(c.custom){const x0=p(c.borderX),y0=p(c.borderY),gridW=c.cols*iw+(c.cols-1)*gap,gridH=c.rows*ih+(c.rows-1)*gap;
for(let col=0;col<=c.cols;col++)x.fillRect(x0+col*(iw+gap),y0,thick,gridH);
for(let row=0;row<=c.rows;row++)x.fillRect(x0,y0+row*(ih+gap),gridW,thick);
return;}
for(let col=0;col<=c.cols;col++){const xx=b+col*(iw+gap);x.fillRect(xx,b,thick,canvas.height-2*b);}
for(let row=0;row<=c.rows;row++){const yy=b+row*(ih+gap);x.fillRect(b,yy,canvas.width-2*b,thick);}
}
// Write actual print density to the PNG pHYs chunk without re-encoding pixels.
function pngCrc(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0}
async function pngDensity(source,dpi){
 const chunk=new Uint8Array(21),v=new DataView(chunk.buffer),ppm=Math.round(dpi/0.0254);
 v.setUint32(0,9);chunk.set([112,72,89,115],4);v.setUint32(8,ppm);v.setUint32(12,ppm);chunk[16]=1;v.setUint32(17,pngCrc(chunk.subarray(4,17)));
 const parts=[source.slice(0,8)];let pos=8,inserted=false;
 while(pos+8<=source.size){
  const h=new DataView(await source.slice(pos,pos+8).arrayBuffer()),n=h.getUint32(0),type=h.getUint32(4),end=pos+12+n;
  if(end>source.size)throw Error('Повреждён PNG');
  if(type===0x49444154){if(!inserted)throw Error('Нет заголовка PNG');parts.push(source.slice(pos));return new Blob(parts,{type:'image/png'})}
  if(type!==0x70485973)parts.push(source.slice(pos,end));
  if(type===0x49484452){parts.push(chunk);inserted=true}
  pos=end;
 }
 throw Error('Нет данных PNG');
}
async function blob(c,dpi){const b=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Не удалось создать PNG')),'image/png'));return pngDensity(b,dpi)}
function downloadSticker(r){const a=document.createElement('a');a.href=r.url;a.download=r.name;document.body.append(a);a.click();a.remove()}
async function saveResult(r){
 if(busy)return;
 const file=new File([r.blob],r.name,{type:'image/png'});
 if(navigator.canShare&&navigator.share&&navigator.canShare({files:[file]})){
  try{await navigator.share({files:[file]});return;}catch(e){if(e.name==='AbortError')return;}
 }
 downloadSticker(r);
}
const SHARE_COUNT_LIMIT=10,SHARE_BYTES_LIMIT=50*1024*1024;
function stickerShareLimit(rows){
 const bytes=rows.reduce((n,r)=>n+r.blob.size,0);
 return {bytes,tooLarge:rows.length>SHARE_COUNT_LIMIT||bytes>SHARE_BYTES_LIMIT};
}
function stickerBatchSaveUi(){
 const n=results.length,limit=stickerShareLimit(results);
 $('stickerBatchSave').hidden=n<2;
 $('stickerSaveAll').disabled=busy||n<2||limit.tooLarge||!navigator.share||!navigator.canShare;
 $('stickerDownloadAll').disabled=busy||n<2;
 $('stickerShareInfo').textContent=n+' PNG · '+(limit.bytes/1048576).toFixed(1)+' МБ'+(limit.tooLarge?' · превышен лимит передачи Chrome (10 файлов / 50 МБ). Сохраните все PNG.':'');
}
function stickerSaving(active){busy=active;$('stickerGenerate').disabled=active;$('stickerClearButton').disabled=active;stickerBatchSaveUi()}
window.stickerSaveAll=async()=>{
 if(busy||results.length<2)return;
 const status=$('stickerShareStatus'),rows=results.slice(),limit=stickerShareLimit(rows);
 if(limit.tooLarge){status.textContent='Партия превышает лимит браузера. Нажмите «Сохранить все PNG».';return}
 try{
  const files=rows.map(r=>new File([r.blob],r.name,{type:'image/png'}));
  if(!navigator.share||!navigator.canShare||!navigator.canShare({files})){status.textContent='Браузер не поддерживает передачу нескольких PNG. Сохраните все PNG.';return}
  stickerSaving(true);
  status.textContent='Передаём '+files.length+' файлов одним пакетом…';
  // Exactly one share call per user gesture; no sequential share dialogs.
  await navigator.share({files});
  status.textContent='Передача '+files.length+' файлов в системное меню завершена. Проверьте число страниц в Epson. Печать не подтверждена.';
 }catch(e){status.textContent=e.name==='AbortError'?'Передача отменена. Листы сохранены в программе.':'Не удалось передать пакет: '+e.message+'. Сохраните все PNG.'}
 finally{stickerSaving(false)}
};
window.stickerDownloadAll=async()=>{
 if(busy||results.length<2)return;
 const status=$('stickerShareStatus'),rows=results.slice();
 stickerSaving(true);
 let done=0;
 try{
  if(typeof window.showDirectoryPicker==='function'){
   const root=await window.showDirectoryPicker({mode:'readwrite'});
   const dirname='OzonPrint_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);
   const dir=await root.getDirectoryHandle(dirname,{create:true});
   for(const r of rows){
    const handle=await dir.getFileHandle(r.name,{create:true}),writer=await handle.createWritable();
    try{await writer.write(r.blob);await writer.close()}catch(e){try{await writer.abort()}catch{}throw e}
    if((await handle.getFile()).size!==r.blob.size)throw Error('Размер сохранённого файла не совпал: '+r.name);
    status.textContent='Сохранено '+(++done)+' / '+rows.length+' PNG';
   }
   status.textContent='Сохранено '+done+' PNG в папку '+dirname+'. Откройте Epson и выберите все изображения из неё.';
  }else{
   // Browser may require permission for multiple downloads; never claim completion.
   for(const r of rows){downloadSticker(r);done++}
   status.textContent='Запрошено '+done+' скачиваний. Разрешите несколько загрузок, если браузер спросит, и проверьте все файлы в «Загрузках».';
  }
 }catch(e){status.textContent=e.name==='AbortError'?'Сохранение отменено.':'Сохранено '+done+' из '+rows.length+'. '+e.message+'. Остальные листы доступны для отдельного скачивания.'}
 finally{stickerSaving(false)}
};

// Deterministic A4 grid from category dimensions. Never resize labels to make them fit.
function fbsGrid(r,cut='black'){
 const rw=Number(r.width)*10,rh=Number(r.height)*10,cap=Number(r.perSheet);
 const w=r.orientation==='portrait'?Math.min(rw,rh):Math.max(rw,rh),h=r.orientation==='portrait'?Math.max(rw,rh):Math.min(rw,rh);
 if(r.sheet!=='A4'||!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0||!Number.isSafeInteger(cap)||cap<2||cap>500)return null;
 // Preserve the established 70x100 mm production layout exactly.
 if(Math.abs(w-70)<.01&&Math.abs(h-100)<.01&&cap===8){
  return {w:100,h:70,rows:4,cols:2,spacing:0,border:5,borderX:5,borderY:5,line:cut,thickness:cut==='white'?.05:.04,rotate:90};
 }
 let choices=[];
 for(const rotate of [0,90]){
  const iw=rotate?h:w,ih=rotate?w:h;
  for(let cols=1;cols<=Math.min(cap,Math.floor(205/iw+1e-8));cols++){
   const rows=Math.ceil(cap/cols),tw=cols*iw,th=rows*ih;
   if(th>292+1e-8)continue;
   choices.push({w:iw,h:ih,rows,cols,spacing:0,border:0,borderX:(210-tw)/2,borderY:(297-th)/2,custom:true,line:cut,thickness:cut==='white'?.05:.04,rotate});
  }
 }
 choices.sort((a,b)=>a.rotate-b.rotate||a.rows*a.cols-b.rows*b.cols||Math.min(b.borderX,b.borderY)-Math.min(a.borderX,a.borderY)||a.cols-b.cols);
 return choices[0]||null;
}
window.stickerFbsGrid=fbsGrid;

// FBS uses the same rendering primitives without changing the layout tab.
window.stickerRenderFbs=async function(file,r,count,onPage,options={}){
 const report=typeof options.progress==='function'?options.progress:()=>{};
 const dpi=validDpi(options.dpi),fixed=options.cut!==undefined;
 if(fixed&&!(/^(white|black|#[0-9a-f]{6})$/i.test(options.cut)))throw Error('Некорректный цвет линий FBS');
 const dims={A3:[297,420],A4:[210,297],A5:[148,210],'10×15':[100,150]}[r.sheet];
 if(!dims||!Number.isSafeInteger(count)||count<1)throw Error('Неподдерживаемый формат или количество');
 const w=r.width*10,h=r.height*10,cap=r.perSheet;
 let c,page=dims.slice();
 if(cap===1){
  if((w>h)!==(page[0]>page[1]))page.reverse();
  if(w>page[0]+.01||h>page[1]+.01)throw Error('Изделие не помещается на листе');
  c={w,h,cols:1,rows:1,spacing:0,borderX:(page[0]-w)/2,borderY:(page[1]-h)/2};
 }else{
  if(r.sheet!=='A4')throw Error('Для многоместной раскладки поддерживается А4');
  const matches=modes.map((m,i)=>({m,i})).filter(({m})=>Math.abs(m[9]?m[2]-w:m[1]-w)<.01&&Math.abs(m[9]?m[1]-h:m[2]-h)<.01&&m[3]*m[4]===cap&&m[7]!=='second');
  if(fixed){
   c=fbsGrid(r,options.cut);
   if(!c)throw Error('Заданные размеры и количество не помещаются на А4 с полями 2,5 мм.');
  }else if(!matches.length){
   c=fbsGrid(r,'black');
   if(!c)throw Error('Нет подходящей раскладки А4. Проверьте размеры и количество на листе.');
  }else{
   const chosen=matches.find(v=>v.i===Number($('stickerFormat').value))||matches[0];
   const {m,i}=chosen;
   const [title,iw,ih,rows,cols,min,spacing,line,thickness,rotate]=m;
   const tw=cols*iw+(cols-1)*spacing,th=rows*ih+(rows-1)*spacing,border=Math.max(min,Math.min((210-tw)/2,(297-th)/2));
   const custom=i>=ORIGINAL_MODE_COUNT,override=cutOverrides[i];
   c={w:iw,h:ih,rows,cols,spacing,border,borderX:custom?(210-tw)/2:border,borderY:custom?(297-th)/2:border,custom,line:override?.line??line,thickness:override?.thickness??thickness,rotate};
  }
 }
 c.dpi=dpi;
 report('Декодируем оригинал…');
 const im=await loadImage(file);
 for(let offset=0;offset<count;offset+=cap){
  report('Размещаем наклейки на листе А4…');
  const [canvas,x]=canvasPage(page,dpi);
  let b;
  try{
   for(let n=0;n<Math.min(cap,count-offset);n++)paste(x,im,c,Math.floor(n/c.cols),n%c.cols);
   lines(x,c,canvas);
   report('Кодируем лист в PNG…');
   b=await blob(canvas,dpi);
  }finally{canvas.width=1;canvas.height=1;}
  await onPage(b,Math.floor(offset/cap)+1);
 }
};

// Mixed article sets use the same physical grid, paste, cut lines and PNG encoder.
window.stickerRenderMixedFbs=async function(sources,slots,r,onPage,options={}){
 const c=fbsGrid(r,options.cut||'white');if(!c||r.sheet!=='A4'||!Array.isArray(slots)||!slots.length||slots.length%r.perSheet!==0||r.perSheet>c.rows*c.cols)throw Error('Некорректная раскладка набора');
 const cap=r.perSheet,dpi=validDpi(options.dpi);c.dpi=dpi;
 for(let off=0;off<slots.length;off+=cap){
  const [canvas,ctx]=canvasPage(PAGE,dpi),decoded=new Map();let output;
  try{
   for(let n=0;n<cap;n++){const id=slots[off+n];if(id===null)continue;if(!Number.isInteger(id)||!sources[id])throw Error('Отсутствует оригинал набора');
    if(!decoded.has(id))decoded.set(id,await loadImage(sources[id]));
    paste(ctx,decoded.get(id),c,Math.floor(n/c.cols),n%c.cols);
   }
   lines(ctx,c,canvas);output=await blob(canvas,dpi);
  }finally{canvas.width=canvas.height=1;for(const im of decoded.values()){if(typeof im.close==='function')im.close();else im.src=''}}
  await onPage(output,Math.floor(off/cap)+1);
 }
};

// Batch mode: decode one source and draw one full sheet at a time.
function addStickerServer(item,r){
 const button=document.createElement('button'),status=document.createElement('p');button.textContent='Передать на сервер Epson';button.className='primary';status.setAttribute('role','status');item.append(button,status);
 button.onclick=async()=>{
  if(busy||button.disabled||!results.includes(r))return;
  const printer=window.epsonChoosePrinter('labels_a4');if(!printer)return;const raw=prompt('Количество копий А4 (принтер №'+printer+', самоклейка)','1');if(raw===null||!/^\d+$/.test(raw))return;const copies=Number(raw);if(!Number.isSafeInteger(copies)||copies<1||copies>50){status.textContent='Введите от 1 до 50 копий.';return}
  if(!confirm('Отправить '+copies+' копий на принтер №'+printer+'?'))return;
  let password=window.appSecrets.getItem('epsonWorkerLocalPassword')||prompt('Пароль администратора Worker');if(!password)return;
  button.disabled=true;let uncertain=false;
  try{
   status.textContent='Подготовка файла…';const bitmap=await createImageBitmap(r.blob),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;let jpeg;
   try{const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0);for(const q of [.98,.95,.92,.88,.84,.8,.75,.7]){jpeg=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',q));if(jpeg&&jpeg.size<=4000000)break}if(!jpeg||jpeg.size>4000000)throw Error('JPEG превышает 4 МБ без уменьшения разрешения')}finally{bitmap.close();canvas.width=canvas.height=1}
   const form=new FormData();form.append('file',jpeg,'sheet.jpg');form.append('productKind','labels_a4');form.append('copies',String(copies));form.append('postingNumber','MANUAL '+Date.now());form.append('offerId',r.name.slice(0,150));form.append('dryRun','false');
   for(;;){
   form.set('requestId',crypto.randomUUID());
    if(!results.includes(r)||!item.isConnected)throw Error('Лист изменился');
    await window.epsonVerifyRoute(form,'labels_a4',printer,password);if(!results.includes(r)||!item.isConnected)throw Error('Лист изменился');
    status.textContent='Отправляем '+copies+' копий…';uncertain=true;
    const response=await fetch('https://ozon-epson-print.purgenpurga.workers.dev/api/ozon/print',{method:'POST',headers:{Authorization:'Basic '+btoa('admin:'+password)},body:form,redirect:'error'});const body=await response.text();
    if(response.status===401&&body.trim()==='Login required'){uncertain=false;if(window.appSecrets.getItem('epsonWorkerLocalPassword')===password)window.appSecrets.removeItem('epsonWorkerLocalPassword');password=prompt('Пароль отклонён. Введите новый пароль');if(!password)throw Error('Авторизация отменена');continue}
    window.validateEpsonReply(response,JSON.parse(body),printer,true,form.get('requestId'));
    uncertain=false;status.textContent='Epson принял '+copies+' копий. Физическую печать проверьте на принтере.';button.textContent='Напечатать повторно через сервер';break;
   }
  }catch(e){status.textContent=e.message+(uncertain?' · Проверьте историю Epson перед повтором.':'')}
  finally{button.disabled=uncertain}
 };
}

async function stickerSeparateSheets(files,c,status){
 const ipp=c.rows*c.cols,second=c.second?await loadImage($('stickerSecond').files[0]):null,errors=[];
 for(const [p,file] of files.entries()){
  let canvas=null;
  try{
   status.textContent='Лист '+(p+1)+' из '+files.length+' · '+file.name;
   const im=await loadImage(file),page=canvasPage(PAGE,c.dpi),x=page[1];canvas=page[0];
   for(let n=0;n<ipp;n++)paste(x,c.second&&n===ipp-1?second:im,c,Math.floor(n/c.cols),n%c.cols);
   lines(x,c,canvas);
   const width=canvas.width,height=canvas.height;
   const b=await blob(canvas,c.dpi);
   // Use a lightweight thumbnail; keep the full-resolution PNG for saving.
   const thumb=document.createElement('canvas');thumb.width=420;thumb.height=Math.round(420*height/width);
   let previewBlob;
   try{thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);previewBlob=await new Promise(ok=>thumb.toBlob(ok,'image/jpeg',.84))}
   finally{thumb.width=thumb.height=1}
   const stem=String(file.name||'eskiz').replace(/\.[^.]+$/,'').replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,65)||'eskiz';
   const name=String(p+1).padStart(2,'0')+'_'+stem+'_A4.png',url=URL.createObjectURL(b),previewUrl=previewBlob?URL.createObjectURL(previewBlob):url;
   const r={blob:b,name,url,previewUrl:previewBlob?previewUrl:null};results.push(r);
   const item=document.createElement('div');item.className='panel';
   const preview=document.createElement('img');preview.src=previewUrl;preview.loading='lazy';preview.alt='Лист '+(p+1)+' — '+file.name;preview.style='width:100%;height:auto;max-height:420px;object-fit:contain;background:white';
   const caption=document.createElement('p');caption.textContent='Лист '+(p+1)+' · '+file.name+' · '+ipp+' наклеек · '+(b.size/1048576).toFixed(1)+' МБ · '+width+'×'+height+' px · '+c.dpi+' DPI';
   const button=document.createElement('button');button.textContent='Передать лист';button.className='primary';button.onclick=()=>saveResult(r);const dl=document.createElement('button');dl.textContent='Скачать PNG';dl.onclick=()=>{if(!busy)downloadSticker(r)};
   item.append(preview,caption,button,dl);addStickerServer(item,r);$('stickerResults').append(item);
  }catch(e){errors.push(file.name+': '+e.message)}
  finally{if(canvas){canvas.width=canvas.height=1}}
  await new Promise(ok=>setTimeout(ok,0));
 }
 stickerBatchSaveUi();
 status.textContent='Готово '+results.length+' из '+files.length+' листов А4 · '+results.length*ipp+' наклеек.'+(errors.length?' Ошибки: '+errors.join('; '):' Выберите сохранение нужных листов.');
}
window.stickerGenerate=async()=>{
if(busy)return;
const files=[...$('stickerFiles').files],c=cfg(),status=$('stickerStatus'),mixed=$('stickerMixed').checked;
const separate=$('stickerSeparate').checked;
if(!files.length){status.textContent='Выберите изображение.';return;}
if(!mixed&&!separate&&!c.multiple&&files.length>1){status.textContent='Включите «Каждый эскиз на отдельном листе» или выберите один файл.';return;}
if(separate&&files.length>30){status.textContent='Выберите до 30 эскизов за один запуск, чтобы не перегружать память телефона.';return;}
if(c.second&&!mixed&&!$('stickerSecond').files.length){status.textContent='Загрузите второе изображение.';return;}
if(c.tw>PAGE[0]||c.th>PAGE[1]){status.textContent='Выбранная сетка не помещается на А4.';return;}
busy=true;$('stickerGenerate').disabled=true;clearResults();
const locked=separate?['stickerFormat','stickerFiles','stickerSecond','stickerMixed','stickerSeparate','stickerClearButton','stickerDpi'].map(id=>$(id)):[];const oldDisabled=locked.map(e=>e.disabled);locked.forEach(e=>e.disabled=true);
try{
if(separate){await stickerSeparateSheets(files,c,status);return;}
status.textContent='Подготавливаем изображения…';
const images=await Promise.all((mixed||c.multiple?files:[files[0]]).map(loadImage));
const second=c.second&&!mixed?await loadImage($('stickerSecond').files[0]):null;
const ipp=c.rows*c.cols;
const sequence=mixed?images.flatMap((im,i)=>Array(mixedCounts[i]||1).fill(im)):images;
const pages=mixed||c.multiple?Math.ceil(sequence.length/ipp):1;
const slots=Array.from({length:pages*ipp},(_,i)=>mixed||c.multiple?(sequence[i]||null):(c.second&&i===ipp-1?second:images[0]));
manualState={slots,original:slots.slice(),c,pages,ipp};
for(let p=0;p<pages;p++){
status.textContent='Формируем лист '+(p+1)+' из '+pages+'…';
const [canvas,x]=canvasPage(PAGE,c.dpi);
for(let n=0;n<ipp;n++){
const im=manualState.slots[p*ipp+n];
if(!im)break;
paste(x,im,c,Math.floor(n/c.cols),n%c.cols);
}
lines(x,c,canvas);
const b=await blob(canvas,c.dpi),name='nakleyki_A4_'+(p+1)+'.png',url=URL.createObjectURL(b);
const r={blob:b,name,url};results.push(r);
const item=document.createElement('div');item.className='panel';
const preview=document.createElement('img');preview.src=url;preview.alt='Лист '+(p+1);preview.style='width:100%;height:auto;max-height:420px;object-fit:contain;background:white';
const caption=document.createElement('p');caption.textContent='Лист '+(p+1)+' · '+(b.size/1048576).toFixed(1)+' МБ · '+canvas.width+'×'+canvas.height+' px · '+c.dpi+' DPI';
const button=document.createElement('button');button.textContent='Передать лист';button.className='primary';button.onclick=()=>saveResult(r);const dl=document.createElement('button');dl.textContent='Скачать PNG';dl.onclick=()=>{if(!busy)downloadSticker(r)};
item.append(preview,caption,button,dl);addStickerServer(item,r);$('stickerResults').append(item);
await new Promise(resolve=>setTimeout(resolve,0));
}
stickerBatchSaveUi();
renderManual();
status.textContent='Готово: '+results.length+' лист(ов). Выберите передачу или скачивание PNG.';
}catch(e){status.textContent='Ошибка: '+e.message;}finally{busy=false;$('stickerGenerate').disabled=false;locked.forEach((e,j)=>e.disabled=oldDisabled[j]);stickerBatchSaveUi();}
};

function renderManual(){
const state=manualState,root=$('stickerManualPages');root.replaceChildren();
const enabled=$('stickerMixed').checked;
$('stickerManual').hidden=!enabled||!state;
if(!state||!enabled)return;
for(let p=0;p<state.pages;p++){
const wrap=document.createElement('div');wrap.style='width:min(100%,360px)';
const heading=document.createElement('p');heading.textContent='Лист '+(p+1);wrap.append(heading);
const grid=document.createElement('div');grid.style='display:grid;grid-template-columns:repeat('+state.c.cols+',minmax(0,1fr));gap:4px;padding:8px;border-radius:8px;background:#fff';
for(let n=0;n<state.ipp;n++){
const idx=p*state.ipp+n,im=state.slots[idx];
const cell=document.createElement('button');cell.type='button';cell.style='margin:0;padding:2px;min-width:0;min-height:44px;aspect-ratio:'+state.c.w+'/'+state.c.h+';border:2px solid '+(selectedSlot===idx?'#6558e8':'#aaa')+';background:#f2f2f2;color:#333;overflow:hidden';
cell.title='Позиция '+(n+1)+(im?' — нажмите для обмена':' — пусто');
if(im){const pic=document.createElement('img');pic.src=im.src;pic.alt='Наклейка '+(n+1);pic.style='width:100%;height:100%;object-fit:fill;display:block';cell.append(pic);}
else cell.textContent='＋';
cell.onclick=()=>manualPick(idx);grid.append(cell);
}
wrap.append(grid);root.append(wrap);
}
}
function manualPick(idx){
if(busy||!manualState)return;
if(selectedSlot===null){selectedSlot=idx;renderManual();return;}
if(selectedSlot===idx){selectedSlot=null;renderManual();return;}
const state=manualState,first=selectedSlot;selectedSlot=null;
[state.slots[first],state.slots[idx]]=[state.slots[idx],state.slots[first]];
renderManual();
updateManualPages([Math.floor(first/state.ipp),Math.floor(idx/state.ipp)]).catch(e=>{$('stickerStatus').textContent='Ошибка обновления листа: '+e.message;});
}
async function updateManualPages(pageIndices){
if(!manualState||busy)return;
busy=true;$('stickerGenerate').disabled=true;
const state=manualState;
try{
for(const p of [...new Set(pageIndices)]){
const [canvas,x]=canvasPage(PAGE,state.c.dpi);
for(let n=0;n<state.ipp;n++){const im=state.slots[p*state.ipp+n];if(im)paste(x,im,state.c,Math.floor(n/state.c.cols),n%state.c.cols);}
lines(x,state.c,canvas);
const b=await blob(canvas,state.c.dpi),old=results[p],url=URL.createObjectURL(b);
if(!old){URL.revokeObjectURL(url);continue;}
URL.revokeObjectURL(old.url);old.url=url;old.blob=b;
const item=$('stickerResults').children[p],preview=item.querySelector('img'),caption=item.querySelector('p');
preview.src=url;caption.textContent='Лист '+(p+1)+' · '+(b.size/1048576).toFixed(1)+' МБ · '+canvas.width+'×'+canvas.height+' px · '+state.c.dpi+' DPI';
}
$('stickerStatus').textContent='Расположение обновлено. Листы готовы к сохранению.';
}finally{busy=false;$('stickerGenerate').disabled=false;stickerBatchSaveUi();}
}
window.stickerResetOrder=()=>{
if(!manualState||busy)return;
manualState.slots=manualState.original.slice();selectedSlot=null;renderManual();
updateManualPages(Array.from({length:manualState.pages},(_,i)=>i)).catch(e=>{$('stickerStatus').textContent=e.message;});
};
const select=$('stickerFormat');if(select){loadCustomModes();populateStickerModes(0);stickerCustomPreview();}
})();
