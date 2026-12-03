// Cloudflare Worker. Set OZON_CLIENT_ID, OZON_API_KEY and ACCESS_TOKEN as secrets.
export default {async fetch(request,env){
const origin='https://grz48.github.io';
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Cache-Control':'no-store','Content-Type':'application/json'};
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
if(request.method!=='POST'||new URL(request.url).pathname!=='/check')return reply({error:'Not found'},404);
if(!env.ACCESS_TOKEN||request.headers.get('Authorization')!=='Bearer '+env.ACCESS_TOKEN)return reply({error:'Unauthorized'},401);
if(!env.OZON_CLIENT_ID||!env.OZON_API_KEY)return reply({error:'Ozon secrets missing'},503);
try{const r=await fetch('https://api-seller.ozon.ru/v3/product/list',{method:'POST',headers:{'Client-Id':env.OZON_CLIENT_ID,'Api-Key':env.OZON_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({filter:{visibility:'ALL'},limit:1,last_id:''})});if(!r.ok)return reply({error:'Ozon API HTTP '+r.status},502);const d=await r.json();return reply({ok:true,total:d.result?.total??null});}catch{return reply({error:'Ozon API unavailable'},502)}
}};