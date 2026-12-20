const origin='https://grz48.github.io';
exports.handler=async(event)=>{
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'X-AI-Key, Content-Type','Vary':'Origin','Content-Type':'application/json'};
const reply=(statusCode,body)=>({statusCode,headers,body:JSON.stringify(body)});
const h=Object.fromEntries(Object.entries(event.headers||{}).map(([k,v])=>[k.toLowerCase(),v]));
if(h.origin!==origin)return reply(403,{error:'Origin not allowed'});
if(event.httpMethod==='OPTIONS')return {statusCode:204,headers,body:''};
if(event.httpMethod!=='POST')return reply(405,{error:'POST required'});
if(!/^Bearer [^\s]+$/.test(h['x-ai-key']||''))return reply(401,{error:'API key required'});
try{
const raw=event.isBase64Encoded?Buffer.from(event.body||'','base64').toString('utf8'):event.body;
if(typeof raw!=='string'||!raw.trim())return reply(400,{error:'Missing JSON body'});
if(Buffer.byteLength(raw,'utf8')>5000000)return reply(413,{error:'Request too large'});
let b;try{b=JSON.parse(raw)}catch{return reply(400,{error:'Invalid JSON'})}
if(!b||!/^gpt:\/\/[a-z0-9]+\/[a-z0-9._/-]+$/i.test(b.model||'')||!Array.isArray(b.messages)||b.messages.length!==1)return reply(400,{error:'Invalid request'});
const r=await fetch('https://ai.api.cloud.yandex.net/v1/chat/completions',{method:'POST',headers:{Authorization:h['x-ai-key'],'Content-Type':'application/json'},body:JSON.stringify({model:b.model,messages:b.messages,max_tokens:Math.min(512,Math.max(1,Math.floor(Number(b.max_tokens)||128))),temperature:.2}),redirect:'error',signal:AbortSignal.timeout(55000)});
return {statusCode:r.status,headers,body:await r.text()};
}catch(e){return reply(502,{error:'Upstream request failed'});}
};
