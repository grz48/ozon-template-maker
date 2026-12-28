const fs=require('node:fs'),path=require('node:path');
function runTests(src,layout){
 function extract(s,n){const i=s.indexOf('function '+n+'(');if(i<0)throw Error(n);const l=s.slice(i).split('\n');return l[0].endsWith('}')?l[0]:l.slice(0,l.findIndex((v,j)=>j>0&&v==='}')+1).join('\n')}
 const fields=src.match(/const printColorFields=[^\n]+/)[0],code=['normalizePrintColor','printColorSignature','normalizePrintCrop','normalizePrintPosition','normalizeCutColor','articleCut','printSettingsKey','printTransformSignature','smallRuleKey','smallCacheKey'].map(n=>extract(src,n)).join('\n');
 const api=new Function(fields+'\nconst smallEnabled=()=>true;\n'+code+'\nreturn {normalizeCutColor,articleCut,printSettingsKey,printTransformSignature,smallCacheKey}')();
 const grid=new Function(extract(layout,'fbsGrid')+'\nreturn fbsGrid')();
 const paint=new Function('px',extract(layout,'lines')+'\nreturn lines')((mm,dpi)=>Math.round(mm*dpi/25.4));
 const tests=[];function ok(n,b){if(!b)throw Error(n);tests.push(n)}
 const r={sheet:'A4',width:7,height:10,orientation:'portrait',pack:16,perSheet:8},r2={...r,width:6.5,height:9,pack:18,perSheet:9};
 ok('legacy defaults to white',api.articleCut({})==='white');
 ok('mixed batch uses individual colors',[{}, {printCut:'black'},{printCut:'#12abEF'}].map(m=>api.articleCut(m,'auto')).join(',')==='white,black,#12abef');
 ok('temporary override leaves metadata unchanged',api.articleCut({printCut:'black'},'white')==='white');
 ok('invalid input safely defaults to white',api.articleCut({printCut:'url(x)'})==='white');
 ok('canonical black and white',api.normalizeCutColor('#000000')==='black'&&api.normalizeCutColor('#ffffff')==='white');
 ok('old transform signature remains unchanged',api.printTransformSignature({})===''&&api.printTransformSignature({printCut:'white'})==='');
 ok('changed color invalidates order snapshot',api.printTransformSignature({printCut:'black'})!==api.printTransformSignature({printCut:'#ff0000'}));
 ok('cut color included in backup comparison',api.printSettingsKey({printCut:'black'})!==api.printSettingsKey({printCut:''}));
 ok('distinct cache keys per color',api.smallCacheKey('s','a','white',300,r)!==api.smallCacheKey('s','a','black',300,r));
 ok('70x100 grid unchanged',grid(r,'#ff0000').rows===4&&grid(r,'#ff0000').cols===2&&grid(r,'#ff0000').rotate===90);
 ok('65x90 grid unchanged',grid(r2,'black').rows===3&&grid(r2,'black').cols===3);
 for(const [color,rule] of [['white',r],['black',r],['#12abef',r2]]){
  const c={...grid(rule,color),dpi:300},calls=[],x={fillStyle:'',fillRect(...a){calls.push([this.fillStyle,...a])}};paint(x,c,{width:2480,height:3508});
  ok('renderer paints '+color+' lines',calls.length===c.rows+c.cols+2&&calls.every(a=>a[0]===color&&a.slice(1).every(Number.isFinite)));
 }
 return tests
}
const root=path.join(__dirname,'..');const result=runTests(fs.readFileSync(path.join(root,'fbs-orders.js'),'utf8'),fs.readFileSync(path.join(root,'sticker-layout.js'),'utf8'));for(const n of result)console.log('PASS '+n);console.log(result.length+' / '+result.length+' passed');
