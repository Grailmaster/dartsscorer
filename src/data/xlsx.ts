import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

export type Cell = string | number | boolean | null | undefined
export interface Sheet { name: string; rows: Cell[][] }
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const un = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const col = (i: number): string => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))
const colIndex = (ref: string) => { let n = 0; for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65) break; n = n * 26 + c - 64 } return n - 1 }
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Writes values only: no formulas and no macros. The first row is a bold, frozen heading. */
export function writeXlsx(sheets: Sheet[]): Uint8Array {
  const files: Record<string, Uint8Array> = {}
  sheets.forEach((s, i) => {
    const out: string[] = []
    s.rows.forEach((row, r) => {
      const cells = row.map((v, c) => {
        if (v === null || v === undefined || v === '') return ''
        const a = `<c r="${col(c)}${r + 1}"${r === 0 ? ' s="1"' : ''}`
        if (typeof v === 'number') return Number.isFinite(v) ? `${a}><v>${v}</v></c>` : ''
        if (typeof v === 'boolean') return `${a} t="b"><v>${v ? 1 : 0}</v></c>`
        return `${a} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
      }).join('')
      out.push(`<row r="${r + 1}">${cells}</row>`)
    })
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`${HEAD}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="40" width="16" customWidth="1"/></cols><sheetData>${out.join('')}</sheetData></worksheet>`)
  })
  files['xl/workbook.xml'] = strToU8(`${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`)
  files['xl/_rels/workbook.xml.rels'] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdS" Type="${REL}/styles" Target="styles.xml"/></Relationships>`)
  files['xl/styles.xml'] = strToU8(`${HEAD}<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/></cellXfs></styleSheet>`)
  files['_rels/.rels'] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  files['[Content_Types].xml'] = strToU8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`)
  return zipSync(files, { level: 6 })
}

const attr = (s: string, n: string) => { const m = new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(s); return m ? un(m[1]) : undefined }
const texts = (s: string) => [...s.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map(m => un(m[1] ?? '')).join('')
export function readXlsx(data: Uint8Array): Sheet[] {
  let zip: Record<string, Uint8Array>
  try { zip = unzipSync(data) } catch { throw new Error('This file is not a readable .xlsx workbook.') }
  // Some programs prefix every tag with a namespace; dropping it keeps the parser simple.
  const text = (p: string) => zip[p] ? strFromU8(zip[p]).replace(/<(\/?)x:/g, '<$1') : ''
  const wb = text('xl/workbook.xml')
  if (!wb) throw new Error('This file is not a readable .xlsx workbook.')
  const rels = new Map([...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)>/g)].map(m => [attr(m[1], 'Id'), attr(m[1], 'Target')!]))
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(m => texts(m[1] ?? ''))
  return [...wb.matchAll(/<sheet\b([^>]*)>/g)].map(m => {
    const target = rels.get(attr(m[1], 'r:id')) ?? '', xml = text(target.startsWith('/') ? target.slice(1) : 'xl/' + target)
    const rows: Cell[][] = []
    let next = 0
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r = Number(attr(rm[1], 'r') ?? next + 1) - 1; next = r + 1
      const row: Cell[] = []; let c = -1
      for (const cm of (rm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cm[1], 'r'); c = ref ? colIndex(ref) : c + 1
        const t = attr(cm[1], 't'), body = cm[2] ?? '', v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1]
        row[c] = t === 'inlineStr' ? texts(body) : v === undefined || t === 'e' ? null : t === 's' ? shared[+v] : t === 'b' ? v === '1' : t === 'str' ? un(v) : Number(v)
      }
      rows[r] = Array.from(row, x => x ?? null)
    }
    return { name: attr(m[1], 'name') ?? 'Sheet', rows: Array.from(rows, r => r ?? []) }
  })
}
