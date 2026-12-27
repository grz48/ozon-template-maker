const fs=require('node:fs');

async function runTests(core){
 const mock=String.raw`
 let shop='c',remote=[],opened=[],errors=[],db=new Map(),apiCalls=0,verifyCalls=0,dialogs=[],bound=null,blocked=false;
 const window={},document={querySelector:()=>blocked?{}:null,body:{}},ptClient=()=>shop,changeClient=()=>{},$=()=>({value:'token'}),photoGuard=c=>{if(c!==shop)throw Error('shop changed')},key=(c,a)=>JSON.stringify([c,a]),alert=x=>errors.push(x),smallAutoSchedule=()=>{},dbRead=async(t,k)=>db.get(k),ptCsvSkus=x=>[String(x.sku)],AbortSignal={timeout:()=>null},catalogApi=async()=>{apiCalls++;return {items:remote}},fetchCatalogOriginal=async(c,a)=>{verifyCalls++;return remote.find(x=>x.offer_id===a)?{name:'remote',productId:'5'}:null},openLibraryOriginal=async(c,m)=>opened.push(m),bindingOriginals=new Set(),E=(tag,t,parent)=>({tag,t,parent,open:false,addEventListener(){},showModal(){this.open=true;dialogs.push(this)},close(){this.open=false},remove(){}}),B=(p,t,fn)=>({fn}),attachOriginal=(c,l)=>{bound=l.p.offer_id},openMixedSet=()=>{};
 const meta=(a,c='c',extra={})=>({key:key(c,a),client:c,article:a,...extra});
 let n=0;const check=(x,m)=>{if(!x)throw Error(m);n++};
`;
 const cases=String.raw`
 db.set(key('c','a'),meta('a'));await quickOriginal('c',{article:'a'});check(opened.length===1&&apiCalls===0,'direct local access');
 db.set(key('c','set'),meta('set','c',{mixedSet:{parts:[]}}));await quickOriginal('c',{article:'set'});check(opened.at(-1).mixedSet,'set detail');
 await quickOriginal('other',{article:'a'});check(errors.length===1&&opened.length===2,'wrong shop blocked');
 db.set(key('c','bad'),meta('bad','wrong'));await quickOriginal('c',{article:'bad'});check(errors.length===2&&opened.length===2,'wrong metadata blocked');
 await quickOriginal('c',{article:'@set-part:abc'});check(errors.length===3,'internal part blocked');
 remote=[{id:'5',offer_id:'a',sku:'77'}];await quickOriginal('c',{productId:'5'});check(opened.length===3&&apiCalls===1,'ID fallback');
 await quickOriginal('c',{sku:'77'});check(opened.length===4,'SKU fallback');
 remote.push({...remote[0]});await quickOriginal('c',{productId:'5'});check(errors.length===4&&opened.length===4,'ambiguous blocked');
 remote=[{id:'5',offer_id:'new'}];await quickOriginal('c',{article:'new',productId:'6'});check(errors.length===5&&dialogs.length===0,'ID mismatch blocks new binding');
 await quickOriginal('c',{article:'new',productId:'5'});check(dialogs.length===1&&bound==='new','missing original workflow');
 await quickOriginal('c',{article:'notfound'});check(errors.length===6&&dialogs.length===1,'unknown article blocked');
 blocked=true;await quickOriginal('c',{article:'a'});check(opened.length===4,'duplicate dialog blocked');
 return n;
`;
 return new Function('return (async()=>{'+mock+core+cases+'})();')();
}

const s=fs.readFileSync(require('node:path').join(__dirname,'../fbs-orders.js'),'utf8');runTests(s.slice(s.indexOf('let quickOriginalOpening'),s.indexOf('async function openLibraryOriginal'))).then(n=>console.log(n+' quick original checks passed')).catch(e=>{console.error(e);process.exitCode=1});
