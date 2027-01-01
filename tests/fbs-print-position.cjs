const fs=require('node:fs');

async function runTests(core,normalize,sig,render){
 const mock=String.raw`
 let n=0,canvasCount=0,closed=0,calls=[],lastCanvas;
 const check=(v,m)=>{if(!v)throw Error(m);n++},near=(a,b)=>Math.abs(a-b)<.00001;
 const normalizePrintColor=()=>({}),printColorSignature=x=>x?'color':'',normalizeCutColor=v=>v||'',cropRect=(w,h)=>({w,h}),colorCanvas=(c,b)=>calls.push(['correction',b.width,b.height]);
 const createImageBitmap=async()=>({width:200,height:100,close(){closed++}});
 const ctx={save(){},restore(){},fillRect(...a){calls.push(['fill',...a])},beginPath(){},rect(){},clip(){},translate(...a){calls.push(['translate',...a])},rotate(...a){calls.push(['rotate',...a])},drawImage(...a){calls.push(['draw',...a.slice(1)])}};
 const document={createElement(){canvasCount++;lastCanvas={width:0,height:0,getContext:()=>ctx,toBlob:fn=>fn({size:1,type:'image/png',w:lastCanvas.width,h:lastCanvas.height})};ctx.canvas=lastCanvas;return lastCanvas}};
`;
 const cases=String.raw`
 const p={fit:'cover',scale:1,x:0,y:0,rotation:0};
 let g=printPositionGeometry(200,100,100,100,p);check(g.dw===200&&g.dh===100&&g.covered,'cover');
 g=printPositionGeometry(200,100,100,100,{...p,fit:'contain'});check(g.dw===100&&g.dh===50&&!g.covered,'contain');
 g=printPositionGeometry(200,100,100,200,{...p,rotation:90});check(g.dw===200&&g.dh===100&&g.covered,'90 degrees');
 g=printPositionGeometry(200,100,100,100,{...p,scale:.5,x:.1,y:-.2});check(near(g.cx,60)&&near(g.cy,30)&&!g.covered,'pan and shrink');
 g=printPositionGeometry(200,100,100,100,{...p,fit:'width'});check(g.dh===50,'width');
 g=printPositionGeometry(200,100,100,100,{...p,fit:'height'});check(g.dw===200,'height');
 check(normalizePrintPosition(null)===null,'legacy');
 let bad=false;try{normalizePrintPosition({...p,scale:Infinity})}catch{bad=true}check(bad,'invalid scale');
 bad=false;try{normalizePrintPosition({...p,rotation:45})}catch{bad=true}check(bad,'invalid rotation');
 check(printTransformSignature({})===''&&printTransformSignature({printPosition:p})!==printTransformSignature({printPosition:{...p,x:.1}}),'old signature and invalidation');
 check(printSettingsKey({})!==printSettingsKey({printPosition:p}),'backup metadata');
 check(printPositionSize({width:29.7,height:42},300).w===3507&&printPositionSize({width:29.7,height:42},300).h===4960,'A3 truncation matches engine');
 const source={size:123,type:'image/jpeg'};check(await correctedPrintSource(source,{})===source&&canvasCount===0,'unchanged files bypass transform');
 const out=await correctedPrintSource(source,{printPosition:p},{width:7,height:10},300);check(out.w===826&&out.h===1181&&closed===1&&lastCanvas.width===1,'target size and release canvas');
 check(calls.some(x=>x[0]==='draw')&&calls.some(x=>x[0]==='fill'),'actual render uses draw and white background');
 calls=[];await correctedPrintSource(source,{printColor:{enabled:true},printPosition:p},{width:7,height:10},300);check(calls[0][0]==='correction'&&calls.some(x=>x[0]==='draw'),'color before positioning');
 const portrait={sheet:'A3',perSheet:1,width:29.7,height:42},landscape={...portrait,width:42,height:29.7};
 const b=printPositionReserve(3507,4960,p,portrait),h=printPositionReserve(4960,3507,p,landscape);
 check(b.mm===5&&b.x===h.y&&b.y===h.x&&b.iw===h.ih&&b.ih===h.iw,'A3 protection defaults and orientation');
 check(b.x>0&&b.y>0&&Math.abs(b.iw/3507-b.ih/4960)<.0003,'proportional inner composition');
 check(b.x+b.iw+b.right===3507&&b.y+b.ih+b.bottom===4960,'entire raster covered by composition and bleed');
 check(printPositionReserve(3507,4960,{...p,guardMm:0},portrait).mm===0,'disable protection');
 check(printPositionReserve(3507,4960,p,{...portrait,width:29}).mm===0&&printPositionReserve(2480,3507,p,{sheet:'A4',perSheet:1,width:21,height:29.7}).mm===0,'other formats unchanged');
 check(printPositionReserve(3507,4960,{...p,guardMm:10},portrait).x>b.x,'adjustable reserve');
 check(normalizePrintPosition({...p,guardMm:7}).guardMm===7,'save reserve');
 bad=false;try{normalizePrintPosition({...p,guardMm:11})}catch{bad=true}check(bad,'invalid reserve');
 check(printTransformSignature({printPosition:{...p,guardMm:0}})!==printTransformSignature({printPosition:{...p,guardMm:5}}),'reserve invalidates transform signature');
 calls=[];const a3=await correctedPrintSource(source,{printPosition:{...p,x:.02}},portrait,300);
 check(a3.w===3507&&a3.h===4960,'protected output remains exact A3 raster');
 check(calls.filter(x=>x[0]==='draw').length===5,'one composition draw and four edge extensions');
 check(calls.some(x=>x[0]==='translate'&&x[1]===b.x&&x[2]===b.y),'composition drawn in reserve');
 calls=[];await correctedPrintSource(source,{printPosition:{...p,guardMm:0}},portrait,300);
 check(calls.filter(x=>x[0]==='draw').length===1,'disabled protection is original render');
 const smart={...p,guardProfile:'smart360-left'},smartRight={...p,guardProfile:'smart360-right'};
 const sp=printPositionReserve(3507,4960,smart,portrait),sl=printPositionReserve(4960,3507,smart,landscape),sr=printPositionReserve(4960,3507,smartRight,landscape);
 check(sp.profile==='smart360-left'&&sp.bottom>sp.y&&Math.abs(sp.x-sp.right)<=1,'Smart Panel asymmetric portrait');
 check(sl.right>sl.x&&sr.x>sr.right&&Math.abs(sl.x-sr.right)<=1&&Math.abs(sl.right-sr.x)<=1,'explicit landscape rotation');
 check(Math.abs(sp.iw/3507-sp.ih/4960)<.0004,'Smart profile preserves aspect ratio');
 check(sp.x+sp.iw+sp.right===3507&&sp.y+sp.ih+sp.bottom===4960,'complete A3 raster');
 check(printPositionReserve(2480,3507,smart,{sheet:'A4',perSheet:1,width:21,height:29.7}).mm===0,'Smart profile ignored outside A3');
 check(normalizePrintPosition(smart).guardProfile==='smart360-left'&&printTransformSignature({printPosition:smart})!==printTransformSignature({printPosition:p}),'profile persists and changes signature');
 bad=false;try{normalizePrintPosition({...p,guardProfile:'unknown'})}catch{bad=true}check(bad,'invalid Smart profile rejected');
 const expectedScale=Math.max((297+3.387*2)/297,(420+2.963+4.939)/420);
 check(Math.abs(sp.iw*expectedScale-3507)<1&&Math.abs(sp.ih*expectedScale-4960)<1,'inverse cover scale');
 calls=[];const profiled=await correctedPrintSource(source,{printPosition:smart},portrait,300);
 check(profiled.w===3507&&profiled.h===4960&&calls.filter(x=>x[0]==='draw').length===5,'Smart profile output uses bleed and correct raster');
 return n;
`;
 return new Function('return (async()=>{'+mock+core+normalize+sig+render+cases+'})();')();
}

const s=fs.readFileSync(require('node:path').join(__dirname,'../fbs-orders.js'),'utf8'),slice=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));runTests(slice('function normalizePrintPosition','async function editPrintPosition'),slice('function normalizePrintCrop','function printCropKey'),slice('function printSettingsKey','function cropRect'),slice('async function correctedPrintSource','async function editPrintColor')).then(n=>console.log(n+' print positioning checks passed')).catch(e=>{console.error(e);process.exitCode=1});
