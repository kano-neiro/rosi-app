// A tiny PDF writer that never decodes images, so it fits in the Worker CPU budget.
// JPEG goes in as DCTDecode, PNG (8-bit RGB/gray, not interlaced) goes in as its own
// zlib stream with the PNG predictor. A grayscale JPEG or a raw zlib gray image can be attached
// as a soft mask (its size may differ from the image: both cover the same unit square).

export type PdfImage = {
  w: number; h: number
  filter: 'DCTDecode' | 'FlateDecode'
  colors: 1 | 3
  parts: Uint8Array[]
  parms?: string
  smask?: PdfImage
}
/** x, y, w, h in points; or `m`, a full image matrix (a b c d e f), for a placement that is not a plain box. */
export type Placement = { img: PdfImage; x: number; y: number; w: number; h: number; m?: number[] }

export function jpeg(b: Uint8Array): PdfImage {
  let p = 2
  while (p < b.length) {
    if (b[p] !== 0xff) { p++; continue }
    const m = b[p + 1]
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue }
    const len = (b[p + 2] << 8) | b[p + 3]
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const h = (b[p + 5] << 8) | b[p + 6], w = (b[p + 7] << 8) | b[p + 8], n = b[p + 9]
      if (n !== 1 && n !== 3) throw new Error('jpeg components ' + n)
      return { w, h, filter: 'DCTDecode', colors: n as 1 | 3, parts: [b] }
    }
    p += 2 + len
  }
  throw new Error('jpeg: no SOF')
}

export function png(b: Uint8Array): PdfImage {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const w = dv.getUint32(16), h = dv.getUint32(20), bit = b[24], ct = b[25], il = b[28]
  if (bit !== 8 || il !== 0 || (ct !== 2 && ct !== 0)) throw new Error(`png type ${bit}/${ct}/${il}`)
  const colors = ct === 2 ? 3 : 1
  const parts: Uint8Array[] = []
  let p = 8
  while (p + 8 <= b.length) {
    const len = dv.getUint32(p)
    const ty = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7])
    if (ty === 'IDAT') parts.push(b.subarray(p + 8, p + 8 + len))
    if (ty === 'IEND') break
    p += 12 + len
  }
  return { w, h, filter: 'FlateDecode', colors, parts, parms: `<< /Predictor 15 /Colors ${colors} /BitsPerComponent 8 /Columns ${w} >>` }
}

const size = (parts: Uint8Array[]) => parts.reduce((a, x) => a + x.length, 0)

/** pages: list of placements per page, in points (A4 = 595.28 x 841.89, origin bottom-left). */
export function buildPdf(pages: Placement[][], W = 595.28, H = 841.89): Blob {
  const out: (string | Uint8Array)[] = []
  let pos = 0
  const offsets: number[] = []
  const push = (x: string | Uint8Array) => { out.push(x); pos += typeof x === 'string' ? x.length : x.length }
  let next = 3 // 1 = catalog, 2 = pages
  const ids = new Map<PdfImage, number>()
  const imgObjs: { id: number; img: PdfImage }[] = []
  const add = (img: PdfImage): number => {
    if (ids.has(img)) return ids.get(img)!
    if (img.smask) add(img.smask)
    const id = next++; ids.set(img, id); imgObjs.push({ id, img }); return id
  }
  for (const pg of pages) for (const pl of pg) add(pl.img)
  const pageIds: number[] = []
  const pageObjs: { id: number; content: number; body: string; res: string }[] = []
  for (const pg of pages) {
    const id = next++, content = next++
    pageIds.push(id)
    const body = pg.map((pl, i) => `q ${(pl.m || [pl.w, 0, 0, pl.h, pl.x, pl.y]).map((v) => v.toFixed(3)).join(' ')} cm /Im${i} Do Q`).join('\n')
    const res = pg.map((pl, i) => `/Im${i} ${ids.get(pl.img)} 0 R`).join(' ')
    pageObjs.push({ id, content, body, res })
  }

  push('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n')
  offsets[1] = pos; push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  offsets[2] = pos; push(`2 0 obj\n<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] >>\nendobj\n`)
  for (const { id, img } of imgObjs) {
    offsets[id] = pos
    const len = size(img.parts)
    const cs = img.colors === 3 ? '/DeviceRGB' : '/DeviceGray'
    const sm = img.smask ? ` /SMask ${ids.get(img.smask)} 0 R` : ''
    const dp = img.parms ? ` /DecodeParms ${img.parms}` : ''
    push(`${id} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /${img.filter}${dp}${sm} /Length ${len} >>\nstream\n`)
    for (const part of img.parts) push(part)
    push('\nendstream\nendobj\n')
  }
  for (const p of pageObjs) {
    offsets[p.id] = pos
    push(`${p.id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << ${p.res} >> >> /Contents ${p.content} 0 R >>\nendobj\n`)
    offsets[p.content] = pos
    push(`${p.content} 0 obj\n<< /Length ${p.body.length} >>\nstream\n${p.body}\nendstream\nendobj\n`)
  }
  const xref = pos
  let x = `xref\n0 ${next}\n0000000000 65535 f \n`
  for (let i = 1; i < next; i++) x += `${String(offsets[i] || 0).padStart(10, '0')} 00000 n \n`
  push(x)
  push(`trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  // the header line has 4 non-ASCII chars written as single bytes
  return new Blob(out.map((p) => typeof p === 'string' ? latin1(p) : p) as BlobPart[], { type: 'application/pdf' })
}

function latin1(s: string) {
  const u = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 0xff
  return u
}
