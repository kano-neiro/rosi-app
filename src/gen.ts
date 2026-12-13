// Face swap on preview pages through our small API (the Higgsfield key lives on the server).
// The model gets a square crop around the hero's face; we paste only an oval with the
// new face back into the page, so the rest of the page stays exactly as drawn.
import { tg } from './tg'

export const API_BASE: string = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_BASE || ''

type Face = { id: string; box: [number, number, number]; oval: [number, number, number, number] }

// Keyed by page file name. box = x, y, size of the crop in page pixels (720 wide);
// oval = centre x, centre y, radius x, radius y as parts of the crop.
const FACES: Record<string, Face> = {
  'aiaru_1_clean.jpg': { id: 'aiaru_1', box: [197, 195, 240], oval: [0.48, 0.54, 0.17, 0.24] },
  'aiaru_2.jpg': { id: 'aiaru_2', box: [225, 315, 240], oval: [0.5, 0.56, 0.18, 0.25] },
}

const fileOf = (src: string) => src.split('/').pop() || ''
export const faceFor = (src: string) => FACES[fileOf(src)]
export const canSwap = (srcs: string[]) => !!API_BASE && srcs.some((s) => faceFor(s))

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const loadImg = (src: string) => new Promise<HTMLImageElement>((res, rej) => {
  const i = new Image(); i.crossOrigin = 'anonymous'
  i.onload = () => res(i); i.onerror = () => rej(new Error('img ' + src)); i.src = src
})

async function compose(pageSrc: string, face: Face, result: Blob) {
  const [page, gen] = await Promise.all([loadImg(pageSrc), loadImg(URL.createObjectURL(result))])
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
  return c.toDataURL('image/jpeg', 0.86)
}

function dataUrlToBlob(d: string) {
  const [h, b] = d.split(',')
  const type = h.match(/data:(.*?);/)?.[1] || 'image/jpeg'
  const bin = atob(b); const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return new Blob([u], { type })
}

export type SwapError = 'limit' | 'photo' | 'nsfw' | 'failed' | 'network'

/** Returns page src -> new page (data URL). Calls onStep(0..1) as jobs finish. */
export async function swapFaces(photo: string, pageSrcs: string[], onStep: (k: number) => void, signal?: AbortSignal): Promise<Record<string, string>> {
  const targets = pageSrcs.filter((s) => faceFor(s))
  const fd = new FormData()
  fd.append('photo', dataUrlToBlob(photo), 'photo.jpg')
  fd.append('pages', targets.map((s) => faceFor(s).id).join(','))
  let r: Response
  try {
    r = await fetch(API_BASE + '/swap', { method: 'POST', body: fd, signal, headers: { 'X-Tg-Init-Data': tg()?.initData || '' } })
  } catch { throw 'network' as SwapError }
  if (r.status === 429) throw 'limit' as SwapError
  if (r.status === 400) throw 'photo' as SwapError
  if (!r.ok) throw 'failed' as SwapError
  const { jobs } = (await r.json()) as { jobs: { page: string; id: string }[] }

  const out: Record<string, string> = {}
  let done = 0
  await Promise.all(jobs.map(async (job) => {
    const src = targets.find((s) => faceFor(s).id === job.page)!
    for (let i = 0; i < 100; i++) {
      await sleep(i < 3 ? 4000 : 2500)
      if (signal?.aborted) throw 'network' as SwapError
      const st = await fetch(`${API_BASE}/status/${job.id}`, { signal }).then((x) => x.json()).catch(() => null) as { status: string; ready: boolean } | null
      if (!st) continue
      if (st.status === 'nsfw') throw 'nsfw' as SwapError
      if (st.status === 'failed' || st.status === 'canceled') throw 'failed' as SwapError
      if (st.ready) {
        const img = await fetch(`${API_BASE}/img/${job.id}`, { signal })
        if (!img.ok) throw 'failed' as SwapError
        out[src] = await compose(src, faceFor(src), await img.blob())
        done++; onStep(done / jobs.length)
        return
      }
    }
    throw 'failed' as SwapError
  }))
  return out
}
