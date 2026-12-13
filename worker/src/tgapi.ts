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
export async function sendPdfDoc(env: Env, chat: number, pdf: Blob, name: string, caption: string, button?: string) {
  const fd = new FormData()
  fd.append('chat_id', String(chat))
  fd.append('caption', caption)
  if (button) fd.append('reply_markup', JSON.stringify(appButton(env, button, 'books')))
  fd.append('document', new File([pdf], name, { type: 'application/pdf' }))
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`, { method: 'POST', body: fd })
  const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: { document?: { file_id: string } } } | null
  if (!j?.ok) throw new Error('sendDocument failed')
  return j.result?.document?.file_id || ''
}
