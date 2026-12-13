// Фоновая музыка первого экрана.
// Web Audio, чтобы громкость работала и на iPhone. Чтобы музыку было слышно и в беззвучном
// режиме iPhone, вместе с ней крутим тихий <audio>: он переводит звук в режим «воспроизведение».
// Без касания экрана ни iPhone, ни Telegram звук не дают, поэтому стартуем на первое касание.
const SRC = './m/rosi_lullaby.m4a'
const SILENCE = './m/silence.m4a'
const KEY = 'rosi-sound-v3'
export const DEFAULT_VOL = 0.3

type Pref = { muted: boolean; vol: number }
export function loadPref(): Pref {
  try { const p = JSON.parse(localStorage.getItem(KEY) || ''); return { muted: !!p.muted, vol: typeof p.vol === 'number' ? p.vol : DEFAULT_VOL } } catch { return { muted: false, vol: DEFAULT_VOL } }
}
export function savePref(p: Pref) { try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* ignore */ } }

let ctx: AudioContext | null = null
let gain: GainNode | null = null
let buf: AudioBuffer | null = null
let loading: Promise<void> | null = null
let src: AudioBufferSourceNode | null = null
let keepAlive: HTMLAudioElement | null = null
let wanted = false
let level = 0

function getCtx() {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    ctx = new AC(); gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination)
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return
      if (document.hidden) { ctx.suspend().catch(() => {}); keepAlive?.pause() }
      else if (wanted) { ctx.resume().catch(() => {}); keepAlive?.play().catch(() => {}) }
    })
  }
  return ctx
}
function load() {
  if (!loading) {
    loading = fetch(SRC).then((r) => r.arrayBuffer())
      .then((a) => new Promise<AudioBuffer>((res, rej) => getCtx().decodeAudioData(a, res, rej)))
      .then((b) => { buf = b }).catch(() => { loading = null })
  }
  return loading
}
export function preload() { load() }

/** Must run inside a touch/click handler: unlocks sound for this page. */
export function unlock() {
  const c = getCtx()
  c.resume().catch(() => {})
  try { // a tiny silent buffer, the classic iOS unlock
    const b = c.createBuffer(1, 1, 22050); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0)
  } catch { /* ignore */ }
  if (!keepAlive) { keepAlive = new Audio(SILENCE); keepAlive.loop = true; keepAlive.setAttribute('playsinline', '') ; keepAlive.volume = 0.01 }
  keepAlive.play().catch(() => {})
}

/** Пробуем включить. Возвращает true, если звук реально пошёл (иначе нужен жест пользователя). */
export async function start(vol: number): Promise<boolean> {
  wanted = true; level = vol
  const c = getCtx()
  try { await c.resume() } catch { /* ignore */ }
  if (c.state !== 'running') return false
  await load()
  if (!buf || !wanted) return false
  if (!src) {
    src = c.createBufferSource(); src.buffer = buf; src.loop = true
    // у AAC в начале и в конце есть пара десятков миллисекунд тишины: обрезаем, чтобы петля была без щелчка
    src.loopStart = 0.05; src.loopEnd = Math.max(0.1, buf.duration - 0.03)
    src.connect(gain!); src.start(0, 0.05)
  }
  fade(vol, 1.2)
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
  setTimeout(() => { try { s?.stop() } catch { /* ignore */ } keepAlive?.pause() }, 600)
}
export function isRunning() { return !!ctx && ctx.state === 'running' && !!src }
export function currentLevel() { return level }
