const fs=require('node:fs');

async function runTests(src){
const extract=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const code=[extract('function ptStockReadValue','function ptStockRecoveryBox'),extract('async function ptApplyStock','let sqBusy=false'),extract('function ptCsvSkus','function ptCsvCompare'),extract('function ptStockPositive','function ptStockPlanFor'),extract('function ptBatchCurrentState','function ptBatchResolve')].join('\n');
const mock=`
const ptClient=()=> 'shop',$=()=>({value:'key'}),ptBatchBlockingErrors=()=>[],ptBatchErrorText=()=>'',AbortSignal={timeout:()=>undefined};
const product={id:123,offer_id:'a',sku:456,statuses:{moderate_status:'approved'}};
let warehouseRows=[],aggregate=[],warehouseValid=true,writes=0,warehouseReads=0,persisted=0;
const catalogApi=async(path,b)=>{
 if(path==='/v3/product/info/list')return {items:[product]};
 if(path==='/v2/product/info/stocks-by-warehouse/fbs')return {products:warehouseRows};
 if(path==='/v1/product/info/warehouse/stocks')return {products:warehouseRows,has_next:false};
 if(path==='/v4/product/info/stocks')return {items:[{offer_id:'a',product_id:123,stocks:aggregate}]};
 if(path==='/v2/warehouse/list'){warehouseReads++;return {warehouses:warehouseValid?[{warehouse_id:10}]:[]}}
 if(path==='/v2/products/stocks'){writes++;warehouseRows=[{warehouse_id:10,offer_id:'a',product_id:123,free_stock:4,present:4,reserved:0}];return {result:[{product_id:123,warehouse_id:10,updated:true}]}}
 throw Error(path);
};
const p=()=>({newProductInitial:false,article:'a',created:Date.now(),stock:{warehouse:10,qty:4,writePending:true}});
const apply=e=>ptApplyStock({client:'shop',key:'key'},123,e,{textContent:''},()=>persisted++);
let checks=0;const check=(x,m)=>{if(!x)throw Error(m);checks++};
const attempt=async e=>{try{await apply(e);return ''}catch(err){return err.message}};
let e=p(),msg=await attempt(e);check(e.stock.emptySeen&&!e.stock.zeroSeen&&!e.stock.done&&writes===0&&warehouseReads===1&&msg.includes('не доказательство'),'empty never writes: '+msg);
warehouseValid=false;e=p();msg=await attempt(e);check(!e.stock.emptySeen&&!e.stock.zeroSeen&&writes===0&&msg.includes('не подтверждён'),'warehouse missing blocks');
warehouseValid=true;aggregate=[{type:'fbs',present:0,reserved:0}];e=p();await attempt(e);check(e.stock.zeroSeen&&!e.stock.emptySeen&&writes===0,'aggregate explicit zero requires approval');
aggregate=[{type:'fbs',present:0,reserved:0,free_stock:3}];e=p();await attempt(e);check(!e.stock.zeroSeen&&!e.stock.emptySeen&&writes===0,'contradiction blocks');
aggregate=[];warehouseRows=[{warehouse_id:10,offer_id:'a',product_id:123,free_stock:4,present:4,reserved:0}];e=p();await apply(e);check(e.stock.done&&e.stock.accepted&&writes===0,'already applied no duplicate');
warehouseRows=[{warehouse_id:10,offer_id:'a',product_id:123,free_stock:0,present:2,reserved:2}];e=p();await apply(e);check(e.stock.done&&e.stock.preserved&&writes===0,'reserve preserved');
warehouseRows=[];e=p();await attempt(e);Object.assign(e.stock,{onlyIfZero:true,recoveryRetry:true,allowInitial:true,writePending:false,zeroSeen:false,emptySeen:false});await apply(e);check(e.stock.done&&writes===1&&persisted===2,'explicitly approved empty retry rechecks then writes');
e=p();Object.assign(e.stock,{onlyIfZero:true,allowInitial:true,writePending:false});await apply(e);check(e.stock.preserved&&writes===1,'positive stock appeared after approval');
warehouseRows=[];e=p();e.newProductInitial=true;await apply(e);check(e.stock.done&&e.stock.autoRetries===1&&writes===2,'new empty automatically retries');
warehouseRows=[];e=p();e.newProductInitial=true;e.stock.autoRetries=3;await attempt(e);check(writes===2&&!e.stock.done,'retry cap');
e=p();e.newProductInitial=true;e.stock.accepted=true;await attempt(e);check(writes===2,'accepted never rewrites');
return checks;
`;
return await new Function('return (async()=>{\n'+code+'\n'+mock+'\n})();')();
}

runTests(fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8')).then(n=>console.log(n+' stock recovery checks passed')).catch(e=>{console.error(e);process.exitCode=1});
