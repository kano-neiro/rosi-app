// Склонение казахских имён по сингармонизму.
// Родительный (ілік): -ның/-нің после гласных и м, н, ң; -дың/-дің после р, л, й, у, з, ж; -тың/-тің после глухих и б, в, г, д.
// Дательный (барыс): -ға/-ге после гласных и звонких; -қа/-ке после глухих.
// Винительный (табыс): -ны/-ні после гласных; -ды/-ді после р, л, й, у, м, н, ң, з, ж; -ты/-ті после глухих.

export type NameForms = { nom: string; gen: string; dat: string; acc: string }

const BACK = 'аоұыяё'
const FRONT = 'әеөүіэи' // и в казахском читается как ій → мягкий ряд
const VOWELS = 'аоұыяёәеөүіэиую'
const SONOR_GEN = 'рлйузж' // -дың
const NASAL = 'мнң' // -ның (род.), -ды (вин.)
const VOICELESS = 'кқпстшфхцчщбвгдһ'

function isFront(word: string): boolean {
  const w = word.toLowerCase()
  for (let i = w.length - 1; i >= 0; i--) {
    const ch = w[i]
    if (BACK.includes(ch)) return false
    if (FRONT.includes(ch)) return true
  }
  return false
}

function lastKind(word: string): 'vowel' | 'sonor' | 'nasal' | 'voiceless' {
  const ch = word.toLowerCase().slice(-1)
  if (ch === 'у' || ch === 'и' || ch === 'ю') return 'sonor' // у, и, ю ведут себя как согласный (у → Айарудың)
  if (VOWELS.includes(ch)) return 'vowel'
  if (NASAL.includes(ch)) return 'nasal'
  if (SONOR_GEN.includes(ch)) return 'sonor'
  if (VOICELESS.includes(ch)) return 'voiceless'
  return 'sonor'
}

export function capitalize(s: string): string {
  const t = s.trim()
  return t ? t[0].toUpperCase() + t.slice(1) : t
}

export function declineName(raw: string): NameForms {
  let nom = capitalize(raw)
  if (!nom) return { nom: '', gen: '', dat: '', acc: '' }
  // a mom may type the name already with -ның/-нің ("Жасминнің"): take the name itself
  const m = nom.match(/^(.{3,}?)(ның|нің|дың|дің|тың|тің)$/i)
  if (m && declineName(m[1]).gen.toLowerCase() === nom.toLowerCase()) nom = capitalize(m[1])
  const f = isFront(nom)
  const k = lastKind(nom)
  const gen = nom + (k === 'vowel' || k === 'nasal' ? (f ? 'нің' : 'ның') : k === 'sonor' ? (f ? 'дің' : 'дың') : f ? 'тің' : 'тың')
  const dat = nom + (k === 'voiceless' ? (f ? 'ке' : 'қа') : f ? 'ге' : 'ға')
  const acc = nom + (k === 'vowel' ? (f ? 'ні' : 'ны') : k === 'voiceless' ? (f ? 'ті' : 'ты') : f ? 'ді' : 'ды')
  return { nom, gen, dat, acc }
}

/** Instrumental (көмектес): Аңсармен, Ерсінбен, Айбекпен. -мен after vowels and р, л, й, у; -бен after м, н, ң, ж, з; -пен after voiceless. */
export function insForm(name: string): string {
  const n = name.trim()
  if (!n) return n
  const ch = n.toLowerCase().slice(-1)
  if ('мнңжз'.includes(ch)) return n + 'бен'
  if (VOICELESS.includes(ch)) return n + 'пен'
  return n + 'мен'
}

/** The particle да/де/та/те after the name (Айдай да, Ерсін де, Марат та). */
export function daParticle(name: string): string {
  const n = name.trim()
  if (!n) return 'да'
  const f = isFront(n)
  return lastKind(n) === 'voiceless' ? (f ? 'те' : 'та') : f ? 'де' : 'да'
}

export function validName(s: string): 'empty' | 'chars' | 'long' | null {
  const t = s.trim()
  if (!t) return 'empty'
  if (!/^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі\- ]+$/.test(t)) return 'chars'
  if (t.length > 15) return 'long'
  return null
}

// Kazakh Cyrillic → simple Latin, for the English lines in the books (Айдай → Ayday)
const LAT: Record<string, string> = {
  а: 'a', ә: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', қ: 'k', л: 'l', м: 'm',
  н: 'n', ң: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ұ: 'u', ү: 'u', ф: 'f', х: 'kh', һ: 'h', ц: 'ts', ч: 'ch',
  ш: 'sh', щ: 'shch', ъ: '', ы: 'y', і: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
}
export function latinName(name: string): string {
  const out = [...name.trim()].map((ch) => {
    const l = ch.toLowerCase(); const r = LAT[l]
    if (r === undefined) return ch
    return ch !== l ? r.charAt(0).toUpperCase() + r.slice(1) : r
  }).join('')
  return out
}
