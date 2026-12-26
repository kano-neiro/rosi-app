// Моковые данные прототипа. В проде всё это приходит из админки и конфига шаблонов.
export type Product = 'ertegi' | 'boyamaq' | 'damu'
export type Gender = 'girl' | 'boy'
export type Age = '23' | '34' | '46'
export type Format = 'pdf' | 'print'
// Two girl fairy tales: Aiaru (New Year ball) and Aidai (the same story as the girl's coloring book)
export type Story = 'aiaru' | 'aidai'
export const STORIES: Story[] = ['aidai', 'aiaru']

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
  ertegi: { girl: m('aiaru_1.jpg'), boy: m('sanzhar_cover.jpg') },
  boyamaq: { girl: m('bqg_1.jpg'), boy: m('szl_1.jpg') },
  damu: { girl: m('damu_cover.jpg'), boy: m('damu_cover.jpg') },
}

const AIDAI_SHEET = [m('bqg_1.jpg'), m('aidai_1.jpg'), m('aidai_3.jpg'), m('aidai_6.jpg'), m('aidai_8.jpg')]
export const sheetPages = (p: Product, g: Gender, story?: Story) =>
  p === 'ertegi' && g === 'girl' && story === 'aidai' ? AIDAI_SHEET : SHEET_PAGES[p][g]
export const storyCard: Record<Story, string> = { aiaru: m('aiaru_1.jpg'), aidai: m('aidai_1.jpg') }

export const SHEET_PAGES: Record<Product, Record<Gender, string[]>> = {
  ertegi: {
    girl: [m('aiaru_1.jpg'), m('aiaru_3.jpg'), m('aiaru_4.jpg'), m('aiaru_8.jpg')],
    boy: [m('sanzhar_cover.jpg'), m('szc_1.jpg'), m('szc_6.jpg'), m('szc_5.jpg')],
  },
  boyamaq: {
    girl: [m('bqg_1.jpg'), m('bqg_2.jpg'), m('bqg_3.jpg'), m('bqg_10.jpg')],
    boy: [m('szl_1.jpg'), m('szl_5.jpg'), m('szl_6.jpg'), m('szl_2.jpg')],
  },
  damu: {
    girl: [m('damu_23.jpg'), m('damu_34.jpg'), m('damu_46.jpg')],
    boy: [m('damu_23.jpg'), m('damu_34.jpg'), m('damu_46.jpg')],
  },
}

// Шаг «мальчик или девочка» (самый первый): герои наших сказок
export const GENDER_IMG: Record<Gender, string> = { girl: m('aiaru_1.jpg'), boy: m('sanzhar_cover.jpg') }

export type PreviewPage = { src: string; locked: boolean; cover?: boolean }

export function previewPages(p: Product, g: Gender, age: Age, story?: Story): PreviewPage[] {
  if (p === 'damu') {
    const c = age === '23' ? 'damu_23' : age === '34' ? 'damu_34' : 'damu_46'
    return [
      { src: m(`${c}.jpg`), locked: false, cover: true },
      ...['damu_23', 'damu_34', 'damu_46'].filter((x) => x !== c).map((x) => ({ src: m(`${x}_blur.jpg`), locked: true })),
    ]
  }
  const book = bookOf(p === 'boyamaq' ? 'boyamaq' : 'ertegi', g, story)
  return [
    { src: m(book.cover), locked: false, cover: true },
    { src: m(book.pages[0]), locked: false },
    ...book.pages.slice(1).map((f) => ({ src: m(f.replace('.jpg', '_blur.jpg')), locked: true })),
  ]
}

// Персональные книги: обложка (без названия, имя рисуем сами) и страницы.
// Девочка: сказка Айару, раскраска Айдай. Мальчик: сказка и раскраска Санжара.
const range = (pre: string, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `${pre}${a + i}.jpg`)
const BOOKS: Record<'ertegi' | 'boyamaq', Record<Gender, { cover: string; pages: string[] }>> = {
  ertegi: {
    girl: { cover: 'aiaru_1_clean.jpg', pages: range('aiaru_', 2, 10) },
    boy: { cover: 'sanzhar_cover_clean.jpg', pages: range('szc_', 1, 8) },
  },
  boyamaq: {
    girl: { cover: 'bqg_1_clean.jpg', pages: range('bqg_', 2, 9) }, // bqg_10 (contents page) shows Aidai's face 8 times, so it is left out
    boy: { cover: 'sanzhar_cover_clean.jpg', pages: range('szl_', 1, 8) },
  },
}
// Aidai's tale shares the cover with her coloring book
const AIDAI = { cover: 'bqg_1_clean.jpg', pages: range('aidai_', 1, 8) }
const bookOf = (p: 'ertegi' | 'boyamaq', g: Gender, story?: Story) =>
  p === 'ertegi' && g === 'girl' && story === 'aidai' ? AIDAI : BOOKS[p][g]
/** Which girl tale the pages of an order belong to. */
export const storyOfPages = (srcs: string[]): Story | undefined =>
  srcs.some((x) => x.includes('aidai_')) ? 'aidai' : srcs.some((x) => x.includes('aiaru_')) ? 'aiaru' : undefined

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
  const book = bookOf(p, g, story)
  return [m(book.cover), ...book.pages.map(m)]
}

// Как рисуем название на обложке (см. book.ts и .ct-* в CSS).
export function coverStyle(p: Product, g: Gender, story?: Story): 'gold' | 'blue' | 'purple' | 'damu' {
  if (p === 'damu') return 'damu'
  if (g === 'boy') return 'blue'
  if (story === 'aidai') return 'purple'
  return p === 'ertegi' ? 'gold' : 'purple'
}
