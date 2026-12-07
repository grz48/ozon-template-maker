/* Sticker sheet layout: browser-only port of the user's Telegram/Pillow workflow. */
(()=>{
'use strict';
const DPI=600, PAGE=[210,297], MM=DPI/25.4;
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
let results=[],busy=false,cutOverrides={},cutUnlocked=false,mixedCounts=[],manualState=null,selectedSlot=null;
const px=mm=>Math.trunc(mm*MM);
function cfg(){
const m=modes[Number($('stickerFormat').value)||0];
const [title,w,h,rr,cc,min,spacing,line,thickness,rotate]=m;
let rows=rr,cols=cc;
if(!rows){cols=Math.floor((PAGE[0]-2*min)/(w+spacing));rows=Math.floor((PAGE[1]-2*min)/(h+spacing));}
const tw=cols*w+(cols-1)*spacing,th=rows*h+(rows-1)*spacing;
const border=Math.max(min,Math.min((PAGE[0]-tw)/2,(PAGE[1]-th)/2));
const override=cutOverrides[Number($('stickerFormat').value)||0];return {title,w,h,rows,cols,border,spacing,line:override?.line??line,thickness:override?.thickness??thickness,rotate,tw,th,second:line==='second',multiple:line==='multiple'};
}
function info(c){return c.rows+' × '+c.cols+' = '+(c.rows*c.cols)+' наклеек на листе · '+c.w+'×'+c.h+' мм';}
window.stickerChanged=()=>{
const c=cfg();$('stickerModeInfo').textContent=info(c);if(!$('stickerMixed').checked){$('stickerManual').hidden=true;$('stickerManual').open=false;}$('stickerSecondWrap').hidden=$('stickerMixed').checked||!c.second;
$('stickerFiles').multiple=c.multiple||$('stickerMixed').checked;
$('stickerFilesInfo').textContent=$('stickerMixed').checked?'Загрузите изображения и задайте количество каждого.':(c.multiple?'Можно загрузить несколько разных изображений.':'Выберите одно изображение.');stickerLineUi();
};
function stickerLineUi(){
const c=cfg(),hasLines=!!c.thickness,controls=$('stickerLineControls'),unlock=$('stickerUnlock');
if(!controls)return;
unlock.hidden=cutUnlocked||!hasLines;controls.hidden=!cutUnlocked||!hasLines;
$('stickerLineThickness').value=hasLines?c.thickness:'';
$('stickerLineColor').value=c.line==='white'?'white':'black';
$('stickerLineInfo').textContent=hasLines?'Текущая линия: '+c.thickness+' мм, '+(c.line==='white'?'белая':'чёрная')+'. После перезагрузки восстановится стандарт.':'В этом режиме линии реза не предусмотрены.';
if(!hasLines){unlock.hidden=true;controls.hidden=true;}
}
window.stickerUnlockLines=()=>{
if(!confirm('Изменение линий реза может повлиять на ручную вырезку. Разблокировать настройки только на текущий сеанс?'))return;
const answer=prompt('Для подтверждения введите слово РЕЗКА');
if(answer!=='РЕЗКА')return;
cutUnlocked=true;stickerLineUi();
};
window.stickerLineChange=()=>{
if(!cutUnlocked)return;
const index=Number($('stickerFormat').value)||0,base=modes[index];
if(!base[7])return;
const thickness=Number($('stickerLineThickness').value),line=$('stickerLineColor').value;
if(!Number.isFinite(thickness)||thickness<0.01||thickness>2||!['black','white'].includes(line)){alert('Толщина линии должна быть от 0,01 до 2 мм.');stickerLineUi();return;}
cutOverrides[index]={thickness,line};stickerLineUi();
};
window.stickerResetLines=()=>{if(!confirm('Вернуть стандартные линии реза для выбранного режима?'))return;delete cutOverrides[Number($('stickerFormat').value)||0];stickerLineUi();};
window.stickerMixedChanged=()=>{
const mixed=$('stickerMixed').checked;
$('stickerFiles').multiple=mixed||cfg().multiple;
$('stickerSecondWrap').hidden=mixed||!cfg().second;
if(!mixed&&$('stickerFiles').files.length>1){$('stickerFiles').value='';}
stickerFilesChanged();
if(!mixed){$('stickerManual').hidden=true;$('stickerManual').open=false;}else if(manualState){renderManual();}
};
let stickerThumbUrls=[];
function stickerClearThumbs(){for(const url of stickerThumbUrls)URL.revokeObjectURL(url);stickerThumbUrls=[];$('stickerThumbs').replaceChildren();}
window.stickerFilesChanged=()=>{
stickerClearThumbs();
const files=Array.from($('stickerFiles').files||[]),mixed=$('stickerMixed').checked;
mixedCounts=files.map(()=>1);
$('stickerFilesInfo').textContent=files.length?('Загружено изображений: '+files.length):'Файлы не выбраны';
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
function clearResults(){manualState=null;selectedSlot=null;$('stickerManual').hidden=true;$('stickerManualPages').replaceChildren();for(const r of results)URL.revokeObjectURL(r.url);results=[];$('stickerResults').replaceChildren();$('stickerSaveAll').hidden=true;}
window.stickerClear=()=>{clearResults();stickerClearThumbs();mixedCounts=[];$('stickerFiles').value='';$('stickerSecond').value='';$('stickerStatus').textContent='';stickerChanged();};
function loadImage(file){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),im=new Image();im.onload=()=>{URL.revokeObjectURL(url);resolve(im)};im.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Не удалось открыть '+file.name))};im.src=url;});}
function canvasPage(){const c=document.createElement('canvas');c.width=px(PAGE[0]);c.height=px(PAGE[1]);const x=c.getContext('2d',{alpha:false});x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.imageSmoothingEnabled=true;x.imageSmoothingQuality='high';return [c,x];}
function paste(x,im,c,row,col){
const iw=px(c.w),ih=px(c.h),gap=px(c.spacing),border=px(c.border),left=border+col*(iw+gap),top=border+row*(ih+gap);
if(c.rotate){x.save();x.translate(left+iw/2,top+ih/2);x.rotate(c.rotate*Math.PI/180);x.drawImage(im,-ih/2,-iw/2,ih,iw);x.restore();}
else x.drawImage(im,left,top,iw,ih);
}
function lines(x,c,canvas){
if(!c.thickness)return;
const iw=px(c.w),ih=px(c.h),gap=px(c.spacing),b=px(c.border);
const thick=Math.max(1,Math.round(c.thickness*MM));
x.fillStyle=c.line;
for(let col=0;col<=c.cols;col++){const xx=b+col*(iw+gap);x.fillRect(xx,b,thick,canvas.height-2*b);}
for(let row=0;row<=c.rows;row++){const yy=b+row*(ih+gap);x.fillRect(b,yy,canvas.width-2*b,thick);}
}
function blob(c){return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Не удалось создать PNG')),'image/png'));}
async function saveResult(r){
const file=new File([r.blob],r.name,{type:'image/png'});
if(navigator.canShare&&navigator.share&&navigator.canShare({files:[file]})){
try{await navigator.share({files:[file],title:r.name});return;}catch(e){if(e.name==='AbortError')return;}
}
const a=document.createElement('a');a.href=r.url;a.download=r.name;document.body.append(a);a.click();a.remove();
}
window.stickerSaveAll=async()=>{for(const r of results)await saveResult(r);};
window.stickerGenerate=async()=>{
if(busy)return;
const files=[...$('stickerFiles').files],c=cfg(),status=$('stickerStatus'),mixed=$('stickerMixed').checked;
if(!files.length){status.textContent='Выберите изображение.';return;}
if(c.second&&!mixed&&!$('stickerSecond').files.length){status.textContent='Загрузите второе изображение.';return;}
if(c.tw>PAGE[0]||c.th>PAGE[1]){status.textContent='Выбранная сетка не помещается на А4.';return;}
busy=true;$('stickerGenerate').disabled=true;clearResults();
try{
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
const [canvas,x]=canvasPage();
for(let n=0;n<ipp;n++){
const im=manualState.slots[p*ipp+n];
if(!im)break;
paste(x,im,c,Math.floor(n/c.cols),n%c.cols);
}
lines(x,c,canvas);
const b=await blob(canvas),name='nakleyki_A4_'+(p+1)+'.png',url=URL.createObjectURL(b);
const r={blob:b,name,url};results.push(r);
const item=document.createElement('div');item.className='panel';
const preview=document.createElement('img');preview.src=url;preview.alt='Лист '+(p+1);preview.style='width:100%;height:auto;max-height:420px;object-fit:contain;background:white';
const caption=document.createElement('p');caption.textContent='Лист '+(p+1)+' · '+(b.size/1048576).toFixed(1)+' МБ · '+canvas.width+'×'+canvas.height+' px';
const button=document.createElement('button');button.textContent='Сохранить в галерею';button.className='primary';button.onclick=()=>saveResult(r);
item.append(preview,caption,button);$('stickerResults').append(item);
await new Promise(resolve=>setTimeout(resolve,0));
}
$('stickerSaveAll').hidden=results.length<2;
renderManual();
status.textContent='Готово: '+results.length+' лист(ов). Выберите «Сохранить в галерею».';
}catch(e){status.textContent='Ошибка: '+e.message;}finally{busy=false;$('stickerGenerate').disabled=false;}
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
const [canvas,x]=canvasPage();
for(let n=0;n<state.ipp;n++){const im=state.slots[p*state.ipp+n];if(im)paste(x,im,state.c,Math.floor(n/state.c.cols),n%state.c.cols);}
lines(x,state.c,canvas);
const b=await blob(canvas),old=results[p],url=URL.createObjectURL(b);
if(!old){URL.revokeObjectURL(url);continue;}
URL.revokeObjectURL(old.url);old.url=url;old.blob=b;
const item=$('stickerResults').children[p],preview=item.querySelector('img'),caption=item.querySelector('p');
preview.src=url;caption.textContent='Лист '+(p+1)+' · '+(b.size/1048576).toFixed(1)+' МБ · '+canvas.width+'×'+canvas.height+' px';
}
$('stickerStatus').textContent='Расположение обновлено. Листы готовы к сохранению.';
}finally{busy=false;$('stickerGenerate').disabled=false;}
}
window.stickerResetOrder=()=>{
if(!manualState||busy)return;
manualState.slots=manualState.original.slice();selectedSlot=null;renderManual();
updateManualPages(Array.from({length:manualState.pages},(_,i)=>i)).catch(e=>{$('stickerStatus').textContent=e.message;});
};
const select=$('stickerFormat');if(select){modes.forEach((m,i)=>{const o=document.createElement('option');o.value=i;o.textContent=m[0];select.append(o)});stickerChanged();}
})();