const V='dartsscorer-71309db58b39',F=["./","assets/index-BQprIGM_.js","assets/index-C6Anmh2c.css","assets/inter-latin-ext-wght-normal-D1UEuuI2.woff2","assets/inter-latin-wght-normal-B-_oQOMI.woff2","manifest.webmanifest","icon.svg","icon-192.png","icon-512.png"]
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'}))))))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('dartsscorer-')&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())))
self.addEventListener('message',e=>{if(e.data==='activate')self.skipWaiting()})
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return
e.respondWith(caches.open(V).then(c=>c.match(e.request.mode==='navigate'?'./':e.request,{ignoreSearch:true,ignoreVary:true})).then(r=>r||fetch(e.request)))})