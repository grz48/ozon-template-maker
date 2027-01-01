const CACHE='ozon-maker-v22360-fbs942-epson-rules';
const FILES=['./index.html','./epson-paper-rules.js?v=1','./fbs-orders.js?v=94.2','./audit-staging-test.js?v=4','./sticker-layout.js?v=20','./yandex-names-backup.js?v=9','./manifest.webmanifest','./icon192.png','./icon512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.map(url=>new Request(new URL(url,self.registration.scope),{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ozon-maker-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
 const photoRoot=new URL('__ozon_card_photo__/',self.registration.scope).href;
 if(e.request.url.startsWith(photoRoot)&&e.request.destination==='image'){
  e.respondWith(caches.open('ozon-card-photos-v1').then(c=>c.match(e.request)).then(r=>r||new Response('',{status:404})).catch(()=>new Response('',{status:503})));return;
 }
 if(e.request.mode==='navigate'){
  e.respondWith(fetch(e.request,{cache:'no-store'}).catch(()=>caches.open(CACHE).then(c=>c.match('./index.html')).then(r=>r||new Response('Offline',{status:503}))));return;
 }
 e.respondWith(caches.open(CACHE).then(c=>c.match(e.request)).then(r=>r||fetch(e.request)));
});
