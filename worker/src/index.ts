// Rosi API: a small server that keeps the Higgsfield key away from the browser.
//
// POST /swap        form-data: photo (jpeg/png/webp), pages ("aiaru_1,aiaru_2")
//                   -> { jobs: [{ page, id }] }
// GET  /status/:id  -> { status, ready }
// GET  /img/:id     -> the finished image (streamed, with CORS)
//
// Secrets (Cloudflare): HF_KEY = "key-id:key-secret". Optional BOT_TOKEN turns on
// Telegram initData checking. Nothing is stored here; Higgsfield keeps inputs
// and outputs for 24 hours only (Hf-Expires-After).

export interface Env {
  HF_KEY: string
  BOT_TOKEN?: string
  SITE: string // public site root, e.g. https://kano-neiro.github.io/rosi-app/
  MODEL?: string // Higgsfield endpoint path, default marketing-studio/image/sunburst
  QUALITY?: string
  REQUIRE_TG?: string // '1' = only requests from inside Telegram may generate
}

const API = 'https://api.higgsfield.ai'
const ORIGINS = ['https://kano-neiro.github.io']
const MAX_PHOTO = 6 * 1024 * 1024
const EXPIRES = '86400'

// Template face crops served by the site. Only these ids are accepted.
// style: 'paint' = colored storybook page, 'line' = black-and-white coloring page.
type Tpl = { file: string; hint: string; style: 'paint' | 'line' }
const P = (file: string, hint: string, style: Tpl['style'] = 'paint'): Tpl => ({ file: `faces/${file}.jpg`, hint, style })

const BOY = [
  'a little boy in a golden crown and a royal cape, raising his fist like a brave king',
  'a little boy explorer in a cap with a badge and a jacket, holding a map, in a forest',
  'a little boy in a cap and a jacket with gloves, pointing at a little bird',
  'a little boy in a cap and a jacket drinking from a water bottle, in a forest',
  'a little boy superhero with an eye mask, raising his fist',
  'a little boy astronaut in a space helmet and a spacesuit',
  'a little boy painter in a beret holding a paintbrush',
  'a little boy in an embroidered Kazakh skullcap, smiling with his family around him',
]
const GIRL_BQ = [
  'a curly-haired little girl with flower hair clips in a princess dress, holding a magic wand next to a mirror',
  'a curly-haired little girl in a cap with goggles, holding a map',
  'a curly-haired little girl with flower hair clips, smiling',
  'a curly-haired little girl with a flower hair clip, her hand on her head, smiling',
  'a curly-haired little girl with flower hair clips, smiling with an open mouth',
  'a curly-haired little girl with a flower hair clip, wearing a backpack, smiling',
  'a curly-haired little girl with a flower hair clip, smiling widely',
  'a curly-haired little girl smiling, next to her mother',
]

const PAGES: Record<string, Tpl> = {
  aiaru_1: P('aiaru_1', 'a winter fairy-tale princess in a blue fur cape holding a teddy bear, with a snowflake tiara'),
  aiaru_2: P('aiaru_2', 'a princess in a yellow ball gown with a golden tiara, in a pink palace room'),
  aiaru_3: P('aiaru_3', 'a girl in a light blue dress with big red hair bows, looking down at a sweet in her hands'),
  aiaru_4: P('aiaru_4', 'a girl in a purple dress with red flowers in her hair, looking at a tiny doll'),
  aiaru_5: P('aiaru_5', 'a girl in a green dress with a big red flower in her hair, holding a teddy bear and looking down'),
  aiaru_6: P('aiaru_6', 'a smiling girl in a light blue ballet dress with blue hair bows, dancing'),
  aiaru_7: P('aiaru_7', 'a smiling girl with a small tiara and long wavy hair in a peach ball gown, dancing'),
  aiaru_8: P('aiaru_8', 'a smiling girl with a golden tiara and long wavy hair in a red ball gown, dancing'),
  aiaru_9: P('aiaru_9', 'a smiling girl with a small tiara in a rainbow dress, seen slightly from the side, pointing'),
  szcover: P('szcover', 'a smiling little boy in a golden crown and a royal cape, sitting on the grass with a book and a puppy'),
  bqgcover: P('bqgcover', 'a smiling little girl with a small golden crown and a pink dress, holding a coloring book'),
}
BOY.forEach((h, i) => {
  PAGES[`szc_${i + 1}`] = P(`szc_${i + 1}`, h)
  PAGES[`szl_${i + 1}`] = P(`szl_${i + 1}`, h, 'line')
})
GIRL_BQ.forEach((h, i) => { PAGES[`bqg_${i + 2}`] = P(`bqg_${i + 2}`, h, 'line') })

const prompt = (t: Tpl) => t.style === 'line'
  ? `Image 1 is a crop of a black-and-white children's coloring book page (clean black outline drawing on white, no color) showing ${t.hint}. ` +
    `Image 2 is a photo of a real child. Edit image 1: redraw only the child's face so it looks like the child from image 2. ` +
    `Keep the child from image 2 clearly recognizable: face shape, eyes, eyebrows, nose, mouth and smile. ` +
    `Draw the new face as clean black outlines on white, with the same line thickness and the same simple cartoon coloring-book style as image 1. ` +
    `No color, no gray, no shading, no photo texture: pure black lines on white paper, ready to be colored with pencils. ` +
    `Keep everything else in image 1 unchanged: the hair outline, hats, hair accessories, clothes, hands, objects, background, pose, head angle, head size and position, framing. ` +
    `Return the whole image 1 with the same composition, only the face changed. No text.`
  : `Image 1 is a crop of a painted children's storybook illustration showing ${t.hint}. ` +
    `Image 2 is a photo of a real child. Edit image 1: replace only the child's face with the face of the child from image 2. ` +
    `Keep the child from image 2 clearly recognizable: face shape, eyes, eyebrows, nose, mouth, smile, skin tone and hair color. ` +
    `Paint the new face in exactly the same soft painterly illustration style, lighting and colors as image 1, so it looks like part of the original artwork. ` +
    `Keep everything else in image 1 unchanged: the hairstyle shape, crown or hat and hair accessories, clothes, toys, hands, background, pose, head angle, head size and position, framing. ` +
    `Return the whole image 1 with the same composition, only the face changed. No text.`

// Simple per-isolate limiter. Good enough for testing; real limits come with orders.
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
    ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'Content-Type, X-Tg-Init-Data', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin' }
    : {}
}

const json = (req: Request, data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors(req) } })

const hf = (env: Env, path: string, init: RequestInit = {}) =>
  fetch(API + path, { ...init, headers: { Authorization: `Key ${env.HF_KEY}`, 'Content-Type': 'application/json', ...(init.headers || {}) } })

async function hmac(key: Uint8Array<ArrayBuffer>, data: string) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data)))
}

// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
async function validInitData(initData: string, botToken: string) {
  const p = new URLSearchParams(initData)
  const hash = p.get('hash')
  if (!hash) return false
  p.delete('hash')
  const check = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n')
  const secret = await hmac(new TextEncoder().encode('WebAppData'), botToken)
  const sig = [...(await hmac(secret, check))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const age = Date.now() / 1000 - Number(p.get('auth_date') || 0)
  return sig === hash && age < 86400
}

async function uploadPhoto(env: Env, file: File) {
  const r = await hf(env, '/files/generate-upload-url', { method: 'POST', body: JSON.stringify({ content_type: file.type }) })
  if (!r.ok) throw new Error(`upload-url ${r.status}`)
  const u = (await r.json()) as { public_url: string; upload_url: string; upload_headers?: Record<string, string> }
  const put = await fetch(u.upload_url, { method: 'PUT', headers: u.upload_headers || { 'Content-Type': file.type }, body: await file.arrayBuffer() })
  if (!put.ok) throw new Error(`upload ${put.status}`)
  return u.public_url
}

async function submit(env: Env, page: string, photoUrl: string) {
  const tpl = PAGES[page]
  const body = {
    prompt: prompt(tpl),
    image_urls: [new URL(tpl.file, env.SITE).toString(), photoUrl],
    aspect_ratio: '1:1',
    resolution: '1k',
    quality: env.QUALITY || 'high',
    enhance_prompt: false,
  }
  const r = await hf(env, '/' + (env.MODEL || 'marketing-studio/image/sunburst'), {
    method: 'POST', body: JSON.stringify(body), headers: { 'Hf-Expires-After': EXPIRES },
  })
  const txt = await r.text()
  if (!r.ok) throw new Error(`submit ${r.status}: ${txt.slice(0, 300)}`)
  return (JSON.parse(txt) as { request_id: string }).request_id
}

type StatusRes = { status: string; images?: { url: string }[]; errors?: unknown[] }
async function status(env: Env, id: string) {
  const r = await hf(env, `/requests/${id}/status`)
  if (!r.ok) throw new Error(`status ${r.status}`)
  return (await r.json()) as StatusRes
}

const UUID = /^[0-9a-f-]{36}$/i

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
    if (!env.HF_KEY) return json(req, { error: 'not_configured' }, 503)

    try {
      if (url.pathname === '/' || url.pathname === '/health') return json(req, { ok: true })

      if (url.pathname === '/swap' && req.method === 'POST') {
        if (!cors(req)['Access-Control-Allow-Origin']) return json(req, { error: 'origin' }, 403)
        if (env.REQUIRE_TG === '1' && env.BOT_TOKEN && !(await validInitData(req.headers.get('X-Tg-Init-Data') || '', env.BOT_TOKEN)))
          return json(req, { error: 'telegram' }, 401)
        if (limited(req.headers.get('CF-Connecting-IP') || 'x')) return json(req, { error: 'limit' }, 429)

        const form = await req.formData()
        const photo = form.get('photo')
        const pages = String(form.get('pages') || '').split(',').filter((p) => p in PAGES).slice(0, 12)
        if (!(photo instanceof File) || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || photo.size > MAX_PHOTO || photo.size < 5000)
          return json(req, { error: 'photo' }, 400)
        if (!pages.length) return json(req, { error: 'pages' }, 400)

        const photoUrl = await uploadPhoto(env, photo)
        const jobs = await Promise.all(pages.map(async (page) => ({ page, id: await submit(env, page, photoUrl) })))
        return json(req, { jobs })
      }

      if (url.pathname === '/tg-hook' && req.method === 'POST') {
        if (!env.BOT_TOKEN) return new Response('no', { status: 503 })
        const want = [...(await hmac(new TextEncoder().encode('hook'), env.BOT_TOKEN))].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('')
        if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== want) return new Response('no', { status: 403 })
        const upd = (await req.json()) as { message?: { chat: { id: number }; text?: string } }
        const msg = upd.message
        if (msg?.text?.startsWith('/start')) {
          const ref = msg.text.split(' ')[1] || ''
          await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: msg.chat.id,
              text: 'Сәлеметсіз бе! Мен Разиямын 🌸\nБалаңыздың бейнесімен жеке ертегі кітабын жасайық.\n\nЗдравствуйте! Я Разия. Давайте сделаем сказку с лицом вашего ребёнка.',
              reply_markup: { inline_keyboard: [[{ text: '📖 Кітап жасау', web_app: { url: env.SITE + (ref ? `?startapp=${encodeURIComponent(ref)}` : '') } }]] },
            }),
          })
        }
        return new Response('ok')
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
      if (m && req.method === 'GET' && UUID.test(m[2])) {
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
}
