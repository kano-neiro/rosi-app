// Face swap on book pages through our small API (the Higgsfield key lives on the server).
// The model gets a square crop around the hero's face; we paste only a soft oval with the
// new face back into the page, so the rest of the page stays exactly as drawn.
import { tg } from './tg'

export const API_BASE: string = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_BASE || ''

import { FACES } from './faces'
import type { Face } from './faces'
import { HEROES, HZ_V } from './heroes'
import { align, buildMask, toGray } from './fit'

const fileOf = (src: string) => src.split('/').pop() || ''
export const faceFor = (src: string): Face | undefined => FACES[fileOf(src)]
export const canSwap = (srcs: string[]) => !!API_BASE && srcs.some((s) => faceFor(s))

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const loadImg = (src: string) => new Promise<HTMLImageElement>((res, rej) => {
  const i = new Image(); i.crossOrigin = 'anonymous'
  i.onload = () => res(i); i.onerror = () => rej(new Error('img ' + src)); i.src = src
})

export async function compose(pageSrc: string, result: Blob) {
  const face = faceFor(pageSrc)!
  const url = URL.createObjectURL(result)
  const [page, gen] = await Promise.all([loadImg(pageSrc), loadImg(url)])
  URL.revokeObjectURL(url)
  const c = document.createElement('canvas'); c.width = page.naturalWidth; c.height = page.naturalHeight
  const ctx = c.getContext('2d')!
  ctx.drawImage(page, 0, 0)
  const [x, y, size] = face.box
  const k = page.naturalWidth / 720
  const S = Math.round(size * k)
  // the new crop, masked by a soft oval
  const f = document.createElement('canvas'); f.width = S; f.height = S
  const fx = f.getContext('2d')!
  fx.drawImage(gen, 0, 0, S, S)
  const [ox, oy, rx, ry] = face.oval
  fx.globalCompositeOperation = 'destination-in'
  fx.save()
  fx.translate(ox * S, oy * S); fx.scale(1, ry / rx)
  const R = rx * S * 1.22
  const g = fx.createRadialGradient(0, 0, R * 0.72, 0, 0, R)
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)')
  fx.fillStyle = g; fx.fillRect(-S, -S * 2, S * 2, S * 4)
  fx.restore()
  ctx.drawImage(f, Math.round(x * k), Math.round(y * k))
  return c.toDataURL('image/jpeg', 0.88)
}

/** v2: the whole child redrawn in a crop around them; fitted onto the page with a soft mask (src/fit.ts). */
export async function compose2(pageSrc: string, result: Blob) {
  const id = faceFor(pageSrc)?.id || ''
  const hero = HEROES[id]
  if (!hero) throw new Error('no hero ' + id)
  const url = URL.createObjectURL(result)
  const [page, gen, ref] = await Promise.all([loadImg(pageSrc), loadImg(url), loadImg(`./hz/${id}_g.png?v=${HZ_V}`)])
  URL.revokeObjectURL(url)
  const pixels = (img: HTMLImageElement) => {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
    const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(img, 0, 0)
    return { c, d: x.getImageData(0, 0, c.width, c.height).data }
  }
  const g = pixels(gen), o = pixels(ref)
  const gw = g.c.width, gh = g.c.height
  const G = toGray(g.d, gw, gh, 4), O = toGray(o.d, o.c.width, o.c.height, 4)
  const fit = align(O, G, hero, gw, gh)
  const mask = buildMask(O, G, hero, fit, gw, gh)
  // the redrawn crop with the mask as its alpha
  const mc = document.createElement('canvas'); mc.width = mask.w; mc.height = mask.h
  const mx = mc.getContext('2d')!, md = mx.createImageData(mask.w, mask.h)
  for (let i = 0; i < mask.d.length; i++) md.data[i * 4 + 3] = mask.d[i]
  mx.putImageData(md, 0, 0)
  const gx = g.c.getContext('2d')!
  gx.globalCompositeOperation = 'destination-in'
  gx.imageSmoothingQuality = 'high'
  gx.drawImage(mc, 0, 0, gw, gh)
  const c = document.createElement('canvas'); c.width = page.naturalWidth; c.height = page.naturalHeight
  const ctx = c.getContext('2d')!
  ctx.drawImage(page, 0, 0)
  const k = page.naturalWidth / 720, [cx, cy] = hero.crop
  ctx.imageSmoothingQuality = 'high'
  ctx.setTransform(k / fit.sx, 0, 0, k / fit.sy, k * (cx - fit.tx / fit.sx), k * (cy - fit.ty / fit.sy))
  ctx.drawImage(g.c, 0, 0)
  return c.toDataURL('image/jpeg', 0.9)
}

/** A picture from the server as a JPEG data URL, at most `max` px wide. */
export async function toDataUrl(result: Blob, max = 900) {
  const url = URL.createObjectURL(result)
  const img = await loadImg(url)
  URL.revokeObjectURL(url)
  const k = Math.min(1, max / img.naturalWidth)
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.86)
}

export function dataUrlToBlob(d: string) {
  const [h, b] = d.split(',')
  const type = h.match(/data:(.*?);/)?.[1] || 'image/jpeg'
  const bin = atob(b); const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return new Blob([u], { type })
}

export type SwapError = 'limit' | 'photo' | 'nsfw' | 'failed' | 'network' | 'tg'
export type Job = { src: string; id: string }

/** Sends the photo once and starts one generation per page that has a face. */
export async function submitSwap(photo: string, pageSrcs: string[], signal?: AbortSignal): Promise<Job[]> {
  const targets = pageSrcs.filter((s) => faceFor(s))
  if (!targets.length) return []
  const fd = new FormData()
  fd.append('photo', dataUrlToBlob(photo), 'photo.jpg')
  fd.append('pages', targets.map((s) => faceFor(s)!.id).join(','))
  let r: Response
  try {
    r = await fetch(API_BASE + '/swap', { method: 'POST', body: fd, signal, headers: { 'X-Tg-Init-Data': tg()?.initData || '' } })
  } catch { throw 'network' as SwapError }
  if (r.status === 429) throw 'limit' as SwapError
  if (r.status === 400) throw 'photo' as SwapError
  if (!r.ok) throw 'failed' as SwapError
  const { jobs } = (await r.json()) as { jobs: { page: string; id: string }[] }
  return jobs.map((j) => ({ id: j.id, src: targets.find((s) => faceFor(s)!.id === j.page)! }))
}

/** One status check. Returns the finished page as a data URL, 'wait', or throws. */
export async function checkJob(job: Job, signal?: AbortSignal): Promise<string | 'wait'> {
  const st = await fetch(`${API_BASE}/status/${job.id}`, { signal }).then((x) => x.json()).catch(() => null) as { status: string; ready: boolean } | null
  if (!st) return 'wait'
  if (st.status === 'nsfw') throw 'nsfw' as SwapError
  if (st.status === 'failed' || st.status === 'canceled') throw 'failed' as SwapError
  if (!st.ready) return 'wait'
  const img = await fetch(`${API_BASE}/img/${job.id}`, { signal })
  if (!img.ok) throw 'failed' as SwapError
  return compose(job.src, await img.blob())
}

/** Preview: submit and wait for all pages. Returns page src -> new page. */
export async function swapFaces(photo: string, pageSrcs: string[], onStep: (k: number) => void, signal?: AbortSignal): Promise<Record<string, string>> {
  const jobs = await submitSwap(photo, pageSrcs, signal)
  const out: Record<string, string> = {}
  let done = 0
  await Promise.all(jobs.map(async (job) => {
    for (let i = 0; i < 100; i++) {
      await sleep(i < 3 ? 4000 : 2500)
      if (signal?.aborted) throw 'network' as SwapError
      const r = await checkJob(job, signal)
      if (r !== 'wait') { out[job.src] = r; done++; onStep(done / jobs.length); return }
    }
    throw 'failed' as SwapError
  }))
  return out
}

/** Sends the finished PDF to the user's Telegram chat through the bot. */
export async function sendPdf(pdf: Blob, name: string) {
  const fd = new FormData(); fd.append('pdf', pdf, name)
  const r = await fetch(API_BASE + '/send-pdf', { method: 'POST', body: fd, headers: { 'X-Tg-Init-Data': tg()?.initData || '' } })
  return r.ok
}
