// Face swap on book pages through our small API (the Higgsfield key lives on the server).
// The model gets a square crop around the hero's face; we paste only a soft oval with the
// new face back into the page, so the rest of the page stays exactly as drawn.
import { tg } from './tg'

export const API_BASE: string = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_BASE || ''

type Face = { id: string; box: [number, number, number]; oval: [number, number, number, number] }

// Keyed by page file name. box = x, y, size of the crop in page pixels (720 wide);
// oval = centre x, centre y, radius x, radius y as parts of the crop.
const FACES: Record<string, Face> = {
  'aiaru_1_clean.jpg': { id: 'aiaru_1', box: [197, 195, 240], oval: [0.48, 0.54, 0.17, 0.24] },
  'aiaru_2.jpg': { id: 'aiaru_2', box: [225, 315, 240], oval: [0.5, 0.56, 0.18, 0.25] },
  'aiaru_3.jpg': { id: 'aiaru_3', box: [297, 377, 200], oval: [0.5, 0.5, 0.19, 0.23] },
  'aiaru_4.jpg': { id: 'aiaru_4', box: [283, 366, 200], oval: [0.5, 0.5, 0.19, 0.23] },
  'aiaru_5.jpg': { id: 'aiaru_5', box: [259, 577, 200], oval: [0.5, 0.5, 0.17, 0.2] },
  'aiaru_6.jpg': { id: 'aiaru_6', box: [250, 492, 200], oval: [0.5, 0.5, 0.17, 0.22] },
  'aiaru_7.jpg': { id: 'aiaru_7', box: [144, 410, 200], oval: [0.5, 0.5, 0.17, 0.22] },
  'aiaru_8.jpg': { id: 'aiaru_8', box: [186, 402, 200], oval: [0.5, 0.5, 0.17, 0.22] },
  'aiaru_9.jpg': { id: 'aiaru_9', box: [177, 468, 200], oval: [0.5, 0.5, 0.15, 0.2] },
  'szl_1.jpg': { id: 'szl_1', box: [88, 263, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_1.jpg': { id: 'szc_1', box: [88, 263, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_2.jpg': { id: 'szl_2', box: [103, 277, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_2.jpg': { id: 'szc_2', box: [103, 277, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_3.jpg': { id: 'szl_3', box: [106, 242, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_3.jpg': { id: 'szc_3', box: [106, 242, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_4.jpg': { id: 'szl_4', box: [112, 232, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_4.jpg': { id: 'szc_4', box: [112, 232, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_5.jpg': { id: 'szl_5', box: [120, 234, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_5.jpg': { id: 'szc_5', box: [120, 234, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_6.jpg': { id: 'szl_6', box: [104, 282, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_6.jpg': { id: 'szc_6', box: [104, 282, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_7.jpg': { id: 'szl_7', box: [70, 272, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_7.jpg': { id: 'szc_7', box: [70, 272, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_8.jpg': { id: 'szl_8', box: [182, 279, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_8.jpg': { id: 'szc_8', box: [196, 290, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_2.jpg': { id: 'bqg_2', box: [215, 307, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_3.jpg': { id: 'bqg_3', box: [192, 285, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_4.jpg': { id: 'bqg_4', box: [197, 333, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_5.jpg': { id: 'bqg_5', box: [197, 307, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_6.jpg': { id: 'bqg_6', box: [185, 379, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_7.jpg': { id: 'bqg_7', box: [187, 339, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_8.jpg': { id: 'bqg_8', box: [210, 394, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_9.jpg': { id: 'bqg_9', box: [194, 444, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'sanzhar_cover_clean.jpg': { id: 'szcover', box: [135, 209, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_1_clean.jpg': { id: 'bqgcover', box: [114, 250, 320], oval: [0.5, 0.5, 0.23, 0.27] },
}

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

function dataUrlToBlob(d: string) {
  const [h, b] = d.split(',')
  const type = h.match(/data:(.*?);/)?.[1] || 'image/jpeg'
  const bin = atob(b); const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return new Blob([u], { type })
}

export type SwapError = 'limit' | 'photo' | 'nsfw' | 'failed' | 'network'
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
