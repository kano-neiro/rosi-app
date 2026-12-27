// Decodes an 8-bit PNG (gray, RGB or RGBA, not interlaced) straight to gray, for fitting a
// redrawn crop onto its page. Inflating runs in the runtime's native DecompressionStream.
import type { Gray } from '../../src/fit'

export async function inflate(parts: Uint8Array[]): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate')
  const out = new Response(ds.readable).arrayBuffer()
  const w = ds.writable.getWriter()
  for (const p of parts) await w.write(p as Uint8Array<ArrayBuffer>)
  await w.close()
  return new Uint8Array(await out)
}

export async function deflate(b: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate')
  const out = new Response(cs.readable).arrayBuffer()
  const w = cs.writable.getWriter()
  await w.write(b as Uint8Array<ArrayBuffer>)
  await w.close()
  return new Uint8Array(await out)
}

export async function pngGray(b: Uint8Array): Promise<Gray> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const w = dv.getUint32(16), h = dv.getUint32(20), bit = b[24], ct = b[25], il = b[28]
  const ch = ct === 0 ? 1 : ct === 2 ? 3 : ct === 4 ? 2 : ct === 6 ? 4 : 0
  if (bit !== 8 || il !== 0 || !ch) throw new Error(`png type ${bit}/${ct}/${il}`)
  const parts: Uint8Array[] = []
  let p = 8
  while (p + 8 <= b.length) {
    const len = dv.getUint32(p)
    const ty = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7])
    if (ty === 'IDAT') parts.push(b.subarray(p + 8, p + 8 + len))
    if (ty === 'IEND') break
    p += 12 + len
  }
  const raw = await inflate(parts)
  const stride = w * ch
  let prev = new Uint8Array(stride), cur = new Uint8Array(stride)
  const d = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const o = y * (stride + 1) + 1, f = raw[o - 1]
    if (f === 0) cur.set(raw.subarray(o, o + stride))
    else if (f === 1) for (let i = 0; i < stride; i++) cur[i] = raw[o + i] + (i >= ch ? cur[i - ch] : 0)
    else if (f === 2) for (let i = 0; i < stride; i++) cur[i] = raw[o + i] + prev[i]
    else if (f === 3) for (let i = 0; i < stride; i++) cur[i] = raw[o + i] + (((i >= ch ? cur[i - ch] : 0) + prev[i]) >> 1)
    else for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0, up = prev[i], c = i >= ch ? prev[i - ch] : 0
      const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c)
      cur[i] = raw[o + i] + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c)
    }
    const row = y * w
    if (ch === 1 || ch === 2) for (let x = 0; x < w; x++) d[row + x] = cur[x * ch]
    else for (let x = 0, j = 0; x < w; x++, j += ch) d[row + x] = 0.299 * cur[j] + 0.587 * cur[j + 1] + 0.114 * cur[j + 2]
    const t = prev; prev = cur; cur = t
  }
  return { w, h, d }
}
