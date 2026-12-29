// Rosi API: keeps the Higgsfield key away from the browser and draws the books on the server.
//
// POST /order            form-data: kind (preview|book), product, gender, pages ("a.jpg,b.jpg"), title, nom, lang,
//                        photo (file) or from (preview order id), title_rgb + title_mask (jpeg, books only),
//                        text_pack (story text with the child's name, see src/texts.ts textPack)
//                        -> { order }
// GET  /order/:id        -> { order } (also moves it forward)
// GET  /orders           -> { orders } of this user
// POST /order/:id/resend -> sends the finished PDF to the chat again
// GET  /img/:job         -> a finished face crop (streamed, with CORS)
// POST /tg-hook          Telegram bot webhook (/start)
// POST /send-pdf         legacy: a PDF made in the app, sent to the chat
// POST /swap, GET /status/:id  legacy page jobs
// cron (every minute)    finishes orders while the app is closed, sends the PDF to the chat
//
// Who is who: a Telegram user (checked initData) or, outside Telegram, a random client id.
import type { Env } from './env'
import { isJob, MAX_PHOTO, PAGES, status, submit, submitSheet, uploadPhoto } from './hf'
import { admins, appButton, ensureHook, hmac, PICKUP, tgCall, validInitData } from './tgapi'
import { advance, countToday, getOrder, listOrders, newSheet, ordersByCheckout, publicOrder, putAsset, resend, saveOrder, stageText, startPaid, startPages, tick } from './orders'
import { amountFor, checkoutPaid, createCheckout, payEnabled, validHook } from './pay'
import type { Kind, Order, SheetState, Stage } from './orders'

const ORIGINS = ['https://kano-neiro.github.io']
const UUID = /^[0-9a-f-]{36}$/i
const PAGE = /^[a-z0-9_]+\.jpg$/
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PER_DAY = { preview: 15, book: 6 }

// Simple per-isolate limiter for the legacy endpoint.
const hits = new Map<string, number[]>()
function limited(ip: string, max = 60, windowMs = 3600_000) {
  const now = Date.now()
  const arr = (hits.get(ip) || []).filter((t) => now - t < windowMs)
  if (arr.length >= max) return true
  arr.push(now); hits.set(ip, arr)
  return false
}

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('Origin') || ''
  const ok = ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)
  return ok
    ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'Content-Type, X-Tg-Init-Data, X-Client-Id', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin' }
    : { Vary: 'Origin' }
}
const json = (req: Request, data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(req) } })

type TgUser = { id?: number; first_name?: string; last_name?: string; username?: string; language_code?: string; allows_write_to_pm?: boolean }
type Me = { uid: string; chat: number | null; user?: TgUser }

async function who(req: Request, env: Env): Promise<Me | null> {
  const init = req.headers.get('X-Tg-Init-Data') || ''
  if (init && env.BOT_TOKEN && (await validInitData(init, env.BOT_TOKEN))) {
    const u = JSON.parse(new URLSearchParams(init).get('user') || '{}') as TgUser
    if (u.id) return { uid: `tg:${u.id}`, chat: u.id, user: u }
  }
  const c = req.headers.get('X-Client-Id') || ''
  if (/^[a-z0-9]{12,40}$/i.test(c)) return { uid: `c:${c}`, chat: null }
  return null
}

/** Everyone who opened the app or the bot, for later mailings. */
async function saveUser(env: Env, chat: number, u: TgUser, src = '') {
  const now = Date.now()
  await env.DB.prepare(`INSERT INTO users (chat, first_name, last_name, username, lang, allows_pm, src, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(chat) DO UPDATE SET first_name = excluded.first_name, last_name = excluded.last_name, username = excluded.username, lang = excluded.lang,
    allows_pm = MAX(users.allows_pm, excluded.allows_pm), src = COALESCE(NULLIF(users.src, ''), excluded.src), last_seen = excluded.last_seen`)
    .bind(chat, (u.first_name || '').slice(0, 64), (u.last_name || '').slice(0, 64), (u.username || '').slice(0, 64), (u.language_code || '').slice(0, 8),
      u.allows_write_to_pm ? 1 : 0, src.slice(0, 64), now, now).run().catch((e) => console.log('user', String(e)))
}

// One free preview per Telegram account and product: every drawing costs money.
const FREE_PREVIEW = ['ertegi', 'boyamaq']
async function usedPreview(env: Env, uid: string, product: string) {
  const r = await env.DB.prepare('SELECT order_id FROM previews WHERE uid = ? AND product = ?').bind(uid, product).first<{ order_id: string }>()
  if (!r) return null
  const o = await getOrder(env, r.order_id)
  return o && o.status !== 'failed' ? o : null
}

/** The owners test the app like customers, but cheaply. */
export const TEST_PRICE = 100
async function isTester(env: Env, me: Me) {
  return !!me.chat && (await admins(env)).includes(me.chat)
}

const str = (f: FormData, k: string, max = 80) => String(f.get(k) || '').slice(0, max)

async function createOrder(req: Request, env: Env, me: Me) {
  const f = await req.formData()
  const kind = str(f, 'kind') as Kind
  if (kind !== 'preview' && kind !== 'book') return json(req, { error: 'kind' }, 400)
  // testers (the owners: ADMIN_CHAT + confirmed admins) skip the one-preview limit,
  // pay a test price and get books with the preview pages only (no extra drawing)
  const admin = await isTester(env, me)
  if (kind === 'preview') {
    const product = str(f, 'product', 20)
    if (!FREE_PREVIEW.includes(product)) return json(req, { error: 'product' }, 400)
    if (!me.chat) return json(req, { error: 'tg_only' }, 403)
    const used = admin ? null : await usedPreview(env, me.uid, product)
    if (used) return json(req, { error: 'used', order: publicOrder(used) }, 409)
  }
  if ((await countToday(env, me.uid, kind)) >= PER_DAY[kind]) return json(req, { error: 'limit' }, 429)
  const srcs = str(f, 'pages', 600).split(',').map((s) => s.split('/').pop() || '').filter((s) => PAGE.test(s)).slice(0, 14)
  if (!srcs.length) return json(req, { error: 'pages' }, 400)

  // v2 = the whole child is redrawn (head, hair, body), not only the face: the owners first
  const v2 = admin || env.SWAP_V2 === '1'
  // the testers can try another image model before the customers get it
  // testers try another model; a fal.ai model needs FAL_KEY, until then they stay on Muse
  const test = env.TEST_MODEL?.startsWith('fal/') && !env.FAL_KEY ? 'meta/muse-image-2.0/edit' : env.TEST_MODEL
  const model = v2 && admin && test ? test : undefined
  let photo = ''
  let reuse, prevSheet: SheetState | undefined
  const from = str(f, 'from')
  if (from) {
    const prev = await getOrder(env, from)
    if (prev && prev.uid === me.uid) {
      photo = prev.data.photo
      // pages of the other method don't mix into one book
      if ((prev.data.v === 2) === v2 && (prev.data.model || '') === (model || '')) { reuse = prev.data.pages; prevSheet = prev.data.sheet }
    }
  }
  if (!photo) {
    const file = f.get('photo')
    if (!(file instanceof File) || !PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO || file.size < 5000) return json(req, { error: 'photo' }, 400)
    photo = await uploadPhoto(env, file)
  }
  // a book is drawn only after payment (the app sends pay=2 and then calls /pay)
  const deferred = kind === 'book' && (str(f, 'pay', 4) === '2' || payEnabled(env))
  const pages = await startPages(env, srcs, photo, reuse, !deferred, v2)
  // a tester's book keeps the faces of the preview and leaves the other pages as they are: tests stay cheap
  if (kind === 'book' && admin) for (const p of pages) if (p.state === 'wait' && !p.job) { p.state = 'none'; p.face = undefined }
  let sheet: SheetState | undefined
  if (v2) {
    sheet = prevSheet && prevSheet.state !== 'fail' ? { ...prevSheet } : newSheet(pages)
    if (!deferred && sheet.state === 'wait' && !sheet.job && pages.some((p) => p.state === 'wait' && !p.job)) {
      try { sheet.job = await submitSheet(env, photo, sheet.style, model); sheet.tries = 1 } catch { return json(req, { error: 'upstream' }, 502) }
    }
  } else if (!deferred && pages.every((p) => p.face && !p.job && p.state === 'wait')) return json(req, { error: 'upstream' }, 502)

  const o: Order = {
    id: crypto.randomUUID(), uid: me.uid, chat: me.chat, kind, status: deferred ? 'unpaid' : 'drawing', created: Date.now(), updated: Date.now(),
    data: {
      product: str(f, 'product', 20), gender: str(f, 'gender', 10), title: str(f, 'title', 80), nom: str(f, 'nom', 40),
      lang: str(f, 'lang', 4) === 'ru' ? 'ru' : 'kk', photo, pages, from: from || undefined, seen: Date.now(),
      ...(v2 ? { v: 2 as const, sheet, ...(model ? { model } : {}) } : {}),
    },
  }
  const rgb = f.get('title_rgb'), mask = f.get('title_mask')
  if (kind === 'book' && rgb instanceof File && mask instanceof File && rgb.size < 1_500_000 && mask.size < 800_000) {
    await putAsset(env, o.id, 'title_rgb', await rgb.arrayBuffer())
    await putAsset(env, o.id, 'title_mask', await mask.arrayBuffer())
    o.data.title_layer = { w: Math.min(4000, Number(str(f, 'title_w')) || 1440), h: Math.min(6000, Number(str(f, 'title_h')) || 2036) }
  }
  if (kind === 'book') {
    o.data.format = str(f, 'format', 10) === 'print' ? 'print' : 'pdf'
    try { const d = JSON.parse(str(f, 'delivery', 1500) || 'null'); if (d && typeof d === 'object') o.data.delivery = d } catch { /* no address */ }
    if (o.data.format === 'print') {
      o.data.stage = 'accepted'
      if (me.user) o.data.delivery = { ...(o.data.delivery || {}), tg: { username: me.user.username || '', first_name: me.user.first_name || '' } }
    }
  }
  const tp = f.get('text_pack')
  if (kind === 'book' && tp instanceof File && tp.size > 8 && tp.size < 1_900_000) {
    await putAsset(env, o.id, 'text_pack', await tp.arrayBuffer())
    o.data.text_pack = true
  }
  await saveOrder(env, o)
  if (kind === 'preview') await env.DB.prepare('INSERT OR REPLACE INTO previews (uid, product, order_id, at) VALUES (?, ?, ?, ?)').bind(me.uid, o.data.product, o.id, Date.now()).run()
  if (deferred) return json(req, { order: publicOrder(o) })
  if (kind === 'book' && o.chat && env.BOT_TOKEN && o.data.format === 'print') {
    const pickup = (o.data.delivery as { method?: string } | undefined)?.method === 'pickup'
    const kk = `✅ Тапсырыс қабылданды: «${o.data.title}».\nКітапты баспаға дайындап жатырмыз, ол 1–2 күнде басылады.\n` +
      (pickup ? `Дайын болғанда осы чатқа жазамыз, тегін алып кетесіз: ${PICKUP.kk}.` : 'Жеткізу ақысы бөлек: қалаңызға қарай есептеп, осы чатқа жазамыз.')
    const ru = `✅ Заказ принят: «${o.data.title}».\nГотовим книгу к печати, её напечатают за 1–2 дня.\n` +
      (pickup ? `Когда будет готова, напишем в этот чат. Забрать бесплатно: ${PICKUP.ru}.` : 'Доставка оплачивается отдельно: посчитаем по вашему городу и напишем в этот чат.')
    await tgCall(env, 'sendMessage', { chat_id: o.chat, text: o.data.lang === 'ru' ? ru : kk, reply_markup: appButton(env, o.data.lang === 'ru' ? 'Мои книги' : 'Менің кітаптарым', 'books') }).catch(() => {})
  } else if (kind === 'book' && o.chat && env.BOT_TOKEN) {
    const kk = `⏳ «${o.data.title}» жасалып жатыр.\nШамамен 3–5 минут. Қосымшаны жаба беріңіз: кітап дайын болғанда PDF осы чатқа келеді.`
    const ru = `⏳ «${o.data.title}» уже рисуется.\nПримерно 3–5 минут. Приложение можно закрыть: готовая книга в PDF придёт в этот чат.`
    await tgCall(env, 'sendMessage', { chat_id: o.chat, text: o.data.lang === 'ru' ? ru : kk, reply_markup: appButton(env, o.data.lang === 'ru' ? 'Мои книги' : 'Менің кітаптарым', 'books') }).catch(() => {})
  }
  return json(req, { order: publicOrder(o) })
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
    if (!env.HF_KEY) return json(req, { error: 'not_configured' }, 503)

    try {
      if (url.pathname === '/' || url.pathname === '/health') return json(req, { ok: true })

      if (url.pathname === '/tg-hook' && req.method === 'POST') {
        if (!env.BOT_TOKEN) return new Response('no', { status: 503 })
        const want = [...(await hmac(new TextEncoder().encode('hook'), env.BOT_TOKEN))].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('')
        if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== want) return new Response('no', { status: 403 })
        const upd = (await req.json()) as {
          message?: { chat: { id: number }; text?: string; from?: TgUser; contact?: { phone_number: string; user_id?: number } }
          callback_query?: { id: string; from: { id: number }; data?: string }
        }
        const cb = upd.callback_query
        if (cb) {
          // an owner moved a print order: tell the customer
          const m = (cb.data || '').match(/^st:(printing|shipping|delivered):([0-9a-f-]{36})$/)
          let note = 'Нет доступа'
          if (m && (await admins(env)).includes(cb.from.id)) {
            const o = await getOrder(env, m[2])
            const st = m[1] as Stage
            if (!o) note = 'Заказ не найден'
            else if (o.data.stage === st) note = 'Уже отмечено'
            else {
              o.data.stage = st
              await saveOrder(env, o)
              const ok = o.chat ? (await tgCall(env, 'sendMessage', { chat_id: o.chat, text: stageText(o, st), reply_markup: appButton(env, o.data.lang === 'ru' ? 'Мои книги' : 'Менің кітаптарым', 'books') }).catch(() => null))?.ok : false
              note = ok ? 'Клиенту отправлено ✓' : 'Отмечено, но клиенту написать не удалось'
            }
          }
          await tgCall(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: note, show_alert: note !== 'Клиенту отправлено ✓' }).catch(() => {})
          return new Response('ok')
        }
        const msg = upd.message
        if (msg) await env.DB.prepare('INSERT INTO bot_msgs (chat, name, username, text, at) VALUES (?, ?, ?, ?, ?)')
          .bind(msg.chat.id, msg.from?.first_name || null, msg.from?.username || null, (msg.text || '').slice(0, 200), Date.now()).run().catch(() => {})
        // an owner confirms their phone: /admin, then the "share phone" button
        if (msg?.text?.startsWith('/admin')) {
          await tgCall(env, 'sendMessage', { chat_id: msg.chat.id, text: 'Нажмите кнопку ниже, чтобы подтвердить номер.',
            reply_markup: { keyboard: [[{ text: '📱 Отправить номер', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } })
          return new Response('ok')
        }
        if (msg?.contact) {
          const phone = msg.contact.phone_number.replace(/\D/g, '')
          const mine = msg.contact.user_id === msg.from?.id
          const row = mine ? await env.DB.prepare('SELECT name FROM admins WHERE phone = ?').bind(phone).first<{ name: string }>() : null
          if (row) await env.DB.prepare('UPDATE admins SET chat = ? WHERE phone = ?').bind(msg.chat.id, phone).run()
          await tgCall(env, 'sendMessage', { chat_id: msg.chat.id, text: row ? `Готово, ${row.name}! Теперь заказы на печать будут приходить сюда.` : 'Спасибо!', reply_markup: { remove_keyboard: true } })
          return new Response('ok')
        }
        if (msg?.text?.startsWith('/start')) {
          const ref = msg.text.split(' ')[1] || ''
          await saveUser(env, msg.chat.id, { ...msg.from, allows_write_to_pm: true }, ref || 'start')
          await tgCall(env, 'sendMessage', {
            chat_id: msg.chat.id,
            text: 'Сәлеметсіз бе! Мен Разиямын 🌸\nБалаңыздың бейнесімен жеке ертегі кітабын жасайық.\n\nЗдравствуйте! Я Разия. Давайте сделаем сказку с лицом вашего ребёнка.',
            reply_markup: appButton(env, '📖 Кітап жасау', ref),
          })
        }
        return new Response('ok')
      }

      // ---- payment ----
      if (url.pathname === '/pay' && req.method === 'POST') {
        if (!cors(req)['Access-Control-Allow-Origin']) return json(req, { error: 'origin' }, 403)
        const me = await who(req, env)
        if (!me) return json(req, { error: 'who' }, 401)
        const ids = (((await req.json().catch(() => ({}))) as { orders?: unknown }).orders || []) as string[]
        if (!Array.isArray(ids) || !ids.length || ids.length > 2 || !ids.every((x) => typeof x === 'string' && UUID.test(x))) return json(req, { error: 'orders' }, 400)
        const list = (await Promise.all(ids.map((id) => getOrder(env, id)))).filter((o): o is Order => !!o && o.uid === me.uid && o.kind === 'book')
        if (list.length !== ids.length) return json(req, { error: 'not_found' }, 404)
        if (list.every((o) => o.status !== 'unpaid')) return json(req, { paid: true })
        const amount = (await isTester(env, me)) ? TEST_PRICE : amountFor(list)
        if (!amount) return json(req, { error: 'price' }, 400)
        if (!payEnabled(env)) {
          // test mode: no payment provider yet
          for (const o of list) await startPaid(env, o, 'test')
          return json(req, { paid: true, test: true })
        }
        const first = list[0]
        if (first.data.checkout && first.data.pay_url && first.data.amount === amount) return json(req, { url: first.data.pay_url, amount })
        const co = await createCheckout(env, list, amount)
        for (const o of list) { o.data.checkout = co.id; o.data.pay_url = co.url; o.data.amount = amount; await saveOrder(env, o) }
        return json(req, { url: co.url, amount })
      }
      if (url.pathname === '/aitole-hook' && req.method === 'POST') {
        const raw = await req.text()
        if (!(await validHook(env, req, raw))) return new Response('bad signature', { status: 401 })
        const ev = JSON.parse(raw) as { type?: string; data?: { id?: string; checkout_id?: string | null; status?: string } }
        const type = ev.type || req.headers.get('X-Webhook-Event') || ''
        const co = ev.data?.checkout_id || (type.startsWith('checkout.') ? ev.data?.id : null)
        if (co && (type === 'checkout.paid' || type === 'payment.paid')) {
          for (const o of await ordersByCheckout(env, co)) await startPaid(env, o, 'webhook')
        }
        return new Response('ok')
      }

      // ---- orders ----
      if (url.pathname === '/order' && req.method === 'POST') {
        if (!cors(req)['Access-Control-Allow-Origin']) return json(req, { error: 'origin' }, 403)
        const me = await who(req, env)
        if (!me) return json(req, { error: 'who' }, 401)
        if (me.chat && me.user) await saveUser(env, me.chat, me.user)
        return await createOrder(req, env, me)
      }
      if (url.pathname === '/orders' && req.method === 'GET') {
        const me = await who(req, env)
        if (!me) return json(req, { orders: [] })
        if (me.chat && me.user) await saveUser(env, me.chat, me.user)
        return json(req, { orders: (await listOrders(env, me.uid)).map(publicOrder), ...((await isTester(env, me)) ? { test_price: TEST_PRICE } : {}) })
      }
      const om = url.pathname.match(/^\/order\/([0-9a-f-]{36})(\/resend)?$/i)
      if (om) {
        const me = await who(req, env)
        const o = await getOrder(env, om[1])
        if (!me || !o || o.uid !== me.uid) return json(req, { error: 'not_found' }, 404)
        if (om[2] && req.method === 'POST') return json(req, { ok: await resend(env, o) })
        o.data.seen = Date.now()
        if (o.status === 'unpaid' && o.data.checkout && payEnabled(env) && Date.now() - (o.data.pay_checked || 0) > 4000) {
          // the customer is back from Kaspi: ask Aitole if the checkout is paid
          o.data.pay_checked = Date.now()
          await saveOrder(env, o)
          if (await checkoutPaid(env, o.data.checkout)) {
            for (const x of await ordersByCheckout(env, o.data.checkout)) await startPaid(env, x, 'check')
            return json(req, { order: publicOrder((await getOrder(env, o.id)) || o) })
          }
          return json(req, { order: publicOrder(o) })
        }
        if (o.status === 'drawing' && Date.now() - o.updated > 3000) await advance(env, o, 20)
        else if (o.status === 'drawing') await saveOrder(env, o)
        return json(req, { order: publicOrder(o) })
      }

      // ---- legacy page jobs (old app versions) ----
      if (url.pathname === '/swap' && req.method === 'POST') {
        if (!cors(req)['Access-Control-Allow-Origin']) return json(req, { error: 'origin' }, 403)
        if (limited(req.headers.get('CF-Connecting-IP') || 'x')) return json(req, { error: 'limit' }, 429)
        const form = await req.formData()
        const photo = form.get('photo')
        const pages = String(form.get('pages') || '').split(',').filter((p) => p in PAGES).slice(0, 12)
        if (!(photo instanceof File) || !PHOTO_TYPES.includes(photo.type) || photo.size > MAX_PHOTO || photo.size < 5000) return json(req, { error: 'photo' }, 400)
        if (!pages.length) return json(req, { error: 'pages' }, 400)
        const photoUrl = await uploadPhoto(env, photo)
        const jobs = await Promise.all(pages.map(async (page) => ({ page, id: await submit(env, page, photoUrl) })))
        return json(req, { jobs })
      }

      if (url.pathname === '/send-pdf' && req.method === 'POST') {
        if (!env.BOT_TOKEN) return json(req, { error: 'no_bot' }, 503)
        const init = req.headers.get('X-Tg-Init-Data') || ''
        if (!(await validInitData(init, env.BOT_TOKEN))) return json(req, { error: 'telegram' }, 401)
        const user = JSON.parse(new URLSearchParams(init).get('user') || '{}') as { id?: number }
        if (!user.id) return json(req, { error: 'telegram' }, 401)
        const form = await req.formData()
        const pdf = form.get('pdf')
        if (!(pdf instanceof File) || pdf.size > 45 * 1024 * 1024) return json(req, { error: 'pdf' }, 400)
        const out = new FormData()
        out.append('chat_id', String(user.id))
        out.append('caption', 'Кітабыңыз дайын! / Ваша книга готова! 📖')
        out.append('document', new File([await pdf.arrayBuffer()], pdf.name || 'book.pdf', { type: 'application/pdf' }))
        const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`, { method: 'POST', body: out })
        return json(req, { ok: r.ok }, r.ok ? 200 : 502)
      }

      const m = url.pathname.match(/^\/(status|img)\/([^/]+)$/)
      if (m && req.method === 'GET' && isJob(m[2])) {
        const st = await status(env, m[2])
        const img = st.images?.[0]?.url
        if (m[1] === 'status') return json(req, { status: st.status, ready: st.status === 'completed' && !!img })
        if (!img) return json(req, { error: 'not_ready' }, 409)
        const r = await fetch(img)
        return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') || 'image/png', 'Cache-Control': 'private, max-age=3600', ...cors(req) } })
      }

      return json(req, { error: 'not_found' }, 404)
    } catch (e) {
      console.log('error', String(e))
      return json(req, { error: 'upstream', detail: String(e).slice(0, 300) }, 502)
    }
  },

  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(ensureHook(env).catch(() => {}).then(() => tick(env)))
  },
}
