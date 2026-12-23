import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'

/** Writes a service worker that stores every built file, so that the app runs without a network. */
function offline(): Plugin {
  return {
    name: 'offline', apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(f => !f.endsWith('.map') && !/cyrillic|greek|vietnamese/.test(f))
      const hash = createHash('sha256')
      for (const f of files.sort()) { const b = bundle[f]; hash.update(f).update(b.type === 'chunk' ? b.code : b.source) }
      const list = ['./', ...files.filter(f => f !== 'index.html'), 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png']
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const V='dartsscorer-${hash.digest('hex').slice(0, 12)}',F=${JSON.stringify(list)}
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'}))))))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('dartsscorer-')&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())))
self.addEventListener('message',e=>{if(e.data==='activate')self.skipWaiting()})
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return
e.respondWith(caches.open(V).then(c=>c.match(e.request.mode==='navigate'?'./':e.request,{ignoreSearch:true,ignoreVary:true})).then(r=>r||fetch(e.request)))})` })
    },
  }
}
export default defineConfig({ base: './', plugins: [react(), offline()], build: { target: 'es2022' }, define: { __VERSION__: JSON.stringify(process.env.npm_package_version ?? 'dev') } })
