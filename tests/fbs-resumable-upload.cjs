/* node tests/fbs-resumable-upload.cjs
   Tests actual frontend helpers with fake HTTP/Blob/timers. No actual printing. */
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','fbs-orders.js'),'utf8');
async function runTests(src){
 function extract(name){const start=src.indexOf('function '+name+'(');if(start<0)throw Error('Missing '+name);const lines=src.slice(start).split('\n');if(lines[0].endsWith('}'))return lines[0];const end=lines.findIndex((s,i)=>i>0&&s==='}');if(end<0)throw Error('End '+name);return (src.slice(Math.max(0,start-6),start)==='async '?'async ':'')+lines.slice(0,end+1).join('\n')}
 const code=['epsonResumeMissing','epsonTransient','epsonUploadWithResume'].map(extract).join('\n');
 class B{constructor(size,type='image/jpeg'){this.size=size;this.type=type}slice(a,b){return new B(b-a,this.type)}}
 class U{constructor(value){this.value=value;this.searchParams={set:(k,v)=>{this.value+=(this.value.includes('?')?'&':'?')+k+'='+v}}}toString(){return this.value}}
 const size=262144*2+31,id='original-id',file=new B(size),sha='a'.repeat(64),tests=[];
 let mode='',received=[],state='receiving',commits=0,legacy=0,put=[],statusReads=0,lost=false,uploadedCalls=0,usedIds=[];
 const answer=(status,data)=>({status,ok:status>=200&&status<300,json:async()=>data});
 const success=()=>({protocol:'ozon-resume-v1',state,requestId:id,received:[...received],chunkSize:262144,size,sha256:sha,result:state==='done'?{status:'submitted',jobId:'job',printer:'3',requestId:id,copies:4}:null,httpStatus:state==='done'?200:null});
 const fakeFetch=async(u,opt)=>{
  const s=String(u),action=s.split('?')[0].split('/').pop();
  if(s.includes('uploadCapabilities=1')){if(mode==='legacy')return answer(400,{error:'Invalid requestId'});if(mode==='disabled')return answer(200,{protocol:'ozon-resume-v1',enabled:false,chunkSize:262144,maxSize:4000000});return answer(200,{protocol:'ozon-resume-v1',enabled:true,chunkSize:262144,maxSize:4000000})}
  usedIds.push(s.includes('requestId='+id));
  if(action==='begin'){const m=JSON.parse(opt.body);if(m.requestId!==id||m.sha256!==sha||m.copies!==4)throw Error('wrong manifest');return answer(200,success())}
  if(action==='chunk'){const i=Number(s.split('index=')[1]);put.push(i);if(opt.body.size!==Math.min(262144,size-i*262144))throw Error('wrong slice');if(mode==='fail-chunk'&&i===1)throw Error('offline');if(!received.includes(i))received.push(i);if(mode==='lost-chunk'&&i===1&&!lost){lost=true;throw Error('lost ack')}return answer(200,success())}
  if(action==='commit'){commits++;if(mode==='lost-commit'){state='done';throw Error('lost response')}if(mode==='uncertain'){state='uncertain';return answer(200,{...success(),httpStatus:502,result:{status:'unknown',requestId:id,printer:'3'}})}state='done';return answer(200,success())}
  if(action==='status'){statusReads++;return answer(200,success())}
  throw Error('unexpected path '+s);
 };
 const api=new Function('Blob','URL','fetch','AbortSignal','navigator','setTimeout','btoa','originalHash','epsonUpload','crypto',code+'\nreturn {epsonResumeMissing,epsonUploadWithResume}')(B,U,fakeFetch,{timeout:()=>null},{onLine:true},fn=>{fn()},()=>'',async()=>sha,async()=>{legacy++;return {ok:true,status:200,legacy:true}},{randomUUID:()=>id});
 const map=new Map(Object.entries({file,requestId:id,dryRun:'false',productKind:'labels_a4',targetPrinter:'3',copies:'4',postingNumber:'FBS',offerId:'A'}));
 const upload=()=>api.epsonUploadWithResume({get:k=>map.get(k)},'pass',{}, {},()=>{uploadedCalls++},()=>{});
 function reset(m,r=[]){mode=m;received=r;state='receiving';commits=legacy=statusReads=uploadedCalls=0;put=[];lost=false;usedIds=[]}
 function ok(n,b){if(!b)throw Error(n);tests.push(n)}
 let p=api.epsonResumeMissing([0,2],size,262144);
 ok('partial final chunk counted exactly',p.loaded===262144+31&&p.missing.join(',')==='1');
 let threw=false;try{api.epsonResumeMissing([1,1],size,262144)}catch{threw=true}ok('duplicate server chunk indexes rejected',threw);
 reset('normal',[0]);let res=await upload();ok('resume skips acknowledged first chunk',res.ok&&put.join(',')==='1,2'&&commits===1&&legacy===0);
 ok('same request identifier for every operation',usedIds.every(Boolean));
 reset('lost-chunk');res=await upload();ok('lost chunk response replays only one chunk',res.ok&&put.join(',')==='0,1,1,2'&&commits===1);
 reset('lost-commit');res=await upload();ok('lost commit response checks session without repeating print',res.ok&&commits===1&&statusReads===1);
 reset('uncertain');res=await upload();ok('uncertain commit never sent via legacy',!res.ok&&commits===1&&legacy===0);
 reset('legacy');res=await upload();ok('old Worker uses legacy before staging',res.legacy&&legacy===1&&put.length===0);
 reset('disabled');res=await upload();ok('explicitly disabled protocol falls back before staging',res.legacy&&legacy===1);
 reset('fail-chunk');threw=false;try{await upload()}catch{threw=true}ok('unavailable network leaves session without commit or fallback',threw&&commits===0&&legacy===0&&put.filter(i=>i===1).length===5);
 return tests;
}
runTests(src).then(t=>{for(const n of t)console.log('PASS '+n);console.log(t.length+' / '+t.length+' passed')}).catch(e=>{console.error(e);process.exitCode=1});
