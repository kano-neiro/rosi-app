import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { tr } from './i18n'
import type { Lang } from './i18n'
import { declineName, latinName, validName } from './declension'
import type { NameForms } from './declension'
import {
  BUNDLE_PRICE, CITIES, FREE_REDOS, GENDER_IMG, MEDIA, PHOTO_DAYS, PRICES, PRODUCT_CARD, WAIT_MEDIA, minPrice, previewPages, bookPages, coverStyle, coverTitleKey, sheetPages, storyOfPages, talesFor, taleOf,
  SOON,
} from './data'
import type { Age, Format, Gender, Product, Story } from './data'
import { haptic, startParam, tg } from './tg'
import * as music from './music'
import { canSwap, dataUrlToBlob, sendPdf as sendPdfToChat } from './gen'
import type { SwapError } from './gen'
import { composeDone, createOrder, fetchOrder, fetchOrders, openPay, pageSrc, payOrders, resendPdf, SHEET, testPrice } from './api'
import type { ServerOrder } from './api'
import { getPage, savePage, deleteBook } from './store'
import { burnCover, coverRibbon, makePdf, titleLayer } from './book'
import { textPack, withText } from './texts'

type Screen = 'welcome' | 'hero' | 'product' | 'age' | 'name' | 'photo' | 'waiting' | 'preview' | 'format' | 'delivery' | 'payment' | 'paywait' | 'thanks' | 'books'
type PhotoErr = 'noface' | 'many' | 'small' | 'dark' | 'side'
type PhotoStatus = 'idle' | 'checking' | 'ok' | PhotoErr
type BookStatus = 'unpaid' | 'drawing' | 'pdf' | 'accepted' | 'printing' | 'shipping' | 'delivered'
type Book = {
  id: string; product: Product; gender: Gender; age: Age; forms: NameForms; format: Format; status: BookStatus; cover: string; created: number
  pages?: string[]; ready?: boolean
  // drawn on our server: progress and PDF come from there
  serverId?: string; done?: number; total?: number; pdf?: boolean; failed?: boolean
}

type State = {
  lang: Lang; screen: Screen; history: Screen[]
  product: Product | null; gender: Gender | null; age: Age | null
  story?: Partial<Record<Product, Story>> // which tale the parent picked, per product
  name: string; formsOverride: Partial<NameForms> | null
  photo: string | null; extras: string[]; consent: boolean
  redos: number; format: Format | null; bundle: boolean
  delivery: { name: string; phone: string; city: string; addr: string; note: string; method?: 'courier' | 'pickup' }
  books: Book[]; source: string
  gen: Record<string, string>
  photoOk?: boolean
  // the preview drawing on the server (survives closing the app)
  previewOrder?: string | null; previewFor?: string
  pay?: { url: string; ids: string[]; amount?: number } | null
}

const KEY = 'rosi-proto-v1'
// Реальная оплата (Aitole/Kaspi) ещё не подключена, поэтому пока заказ оформляется без оплаты.
// Когда подключим, тестовый режим останется только для Telegram-id из этого списка.
const TEST_IDS: number[] = []
const TEST_MODE = true || TEST_IDS.length > 0
const initial: State = {
  lang: 'kk', screen: 'welcome', history: [], product: null, gender: null, age: null, name: '', formsOverride: null,
  photo: null, extras: [], consent: false, redos: FREE_REDOS, format: null, bundle: false, story: {},
  delivery: { name: '', phone: '', city: '', addr: '', note: '' }, books: [], source: 'direct', gen: {},
}

function load(): State {
  try {
    const s = localStorage.getItem(KEY)
    if (s) {
      const o = JSON.parse(s) as Partial<State> & { ts?: number }
      // Начатый заказ (выбран продукт и дальше) продолжаем с того же шага, если прошло меньше 3 дней.
      // Во всех остальных случаях начинаем с приветствия Разии. Язык и готовые книги храним всегда.
      const MID: Screen[] = ['product', 'age', 'name', 'photo', 'waiting', 'preview', 'format', 'delivery', 'payment']
      if (o.screen && MID.includes(o.screen) && o.gender && Date.now() - (o.ts || 0) < 3 * 86400_000) {
        // the preview keeps drawing on the server: come back to the waiting screen and pick it up
        const screen: Screen = o.screen === 'waiting' && !o.previewOrder ? (o.gen && Object.keys(o.gen).length ? 'preview' : 'photo') : o.screen
        return { ...initial, ...o, screen }
      }
      return { ...initial, lang: o.lang || initial.lang, books: o.books || [] }
    }
  } catch { /* ignore */ }
  return initial
}

function fromServer(so: ServerOrder): Book {
  const product = (so.product === 'boyamaq' ? 'boyamaq' : 'ertegi') as Product
  const gender = (so.gender === 'boy' ? 'boy' : 'girl') as Gender
  const ready = so.status === 'ready'
  return {
    id: so.id.slice(0, 8), serverId: so.id, product, gender, age: '34',
    forms: { ...declineName(so.nom || ''), nom: so.nom || '' } as NameForms,
    format: so.format === 'pdf' ? 'pdf' : 'print', status: ready ? (so.format === 'pdf' ? 'pdf' : so.stage || 'accepted') : so.status === 'unpaid' ? 'unpaid' : 'drawing', cover: pageSrc(so.pages[0]?.src || ''), created: so.created,
    pages: so.pages.map((p) => pageSrc(p.src)), done: so.done, total: so.total, pdf: so.pdf, ready, failed: so.status === 'failed',
  }
}

// the screens menu and the photo-check demo are only for testing: open the app with ?debug
const DEBUG = typeof location !== 'undefined' && /[?&]debug\b/.test(location.search)
const orderTotal = (s: State) => {
  const prod = s.product || 'ertegi'
  if (s.format !== 'print') return PRICES[prod].pdf || 0
  // delivery is paid separately: the owners count it by city and write in the chat
  return s.bundle ? BUNDLE_PRICE : PRICES[prod].print || 0
}
const fmt = (n: number) => n.toLocaleString('ru-RU').replace(/,/g, ' ')

/* ---------------- small UI pieces ---------------- */

function Razia({ text }: { text: string }) {
  return (
    <div className="razia fade-up">
      <img src={MEDIA.avatar} alt="Разия" />
      <div className="bubble">{text}</div>
    </div>
  )
}

function Dots({ total, current, labels }: { total: number; current: number; labels: string[] }) {
  return (
    <div className="dots" aria-label={`${current + 1}/${total}`}>
      {Array.from({ length: total }).map((_, i) => (
        <span key={i} className={i < current ? 'done' : i === current ? 'on' : ''} title={labels[i]} />
      ))}
    </div>
  )
}

function MainBtn({ label, onClick, disabled, loading }: { label: string; onClick: () => void; disabled?: boolean; loading?: boolean }) {
  return (
    <div className="main-wrap">
      <button className="main-btn" disabled={disabled || loading} onClick={() => { haptic.tap(); onClick() }}>
        {loading ? <span className="spinner" /> : label}
      </button>
    </div>
  )
}

function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  if (!open) return null
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        {children}
      </div>
    </div>
  )
}

function Sparkles({ n = 18 }: { n?: number }) {
  const items = useMemo(() => Array.from({ length: n }).map((_, i) => ({
    left: Math.random() * 100, top: Math.random() * 60, d: Math.random() * 0.8, s: 10 + Math.random() * 14, k: i,
  })), [n])
  return (
    <div className="sparkles" aria-hidden>
      {items.map((it) => (
        <svg key={it.k} viewBox="0 0 24 24" style={{ left: `${it.left}%`, top: `${it.top}%`, width: it.s, height: it.s, animationDelay: `${it.d}s` }}>
          <path d="M12 0 L14.5 9.5 L24 12 L14.5 14.5 L12 24 L9.5 14.5 L0 12 L9.5 9.5 Z" fill="#F2B33D" />
        </svg>
      ))}
    </div>
  )
}

function Check({ ok }: { ok: boolean }) {
  return ok ? (
    <svg viewBox="0 0 24 24" className="ic ok"><circle cx="12" cy="12" r="11" /><path d="M7 12.5l3.2 3.2L17 9" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" className="ic bad"><circle cx="12" cy="12" r="11" /><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" /></svg>
  )
}

function FaceIllo({ kind }: { kind: 'good' | 'side' | 'dark' | 'many' | 'glasses' }) {
  const skin = '#F6D3B5', hair = '#3A2353'
  const face = (cx: number, cy: number, r: number, turn = 0, glasses = false) => (
    <g>
      <ellipse cx={cx} cy={cy + r * 0.05} rx={r} ry={r * 1.08} fill={skin} />
      <path d={`M${cx - r} ${cy} Q${cx} ${cy - r * 1.6} ${cx + r} ${cy} Q${cx + r * 0.6} ${cy - r * 0.6} ${cx} ${cy - r * 0.55} Q${cx - r * 0.6} ${cy - r * 0.6} ${cx - r} ${cy}`} fill={hair} />
      <circle cx={cx - r * 0.35 + turn} cy={cy + r * 0.1} r={r * 0.09} fill={hair} />
      {turn < r * 0.5 && <circle cx={cx + r * 0.35 + turn} cy={cy + r * 0.1} r={r * 0.09} fill={hair} />}
      <path d={`M${cx - r * 0.28 + turn} ${cy + r * 0.45} Q${cx + turn} ${cy + r * 0.68} ${cx + r * 0.28 + turn} ${cy + r * 0.45}`} stroke="#E2508C" strokeWidth={r * 0.08} fill="none" strokeLinecap="round" />
      {glasses && <g stroke={hair} strokeWidth={r * 0.07} fill="none"><circle cx={cx - r * 0.35} cy={cy + r * 0.1} r={r * 0.24} /><circle cx={cx + r * 0.35} cy={cy + r * 0.1} r={r * 0.24} /><path d={`M${cx - r * 0.11} ${cy + r * 0.1}h${r * 0.22}`} /></g>}
    </g>
  )
  return (
    <svg viewBox="0 0 100 100" className="illo">
      <rect width="100" height="100" rx="18" fill={kind === 'dark' ? '#6b5a73' : '#FDEBD9'} />
      {kind === 'good' && face(50, 52, 26)}
      {kind === 'side' && face(50, 52, 26, 14)}
      {kind === 'dark' && <g opacity="0.45">{face(50, 52, 26)}</g>}
      {kind === 'many' && <>{face(30, 55, 15)}{face(70, 55, 15)}{face(50, 45, 13)}</>}
      {kind === 'glasses' && face(50, 52, 26, 0, true)}
    </svg>
  )
}

/* ---------------- App ---------------- */

export default function App() {
  const [s, setS] = useState<State>(() => ({ ...load(), source: startParam() }))
  const [sheet, setSheet] = useState<Product | null>(null)
  const [terms, setTerms] = useState(false)
  const [protoMenu, setProtoMenu] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const t = (k: string, v?: Record<string, string | number>) => tr(s.lang, k, v)
  const up = (p: Partial<State>) => setS((o) => ({ ...o, ...p }))

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ ...s, ts: Date.now() })) } catch { /* quota */ } }, [s])
  useEffect(() => { window.scrollTo({ top: 0 }) }, [s.screen])

  const forms: NameForms = useMemo(() => ({ ...declineName(s.name), ...(s.formsOverride || {}) }), [s.name, s.formsOverride])

  const go = (screen: Screen) => setS((o) => ({ ...o, screen, history: [...o.history, o.screen] }))
  const back = () => setS((o) => {
    const h = [...o.history]
    let prev = h.pop() || 'welcome'
    while (prev === 'waiting' && h.length) prev = h.pop()!
    return { ...o, screen: prev, history: h }
  })

  // Telegram native BackButton
  useEffect(() => {
    const b = tg()?.BackButton
    if (!b) return
    if (s.screen === 'welcome' || s.screen === 'thanks') b.hide(); else b.show()
    b.onClick(back)
    return () => b.offClick(back)
  })

  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2200) }

  // simulate PDF readiness for fresh pdf books
  useEffect(() => {
    const pending = s.books.filter((b) => b.status === 'drawing' && !b.pages)
    if (!pending.length) return
    const id = setTimeout(() => {
      setS((o) => ({ ...o, books: o.books.map((b) => (b.status === 'drawing' && !b.pages ? { ...b, status: 'pdf' } : b)) }))
      haptic.ok(); showToast(tr(s.lang, 'b.pdfReady'))
    }, 7000)
    return () => clearTimeout(id)
  }, [s.books, s.lang])

  // books drawn on the server: keep their progress fresh, tell when one is ready
  const sBooks = useRef(s.books); sBooks.current = s.books
  const lang = useRef(s.lang); lang.current = s.lang
  const syncBooks = async () => {
    const list = await fetchOrders()
    if (!list) return
    const books = list.filter((o) => o.kind === 'book')
    let readyNow = false
    setS((o) => {
      const known = new Set(o.books.map((b) => b.serverId).filter(Boolean))
      const merged = o.books.map((b) => {
        const so = b.serverId && books.find((x) => x.id === b.serverId)
        if (!so) return b
        const ready = so.status === 'ready'
        if (ready && !b.ready) readyNow = true
        return { ...b, done: so.done, total: so.total, pdf: so.pdf, ready, failed: so.status === 'failed', status: ready ? (b.format === 'print' ? so.stage || (b.status === 'drawing' ? 'accepted' : b.status) : 'pdf') : so.status === 'unpaid' ? 'unpaid' : b.status === 'unpaid' ? 'drawing' : b.status } as Book
      })
      // books made on another phone or before an update
      const extra: Book[] = books.filter((so) => !known.has(so.id)).map((so) => fromServer(so))
      return { ...o, books: [...extra, ...merged].sort((x, y) => y.created - x.created) }
    })
    if (readyNow) { haptic.ok(); showToast(tr(lang.current, 'b.ready')) }
  }
  useEffect(() => {
    syncBooks()
    const id = setInterval(() => {
      if (sBooks.current.some((b) => b.serverId && !b.ready && !b.failed) || s.screen === 'books') syncBooks()
    }, 5000)
    return () => clearInterval(id)
  }, [s.screen])

  const isDamu = s.product === 'damu'
  const flow: Screen[] = isDamu ? ['hero', 'product', 'age', 'name', 'preview'] : ['hero', 'product', 'name', 'photo', 'preview']
  const dotLabels = isDamu ? ['dots.hero', 'dots.product', 'dots.age', 'dots.name', 'dots.preview'] : ['dots.hero', 'dots.product', 'dots.name', 'dots.photo', 'dots.preview']
  const dotIndex = s.screen === 'waiting' ? 3 : flow.indexOf(s.screen)
  const showDots = dotIndex >= 0

  const header = (
    <header className="top">
      {s.screen !== 'welcome' && s.screen !== 'thanks' && !tg() ? (
        <button className="back" onClick={() => { haptic.select(); back() }} aria-label={t('back')}>
          <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
      ) : <span className="back-ph" />}
      {showDots ? <Dots total={flow.length} current={dotIndex} labels={dotLabels.map((k) => t(k))} /> : <span />}
      <div className="top-right">
        <button className="lang" onClick={() => { haptic.select(); up({ lang: s.lang === 'kk' ? 'ru' : 'kk' }) }}>{s.lang === 'kk' ? 'РУС' : 'ҚАЗ'}</button>
        {DEBUG && <button className="proto-btn" onClick={() => setProtoMenu(true)} title="Прототип: все экраны">⋯</button>}
      </div>
    </header>
  )

  let body: ReactNode = null
  let main: ReactNode = null

  /* ---------- 1. Welcome ---------- */
  if (s.screen === 'welcome') {
    body = <Welcome t={t} lang={s.lang} books={s.books} onBooks={() => go('books')} />
    main = <MainBtn label={t('w.cta')} onClick={() => go('hero')} />
  }

  /* ---------- 2. Product ---------- */
  if (s.screen === 'product') {
    const g = s.gender || 'girl'
    const open = (p: Product, id?: string) => {
      haptic.tap()
      if (id && s.story?.[p] !== id) setS((o) => ({ ...o, story: { ...o.story, [p]: id }, ...(o.product === p ? { previewOrder: null, gen: {} } : {}) }))
      setSheet(p)
    }
    let k = 0
    body = (
      <>
        <h1 className="fade-up">{t('p.title')}</h1>
        <HowItWorks t={t} compact />
        {(['ertegi', 'boyamaq'] as Product[]).map((p) => (
          <section key={p} className="psec">
            <div className="psec-h fade-up"><h2>{t(`p.sec.${p}`)}</h2><em className="chip">{t('p.from', { price: fmt(minPrice(p)) })}</em></div>
            <div className="tiles">
              {talesFor(p, g).map((tale) => (
                <button key={tale.id} className={`tile fade-up ${s.product === p && s.story?.[p] === tale.id ? 'sel' : ''}`} style={{ animationDelay: `${0.05 * k++}s` }}
                  onClick={() => open(p, tale.id)}>
                  <div className="tile-img"><img src={`./m/${tale.card}`} alt="" loading="lazy" /></div>
                  <b>{t(`story.${tale.id}`)}</b>
                  <span>{t(`story.${tale.id}.line`)}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {SOON.includes('damu') && (
          <section className="psec">
            <div className="psec-h"><h2>{t('p.sec.damu')}</h2></div>
            <div className="pcard soon">
              <img src={PRODUCT_CARD.damu[g]} alt="" />
              <div className="pc-text"><b>{t('p.damu')}</b><span>{t('p.damu.line')}</span><em className="chip">{t('p.soon')}</em></div>
            </div>
          </section>
        )}
      </>
    )
  }

  /* ---------- 2. Hero: boy or girl (the very first choice) ---------- */
  if (s.screen === 'hero') {
    body = (
      <>
        <Razia text={t('g.razia')} />
        <h1 className="fade-up">{t('g.title')}</h1>
        <div className="genders">
          {(['girl', 'boy'] as Gender[]).map((g, i) => (
            <button key={g} className={`gcard fade-up ${s.gender === g ? 'sel' : ''}`} style={{ animationDelay: `${0.06 * i}s` }}
              onClick={() => { haptic.tap(); up({ gender: g, previewOrder: null, gen: {} }); setTimeout(() => go('product'), 180) }}>
              <img src={GENDER_IMG[g]} alt="" />
              <b>{t(`g.${g}`)}</b>
            </button>
          ))}
        </div>
      </>
    )
  }

  /* ---------- 3b. Age (only for Даму әлемі) ---------- */
  if (s.screen === 'age') {
    const ages: Age[] = ['23', '34', '46']
    body = (
      <>
        <Razia text={t('a.razia')} />
        <h1 className="fade-up">{t('a.title')}</h1>
        <div className="ages">
          {ages.map((a, i) => (
            <button key={a} className={`age fade-up ${s.age === a ? 'sel' : ''}`} style={{ animationDelay: `${0.06 * i}s` }}
              onClick={() => { haptic.tap(); up({ age: a }); setTimeout(() => go('name'), 180) }}>
              <b>{t(`a.${a}`)}</b>{a === '46' && <span>{t('a.46.sub')}</span>}
            </button>
          ))}
        </div>
      </>
    )
  }

  /* ---------- 4. Name ---------- */
  if (s.screen === 'name') {
    body = <NameStep t={t} name={s.name} forms={forms} product={s.product || 'ertegi'} img={s.product && s.product !== 'damu' ? `./m/${taleOf(s.product, s.gender || 'girl', s.story?.[s.product]).card}` : undefined} hasOverride={!!s.formsOverride}
      onName={(name) => up({ name, formsOverride: null })} onForms={(f) => up({ formsOverride: f })} />
    const err = validName(s.name)
    main = <MainBtn label={t('cont')} disabled={!!err} onClick={() => go(isDamu ? 'preview' : 'photo')} />
  }

  /* ---------- 5. Photo ---------- */
  if (s.screen === 'photo') {
    body = <PhotoStep t={t} s={s} forms={forms} up={up} onTerms={() => setTerms(true)} />
    main = <MainBtn label={t('ph.cta')} disabled={!s.photo || !s.consent || !s.photoOk}
      onClick={() => go('waiting')} />
  }

  /* ---------- 6. Waiting ---------- */
  if (s.screen === 'waiting') {
    body = <Waiting t={t} s={s} forms={forms} onOrder={(id, key) => up({ previewOrder: id, previewFor: key })}
      onUsed={() => { setS((x) => ({ ...x, previewOrder: null, previewFor: 'none', gen: {}, screen: 'preview' })) }}
      onDone={(gen) => { haptic.ok(); setS((o) => ({ ...o, gen: gen || o.gen, screen: 'preview' })) }}
      onFail={() => { haptic.err(); setS((o) => ({ ...o, redos: Math.min(FREE_REDOS, o.redos + 1) })) }} onNewPhoto={() => go('photo')} />
  }

  /* ---------- 7. Preview ---------- */
  if (s.screen === 'preview') {
    body = <Preview t={t} s={s} forms={forms} />
    main = <MainBtn label={t('pv.cta')} onClick={() => { if (isDamu) { up({ format: 'pdf', bundle: false }); go('payment') } else go('format') }} />
  }

  /* ---------- 8. Format ---------- */
  if (s.screen === 'format') {
    const prod = s.product || 'ertegi'
    const pr = PRICES[prod]
    const pick = (bundle: boolean) => { haptic.select(); up({ format: 'print', bundle }) }
    body = (
      <>
        <Razia text={t('f.razia')} />
        <h1 className="fade-up">{t('f.title')}</h1>
        <div className="formats">
          {pr.pdf ? (
            <button className={`fcard fade-up ${s.format === 'pdf' ? 'sel' : ''}`} onClick={() => { haptic.select(); up({ format: 'pdf', bundle: false }) }}>
              <img className="f-img" src={previewPages(prod, s.gender || 'girl', s.age || '34', s.story?.[prod])[1]?.src || previewPages(prod, s.gender || 'girl', s.age || '34', s.story?.[prod])[0].src} alt="" />
              <div className="f-body"><b>{t('f.pdf')}</b><span>{t('f.pdf.line')}</span>
                <div className="price">{fmt(pr.pdf)} ₸</div></div>
              <span className="radio" />
            </button>
          ) : null}
          <button className={`fcard fade-up ${s.format === 'print' && !s.bundle ? 'sel' : ''}`} style={{ animationDelay: '.06s' }} onClick={() => pick(false)}>
            <img className="f-img" src={previewPages(prod, s.gender || 'girl', s.age || '34', s.story?.[prod])[0].src.replace('_clean', '')} alt="" />
            <div className="f-body"><b>{t('f.print')}</b><span>{t('f.print.line')}</span>
              <div className="price">{fmt(pr.print || 0)} ₸</div></div>
            <span className="radio" />
          </button>
          <button className={`fcard fade-up ${s.bundle ? 'sel' : ''}`} style={{ animationDelay: '.12s' }} onClick={() => pick(true)}>
            <img className="f-img" src={MEDIA.gift} alt="" />
            <div className="f-body"><b>{t('f.bundle')}</b><span>{t('f.bundle.line')}</span>
              <div className="price">{fmt(BUNDLE_PRICE)} ₸ <em className="chip promo">{t('promo')}</em></div></div>
            <span className="radio" />
          </button>
        </div>
      </>
    )
    main = <MainBtn label={t('cont')} disabled={!s.format} onClick={() => go(s.format === 'pdf' ? 'payment' : 'delivery')} />
  }

  /* ---------- 9. Delivery ---------- */
  if (s.screen === 'delivery') {
    const d = s.delivery
    const setD = (p: Partial<State['delivery']>) => up({ delivery: { ...d, ...p } })
    const isOther = d.city === '__other' || (!!d.city && !CITIES.includes(d.city))
    const pickup = d.method === 'pickup'
    const ok = d.name.trim() && d.phone.replace(/\D/g, '').length >= 10 && (pickup || (d.city && d.city !== '__other' && d.city.trim().length > 1 && d.addr.trim().length > 4))
    body = (
      <>
        <Razia text={t('d.razia')} />
        <h1 className="fade-up">{t('d.title')}</h1>
        <div className="dmethod fade-up">
          {(['courier', 'pickup'] as const).map((m) => (
            <button key={m} className={(d.method || 'courier') === m ? 'sel' : ''} onClick={() => { haptic.select(); setD({ method: m }) }}>
              <b>{t(`d.m.${m}`)}</b><span>{t(`d.m.${m}.sub`)}</span>
            </button>
          ))}
        </div>
        <div className="form fade-up">
          <label>{t('d.name')}<input value={d.name} onChange={(e) => setD({ name: e.target.value })} placeholder={tg()?.initDataUnsafe?.user?.first_name || 'Айгүл'} /></label>
          <label>{t('d.phone')}
            <div className="row">
              <input inputMode="tel" value={d.phone} onChange={(e) => setD({ phone: e.target.value })} placeholder="+7 ___ ___ __ __" />
              <button className="share" onClick={() => { haptic.tap(); const tgx = tg(); if (tgx?.requestContact) tgx.requestContact((ok: boolean, res?: { responseUnsafe?: { contact?: { phone_number?: string } } }) => { const ph = ok ? res?.responseUnsafe?.contact?.phone_number : ''; if (ph) setD({ phone: '+' + ph.replace(/^\+/, '') }) }) }}>
                <svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>{t('d.share')}
              </button>
            </div>
          </label>
          {pickup ? <div className="info">{t('d.pickupInfo')}</div> : (<>
          <label>{t('d.city')}
            <select value={isOther ? '__other' : d.city} onChange={(e) => setD({ city: e.target.value })}>
              <option value="" disabled>—</option>
              {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
              <option value="__other">{t('d.otherCity')}</option>
            </select>
          </label>
          {isOther && <label>{t('d.cityName')}<input value={d.city === '__other' ? '' : d.city} onChange={(e) => setD({ city: e.target.value || '__other' })} placeholder={t('d.cityName.ph')} /></label>}
          <label>{t('d.addr')}<input value={d.addr} onChange={(e) => setD({ addr: e.target.value })} placeholder={t('d.addr.ph')} /></label>
          <label>{t('d.note')}<input value={d.note} onChange={(e) => setD({ note: e.target.value })} /></label>
          <div className="info">{t('d.info')}</div>
          </>)}
        </div>
      </>
    )
    main = <MainBtn label={t('f.toPay')} disabled={!ok} onClick={() => go('payment')} />
  }

  /* ---------- 10. Payment ---------- */
  if (s.screen === 'payment') {
    body = <Payment t={t} s={s} forms={forms} />
    const total = orderTotal(s)
    main = <PayBtn label={testPrice ? `${t('pay.cta', { total: fmt(testPrice) })} · TEST` : t('pay.cta', { total: fmt(total) })} onPaid={async () => {
      haptic.ok()
      const g = s.gender || 'girl', a = s.age || '34'
      const main = s.product || 'ertegi'
      const products: Product[] = s.bundle ? [main, main === 'ertegi' ? 'boyamaq' : 'ertegi'] : [main]
      const list: Book[] = []
      for (const product of products) {
        const pages = bookPages(product, g, a, s.story?.[product])
        const real = !!s.photo && canSwap(pages)
        const b: Book = {
          id: Math.random().toString(36).slice(2, 8), product, gender: g, age: a, forms,
          format: s.format || 'pdf', status: real ? 'drawing' : s.format === 'print' ? 'accepted' : 'drawing',
          cover: s.gen[pages[0]] || previewPages(product, g, a, s.story?.[product])[0].src.replace('_clean', ''), created: Date.now(),
          ...(real ? { pages } : {}),
        }
        if (real) {
          // the book is drawn on the server; the PDF goes to the Telegram chat when it is ready
          const st = coverStyle(product, g, s.story?.[product])
          const title = t(coverTitleKey(product, g, s.story?.[product]), { gen: forms.gen })
          const fd = new FormData()
          fd.append('kind', 'book'); fd.append('product', product); fd.append('gender', g)
          fd.append('pages', pages.map((x) => x.split('/').pop()).join(','))
          fd.append('title', title); fd.append('nom', forms.nom); fd.append('lang', s.lang)
          fd.append('format', s.format || 'pdf'); fd.append('pay', '2')
          if (s.format === 'print') {
            fd.append('delivery', JSON.stringify({ ...s.delivery, bundle: s.bundle, total: orderTotal(s) }))
          }
          if (s.previewOrder && s.previewFor === previewKey({ ...s, product: main })) fd.append('from', s.previewOrder)
          else fd.append('photo', dataUrlToBlob(s.photo!), 'photo.jpg')
          if (st !== 'damu') {
            const tl = await titleLayer(st, title, coverRibbon(st, forms.nom, latinName(forms.nom)))
            fd.append('title_rgb', tl.rgb, 'title.jpg'); fd.append('title_mask', tl.mask, 'title.bin')
            fd.append('title_w', String(tl.w)); fd.append('title_h', String(tl.h))
          }
          const tp = await textPack(pages, forms).catch(() => null)
          if (tp) fd.append('text_pack', tp, 'text.bin')
          try {
            const o = await createOrder(fd)
            b.serverId = o.id; b.done = o.done; b.total = o.total
          } catch (e) {
            showToast(t(`wt.err.${typeof e === 'string' ? e : 'failed'}`))
            throw e
          }
          for (const src of pages) if (s.gen[src]) await savePage(b.id, src, s.gen[src])
        }
        list.push(b)
      }
      // pay for all the books of this order at once (a bundle is one payment)
      const ids = list.map((b) => b.serverId).filter((x): x is string => !!x)
      let pay: { paid?: boolean; url?: string; amount?: number } = { paid: true }
      if (ids.length) {
        try { pay = await payOrders(ids) } catch (e) { showToast(t(`wt.err.${typeof e === 'string' ? e : 'failed'}`)); throw e }
      }
      if (pay.url) {
        for (const b of list) b.status = 'unpaid'
        openPay(pay.url)
        setS((o) => ({ ...o, books: [...list, ...o.books], pay: { url: pay.url!, ids, amount: pay.amount }, screen: 'paywait', history: [] }))
        return
      }
      setS((o) => ({ ...o, books: [...list, ...o.books], screen: 'thanks', history: [] }))
    }} />
  }

  /* ---------- 10b. Waiting for the Kaspi payment ---------- */
  if (s.screen === 'paywait' && s.pay) {
    body = <PayWait t={t} pay={s.pay} onPaid={() => {
      haptic.ok()
      setS((o) => ({ ...o, pay: null, screen: 'thanks', books: o.books.map((b) => (b.serverId && o.pay?.ids.includes(b.serverId) && b.status === 'unpaid' ? { ...b, status: 'drawing' } : b)) }))
    }} />
    main = <MainBtn label={t('pay.open')} onClick={() => { haptic.tap(); openPay(s.pay!.url) }} />
  }

  /* ---------- 11. Thanks ---------- */
  if (s.screen === 'thanks') {
    body = (
      <div className="thanks">
        <Sparkles n={24} />
        <h1 className="fade-up big">{t('ty.title')}</h1>
        <div className="letter fade-up">
          <img src={MEDIA.avatar} alt="Разия" />
          <p>{t('ty.letter', { name: forms.nom || 'Айдай' })}</p>
          <i>— {t('ty.sign')}</i>
        </div>
        <div className="status-note fade-up">{s.format === 'print' ? t('ty.print') : t('ty.pdf')}</div>
      </div>
    )
    main = <MainBtn label={t('myBooks')} onClick={() => setS((o) => ({ ...o, screen: 'books', history: ['welcome'] }))} />
  }

  /* ---------- 12. Books ---------- */
  if (s.screen === 'books') {
    body = <Books t={t} s={s} setS={setS} showToast={showToast} />
    main = <MainBtn label={t('b.another')} onClick={() => setS((o) => ({
      ...o, screen: 'hero', history: ['books'], product: null, gender: null, age: null, name: '', formsOverride: null,
      photo: null, extras: [], consent: false, redos: FREE_REDOS, format: null, bundle: false, gen: {}, previewOrder: null,
    }))} />
  }

  const sheetTale = sheet && sheet !== 'damu' ? taleOf(sheet, s.gender || 'girl', s.story?.[sheet]) : null
  return (
    <div className="app">
      <div className="blobs" aria-hidden><i /><i /><i /></div>
      {header}
      <main key={s.screen} className={`screen s-${s.screen}`}>{body}</main>
      {main}
      <Sheet open={!!sheet} onClose={() => setSheet(null)}>
        {sheet && (
          <div className="sheet-body">
            <h2>{sheetTale ? `${t(`p.${sheet}`)}: «${t(`story.${sheetTale.id}`)}»` : t(`p.${sheet}`)}</h2>
            <div className="meta">{t(`sh.meta.${sheet}`)}</div>
            <div className="carousel" key={sheetTale?.id}>
              {sheetPages(sheet, s.gender || 'girl', s.story?.[sheet]).map((src) => <img key={src} src={src} alt="" />)}
            </div>
            <div className="swipe">{t('sh.swipe')}</div>
            {sheet !== 'damu' && <SwapNote text={t('sh.swap')} />}
            <p>{sheetTale && t(`sh.${sheet}.${sheetTale.id}`) !== `sh.${sheet}.${sheetTale.id}` ? t(`sh.${sheet}.${sheetTale.id}`) : t(`sh.${sheet}`)}</p>
            <button className="main-btn" onClick={() => {
              haptic.tap(); const p = sheet; setSheet(null)
              setS((o) => ({ ...o, product: p, age: o.product === p ? o.age : null, previewOrder: o.product === p ? o.previewOrder : null, gen: o.product === p ? o.gen : {}, screen: p === 'damu' ? 'age' : 'name', history: [...o.history, o.screen] }))
            }}>{t('sh.cta')}</button>
          </div>
        )}
      </Sheet>
      <Sheet open={terms} onClose={() => setTerms(false)}>
        <div className="sheet-body"><h2>{t('ph.terms')}</h2><p>{t('ph.termsText', { days: PHOTO_DAYS })}</p>
          <button className="main-btn" onClick={() => setTerms(false)}>OK</button></div>
      </Sheet>
      {toast && <div className="toast">{toast}</div>}
      <Sheet open={protoMenu} onClose={() => setProtoMenu(false)}>
        <div className="sheet-body proto">
          <h2>Прототип · экраны</h2>
          <div className="proto-grid">
            {(['welcome', 'hero', 'product', 'age', 'name', 'photo', 'waiting', 'preview', 'format', 'delivery', 'payment', 'thanks', 'books'] as Screen[]).map((sc, i) => (
              <button key={sc} onClick={() => {
                setProtoMenu(false)
                setS((o) => ({
                  ...o, screen: sc, history: sc === 'welcome' ? [] : ['welcome'],
                  product: o.product || 'ertegi', gender: o.gender || 'girl', age: o.age || '34', name: o.name || 'Айдай',
                  format: (o.product || 'ertegi') === 'damu' ? 'pdf' : 'print',
                }))
              }}>{i + 1}. {sc}</button>
            ))}
          </div>
          <p className="small">Источник (метка startapp): <b>{s.source}</b>. Данные моковые, цены — заглушки из материалов.</p>
          <button className="ghost" onClick={() => { localStorage.removeItem(KEY); setS({ ...initial, source: s.source }); setProtoMenu(false) }}>Сбросить всё</button>
        </div>
      </Sheet>
    </div>
  )
}

/* ---------------- Screens ---------------- */

type T = (k: string, v?: Record<string, string | number>) => string

function Welcome({ t, lang, books, onBooks }: { t: T; lang: Lang; books: Book[]; onBooks: () => void }) {
  const hasBooks = books.length > 0
  const drawing = books.filter((b) => b.serverId && !b.ready && !b.failed).length
  const [sub, setSub] = useState(0)
  const v = useRef<HTMLVideoElement>(null)
  const [pref, setPref] = useState(music.loadPref)
  const [playing, setPlaying] = useState(false)
  const prefRef = useRef(pref)
  prefRef.current = pref
  const [showVol, setShowVol] = useState(false)

  const tryStart = async (gesture = false) => {
    if (prefRef.current.muted) return
    if (gesture) music.unlock()
    const ok = await music.start(prefRef.current.vol)
    setPlaying(ok)
  }
  useEffect(() => {
    v.current?.play().catch(() => {})
    music.preload()
    tryStart()
    // браузеры и Telegram включают звук только после касания: ловим первое касание на экране
    const evs = ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown', 'scroll', 'wheel']
    const first = async () => {
      if (prefRef.current.muted) return
      music.unlock()
      const ok = await music.start(prefRef.current.vol)
      setPlaying(ok)
      if (ok) evs.forEach((e) => window.removeEventListener(e, first))
    }
    evs.forEach((e) => window.addEventListener(e, first, { passive: true }))
    return () => { evs.forEach((e) => window.removeEventListener(e, first)); music.stop() }
  }, [])

  const change = (p: Partial<typeof pref>) => {
    const n = { ...pref, ...p }
    setPref(n); music.savePref(n); prefRef.current = n
    if (n.muted) { music.fade(0, 0.25); setPlaying(false) }
    else if (music.isRunning()) { music.fade(n.vol, 0.15); setPlaying(true) }
    else tryStart()
  }
  const on = playing && !pref.muted
  return (
    <div className="welcome">
      {hasBooks && (
        <button className="mybooks fade-up" onClick={() => { haptic.tap(); onBooks() }}>
          <img src={books[0].cover} alt="" />
          <span><b>{t('myBooks')}</b><small>{drawing ? t('w.drawing', { n: drawing }) : t('w.books', { n: books.length })}</small></span>
          {drawing > 0 && <i className="dot-live" />}
          <svg viewBox="0 0 24 24" className="chev"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      )}
      <div className="video-card fade-up">
        <video ref={v} src={MEDIA.welcomeVideo} poster={MEDIA.welcomePoster} autoPlay muted loop playsInline
          onTimeUpdate={(e) => setSub(e.currentTarget.currentTime < 3.3 ? 0 : 1)} />
        <div className="snd">
          {!pref.muted && !playing && <span className="snd-hint">{t('snd.tap')}</span>}
          {showVol && !pref.muted && (
            <input type="range" min="0.05" max="1" step="0.05" value={pref.vol} aria-label="volume"
              onChange={(e) => change({ vol: Number(e.target.value) })} />
          )}
          <button className={`snd-btn ${on ? 'on' : ''}`} aria-label={on ? t('snd.on') : t('snd.off')}
            onClick={() => { haptic.tap(); music.unlock(); if (pref.muted) { change({ muted: false }) } else if (!playing) { tryStart(true) } else { setShowVol((x) => !x) } }}
            onDoubleClick={() => change({ muted: true })}>
            <svg viewBox="0 0 24 24">
              <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
              {on ? <><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18 6.5a7.5 7.5 0 0 1 0 11" /></> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}
            </svg>
          </button>
          {on && <button className="snd-off" onClick={() => { haptic.tap(); change({ muted: true }); setShowVol(false) }}>{t('snd.off')}</button>}
        </div>
        <div className="subs" key={sub + lang}>{t(sub === 0 ? 'w.sub1' : 'w.sub2')}</div>
      </div>
      <h1 className="fade-up" style={{ animationDelay: '.08s' }}>{t('w.title')}</h1>
      <p className="lead fade-up" style={{ animationDelay: '.12s' }}>{t('w.text')}</p>
      <HowItWorks t={t} />
      <div className="note fade-up" style={{ animationDelay: '.16s' }}>
        <svg viewBox="0 0 24 24"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" /><path d="M9 12l2 2 4-4" /></svg>{t('w.note')}
      </div>
    </div>
  )
}

function HowItWorks({ t, compact }: { t: T; compact?: boolean }) {
  const icons = [
    <path key="a" d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5v13c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5zM12 6v13.5" />,
    <><path key="b" d="M4 8h3l2-2.5h6L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
    <path key="c" d="M12 3l2.2 5.3 5.8.5-4.4 3.8 1.3 5.6L12 15.3 7.1 18.2l1.3-5.6L4 8.8l5.8-.5z" />,
  ]
  return (
    <div className={`how fade-up ${compact ? 'compact' : ''}`} style={{ animationDelay: '.14s' }}>
      {!compact && <div className="how-t">{t('hw.title')}</div>}
      <ol>
        {[1, 2, 3].map((n) => (
          <li key={n}><i><svg viewBox="0 0 24 24">{icons[n - 1]}</svg><em>{n}</em></i><span>{t(`hw.${n}`)}</span></li>
        ))}
      </ol>
      <SwapNote text={t('hw.note')} />
    </div>
  )
}

function SwapNote({ text }: { text: string }) {
  return (
    <div className="swap">
      <svg viewBox="0 0 24 24"><path d="M7 7h11l-3-3M17 17H6l3 3" /></svg>
      <span>{text}</span>
    </div>
  )
}

function CoverMini({ product, gen, img }: { product: Product; gen: string; img?: string }) {
  const title = product === 'ertegi' ? `${gen} ертегісі` : product === 'boyamaq' ? `${gen} ертегі боямағы` : `${gen} даму әлемі`
  if (img) return (
    <div className="cover-real">
      <img src={img} alt="" />
      <div className="cr-name">{gen ? title : '…'}</div>
    </div>
  )
  return (
    <div className={`cover-mini c-${product}`}>
      <div className="cm-stars">✦ ✧ ✦</div>
      <div className="cm-title">{gen ? title : '…'}</div>
      <div className="cm-sub">Rosi · Разия Ержанова</div>
    </div>
  )
}

function NameStep({ t, name, forms, product, img, hasOverride, onName, onForms }: {
  t: T; img?: string; name: string; forms: NameForms; product: Product; hasOverride: boolean; onName: (s: string) => void; onForms: (f: Partial<NameForms>) => void
}) {
  const [fix, setFix] = useState(hasOverride)
  const [touched, setTouched] = useState(false)
  const err = validName(name)
  return (
    <>
      <Razia text={t('n.razia')} />
      <h1 className="fade-up">{t('n.title')}</h1>
      <input className="big-input fade-up" value={name} placeholder={t('n.ph')} autoComplete="off" maxLength={20}
        onChange={(e) => { setTouched(true); onName(e.target.value) }} onBlur={() => setTouched(true)} />
      {touched && err && <div className="err">{t(`n.err.${err}`)}</div>}
      <CoverMini product={product} gen={forms.gen} img={img} />
      {!err && (
        <div className="forms fade-up">
          <div className="forms-h">{t('n.forms')}</div>
          {!fix ? (
            <>
              <div className="forms-row"><span>{forms.nom}</span><span>{forms.gen}</span><span>{forms.dat}</span><span>{forms.acc}</span></div>
              <button className="link" onClick={() => setFix(true)}>{t('n.fix')}</button>
            </>
          ) : (
            <div className="forms-edit">
              {(['gen', 'dat', 'acc'] as const).map((k) => (
                <label key={k}><span>{t(`n.${k}`)}</span>
                  <input value={forms[k]} onChange={(e) => onForms({ [k]: e.target.value })} /></label>
              ))}
              <button className="link" onClick={() => setFix(false)}>{t('n.done')}</button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

function PhotoStep({ t, s, forms, up, onTerms }: { t: T; s: State; forms: NameForms; up: (p: Partial<State>) => void; onTerms: () => void }) {
  const [status, setStatus] = useState<PhotoStatus>(s.photo ? 'ok' : 'idle')
  const cam = useRef<HTMLInputElement>(null)
  const gal = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!!s.photoOk !== (status === 'ok')) up({ photoOk: status === 'ok' }) }, [status])

  const readFile = (f: File, cb: (url: string, w: number, h: number, light: number) => void, fail: () => void) => {
    const r = new FileReader()
    r.onload = () => {
      const img = new Image()
      img.onload = () => {
        // уменьшаем, чтобы не раздувать localStorage
        const k = Math.min(1, 900 / Math.max(img.width, img.height))
        const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k
        const cx = c.getContext('2d')!
        cx.drawImage(img, 0, 0, c.width, c.height)
        // average brightness, to catch photos taken in the dark
        const px = cx.getImageData(0, 0, c.width, c.height).data
        let sum = 0, n = 0
        for (let i = 0; i < px.length; i += 4 * 37) { sum += px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11; n++ }
        cb(c.toDataURL('image/jpeg', 0.82), img.width, img.height, n ? sum / n : 128)
      }
      img.onerror = fail
      img.src = String(r.result)
    }
    r.onerror = fail
    r.readAsDataURL(f)
  }
  const onPick = (f?: File) => {
    if (!f) return
    readFile(f, (url, w, h, light) => {
      up({ photo: url, gen: {} }); setStatus('checking')
      setTimeout(() => {
        const e: PhotoStatus = Math.min(w, h) < 300 ? 'small' : light < 45 ? 'dark' : 'ok'
        setStatus(e); if (e === 'ok') haptic.ok(); else haptic.err()
      }, 900)
    }, () => { up({ photo: null }); setStatus('noface'); haptic.err() })
  }
  const isErr = status !== 'idle' && status !== 'checking' && status !== 'ok'
  return (
    <>
      <Razia text={t('ph.razia')} />
      <h1 className="fade-up">{s.lang === 'kk' ? t('ph.title', { gen: forms.gen }) : t('ph.title', { name: forms.nom })}</h1>
      <SwapNote text={t('ph.swap')} />
      {!s.photo || isErr ? (
        <div className="tips fade-up">
          <div className="tip-col">
            <div className="tip-h"><Check ok />{t('ph.good')}</div>
            <FaceIllo kind="good" />
          </div>
          <div className="tip-col">
            <div className="tip-h"><Check ok={false} />{t('ph.bad')}</div>
            <div className="bad-grid"><FaceIllo kind="side" /><FaceIllo kind="dark" /><FaceIllo kind="many" /><FaceIllo kind="glasses" /></div>
          </div>
          <ul className="rules">
            {['ph.r1', 'ph.r2', 'ph.r3', 'ph.r4', 'ph.r5'].map((k) => <li key={k}><Check ok />{t(k)}</li>)}
          </ul>
        </div>
      ) : null}
      {s.photo && (
        <div className={`photo-box fade-up ${status}`}>
          <img src={s.photo} alt="" />
          <div className="photo-status">
            {status === 'checking' && <><span className="spinner dark" />{t('ph.checking')}</>}
            {status === 'ok' && <><Check ok />{t('ph.ok')}</>}
            {isErr && <><Check ok={false} />{t(`ph.e.${status}`)}</>}
          </div>
        </div>
      )}
      <div className="pick fade-up">
        <button onClick={() => { haptic.tap(); cam.current?.click() }}>
          <svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>{s.photo ? t('ph.change') : t('ph.camera')}
        </button>
        <button onClick={() => { haptic.tap(); gal.current?.click() }}>
          <svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3" /><circle cx="9" cy="9" r="1.6" /><path d="M20 15l-5-5-9 9" /></svg>{t('ph.gallery')}
        </button>
        <input ref={cam} type="file" accept="image/*" capture="user" hidden onChange={(e) => onPick(e.target.files?.[0])} />
        <input ref={gal} type="file" accept="image/*" hidden onChange={(e) => onPick(e.target.files?.[0])} />
      </div>
      <label className="consent fade-up">
        <input type="checkbox" checked={s.consent} onChange={(e) => { haptic.select(); up({ consent: e.target.checked }) }} />
        <span className="box" />
        <span>{t('ph.consent')} <button className="link inline" onClick={(e) => { e.preventDefault(); onTerms() }}>{t('ph.terms')}</button></span>
      </label>
    </>
  )
}

function BookDraw() {
  return (
    <svg viewBox="0 0 200 140" className="bookdraw">
      <path className="d1" d="M100 30 C80 18 45 16 18 24 V120 C45 112 80 114 100 126 Z" />
      <path className="d1" d="M100 30 C120 18 155 16 182 24 V120 C155 112 120 114 100 126 Z" />
      <path className="d2" d="M34 50 C50 44 70 44 86 50 M34 66 C50 60 70 60 86 66 M34 82 C50 76 66 76 78 80" />
      <circle className="d3" cx="140" cy="62" r="16" />
      <path className="d3" d="M122 104 C130 88 150 88 158 104" />
      <path className="d4" d="M150 30 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" />
    </svg>
  )
}

const previewKey = (s: State) => `${s.product}|${s.story?.[s.product || 'ertegi'] || ''}|${s.gender}|${s.photo?.length || 0}|${(s.photo || '').slice(-40)}`

function Waiting({ t, s, forms, onOrder, onUsed, onDone, onFail, onNewPhoto }: {
  t: T; s: State; forms: NameForms; onOrder: (id: string, key: string) => void; onUsed: () => void; onDone: (gen?: Record<string, string>) => void; onFail: () => void; onNewPhoto: () => void
}) {
  const [p, setP] = useState(0)
  const [err, setErr] = useState<SwapError | null>(null)
  const [run, setRun] = useState(0)
  useEffect(() => {
    const prev = previewPages(s.product || 'ertegi', s.gender || 'girl', s.age || '34', s.story?.[s.product || 'ertegi'])
    const srcs = prev.filter((x) => !x.locked).map((x) => x.src)
    const real = !!s.photo && canSwap(srcs)
    const D = real ? 80000 : 9000
    let real_k = 0, stopped = false
    setErr(null); setP(0)
    const fail = (e: unknown) => { if (stopped) return; stopped = true; clearInterval(id); setErr(typeof e === 'string' && e !== 'gone' ? e as SwapError : 'failed'); onFail() }
    let start = Date.now()
    const id = setInterval(() => {
      const time_k = Math.min(1, (Date.now() - start) / D)
      const k = real ? Math.min(0.95, Math.max(real_k, 1 - Math.pow(1 - time_k, 2)) * 0.95) : time_k
      setP(k)
      if (!real && k >= 1) { clearInterval(id); setTimeout(() => onDone(), 300) }
    }, 120)
    if (real) {
      (async () => {
        // the drawing happens on the server: reopening the app picks up the same order
        const key = previewKey(s)
        let oid = s.previewOrder && s.previewFor === key && run === 0 ? s.previewOrder : null
        if (!oid) {
          const fd = new FormData()
          fd.append('kind', 'preview'); fd.append('product', s.product || 'ertegi'); fd.append('gender', s.gender || 'girl')
          fd.append('pages', srcs.map((x) => x.split('/').pop()).join(','))
          fd.append('title', t(coverTitleKey(s.product || 'ertegi', s.gender || 'girl', s.story?.[s.product || 'ertegi']), { gen: forms.gen })); fd.append('nom', forms.nom); fd.append('lang', s.lang)
          fd.append('photo', dataUrlToBlob(s.photo!), 'photo.jpg')
          try {
            const o = await createOrder(fd)
            oid = o.id; onOrder(o.id, key)
          } catch (e) {
            // the free preview of this product was spent earlier: no new drawing now,
            // the book is drawn with THIS photo after payment
            if (!(e as { used?: ServerOrder })?.used) throw e
            stopped = true; clearInterval(id); onUsed()
            return
          }
        } else start = Date.now() - 20000
        for (let i = 0; i < 200 && !stopped; i++) {
          await new Promise((r) => setTimeout(r, i < 2 ? 4000 : 3000))
          if (stopped) return
          const o = await fetchOrder(oid)
          if (!o) continue
          real_k = o.total ? o.done / o.total : 0
          if (o.status === 'failed') throw (o.err === 'nsfw' ? 'nsfw' : 'failed')
          if (o.status === 'ready') {
            const gen = await composeDone(o)
            if (stopped) return
            stopped = true; clearInterval(id); setP(1); setTimeout(() => onDone(gen), 400)
            return
          }
        }
        if (!stopped) throw 'failed'
      })().catch(fail)
    }
    return () => { stopped = true; clearInterval(id) }
  }, [run])
  if (err) {
    return (
      <div className="waiting">
        <BookDraw />
        <h1 className="fade-up">{t('wt.err.title')}</h1>
        <Razia text={t(`wt.err.${err}`)} />
        {err !== 'tg' && (
          <div className="pv-actions">
            <button className="link" onClick={() => setRun((x) => x + 1)}>{t('wt.err.retry')}</button>
            <button className="link" onClick={onNewPhoto}>{t('pv.newPhoto')}</button>
          </div>
        )}
      </div>
    )
  }
  const step = p < 0.25 ? 1 : p < 0.6 ? 2 : p < 0.9 ? 3 : 4
  return (
    <div className="waiting">
      <BookDraw />
      <h1 className="fade-up">{t('wt.title', { gen: forms.gen, name: forms.nom })}</h1>
      <div className="bar"><i style={{ width: `${p * 100}%` }} /></div>
      <div className="wsteps">
        {[1, 2, 3, 4].map((i) => <div key={i} className={i < step ? 'done' : i === step ? 'on' : ''}>{i < step ? '✓' : '•'} {t(`wt.s${i}`)}</div>)}
      </div>
      <div className="wtime">{t('wt.time')}</div>
      <div className="wfeed">
        <Razia text={t('wt.razia')} />
        <div className="vrow">
          {WAIT_MEDIA.map((m) => (
            <figure key={m.video}><video src={m.video} poster={m.poster} autoPlay muted loop playsInline /><figcaption>{t(m.cap)}</figcaption></figure>
          ))}
        </div>
        <WaReviews t={t} />
      </div>
      <div className="wclose">{t('wt.close')}</div>
    </div>
  )
}

// Отзывы мам в виде переписки WhatsApp. ВНИМАНИЕ: пока это примеры (помечены «үлгі»).
// Когда Разия пришлёт настоящие сообщения клиентов, заменить тексты в WA_REVIEWS и убрать пометку.
const WA_REVIEWS: { num: string; time: string; msgs: string[]; reply?: string }[] = [
  { num: '+7 701 ••• •• 14', time: '21:47', msgs: ['Сәлеметсіз бе! Кітап бүгін келді 😍', 'Ашып қарап «мама, бұл менмін ғой!» деп айқайлап жатыр 😂❤️'], reply: 'Қуанышыңызға ортақпын! 🌸' },
  { num: '+7 747 ••• •• 03', time: '22:10', msgs: ['Разия, рахмет вам огромное 🙏', 'Сын каждый вечер просит читать «свою» сказку, уже наизусть знает'] },
  { num: '+7 775 ••• •• 58', time: '14:32', msgs: ['Боямақты бір күнде бояп бітірді 😅', 'Екіншісін қашан аламыз?'], reply: 'Жаңа ертегілер жақында 🤗' },
  { num: '+7 702 ••• •• 91', time: '19:05', msgs: ['Подарили племяннице на день рождения', 'Все гости были в восторге, как будто правда про неё нарисовали 😍'] },
  { num: '+7 708 ••• •• 27', time: '11:18', msgs: ['Сапасы өте жақсы екен, қағазы қалың 👍', 'Әжесіне де біреуін тапсырыс береміз'] },
]

function WaReviews({ t }: { t: T }) {
  return (
    <div className="reviews">
      <div className="rv-h">{t('wt.c3')} <em className="chip">{t('wt.sample')}</em></div>
      <div className="wa-row">
        {WA_REVIEWS.map((r, i) => (
          <div key={i} className="wa">
            <div className="wa-top">
              <svg viewBox="0 0 24 24" className="wa-back"><path d="M15 5l-7 7 7 7" /></svg>
              <i className="wa-ava"><svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="4" /><path d="M4 21c1-4.5 4.5-6.5 8-6.5s7 2 8 6.5" /></svg></i>
              <div className="wa-who"><b>{r.num}</b><span>online</span></div>
            </div>
            <div className="wa-chat">
              <div className="wa-day">{t('wa.today')}</div>
              {r.msgs.map((m, j) => (
                <div key={j} className={`wa-in ${j === 0 ? 'tail' : ''}`}>{m}<span className="wa-time">{r.time}</span></div>
              ))}
              {r.reply && <div className="wa-out tail">{r.reply}<span className="wa-time">{r.time}<svg viewBox="0 0 18 11"><path d="M1 6l3 3 6-7M7 9l1 1 6-8" /></svg></span></div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Preview({ t, s, forms }: { t: T; s: State; forms: NameForms }) {
  const pages = previewPages(s.product || 'ertegi', s.gender || 'girl', s.age || '34', s.story?.[s.product || 'ertegi'])
  const [idx, setIdx] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const onScroll = () => { const el = ref.current; if (el) setIdx(Math.round(el.scrollLeft / el.clientWidth)) }
  const product = s.product || 'ertegi'
  const title = t(coverTitleKey(product, s.gender || 'girl', s.story?.[product]), { gen: forms.gen })
  const isDamu = product === 'damu'
  const noPreview = !isDamu && s.previewFor === 'none'
  const cstyle = coverStyle(product, s.gender || 'girl', s.story?.[product])
  // open pages with the child's name printed in the story text
  const [named, setNamed] = useState<Record<string, string>>({})
  useEffect(() => {
    let live = true
    for (const pg of pages) {
      if (pg.locked || pg.cover) continue
      withText(pg.src, s.gen[pg.src] || pg.src, forms).then((d) => { if (live) setNamed((o) => ({ ...o, [pg.src]: d })) }).catch(() => {})
    }
    return () => { live = false }
  }, [s.gen, forms.nom, forms.gen, forms.dat, forms.acc, product, s.gender])
  return (
    <div className="preview">
      <Sparkles />
      {noPreview ? (
        <>
          <h1 className="fade-up">{t('pv.noneTitle', { gen: forms.gen, name: forms.nom })}</h1>
          <div className="pv-none fade-up">
            {s.photo && <img src={s.photo} alt="" />}
            <span>{t('pv.noneText', { gen: forms.gen, name: forms.nom })}</span>
          </div>
        </>
      ) : (
        <>
          <h1 className="fade-up">{t('pv.title', { gen: forms.gen, name: forms.nom })}</h1>
          <Razia text={t('pv.razia')} />
        </>
      )}
      <div className="pages" ref={ref} onScroll={onScroll}>
        {pages.map((pg, i) => (
          <div key={i} className={`page ${pg.locked ? 'locked' : ''}`}>
            <div className="pg-inner">
              <img src={named[pg.src] || s.gen[pg.src] || pg.src} alt="" />
              {pg.cover && <div className={`cover-title ct-${cstyle}`}>{title}</div>}
              {pg.cover && coverRibbon(cstyle, forms.nom, latinName(forms.nom)) && <div className={`cover-ribbon rb-${cstyle}`}>{coverRibbon(cstyle, forms.nom, latinName(forms.nom))}</div>}
            </div>
            {pg.locked && (
              <div className="lock">
                <svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2.5" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
                <span>{t('pv.locked')}</span>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="pcount">{t('pv.page', { n: idx + 1, total: pages.length })}</div>
      {!noPreview && s.gen[SHEET] && (
        <div className="pv-sheet fade-up">
          <img src={s.gen[SHEET]} alt="" />
          <div><b>{t('pv.sheetTitle')}</b><span>{t('pv.sheet', { name: forms.nom })}</span></div>
        </div>
      )}
      {!isDamu && !noPreview && <div className="pv-once">{t('pv.once')}</div>}
    </div>
  )
}

function Payment({ t, s, forms }: { t: T; s: State; forms: NameForms }) {
  const product = s.product || 'ertegi'
  const isPrint = s.format === 'print'
  const price = s.bundle ? BUNDLE_PRICE : (isPrint ? PRICES[product].print : PRICES[product].pdf) || 0
  const total = orderTotal(s)
  return (
    <>
      <h1 className="fade-up">{t('pay.title')}</h1>
      <div className="summary fade-up">
        <img src={previewPages(product, s.gender || 'girl', s.age || '34', s.story?.[product])[0].src.replace('_clean', '')} alt="" />
        <div>
          <b>{s.bundle ? t('f.bundle') : t(coverTitleKey(product, s.gender || 'girl', s.story?.[product]), { gen: forms.gen })}</b>
          <span>{s.bundle ? t('promo') : isPrint ? t('f.print') : t('f.pdf')}</span>
        </div>
        <div className="sum-price">{fmt(price)} ₸</div>
      </div>
      {isPrint && (s.delivery.method === 'pickup'
        ? <div className="sum-row fade-up"><span>{t('d.m.pickup')}</span><span>{t('pay.free')}</span></div>
        : <div className="sum-row fade-up"><span>{t('pay.delivery')} · {s.delivery.city}</span><span>{t('pay.deliveryLater')}</span></div>)}
      <div className="sum-row total fade-up"><span>{t('pay.total')}</span><span>{fmt(total)} ₸</span></div>
      <div className="small center">{t('pay.method')}</div>
    </>
  )
}

function PayWait({ t, pay, onPaid }: { t: T; pay: { url: string; ids: string[]; amount?: number }; onPaid: () => void }) {
  const done = useRef(false)
  useEffect(() => {
    const id = setInterval(async () => {
      if (done.current) return
      const o = await fetchOrder(pay.ids[0]).catch(() => null)
      if (o && o.status !== 'unpaid') { done.current = true; clearInterval(id); onPaid() }
    }, 4000)
    return () => clearInterval(id)
  }, [pay.ids.join()])
  return (
    <div className="waiting">
      <BookDraw />
      <h1 className="fade-up">{t('pay.waitTitle')}</h1>
      <Razia text={t('pay.waitText', { total: fmt(pay.amount || 0) })} />
      <div className="wtime">{t('pay.wait')}</div>
    </div>
  )
}

function PayBtn({ label, onPaid }: { label: string; onPaid: () => void | Promise<void> }) {
  const [loading, setLoading] = useState(false)
  return <MainBtn label={label} loading={loading} onClick={() => { if (loading) return; setLoading(true); setTimeout(() => { Promise.resolve(onPaid()).catch(() => setLoading(false)) }, 600) }} />
}

function Books({ t, s, setS, showToast }: { t: T; s: State; setS: React.Dispatch<React.SetStateAction<State>>; showToast: (m: string) => void }) {
  const [del, setDel] = useState<string | null>(null)
  const [view, setView] = useState<Book | null>(null)
  const statusOrder: BookStatus[] = ['accepted', 'printing', 'shipping', 'delivered']
  return (
    <>
      <h1 className="fade-up">{t('b.title')}</h1>
      {s.books.length === 0 && (
        <div className="empty fade-up">
          <img src={MEDIA.books} alt="" />
          <p>{t('b.empty')}</p>
        </div>
      )}
      <div className="books">
        {s.books.map((b) => {
          const st = b.status === 'unpaid' ? 'st.unpaid' : b.serverId && !b.ready ? (b.failed ? 'st.failed' : 'st.drawing') : b.status === 'drawing' ? 'st.drawing' : b.status === 'pdf' ? 'st.pdf' : `st.${b.status}`
          return (
            <div key={b.id} className="book fade-up">
              <img src={b.cover} alt="" />
              <div className="bk-body">
                <b>{t(coverTitleKey(b.product, b.gender, storyOfPages(b.pages || [])), { gen: b.forms.gen })}</b>
                <span>{b.format === 'print' ? t('f.print') : t('f.pdf')}</span>
                <em className={`chip st-${b.status}`}>{t(st)}</em>
                {b.format === 'print' && (
                  <div className="track">
                    {statusOrder.map((x) => <i key={x} className={statusOrder.indexOf(x) <= statusOrder.indexOf(b.status) ? 'on' : ''} title={t(`st.${x}`)} />)}
                  </div>
                )}
                {b.serverId && !b.ready && !b.failed && b.status !== 'unpaid' && (
                  <div className="bk-progress">
                    <div className="bar"><i style={{ width: `${Math.max(8, ((b.done || 0) / (b.total || 1)) * 100)}%` }} /></div>
                    <div className="small">{t('b.pages', { n: b.done || 0, total: b.total || b.pages?.length || 0 })} · {t(b.format === 'print' ? 'b.waitPrint' : 'b.wait')}</div>
                  </div>
                )}
                {b.failed && <div className="small err">{t('b.failed')}</div>}
                <div className="bk-act">
                  {b.pages && (b.ready || !b.serverId) && <button onClick={() => setView(b)}>{t('b.view')}</button>}
                  {b.pages && b.ready && b.format !== 'print' && <PdfBtn t={t} b={b} showToast={showToast} />}
                  {!b.pages && b.status === 'pdf' && <button onClick={() => showToast('PDF → Telegram')}>{t('b.download')}</button>}
                  <button className="ghost danger" onClick={() => setDel(b.id)}>{t('b.delete')}</button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      <button className="share-btn fade-up" onClick={() => {
        haptic.tap()
        const link = `https://t.me/ertegimbot?startapp=ref_demo`
        const text = `${t('b.shareText')} ${link}`
        if (navigator.share) navigator.share({ text }).catch(() => {})
        else navigator.clipboard?.writeText(text).then(() => showToast(t('b.copied')))
      }}>
        <svg viewBox="0 0 24 24"><path d="M4 12v7h16v-7M12 3v12M7 8l5-5 5 5" /></svg>{t('b.share')}
      </button>
      {view && <BookView t={t} b={view} onClose={() => setView(null)} />}
      <Sheet open={!!del} onClose={() => setDel(null)}>
        <div className="sheet-body">
          <p className="center">{t('b.confirm')}</p>
          <button className="main-btn danger" onClick={() => { if (del) deleteBook(del).catch(() => {}); setS((o) => ({ ...o, books: o.books.filter((x) => x.id !== del) })); setDel(null) }}>{t('b.yes')}</button>
          <button className="ghost wide" onClick={() => setDel(null)}>{t('b.no')}</button>
        </div>
      </Sheet>
    </>
  )
}

async function finalPages(t: T, b: Book) {
  const out: string[] = []
  // pages drawn on the server: fetch the ones not cached on this phone yet
  if (b.serverId) {
    const cached: Record<string, string> = {}
    for (const src of b.pages || []) { const d = await getPage(b.id, src).catch(() => undefined); if (d) cached[src] = d }
    const o = await fetchOrder(b.serverId).catch(() => null)
    if (o) {
      const fresh = await composeDone(o, cached, false).catch(() => ({} as Record<string, string>))
      for (const [src, d] of Object.entries(fresh)) { cached[src] = d; await savePage(b.id, src, d).catch(() => {}) }
    }
    for (const src of b.pages || []) out.push(cached[src] || src)
  } else {
    for (const src of b.pages || []) out.push((await getPage(b.id, src).catch(() => undefined)) || src)
  }
  const st = coverStyle(b.product, b.gender, storyOfPages(b.pages || []))
  if (st !== 'damu' && out.length)
    out[0] = await burnCover(out[0], st, t(coverTitleKey(b.product, b.gender, storyOfPages(b.pages || [])), { gen: b.forms.gen }), coverRibbon(st, b.forms.nom, latinName(b.forms.nom)))
  // the child's name in the story text
  const srcs = b.pages || []
  for (let i = 1; i < out.length; i++) out[i] = await withText(srcs[i] || '', out[i], b.forms).catch(() => out[i])
  return out
}

function BookView({ t, b, onClose }: { t: T; b: Book; onClose: () => void }) {
  const [pages, setPages] = useState<string[]>([])
  useEffect(() => { finalPages(t, b).then(setPages) }, [b.id, b.done])
  return (
    <div className="bookview">
      <button className="bv-close" onClick={onClose} aria-label="close">✕</button>
      {pages.map((src, i) => <img key={i} src={src} alt="" loading="lazy" />)}
    </div>
  )
}

function PdfBtn({ t, b, showToast }: { t: T; b: Book; showToast: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <button disabled={busy} onClick={async () => {
      setBusy(true)
      // the server already sent the PDF to the chat: send it again from there
      if (b.serverId && b.pdf && tg()) {
        const ok = await resendPdf(b.serverId).catch(() => false)
        showToast(t(ok ? 'b.pdfSent' : 'b.pdfFail')); setBusy(false); return
      }
      showToast(t('b.pdfMaking'))
      try {
        const pdf = await makePdf(await finalPages(t, b))
        const name = `Rosi_${b.forms.nom || 'kitap'}.pdf`
        const sent = tg() ? await sendPdfToChat(pdf, name).catch(() => false) : false
        if (sent) showToast(t('b.pdfSent'))
        else { const a = document.createElement('a'); a.href = URL.createObjectURL(pdf); a.download = name; a.click() }
      } catch { showToast(t('b.pdfFail')) }
      setBusy(false)
    }}>{busy ? '…' : t(b.serverId && b.pdf && tg() ? 'b.pdfAgain' : 'b.pdf')}</button>
  )
}
