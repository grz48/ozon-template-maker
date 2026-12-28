const fs=require('node:fs');

async function runTests(core,normalize,sig,render){
 const mock=String.raw`
 let n=0,canvasCount=0,closed=0,calls=[],lastCanvas;
 const check=(v,m)=>{if(!v)throw Error(m);n++},near=(a,b)=>Math.abs(a-b)<.00001;
 const normalizePrintColor=()=>({}),printColorSignature=x=>x?'color':'',normalizeCutColor=v=>v||'',cropRect=(w,h)=>({w,h}),colorCanvas=(c,b)=>calls.push(['correction',b.width,b.height]);
 const createImageBitmap=async()=>({width:200,height:100,close(){closed++}});
 const ctx={save(){},restore(){},fillRect(...a){calls.push(['fill',...a])},beginPath(){},rect(){},clip(){},translate(...a){calls.push(['translate',...a])},rotate(...a){calls.push(['rotate',...a])},drawImage(...a){calls.push(['draw',...a.slice(1)])}};
 const document={createElement(){canvasCount++;return lastCanvas={width:0,height:0,getContext:()=>ctx,toBlob:fn=>fn({size:1,type:'image/png',w:lastCanvas.width,h:lastCanvas.height})}}};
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
 return n;
`;
 return new Function('return (async()=>{'+mock+core+normalize+sig+render+cases+'})();')();
}

const s=fs.readFileSync(require('node:path').join(__dirname,'../fbs-orders.js'),'utf8'),slice=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));runTests(slice('function normalizePrintPosition','async function editPrintPosition'),slice('function normalizePrintCrop','function printCropKey'),slice('function printSettingsKey','function cropRect'),slice('async function correctedPrintSource','async function editPrintColor')).then(n=>console.log(n+' print positioning checks passed')).catch(e=>{console.error(e);process.exitCode=1});
