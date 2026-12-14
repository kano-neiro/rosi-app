// Telegram: initData check and bot calls.
import type { Env } from './env'

export async function hmac(key: Uint8Array<ArrayBuffer>, data: string) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data)))
}

// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export async function validInitData(initData: string, botToken: string) {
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


export const tgCall = (env: Env, method: string, body: unknown) =>
  fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })

export const appButton = (env: Env, text: string, start = '') =>
  ({ inline_keyboard: [[{ text, web_app: { url: env.SITE + (start ? `?startapp=${encodeURIComponent(start)}` : '') } }]] })

/** Sends a PDF to the chat. Returns the Telegram file_id so it can be sent again later. */
export async function sendPdfDoc(env: Env, chat: number, pdf: Blob, name: string, caption: string, button?: string, markup?: unknown) {
  const fd = new FormData()
  fd.append('chat_id', String(chat))
  fd.append('caption', caption)
  if (button) fd.append('reply_markup', JSON.stringify(appButton(env, button, 'books')))
  else if (markup) fd.append('reply_markup', JSON.stringify(markup))
  fd.append('document', new File([pdf], name, { type: 'application/pdf' }))
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`, { method: 'POST', body: fd })
  const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: { document?: { file_id: string } } } | null
  if (!j?.ok) throw new Error('sendDocument failed')
  return j.result?.document?.file_id || ''
}

/** Telegram chats of the owners (ADMIN_CHAT, comma separated). */
/** Owners from ADMIN_CHAT plus those added by phone in the admins table (they confirm with /admin). */
export async function admins(env: Env) {
  const fixed = (env.ADMIN_CHAT || '').split(',').map((x) => Number(x.trim())).filter((x) => x > 0)
  const r = await env.DB.prepare('SELECT chat FROM admins WHERE chat IS NOT NULL').all<{ chat: number }>().catch(() => null)
  return [...new Set([...fixed, ...(r?.results || []).map((x) => Number(x.chat))])]
}

/** Pickup point in Almaty (free). */
export const PICKUP = { kk: 'Алматы, Әуезов ауданы, 1 шағынаудан, 75 үй', ru: 'Алматы, Ауэзовский район, 1 мкр, дом 75' }

/** The webhook must also bring button presses (the owners' order buttons). Checked once per worker start. */
let hookChecked = false
export async function ensureHook(env: Env) {
  if (hookChecked || !env.BOT_TOKEN) return
  hookChecked = true
  const r = await tgCall(env, 'getWebhookInfo', {}).then((x) => x.json() as Promise<{ result?: { url?: string; allowed_updates?: string[] } }>).catch(() => null)
  const info = r?.result
  if (!info?.url) return
  const allowed = info.allowed_updates || []
  if (allowed.length && !allowed.includes('callback_query')) {
    const secret = [...(await hmac(new TextEncoder().encode('hook'), env.BOT_TOKEN))].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('')
    await tgCall(env, 'setWebhook', { url: info.url, secret_token: secret, allowed_updates: ['message', 'callback_query'] }).catch(() => {})
  }
}
