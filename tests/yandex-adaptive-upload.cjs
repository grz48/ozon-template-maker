const fs=require('node:fs');
async function runTests(source){
const {ybAdaptive,ybRetryAfter,ybPool}=new Function(source+'\nreturn {ybAdaptive,ybRetryAfter,ybPool}')();
let count=0;const ok=(v,n)=>{if(!v)throw Error(n);count++};
let c=ybAdaptive(8,true);ok(c.limit===1,'starts at one');
c.sample(100,true,0);ok(c.limit===2,'first probe');
c.sample(150,true,5000);ok(c.limit===3,'improved');
c.sample(151,true,10000);ok(c.limit===2,'plateau');
c.sample(200,true,11000);ok(c.limit===2,'cooldown');
c.failure(12000);ok(c.limit===1,'error reduction');
c.sample(200,true,35000);ok(c.limit===2,'recover');
c.sample(0,true,40000);ok(c.limit===1,'stalled');
c=ybAdaptive(5,true);for(let i=0;i<20;i++)c.sample(100*2**i,true,i*5000);ok(c.limit===5,'cap');
c=ybAdaptive(5,false);c.sample(100,true,0);ok(c.limit===5,'manual');c.failure(0);ok(c.limit===2,'manual safety');
ok(ybRetryAfter('3',0)===3000,'retry seconds');ok(ybRetryAfter('Thu, 01 Jan 1970 00:00:10 GMT',0)===10000,'retry date');
let n=0,peak=0,seen=[];const wait=async()=>{};
await ybPool([0,1,2,3,4,5,6],ybAdaptive(3,false),async x=>{n++;peak=Math.max(peak,n);await Promise.resolve();seen.push(x);n--},()=>true,wait);
ok(peak===3,'parallel cap');ok(seen.length===7&&new Set(seen).size===7,'exactly once');
let live=true;seen=[];await ybPool([1,2,3,4,5],ybAdaptive(2,false),async x=>{seen.push(x);live=false},()=>live,wait);ok(seen.length===2,'stop drains only active');
let failed=false;try{await ybPool([1,2,3],ybAdaptive(2,false),async x=>{if(x===1)throw Error('test')},()=>true,wait)}catch{failed=true}ok(failed,'unexpected failure propagated');return count;
}
const html=fs.readFileSync(require('node:path').join(__dirname,'..','index.html'),'utf8');runTests(html.slice(html.indexOf('function ybAdaptive'),html.indexOf('let ybPlan=null'))).then(n=>console.log(n+' tests passed')).catch(e=>{console.error(e);process.exitCode=1});