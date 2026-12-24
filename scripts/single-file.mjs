/** Packs dist/ into one HTML file that opens with a double click, without a web server. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const A = 'dist/assets/', files = readdirSync(A), read = e => readFileSync(A + files.find(f => f.startsWith('index-') && f.endsWith(e)), 'utf8')
const css = read('.css').replace(/url\(([^)]*?)\)/g, (m, u) => { const f = u.replace(/['"]/g, '').split('/').pop(); return f.endsWith('.woff2') ? (/inter-latin-wght/.test(f) ? `url(data:font/woff2;base64,${readFileSync(A + f).toString('base64')})` : 'url(data:,)') : m })
const js = read('.js').replace(/<\/script/g, '<\\/script')
let html = readFileSync('dist/index.html', 'utf8').replace(/<link rel="(manifest|icon|apple-touch-icon|stylesheet)"[^>]*>/g, '').replace(/<script type="module"[^>]*><\/script>/, '')
html = html.replace('</head>', () => `<style>${css}</style></head>`).replace('</body>', () => `<script type="module">${js}</script></body>`)
writeFileSync('Dartsscorer.html', html)
