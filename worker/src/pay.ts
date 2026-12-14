// Payments through Aitole (Kaspi Pay): https://aitole.kz/docs
// A paid book is created as 'unpaid'; it starts drawing only when the checkout is paid
// (webhook, the app's status checks, or the cron, whichever comes first).
// Without AITOLE_KEY the server works in test mode: every checkout counts as paid at once.
import type { Env } from './env'
import { BUNDLE_PRICE, PRICES } from '../../src/prices'
import type { Order } from './orders'

const API = 'https://api.aitole.kz'

export const payEnabled = (env: Env) => !!env.AITOLE_KEY

/** What these orders cost together. The bundle price applies to a printed ертегі + боямақ pair. */
export function amountFor(orders: Order[]) {
  const prods = orders.map((o) => o.data.product).sort().join('+')
  if (orders.length === 2 && prods === 'boyamaq+ertegi' && orders.every((o) => o.data.format === 'print')) return BUNDLE_PRICE
  let sum = 0
  for (const o of orders) {
    const p = PRICES[o.data.product as keyof typeof PRICES]
    const v = p?.[o.data.format === 'print' ? 'print' : 'pdf']
    if (!v) return 0
    sum += v
  }
  return sum
}

type Checkout = { id?: string; status?: string; url?: string; pay_url?: string; payment_url?: string; checkout_url?: string; paid_at?: string | null }

/** Creates (or returns the same) checkout for this group of orders. */
export async function createCheckout(env: Env, orders: Order[], amount: number) {
  const main = orders[0]
  const ru = main.data.lang === 'ru'
  const d = (main.data.delivery || {}) as { name?: string; phone?: string }
  const name = orders.length > 1 ? (ru ? 'Комплект: сказка + раскраска' : 'Комплект: ертегі + боямақ') : main.data.title
  const body: Record<string, unknown> = {
    amount,
    order_id: main.id,
    items: [{ name: name.slice(0, 120), quantity: 1, price: amount }],
    success_url: 'https://t.me/ertegimbot',
    expires_in: 3600,
  }
  const phone = (d.phone || '').replace(/\D/g, '')
  if (d.name || phone.length >= 10) body.customer = { ...(d.name ? { name: String(d.name).slice(0, 60) } : {}), ...(phone.length >= 10 ? { phone: '+7' + phone.slice(-10) } : {}) }
  const r = await fetch(`${API}/v2/checkouts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': env.AITOLE_KEY!, 'Idempotency-Key': `rosi-${main.id}-${amount}` },
    body: JSON.stringify(body),
  })
  const j = (await r.json().catch(() => ({}))) as Checkout & { error?: string; existing_id?: string }
  if (!r.ok || !j.id) { console.log('checkout', r.status, JSON.stringify(j).slice(0, 300)); throw new Error(`checkout ${r.status} ${j.error || ''}`) }
  const url = j.url || j.pay_url || j.payment_url || j.checkout_url || `https://aitole.kz/pay/o/${j.id}`
  return { id: j.id, url }
}

const PAID = ['paid', 'completed', 'succeeded', 'success', 'done']
/** true when the checkout is paid. */
export async function checkoutPaid(env: Env, id: string) {
  const r = await fetch(`${API}/v2/checkouts/${encodeURIComponent(id)}`, { headers: { 'X-API-Key': env.AITOLE_KEY! } })
  if (!r.ok) return false
  const j = (await r.json().catch(() => ({}))) as Checkout
  return PAID.includes(String(j.status || '').toLowerCase()) || !!j.paid_at
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

/** Webhook check: X-Webhook-Signature = sha256=HMAC_SHA256(secret, `${timestamp}.${raw body}`), fresh within 5 minutes. */
export async function validHook(env: Env, req: Request, raw: string) {
  if (!env.AITOLE_HOOK_SECRET) return false
  const ts = req.headers.get('X-Webhook-Timestamp') || ''
  const sig = req.headers.get('X-Webhook-Signature') || ''
  const t = Number(ts)
  if (!t || Math.abs(Date.now() / 1000 - (t > 1e12 ? t / 1000 : t)) > 300) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.AITOLE_HOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const want = 'sha256=' + hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}.${raw}`)))
  if (want.length !== sig.length) return false
  let diff = 0
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i)
  return diff === 0
}
