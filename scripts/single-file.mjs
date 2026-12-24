/** Packs dist/ into one HTML file that opens with a double click, without a web server. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const A = 'dist/assets/', files = readdirSync(A), read = e => readFileSync(A + files.find(f => f.startsWith('index-') && f.endsWith(e)), 'utf8')
const css = read('.css').replace(/url\(([^)]*?)\)/g, (m, u) => { const f = u.replace(/['"]/g, '').split('/').pop(); return f.endsWith('.woff2') ? (/inter-latin-wght/.test(f) ? `url(data:font/woff2;base64,${readFileSync(A + f).toString('base64')})` : 'url(data:,)') : m })
const js = read('.js').replace(/<\/script/g, '<\\/script')
  // Crowd recordings travel inside the file.
  .replace(/new URL\(([`"'])([^`"']+\.(mp3|m4a))\1,\s*import\.meta\.url\)\.href/g, (_, q, f, e) => `"data:audio/${e === 'mp3' ? 'mpeg' : 'mp4'};base64,${readFileSync(A + f.split('/').pop()).toString('base64')}"`)
let html = readFileSync('dist/index.html', 'utf8').replace(/<link rel="(manifest|icon|apple-touch-icon|stylesheet)"[^>]*>/g, '').replace(/<script type="module"[^>]*><\/script>/, '')
html = html.replace('</head>', () => `<style>${css}</style></head>`).replace('</body>', () => `<script type="module">${js}</script></body>`)
writeFileSync('Dartsscorer.html', html)
