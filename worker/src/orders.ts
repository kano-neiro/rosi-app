// Orders live on the server, so a book keeps drawing after the app is closed.
// A cron tick (every minute) and the app's own status checks both move an order forward.
// When a book is ready the PDF goes straight to the user's Telegram chat.
import type { Env } from './env'
import { isPainted, PAGES, status, submit, submitPage, submitSheet } from './hf'
import { FACES } from '../../src/faces'
import { HEROES, HZ_V } from '../../src/heroes'
import { align, buildMask, fitOk } from '../../src/fit'
import { deflate, pngGray } from './png'
import { MASKS } from './masks'
import { buildPdf, jpeg, png } from './pdf'
import type { Placement, PdfImage } from './pdf'
import type { Gray } from '../../src/fit'
import { appButton, sendPdfDoc, tgCall } from './tgapi'
import { admins, PICKUP } from './tgapi'
import { checkoutPaid } from './pay'

export type Kind = 'preview' | 'book'
export type Status = 'unpaid' | 'drawing' | 'sending' | 'ready' | 'failed'
export type PageState = { src: string; face?: string; job?: string; url?: string; tries: number; state: 'none' | 'wait' | 'done' | 'fail'; err?: string; fit?: number; best?: { url: string; job: string; fit: number } }
/** v2 (whole-figure swap): the character sheet every page is drawn from. */
export type SheetState = { job?: string; url?: string; tries: number; state: 'wait' | 'done' | 'fail'; style: string; err?: string }
export type OrderData = {
  product: string; gender: string; title: string; nom: string; lang: string
  photo: string; pages: PageState[]; from?: string
  v?: 2; sheet?: SheetState; model?: string // v2: the image model (testers may try another one)
  title_layer?: { w: number; h: number }; text_pack?: boolean; format?: 'pdf' | 'print'; delivery?: Record<string, unknown>; admin_sent?: boolean; cust_sent?: boolean; stage?: Stage; file_id?: string; notified?: boolean; seen?: number; send_tries?: number; starts?: number; err?: string
  checkout?: string; pay_url?: string; amount?: number; paid?: { at: number; by: string }; pay_checked?: number
}
export type Order = { id: string; uid: string; chat: number | null; kind: Kind; status: Status; data: OrderData; created: number; updated: number }

type Row = { id: string; uid: string; chat: number | null; kind: Kind; status: Status; data: string; created: number; updated: number }
const fromRow = (r: Row): Order => ({ ...r, data: JSON.parse(r.data) as OrderData })

export async function getOrder(env: Env, id: string) {
  const r = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<Row>()
  return r ? fromRow(r) : null
}
export async function listOrders(env: Env, uid: string) {
  const r = await env.DB.prepare('SELECT * FROM orders WHERE uid = ? ORDER BY created DESC LIMIT 40').bind(uid).all<Row>()
  return r.results.map(fromRow)
}
export async function saveOrder(env: Env, o: Order) {
  o.updated = Date.now()
  await env.DB.prepare('INSERT OR REPLACE INTO orders (id, uid, chat, kind, status, data, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(o.id, o.uid, o.chat, o.kind, o.status, JSON.stringify(o.data), o.created, o.updated).run()
}
export async function countToday(env: Env, uid: string, kind: Kind) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE uid = ? AND kind = ? AND created > ?').bind(uid, kind, Date.now() - 86400_000).first<{ n: number }>()
  return r?.n || 0
}
export async function putAsset(env: Env, id: string, name: string, bytes: ArrayBuffer) {
  await env.DB.prepare('INSERT OR REPLACE INTO assets (order_id, name, bytes) VALUES (?, ?, ?)').bind(id, name, bytes).run()
}
async function getAsset(env: Env, id: string, name: string) {
  const r = await env.DB.prepare('SELECT bytes FROM assets WHERE order_id = ? AND name = ?').bind(id, name).first<{ bytes: ArrayBuffer | number[] }>()
  if (!r) return null
  return r.bytes instanceof ArrayBuffer ? new Uint8Array(r.bytes) : new Uint8Array(r.bytes)
}

/** What the app sees. Finished pages are fetched through /img/:job. */
export type Stage = 'accepted' | 'printing' | 'shipping' | 'delivered'
export const STAGES: Stage[] = ['printing', 'shipping', 'delivered']

/** Buttons under a print order in the owners' chat: each one tells the customer. */
export const adminKb = (o: Order) => {
  const pickup = (o.data.delivery as { method?: string } | undefined)?.method === 'pickup'
  return {
    inline_keyboard: [
      [{ text: '🖨 Отдали в типографию', callback_data: `st:printing:${o.id}` }],
      [{ text: pickup ? '📦 Готова, можно забирать' : '📦 Книга готова, доставка', callback_data: `st:shipping:${o.id}` }],
      [{ text: pickup ? '✅ Клиент забрал' : '✅ Доставлено', callback_data: `st:delivered:${o.id}` }],
    ],
  }
}

/** What the customer gets when the owners move a print order. */
export function stageText(o: Order, st: Stage) {
  const t = o.data.title
  if (st === 'printing') return L(o, `🖨 «${t}» баспаға жіберілді. Кітап 1–2 күнде дайын болады.`, `🖨 «${t}» отдали в типографию. Книга будет готова через 1–2 дня.`)
  const pickup = (o.data.delivery as { method?: string } | undefined)?.method === 'pickup'
  if (st === 'shipping' && pickup) return L(o, `📦 «${t}» басылып шықты! Алып кетуге болады: ${PICKUP.kk}. Келер алдында осы чатқа жазыңыз.`, `📦 «${t}» напечатана! Можно забрать: ${PICKUP.ru}. Перед приездом напишите в этот чат.`)
  if (st === 'delivered' && pickup) return L(o, `✅ «${t}» қолыңызға тиді. Рахмет! Пікіріңізді жазсаңыз, қатты қуанамыз 🌸`, `✅ «${t}» у вас. Спасибо! Будем рады вашему отзыву 🌸`)
  if (st === 'shipping') return L(o, `📦 «${t}» басылып шықты! Жеткізу құнын есептеп, осы чатқа жазамыз.`, `📦 «${t}» напечатана! Посчитаем стоимость доставки и напишем в этот чат.`)
  if (st === 'delivered') return L(o, `✅ «${t}» жеткізілді. Рахмет! Пікіріңізді жазсаңыз, қатты қуанамыз 🌸`, `✅ «${t}» доставлена. Спасибо! Будем рады вашему отзыву 🌸`)
  return ''
}

export const publicOrder = (o: Order) => ({
  id: o.id, kind: o.kind, status: o.status, created: o.created,
  product: o.data.product, gender: o.data.gender, title: o.data.title, nom: o.data.nom,
  pages: o.data.pages.map((p) => ({ src: p.src, job: p.state === 'done' ? p.job : undefined, state: p.state })),
  v: o.data.v, sheet: o.data.sheet?.state === 'done' ? o.data.sheet.job : undefined,
  done: o.data.pages.filter((p) => p.state !== 'wait').length, total: o.data.pages.length,
  pdf: !!o.data.file_id && o.data.format !== 'print', err: o.data.err,
  format: o.data.format, stage: o.data.format === 'print' ? o.data.stage || 'accepted' : undefined,
})

const L = (o: Order, kk: string, ru: string) => (o.data.lang === 'ru' ? ru : kk)

/** Starts the page jobs. Pages already drawn in `reuse` (the preview) are copied.
 * v2: pages wait for the character sheet; advance() submits them once it is drawn. */
export async function startPages(env: Env, srcs: string[], photo: string, reuse?: PageState[], submitNow = true, v2 = false) {
  const pages: PageState[] = srcs.map((src) => {
    const face = FACES[src]?.id
    const old = reuse?.find((p) => p.src === src && (p.state === 'done' || p.state === 'wait'))
    if (old) return { ...old }
    const ok = !!face && !!PAGES[face] && (!v2 || !!HEROES[face])
    return { src, face: ok ? face : undefined, tries: 0, state: ok ? 'wait' : 'none' }
  })
  if (!submitNow || v2) return pages // drawn after payment (or after the sheet): advance() submits pages without a job
  await Promise.all(pages.map(async (p) => {
    if (p.state !== 'wait' || p.job) return
    try { p.job = await submit(env, p.face!, photo); p.tries = 1 } catch (e) { p.err = String(e).slice(0, 120); p.tries = 1 }
  }))
  return pages
}

/** Higgsfield's queue for our account is full (429): wait for the next tick, it is not the page's fault. */
const busy = (e: unknown) => /submit 429/.test(String(e))

/** v2: a new character sheet, styled after the first painted page of the book. */
export function newSheet(pages: PageState[]): SheetState {
  const faces = pages.map((p) => FACES[p.src]?.id).filter((f): f is string => !!f && !!HEROES[f])
  return { tries: 0, state: 'wait', style: faces.find(isPainted) || faces[0] || 'day_cover' }
}

/** v2: submits (or resubmits) the sheet; true if a request was made. */
async function sheetStep(env: Env, o: Order): Promise<number> {
  const s = o.data.sheet!
  if (s.state !== 'wait') return 0
  if (!s.job) {
    if (s.tries >= 3) { s.state = 'fail'; return 0 }
    s.tries++
    try { s.job = await submitSheet(env, o.data.photo, s.style, o.data.model) } catch (e) { s.err = String(e).slice(0, 120); if (busy(e)) s.tries-- }
    return 1
  }
  let st
  try { st = await status(env, s.job) } catch { return 1 }
  if (st.status === 'completed' && st.images?.[0]?.url) { s.state = 'done'; s.url = st.images[0].url }
  else if (['failed', 'nsfw', 'canceled'].includes(st.status)) {
    if (st.status === 'nsfw') s.err = 'nsfw'
    s.job = undefined
    if (s.tries >= 3) s.state = 'fail'
  }
  return 1
}

/** One step forward: check page jobs, retry failures, finish the order. Returns subrequests used. */
export async function advance(env: Env, o: Order, budget = 40): Promise<number> {
  if (o.status !== 'drawing') return 0
  let used = 0
  let changed = false
  const v2 = o.data.v === 2
  const sheet = o.data.sheet
  if (v2 && sheet && o.data.pages.some((p) => p.state === 'wait' && !p.job)) {
    const was = JSON.stringify(sheet)
    used += await sheetStep(env, o)
    if (JSON.stringify(sheet) !== was) changed = true
    if (sheet.state === 'fail') for (const p of o.data.pages) if (p.state === 'wait' && !p.job) { p.state = 'fail'; p.err = sheet.err === 'nsfw' ? 'nsfw' : p.err }
  }
  const redo = (p: PageState) => v2 ? submitPage(env, p.face!, o.data.photo, sheet!.url!, o.data.model) : submit(env, p.face!, o.data.photo)
  for (const p of o.data.pages) {
    if (p.state !== 'wait' || used >= budget - 2) continue
    if (!p.job) {
      if (v2 && sheet?.state !== 'done') continue // waits for the character sheet
      // first submit (v2, deferred books) or a submit that failed earlier
      if (p.tries >= 3) { if (p.best) { p.state = 'done'; p.url = p.best.url; p.job = p.best.job } else p.state = 'fail'; changed = true; continue }
      try { p.job = await redo(p); p.tries++; changed = true } catch (e) { p.err = String(e).slice(0, 120); if (!busy(e)) p.tries++; changed = true }
      used++; continue
    }
    let st
    try { st = await status(env, p.job); used++ } catch { used++; continue }
    if (st.status === 'completed' && st.images?.[0]?.url) {
      const url = st.images[0].url
      changed = true
      if (v2 && env.SWAP_CHECK === '1' && p.face && HEROES[p.face]) {
        // the model sometimes zooms in or moves the scene: such a page would show the old child at the edge
        let q: { ok: boolean; err: number } | null = null
        try { q = await check(env, p.face, url); used += 2 } catch (e) { console.log('check', p.face, String(e)) }
        if (q) p.fit = Math.round(q.err * 1000) / 1000
        if (q && !q.ok) {
          if (!p.best || q.err < p.best.fit) p.best = { url, job: p.job, fit: p.fit! }
          if (p.tries < 3) {
            p.job = undefined
            try { p.job = await redo(p); p.tries++ } catch (e) { p.err = String(e).slice(0, 120); if (!busy(e)) p.tries++ }
            used++; continue
          }
          p.state = 'done'; p.url = p.best.url; p.job = p.best.job; continue
        }
      }
      p.state = 'done'; p.url = url
    }
    else if (['failed', 'nsfw', 'canceled'].includes(st.status)) {
      changed = true
      if (st.status === 'nsfw') p.err = 'nsfw'
      if (p.tries >= 3) { p.state = 'fail'; continue }
      try { p.job = await redo(p); p.tries++ } catch (e) { p.job = undefined; if (!busy(e)) p.tries++ }
      used++
    }
  }
  const waiting = o.data.pages.some((p) => p.state === 'wait')
  const faces = o.data.pages.filter((p) => p.face)
  if (!waiting) {
    const allFailed = faces.length > 0 && faces.every((p) => p.state === 'fail')
    if (o.kind === 'preview') {
      o.status = allFailed ? 'failed' : 'ready'
      if (allFailed) o.data.err = faces.some((p) => p.err === 'nsfw') ? 'nsfw' : 'failed'
      changed = true
      // tell the user in the chat when the app is closed (no status checks for 20 s)
      if (!allFailed && o.chat && env.BOT_TOKEN && !o.data.notified && Date.now() - (o.data.seen || 0) > 20000) {
        await tgCall(env, 'sendMessage', {
          chat_id: o.chat,
          text: L(o, `✨ ${o.data.nom} бейнесімен алғашқы беттер дайын! Ашып қараңыз.`, `✨ Первые страницы с ${o.data.nom} готовы! Откройте и посмотрите.`),
          reply_markup: appButton(env, L(o, '📖 Қарау', '📖 Посмотреть'), 'resume'),
        }).catch(() => {}); used++
        o.data.notified = true
      }
      await saveOrder(env, o)
      return used
    }
    if (allFailed) { o.status = 'failed'; o.data.err = 'failed'; await saveOrder(env, o); return used }
    // book: claim it, so only one worker builds and sends the PDF
    const claim = await env.DB.prepare("UPDATE orders SET status = 'sending', updated = ? WHERE id = ? AND status = 'drawing'").bind(Date.now(), o.id).run()
    if (!claim.meta.changes) return used
    o.status = 'sending'
    // count the try before building: a worker killed on its CPU limit never reaches the catch
    o.data.starts = (o.data.starts || 0) + 1
    await saveOrder(env, o)
    try {
      used += await deliver(env, o)
      o.status = 'ready'
    } catch (e) {
      o.data.send_tries = (o.data.send_tries || 0) + 1
      o.data.err = String(e).slice(0, 200)
      o.status = o.data.send_tries >= 3 ? 'ready' : 'drawing' // pages are fine, the app can still show them
    }
    await saveOrder(env, o)
    return used
  }
  if (changed) await saveOrder(env, o)
  return used
}

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const maskCache = new Map<string, PdfImage>()
const maskFor = (id: string) => {
  if (!maskCache.has(id)) maskCache.set(id, jpeg(b64(MASKS[id])))
  return maskCache.get(id)!
}

const refCache = new Map<string, Promise<Gray>>()
/** The original crop in gray (small), for fitting a redrawn crop of this face. */
const refGray = (env: Env, face: string, get: (u: string) => Promise<Uint8Array>) => {
  if (!refCache.has(face)) refCache.set(face, get(new URL(`hz/${face}_g.png?v=${HZ_V}`, env.SITE).toString()).then(pngGray).catch((e) => { refCache.delete(face); throw e }))
  return refCache.get(face)!
}
const fetchBytes = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(`get ${r.status} ${u.slice(0, 80)}`); return new Uint8Array(await r.arrayBuffer()) }

/** v2: is this redrawn crop usable (close fit, no big zoom, the figure still inside)? */
async function check(env: Env, face: string, url: string) {
  const hero = HEROES[face]
  const [O, G] = await Promise.all([refGray(env, face, fetchBytes), fetchBytes(url).then(pngGray)])
  const fit = align(O, G, hero, G.w, G.h)
  return { ok: fitOk(fit, hero, G.w, G.h), err: Number.isFinite(fit.err) ? fit.err : 9 }
}

/** v2: the redrawn crop, fitted onto the page (A4 points) with a soft mask. */
async function fitted(env: Env, get: (u: string) => Promise<Uint8Array>, face: string, url: string, base: PdfImage, W = 595.28, H = 841.89): Promise<Placement> {
  const hero = HEROES[face]
  const bytes = await get(url)
  const img = png(bytes)
  const [O, G] = await Promise.all([refGray(env, face, get), pngGray(bytes)])
  const fit = align(O, G, hero, img.w, img.h)
  const mask = buildMask(O, G, hero, fit, img.w, img.h)
  img.smask = { w: mask.w, h: mask.h, filter: 'FlateDecode', colors: 1, parts: [await deflate(mask.d)] }
  // crop boxes are in page px of a 720-wide page
  const kx = W / 720, ky = H / (base.h * 720 / base.w)
  const [cx, cy] = hero.crop
  return { img, x: 0, y: 0, w: 0, h: 0, m: [kx * img.w / fit.sx, 0, 0, ky * img.h / fit.sy, kx * (cx - fit.tx / fit.sx), H - ky * cy - ky * (img.h - fit.ty) / fit.sy] }
}

/** Builds the A4 PDF (page + new face with a soft oval mask + cover title) and sends it to the chat. */
async function deliver(env: Env, o: Order): Promise<number> {
  const W = 595.28, H = 841.89
  let used = 0
  const get = async (url: string) => { used++; const r = await fetch(url); if (!r.ok) throw new Error(`get ${r.status} ${url.slice(0, 80)}`); return new Uint8Array(await r.arrayBuffer()) }
  // story text with the child's name: one JPEG per page, laid over the old text area
  const texts = new Map<string, { box: number[]; img: PdfImage }>()
  // the text layer is the heaviest part; if building the PDF died twice, send it without (old text)
  if (o.data.text_pack && (o.data.starts || 0) <= 2) {
    try {
      const pack = await getAsset(env, o.id, 'text_pack')
      if (pack) {
        const n = new DataView(pack.buffer, pack.byteOffset, pack.byteLength).getUint32(0)
        const head = JSON.parse(new TextDecoder().decode(pack.subarray(4, 4 + n))) as { page: string; box: number[]; len: number }[]
        let p = 4 + n
        for (const h of head) { texts.set(h.page, { box: h.box, img: jpeg(pack.subarray(p, p + h.len)) }); p += h.len }
      }
    } catch (e) { console.log('text pack', String(e)) }
  }
  const pages: Placement[][] = await Promise.all(o.data.pages.map(async (p, i) => {
    const base = jpeg(await get(new URL('m/' + p.src, env.SITE).toString()))
    const k = W / base.w, ky = H / base.h
    const pl: Placement[] = [{ img: base, x: 0, y: 0, w: W, h: H }]
    const f = FACES[p.src]
    if (o.data.v === 2) {
      // fitting decodes pictures: if building died twice (CPU limit), send the book without the new hero rather than nothing
      if (p.face && HEROES[p.face] && p.state === 'done' && p.url && (o.data.starts || 0) <= 2) {
        try { pl.push(await fitted(env, get, p.face, p.url, base, W, H)) } catch (e) { console.log('hero skipped', p.src, String(e)) }
      }
    } else if (f && p.state === 'done' && p.url) {
      try {
        const face = png(await get(p.url))
        face.smask = maskFor(f.id)
        const [bx, by, S] = f.box
        const s = base.w / 720
        pl.push({ img: face, x: bx * s * k, y: H - (by + S) * s * ky, w: S * s * k, h: S * s * ky })
      } catch (e) { console.log('face skipped', p.src, String(e)) }
    }
    const tx = texts.get(p.src)
    if (tx) {
      const s = base.w / 720, [x0, y0, x1, y1] = tx.box
      pl.push({ img: tx.img, x: x0 * s * k, y: H - y1 * s * ky, w: (x1 - x0) * s * k, h: (y1 - y0) * s * ky })
    }
    if (i === 0 && o.data.title_layer) {
      const rgb = await getAsset(env, o.id, 'title_rgb'), mask = await getAsset(env, o.id, 'title_mask')
      const tl = o.data.title_layer
      if (rgb && mask) { const t = jpeg(rgb); t.smask = { w: tl.w, h: tl.h, filter: 'FlateDecode', colors: 1, parts: [mask] }; pl.push({ img: t, x: 0, y: 0, w: W, h: H }) }
    }
    return pl
  }))
  const pdf = buildPdf(pages, W, H)
  const name = `${o.data.title.replace(/[^\p{L}\p{N} ]/gu, '').trim().replace(/ +/g, '_') || 'Rosi'}.pdf`
  if (o.data.format !== 'print') {
    if (o.chat && env.BOT_TOKEN) {
      o.data.file_id = await sendPdfDoc(env, o.chat, pdf, name,
        L(o, `📖 ${o.data.title} дайын!\nКітапты басып шығаруға немесе телефоннан оқуға болады.`, `📖 Книга «${o.data.title}» готова!\nЕё можно распечатать или читать с телефона.`),
        L(o, 'Менің кітаптарым', 'Мои книги'))
      used++
    }
    return used
  }
  // a printed book: only the owners get the PDF, with the address and buttons that tell the customer
  const owners = await admins(env)
  if (owners.length && env.BOT_TOKEN && !o.data.admin_sent) {
    const d = (o.data.delivery || {}) as Record<string, string | number | boolean>
    const u = (o.data.delivery as { tg?: { username?: string; first_name?: string } } | undefined)?.tg
    const cap = [
      `🖨 Заказ на печать: «${o.data.title}»${d.bundle ? ' (комплект)' : ''}`,
      `Получатель: ${d.name || '-'} · Тел: ${d.phone || '-'}`,
      d.method === 'pickup' ? '🏠 САМОВЫВОЗ (Алматы, Ауэзовский р-н, 1 мкр, 75)' : `Доставка: ${d.city || '-'} · Адрес: ${d.addr || '-'}`,
      d.note ? `Комментарий: ${d.note}` : '',
      u?.username ? `Telegram: @${u.username}` : u?.first_name ? `Telegram: ${u.first_name}` : '',
      d.method === 'pickup' ? `Оплачено: ${d.total || '-'} ₸.` : `Оплачено за книгу: ${d.total || '-'} ₸. Доставку посчитать и написать клиенту.`,
      `Заказ ${o.id.slice(0, 8)}`,
    ].filter(Boolean).join('\n').slice(0, 1000)
    let fid = o.data.file_id || ''
    for (const chat of owners) {
      try {
        if (fid) await tgCall(env, 'sendDocument', { chat_id: chat, document: fid, caption: cap, reply_markup: adminKb(o) })
        else fid = await sendPdfDoc(env, chat, pdf, name, cap, undefined, adminKb(o))
      } catch (e) { console.log('owner send', chat, String(e)) }
      used++
    }
    o.data.file_id = fid
    o.data.admin_sent = true
  }
  return used
}

/** Cron: move every unfinished order forward, newest first, within the subrequest budget. */
export async function tick(env: Env) {
  // checkouts paid while nobody was looking (no webhook, app closed)
  if (env.AITOLE_KEY) {
    const seen = new Set<string>()
    for (const o of await unpaidRecent(env, 4)) {
      const co = o.data.checkout!
      if (seen.has(co)) continue
      seen.add(co)
      if (await checkoutPaid(env, co).catch(() => false)) for (const x of await ordersByCheckout(env, co)) await startPaid(env, x, 'cron')
    }
  }
  // a send that died halfway: try again
  await env.DB.prepare("UPDATE orders SET status = 'drawing' WHERE status = 'sending' AND updated < ?").bind(Date.now() - 5 * 60_000).run()
  // give up on orders older than 6 hours
  await env.DB.prepare("UPDATE orders SET status = 'failed' WHERE status = 'drawing' AND created < ?").bind(Date.now() - 6 * 3600_000).run()
  const r = await env.DB.prepare("SELECT * FROM orders WHERE status = 'drawing' ORDER BY updated ASC LIMIT 10").all<Row>()
  let budget = 45
  for (const row of r.results) {
    if (budget < 8) break
    budget -= await advance(env, fromRow(row), budget).catch((e) => { console.log('tick', row.id, String(e)); return 4 })
  }
}

export async function resend(env: Env, o: Order) {
  if (!o.chat || !o.data.file_id || o.data.format === 'print') return false
  const r = await tgCall(env, 'sendDocument', { chat_id: o.chat, document: o.data.file_id, caption: `📖 ${o.data.title}` })
  return r.ok
}

/** A book was paid: start drawing it and tell the customer. */
export async function startPaid(env: Env, o: Order, by: string) {
  if (o.status !== 'unpaid') return
  o.status = 'drawing'
  o.data.paid = { at: Date.now(), by }
  await saveOrder(env, o)
  if (o.chat && env.BOT_TOKEN) {
    let text: string
    if (o.data.format === 'print') {
      const pickup = (o.data.delivery as { method?: string } | undefined)?.method === 'pickup'
      text = L(o, `✅ Төлем қабылданды: «${o.data.title}».\nКітапты баспаға дайындап жатырмыз, ол 1–2 күнде басылады.\n` +
        (pickup ? `Дайын болғанда осы чатқа жазамыз, тегін алып кетесіз: ${PICKUP.kk}.` : 'Жеткізу ақысы бөлек: қалаңызға қарай есептеп, осы чатқа жазамыз.'),
      `✅ Оплата получена: «${o.data.title}».\nГотовим книгу к печати, её напечатают за 1–2 дня.\n` +
        (pickup ? `Когда будет готова, напишем в этот чат. Забрать бесплатно: ${PICKUP.ru}.` : 'Доставка оплачивается отдельно: посчитаем по вашему городу и напишем в этот чат.'))
    } else {
      text = L(o, `✅ Төлем қабылданды!\n⏳ «${o.data.title}» жасалып жатыр, шамамен 3–5 минут. Қосымшаны жаба беріңіз: кітап дайын болғанда PDF осы чатқа келеді.`,
        `✅ Оплата получена!\n⏳ «${o.data.title}» уже рисуется, примерно 3–5 минут. Приложение можно закрыть: готовая книга в PDF придёт в этот чат.`)
    }
    await tgCall(env, 'sendMessage', { chat_id: o.chat, text, reply_markup: appButton(env, L(o, 'Менің кітаптарым', 'Мои книги'), 'books') }).catch(() => {})
  }
  await advance(env, o, 20).catch(() => 0)
}

/** All unpaid orders behind one checkout. */
export async function ordersByCheckout(env: Env, checkout: string) {
  const r = await env.DB.prepare("SELECT * FROM orders WHERE status = 'unpaid' AND json_extract(data, '$.checkout') = ?").bind(checkout).all<Row>()
  return r.results.map(fromRow)
}
export async function unpaidRecent(env: Env, limit = 5) {
  const r = await env.DB.prepare("SELECT * FROM orders WHERE status = 'unpaid' AND created > ? AND json_extract(data, '$.checkout') IS NOT NULL ORDER BY created DESC LIMIT ?").bind(Date.now() - 2 * 3600_000, limit).all<Row>()
  return r.results.map(fromRow)
}
