const fs=require('node:fs');

async function runTests(html){
 const extract=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
 const src=extract('function ptCsvSkus','function ptCsvCompare')+extract('function ptStockReadValue','function ptStockRecoveryBox')+extract('async function ptApplyStock','let sqBusy=false');
 const run=new Function('return (async()=>{\n'+src+'\n'+String.raw`
 let checks=0;const check=(v,m)=>{if(!v)throw Error(m);checks++};
 const article='1234',id=99,warehouse=456,sku='321';
 const row={offer_id:article,product_id:id,warehouse_id:warehouse,sku,present:4,reserved:0,free_stock:4};
 const product={offer_id:article,id,sku};
 const ptClient=()=> 'client',$=()=>({value:'key'}),ptStockPositive=x=>Number(x)>0;
 let calls=[],handler;
 const catalogApi=async(p,b)=>{calls.push({p,b});return handler(p,b)};
 const AbortSignal={timeout:()=>undefined};
 const response=(direct,aggregate=[],filtered=[])=>async(p,b)=>{
  if(p==='/v3/product/info/list')return {items:[product]};
  if(p==='/v2/product/info/stocks-by-warehouse/fbs')return {products:filtered,has_next:false};
  if(p==='/v1/product/info/warehouse/stocks')return direct(b);
  if(p==='/v4/product/info/stocks')return {items:[{offer_id:article,product_id:id,stocks:aggregate}]};
  throw Error('unexpected write '+p)
 };
 const call=catalogApi,read=()=>ptReadWarehouseStock(call,article,warehouse,id,false);
 handler=response(()=>({stocks:[row],has_next:false}));let r=await read();check(r.source==='warehouse-direct'&&r.free===4,'direct match');check(calls.some(x=>x.p==='/v1/product/info/warehouse/stocks'&&x.b.warehouse_id===warehouse),'target warehouse');
 calls=[];handler=response(()=>({stocks:[row],has_next:false}),[],[row]);r=await read();check(r.source==='warehouse'&&!calls.some(x=>x.p==='/v1/product/info/warehouse/stocks'),'normal read unchanged');
 calls=[];handler=response(b=>b.cursor?{stocks:[row],has_next:false}:{stocks:[{...row,offer_id:'other'}],has_next:true,cursor:'next'});r=await read();check(r.free===4&&calls.filter(x=>x.p==='/v1/product/info/warehouse/stocks').length===2,'pagination');
 const missing=async()=>{try{await read();return false}catch(e){return e.stockRowMissing&&e.message.includes('Отсутствие строки не означает нулевой остаток')}};
 handler=response(()=>({stocks:[],has_next:false}),[{type:'fbs',present:4,reserved:0}]);check(await missing(),'aggregate not warehouse proof');
 handler=response(()=>({stocks:[{...row,warehouse_id:999}],has_next:false}));check(await missing(),'reject other warehouse');
 handler=response(()=>({stocks:[row],has_next:true,cursor:''}));check(await missing(),'reject incomplete pagination');
 handler=response(()=>({stocks:[{...row,product_id:100}],has_next:false}));check(await missing(),'reject mismatched product');
 calls=[];handler=response(()=>({stocks:[row],has_next:false}));let e={article,stock:{warehouse,qty:4,writePending:true}};await ptApplyStock({client:'client',key:'key'},id,e,{textContent:''});check(e.stock.done&&e.stock.accepted&&!e.stock.writePending&&!calls.some(x=>x.p==='/v2/products/stocks'),'reconcile without write');
 calls=[];handler=response(()=>({stocks:[],has_next:false}));e={article,stock:{warehouse,qty:4,writePending:true}};let error=false;try{await ptApplyStock({client:'client',key:'key'},id,e,{textContent:''})}catch(x){error=x.stockRowMissing}check(error&&!e.stock.done&&e.stock.writePending&&!calls.some(x=>x.p==='/v2/products/stocks'),'missing remains ambiguous');
 calls=[];handler=async(p,b)=>{if(p==='/v2/products/stocks')throw Error('NetworkError');throw Error('unexpected')};e={article,stock:{warehouse,qty:4}};let persisted=0;try{await ptApplyStock({client:'client',key:'key'},id,e,{textContent:''},()=>persisted++)}catch{}check(e.stock.writePending&&e.stock.lastWriteError==='NetworkError'&&persisted===2,'original error retained');
 return checks;
 `+'\n})();');return await run();
}

runTests(fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8')).then(n=>console.log(n+' stock reconciliation checks passed')).catch(e=>{console.error(e);process.exitCode=1});
