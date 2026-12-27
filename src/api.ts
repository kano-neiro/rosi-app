// Orders on our server: they keep drawing when the app is closed, and the PDF goes to the chat.
import { API_BASE, compose, compose2, faceFor, toDataUrl } from './gen'
import type { SwapError } from './gen'
import { tg } from './tg'

const CID = 'rosi-cid'
export function clientId() {
  let c = ''
  try { c = localStorage.getItem(CID) || '' } catch { /* private mode */ }
  if (!/^[a-z0-9]{12,40}$/.test(c)) {
    c = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24)
    try { localStorage.setItem(CID, c) } catch { /* ignore */ }
  }
  return c
}
const headers = () => ({ 'X-Tg-Init-Data': tg()?.initData || '', 'X-Client-Id': clientId() })

export type ServerPage = { src: string; job?: string; state: 'none' | 'wait' | 'done' | 'fail' }
export type ServerOrder = {
  id: string; kind: 'preview' | 'book'; status: 'unpaid' | 'drawing' | 'sending' | 'ready' | 'failed'; created: number
  product: string; gender: string; title: string; nom: string
  pages: ServerPage[]; done: number; total: number; pdf: boolean; err?: string
  format?: 'pdf' | 'print'; stage?: 'accepted' | 'printing' | 'shipping' | 'delivered'
  v?: 2; sheet?: string // v2: the whole child is redrawn; `sheet` is the job of their character sheet
}

export async function createOrder(fd: FormData): Promise<ServerOrder> {
  let r: Response
  try { r = await fetch(API_BASE + '/order', { method: 'POST', body: fd, headers: headers() }) } catch { throw 'network' as SwapError }
  if (r.status === 409) {
    // this account already has its one free preview for this book: open that one
    const j = (await r.json().catch(() => ({}))) as { order?: ServerOrder }
    if (j.order) throw { used: j.order }
  }
  if (r.status === 403) throw 'tg' as SwapError
  if (r.status === 429) throw 'limit' as SwapError
  if (r.status === 400) throw 'photo' as SwapError
  if (!r.ok) throw 'failed' as SwapError
  return ((await r.json()) as { order: ServerOrder }).order
}

export async function fetchOrder(id: string): Promise<ServerOrder | null> {
  const r = await fetch(`${API_BASE}/order/${id}`, { headers: headers(), cache: 'no-store' }).catch(() => null)
  if (!r) return null
  if (r.status === 404) throw 'gone'
  if (!r.ok) return null
  return ((await r.json()) as { order: ServerOrder }).order
}

export async function fetchOrders(): Promise<ServerOrder[] | null> {
  if (!API_BASE) return null
  const r = await fetch(`${API_BASE}/orders`, { headers: headers(), cache: 'no-store' }).catch(() => null)
  if (!r || !r.ok) return null
  const j = (await r.json()) as { orders: ServerOrder[]; test_price?: number }
  testPrice = j.test_price || 0
  return j.orders
}

/** The owners' test price (0 for customers): the server charges it instead of the real one. */
export let testPrice = 0

export async function resendPdf(id: string) {
  const r = await fetch(`${API_BASE}/order/${id}/resend`, { method: 'POST', headers: headers() }).catch(() => null)
  return !!r?.ok && ((await r.json()) as { ok: boolean }).ok
}

export const pageSrc = (file: string) => `./m/${file}`

/** Key of the character sheet (v2) in the map composeDone returns. */
export const SHEET = 'sheet'

/** Finished pages of an order as full pages (data URLs), keyed by the app's page src
 * (plus the character sheet under SHEET for v2 orders). */
export async function composeDone(o: ServerOrder, skip: Record<string, string> = {}, sheet = true) {
  const out: Record<string, string> = {}
  const tasks = o.pages.map(async (p) => {
    const src = pageSrc(p.src)
    if (p.state !== 'done' || !p.job || !faceFor(src) || skip[src]) return
    const r = await fetch(`${API_BASE}/img/${p.job}`, { cache: 'no-store' }).catch(() => null)
    if (!r || !r.ok) return
    const blob = await r.blob()
    out[src] = o.v === 2 ? await compose2(src, blob).catch((e) => { console.log('compose2', String(e)); return '' }) : await compose(src, blob)
    if (!out[src]) delete out[src]
  })
  if (sheet && o.v === 2 && o.sheet) tasks.push((async () => {
    const r = await fetch(`${API_BASE}/img/${o.sheet}`, { cache: 'no-store' }).catch(() => null)
    if (r?.ok) out[SHEET] = await toDataUrl(await r.blob()).catch(() => '')
    if (!out[SHEET]) delete out[SHEET]
  })())
  await Promise.all(tasks)
  return out
}

/** Pays for book orders: test mode answers paid at once, otherwise gives the Kaspi payment page. */
export async function payOrders(ids: string[]): Promise<{ paid?: boolean; url?: string; amount?: number }> {
  const r = await fetch(API_BASE + '/pay', { method: 'POST', body: JSON.stringify({ orders: ids }), headers: { ...headers(), 'Content-Type': 'application/json' } }).catch(() => null)
  if (!r) throw 'network'
  if (!r.ok) throw 'failed'
  return r.json()
}

export function openPay(url: string) {
  const t = tg()
  if (t?.openLink) t.openLink(url)
  else window.open(url, '_blank')
}
