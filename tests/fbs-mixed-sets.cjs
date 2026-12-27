const fs=require('node:fs'),path=require('node:path');

async function runTests(s,l){
const extract=(str,a,b)=>str.slice(str.indexOf(a),str.indexOf(b,str.indexOf(a)));
const core=extract(s,'function setMemberArticle','async function openMixedSet')+extract(s,'function smallRule(r)','function smallRuleReason');
const engine=extract(l,'window.stickerRenderMixedFbs','// Batch mode');
const mock=`
const window={},smallLayoutRule=r=>!!r&&r.sheet==='A4'&&r.perSheet>1,ptClient=()=> 'shop',key=(c,a)=>JSON.stringify([c,a]),PAGE=[210,297],validDpi=d=>d||300;
const fbsGrid=r=>({rows:4,cols:2}),pages=[],canvasPage=()=>[{width:1,height:1},[]],loadImage=async x=>x,paste=(ctx,im)=>ctx.push(im.id),lines=()=>{},blob=async(c,d)=>({size:1,type:'image/png'});
const correctedPrintSource=async x=>x,originalHash=async x=>x.hash,db=new Map(),dbRead=async(type,k)=>db.get(type+k);
let checks=0;const check=(x,m)=>{if(!x)throw Error(m);checks++},reject=async(fn,m)=>{let ok=false;try{await fn()}catch{ok=true}check(ok,m)};
const r={sheet:'A4',width:7,height:10,perSheet:8,pack:15,mixedSet:true},parts=Array.from({length:5},(_,i)=>({id:String(i),name:'p'+i,qty:3,sha256:String(i).repeat(64)})),m={article:'a',mixedSet:{version:1,rule:r,parts,fill:{mode:'same',id:'0'}}};
`;
const cases=`
let p=mixedSetPlan(m,1,r);check(p.pieces===15&&p.sheets===2&&p.extra===1&&p.slots.length===16&&p.slots[15]===0,'15 + filler');
p=mixedSetPlan(m,3,r);check(p.pieces===45&&p.sheets===6&&p.extra===3&&p.slots.filter(i=>i===1).length===9,'three sets');
m.mixedSet.fill={mode:'empty'};p=mixedSetPlan(m,1,r);check(p.extra===0&&p.empty===1&&p.slots[15]===null,'empty');
m.mixedSet.fill={mode:'other',part:{id:'f',sha256:'f'.repeat(64)}};p=mixedSetPlan(m,1,r);check(p.slots[15]===5&&p.extra===1,'external filler');
check(setRule(m,{pack:16}).pack===15&&!smallRule(setRule(m,r))&&smallRule({...r,mixedSet:false,pack:16}),'mixed rule override and cache isolation');
await reject(()=>mixedSetPlan(m,1,{...r,pack:16}),'wrong pack');
await reject(()=>mixedSetPlan(m,0,r),'zero quantity');
for(const part of [...parts,m.mixedSet.fill.part]){const k=key('shop',setMemberArticle('a',part.id));db.set('meta'+k,{key:k,setParent:'a',client:'shop',sha256:part.sha256,size:1,mime:'image/png'});db.set('images'+k,{size:1,type:'image/png',hash:part.sha256,id:part.id})}
let rendered=0;await renderMixedSet('shop',{meta:m},r,15,async()=>rendered++,{dpi:300});check(rendered===2,'mixed engine two pages');
db.delete('images'+key('shop',setMemberArticle('a','1')));await reject(()=>renderMixedSet('shop',{meta:m},r,15,()=>{},{}),'missing source blocks');
return checks;
`;
return await new Function('return (async()=>{\n'+mock+'\n'+core+'\n'+engine+'\n'+cases+'\n})();')();
}

runTests(fs.readFileSync(path.join(__dirname,'../fbs-orders.js'),'utf8'),fs.readFileSync(path.join(__dirname,'../sticker-layout.js'),'utf8')).then(n=>console.log(n+' mixed set checks passed')).catch(e=>{console.error(e);process.exitCode=1});
