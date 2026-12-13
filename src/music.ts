// Фоновая музыка первого экрана. Web Audio, чтобы громкость работала и на iPhone.
const SRC = './m/rosi_lullaby.wav'
const KEY = 'rosi-sound-v2'

type Pref = { muted: boolean; vol: number }
export function loadPref(): Pref {
  try { const p = JSON.parse(localStorage.getItem(KEY) || ''); return { muted: !!p.muted, vol: typeof p.vol === 'number' ? p.vol : 0.22 } } catch { return { muted: false, vol: 0.22 } }
}
export function savePref(p: Pref) { try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* ignore */ } }

let ctx: AudioContext | null = null
let gain: GainNode | null = null
let buf: AudioBuffer | null = null
let loading: Promise<void> | null = null
let src: AudioBufferSourceNode | null = null
let wanted = false
let level = 0

function getCtx() {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    ctx = new AC(); gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination)
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return
      if (document.hidden) ctx.suspend().catch(() => {})
      else if (wanted) ctx.resume().catch(() => {})
    })
  }
  return ctx
}
function load() {
  if (!loading) loading = fetch(SRC).then((r) => r.arrayBuffer()).then((a) => getCtx().decodeAudioData(a)).then((b) => { buf = b }).catch(() => { loading = null })
  return loading
}
export function preload() { load() }

/** Пробуем включить. Возвращает true, если звук реально пошёл (иначе нужен жест пользователя). */
export async function start(vol: number): Promise<boolean> {
  wanted = true; level = vol
  const c = getCtx()
  try { await c.resume() } catch { /* ignore */ }
  if (c.state !== 'running') return false
  await load()
  if (!buf || !wanted) return false
  if (!src) {
    src = c.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(gain!); src.start()
  }
  fade(vol, 1.6)
  return true
}
export function fade(v: number, sec = 0.3) {
  level = v
  if (!ctx || !gain) return
  const t = ctx.currentTime
  gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(v, t + sec)
}
export function stop() {
  wanted = false
  if (!ctx || !gain) return
  fade(0, 0.5)
  const s = src; src = null
  setTimeout(() => { try { s?.stop() } catch { /* ignore */ } }, 600)
}
export function isRunning() { return !!ctx && ctx.state === 'running' && !!src }
export function currentLevel() { return level }
