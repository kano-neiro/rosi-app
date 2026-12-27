// Моковые данные прототипа. В проде всё это приходит из админки и конфига шаблонов.
export type Product = 'ertegi' | 'boyamaq' | 'damu'
export type Gender = 'girl' | 'boy'
export type Age = '23' | '34' | '46'
export type Format = 'pdf' | 'print'
// Which tale of a product the parent picked (a tale id from TALES below)
export type Story = string

const m = (f: string) => `./m/${f}`

// Цены (тг) лежат в prices.ts: их же берёт сервер, когда выставляет счёт.
import { PRICES, BUNDLE_PRICE } from './prices'
export { PRICES, BUNDLE_PRICE }
export const minPrice = (p: Product) => Math.min(...Object.values(PRICES[p]).filter((x): x is number => typeof x === 'number'))
// «Даму әлемі» ещё не готов (нет страниц книги): показываем карточку «скоро», без покупки
export const SOON: Product[] = ['damu']
export const DELIVERY = { price: 1000, days: '3–5' }
export const CITIES = ['Алматы', 'Астана', 'Шымкент', 'Қарағанды', 'Ақтөбе', 'Тараз', 'Павлодар', 'Өскемен']
export const PHOTO_DAYS = 30
export const FREE_REDOS = 2

// Карточки и примеры страниц: сразу показываем книгу для выбранного пола
export const PRODUCT_CARD: Record<Product, Record<Gender, string>> = {
  ertegi: { girl: m('aiaru_1.jpg'), boy: m('alk_cover.jpg') },
  boyamaq: { girl: m('bqg_1.jpg'), boy: m('alkl_1.jpg') },
  damu: { girl: m('damu_cover.jpg'), boy: m('damu_cover.jpg') },
}

export const sheetPages = (p: Product, g: Gender, story?: Story) =>
  p === 'damu' ? SHEET_PAGES[p][g] : taleOf(p, g, story).sheet.map(m)
export const SHEET_PAGES: Record<Product, Record<Gender, string[]>> = {
  ertegi: {
    girl: [m('aiaru_1.jpg'), m('aiaru_3.jpg'), m('aiaru_4.jpg'), m('aiaru_8.jpg')],
    boy: [m('alk_cover.jpg'), m('alk_1.jpg'), m('alk_6.jpg'), m('alk_5.jpg')],
  },
  boyamaq: {
    girl: [m('bqg_1.jpg'), m('bqg_2.jpg'), m('bqg_3.jpg'), m('bqg_10.jpg')],
    boy: [m('alkl_1.jpg'), m('alkl_5.jpg'), m('alkl_6.jpg'), m('alkl_2.jpg')],
  },
  damu: {
    girl: [m('damu_23.jpg'), m('damu_34.jpg'), m('damu_46.jpg')],
    boy: [m('damu_23.jpg'), m('damu_34.jpg'), m('damu_46.jpg')],
  },
}

// Шаг «мальчик или девочка» (самый первый): герои наших сказок
export const GENDER_IMG: Record<Gender, string> = { girl: m('aiaru_1.jpg'), boy: m('alk_cover.jpg') }

export type PreviewPage = { src: string; locked: boolean; cover?: boolean }

export function previewPages(p: Product, g: Gender, age: Age, story?: Story): PreviewPage[] {
  if (p === 'damu') {
    const c = age === '23' ? 'damu_23' : age === '34' ? 'damu_34' : 'damu_46'
    return [
      { src: m(`${c}.jpg`), locked: false, cover: true },
      ...['damu_23', 'damu_34', 'damu_46'].filter((x) => x !== c).map((x) => ({ src: m(`${x}_blur.jpg`), locked: true })),
    ]
  }
  const book = taleOf(p, g, story)
  return [
    { src: m(book.cover), locked: false, cover: true },
    { src: m(book.pages[0]), locked: false },
    ...book.pages.slice(1).map((f) => ({ src: m(f.replace('.jpg', '_blur.jpg')), locked: true })),
  ]
}

// Персональные книги: обложка (без названия, имя рисуем сами) и страницы.
// Several tales per product and gender: the parent picks one (the story never changes, only the face and name).
const range = (pre: string, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `${pre}${a + i}.jpg`)
export type CoverStyle = 'gold' | 'blue' | 'purple' | 'scroll' | 'night' | 'day'
export type Tale = {
  id: string; product: 'ertegi' | 'boyamaq'; gender: Gender
  cover: string; pages: string[]; sheet: string[]; card: string; style: CoverStyle
  title?: string // i18n key of the cover title, default cover.<product>
  hidden?: boolean // kept for old orders and to bring back, not offered
}
export const TALES: Tale[] = [
  // girl fairy tales
  { id: 'aidai', product: 'ertegi', gender: 'girl', cover: 'bqg_1_clean.jpg', pages: [...range('aidai_', 1, 8), 'aidai_end.jpg'],
    sheet: ['bqg_1.jpg', 'aidai_1.jpg', 'aidai_3.jpg', 'aidai_6.jpg', 'aidai_8.jpg'], card: 'aidai_1.jpg', style: 'purple' },
  { id: 'aiaru', product: 'ertegi', gender: 'girl', cover: 'aiaru_1_clean.jpg', pages: range('aiaru_', 2, 10),
    sheet: ['aiaru_1.jpg', 'aiaru_3.jpg', 'aiaru_4.jpg', 'aiaru_8.jpg'], card: 'aiaru_1.jpg', style: 'gold' },
  { id: 'aidai_day', product: 'ertegi', gender: 'girl', cover: 'day_cover_clean.jpg', pages: [...range('day_', 1, 10), 'day_end.jpg'],
    sheet: ['day_cover.jpg', 'day_2.jpg', 'day_4.jpg', 'day_8.jpg'], card: 'day_cover.jpg', style: 'day', title: 'cover.day' },
  // boy fairy tales
  { id: 'alikhan', product: 'ertegi', gender: 'boy', cover: 'alk_cover_clean.jpg', pages: [...range('alk_', 1, 8), 'alk_end.jpg'],
    sheet: ['alk_cover.jpg', 'alk_1.jpg', 'alk_6.jpg', 'alk_5.jpg'], card: 'alk_cover.jpg', style: 'scroll' },
  { id: 'ansar', product: 'ertegi', gender: 'boy', cover: 'ans_cover_clean.jpg', pages: [...range('ans_', 1, 8), 'ans_end.jpg'],
    sheet: ['ans_cover.jpg', 'ans_2.jpg', 'ans_4.jpg', 'ans_6.jpg'], card: 'ans_cover.jpg', style: 'night' },
  { id: 'sanzhar', product: 'ertegi', gender: 'boy', cover: 'sanzhar_cover_clean.jpg', pages: range('szc_', 1, 8),
    sheet: ['sanzhar_cover.jpg', 'szc_1.jpg', 'szc_6.jpg', 'szc_5.jpg'], card: 'sanzhar_cover.jpg', style: 'blue', hidden: true },
  // girl coloring books
  { id: 'aidai_bq', product: 'boyamaq', gender: 'girl', cover: 'bqg_1_clean.jpg', pages: range('bqg_', 2, 9), // bqg_10 (contents page) shows Aidai's face 8 times, so it is left out
    sheet: ['bqg_1.jpg', 'bqg_2.jpg', 'bqg_3.jpg', 'bqg_10.jpg'], card: 'bqg_1.jpg', style: 'purple' },
  { id: 'aiaru_bq', product: 'boyamaq', gender: 'girl', cover: 'arl_cover_clean.jpg', pages: [...range('arl_', 1, 8), 'arl_end.jpg'],
    sheet: ['arl_cover.jpg', 'arl_1.jpg', 'arl_3.jpg', 'arl_6.jpg'], card: 'arl_cover.jpg', style: 'gold' },
  // boy coloring books
  { id: 'alikhan_bq', product: 'boyamaq', gender: 'boy', cover: 'alk_cover_clean.jpg', pages: [...range('alkl_', 1, 8), 'alk_end.jpg'],
    sheet: ['alkl_1.jpg', 'alkl_5.jpg', 'alkl_6.jpg', 'alkl_2.jpg'], card: 'alkl_1.jpg', style: 'scroll' },
  { id: 'sanzhar_bq', product: 'boyamaq', gender: 'boy', cover: 'sanzhar_cover_clean.jpg', pages: range('szl_', 1, 8),
    sheet: ['szl_1.jpg', 'szl_5.jpg', 'szl_6.jpg', 'szl_2.jpg'], card: 'szl_1.jpg', style: 'blue', hidden: true },
]
/** The tales a parent can pick for this product and gender (first = default). */
export const talesFor = (p: Product, g: Gender) => TALES.filter((t) => t.product === p && t.gender === g && !t.hidden)
/** The picked tale, or the first one when nothing (or something else) is picked. */
export function taleOf(p: Product, g: Gender, story?: Story): Tale {
  const all = TALES.filter((t) => t.product === (p === 'boyamaq' ? 'boyamaq' : 'ertegi') && t.gender === g)
  return all.find((t) => t.id === story) || all.find((t) => !t.hidden)!
}
/** Which tale the pages of an order belong to (by its first story page). */
export const storyOfPages = (srcs: string[]): Story | undefined => {
  const files = srcs.map((x) => (x.split('/').pop() || '').replace('_blur', ''))
  return TALES.find((t) => files.some((f) => t.pages.includes(f)))?.id
}

export const WAIT_MEDIA = [
  { video: m('aidai_coloring.mp4'), poster: m('aidai_coloring_poster.jpg'), cap: 'wt.c1' },
  { video: m('aidai_reading.mp4'), poster: m('aidai_reading_poster.jpg'), cap: 'wt.c2' },
]

export const MEDIA = {
  welcomeVideo: m('razia_welcome.mp4'),
  welcomePoster: m('razia_welcome_poster.jpg'),
  avatar: m('razia_avatar.jpg'),
  gift: m('gift_pack.jpg'),
  books: m('books_photo.jpg'),
}

// Все страницы готовой книги (без размытия). Лица меняются там, где есть разметка (см. gen.ts).
export function bookPages(p: Product, g: Gender, age: Age, story?: Story): string[] {
  if (p === 'damu') return previewPages(p, g, age).filter((x) => !x.locked).map((x) => x.src)
  const book = taleOf(p, g, story)
  return [m(book.cover), ...book.pages.map(m)]
}

// Как рисуем название на обложке (см. book.ts и .ct-* в CSS).
/** i18n key of the cover title. */
export const coverTitleKey = (p: Product, g: Gender, story?: Story) => (p === 'damu' ? 'cover.damu' : taleOf(p, g, story).title || `cover.${p}`)
export function coverStyle(p: Product, g: Gender, story?: Story): CoverStyle | 'damu' {
  if (p === 'damu') return 'damu'
  return taleOf(p, g, story).style
}
