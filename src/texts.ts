// The story text on book pages, printed again with the child's name.
// The old text was erased once (tools/pagetext.py): public/m/t/<page>.jpg is the clean text area.
// Here we draw that clean area over the page and print every line in its old place,
// with {N} replaced by the name in the right Kazakh case.
import type { NameForms } from './declension'
import { daParticle, insForm, latinName } from './declension'
import { TEXTS } from './texts.data'

export type PageLine = { t: string; x: number; y: number; s: number; b?: number }
export type PageText = { font: string; color: string; box: number[]; fit: number[]; lines: PageLine[] }

const FAMILY: Record<string, string> = {
  serif: 'RosiSerif', serifi: 'RosiSerifI', sans: 'RosiSans', cond: 'RosiCond', condb: 'RosiCondB', wide: 'RosiWide',
}
// the same font files the layout was measured with (public/fonts, subset to Cyrillic + Latin)

const fileOf = (src: string) => (src.split('/').pop() || '').split('?')[0]
export const textFor = (src: string): PageText | undefined => TEXTS[fileOf(src)]
// a page can have more text blocks with the name: 'page.jpg', 'page.jpg~2', ... (patch: t/page~2.jpg)
const blocksOf = (src: string) => {
  const f = fileOf(src)
  return ['', '~2', '~3'].filter((k) => TEXTS[f + k]).map((k) => ({ pt: TEXTS[f + k], patch: `./m/t/${f.replace('.jpg', k + '.jpg')}` }))
}

export function fillName(t: string, f: NameForms) {
  return t.replace(/\{N(?::(\w+))?\}|\{da\}/g, (m, k: string | undefined) => {
    if (m === '{da}') return daParticle(f.nom)
    if (k === 'ins') return insForm(f.nom)
    if (k === 'lat') return latinName(f.nom)
    return (k ? (f as unknown as Record<string, string>)[k] : f.nom) || f.nom
  })
}

let fontsReady: Promise<unknown> | null = null
function loadFonts() {
  if (!fontsReady) {
    fontsReady = Promise.all(Object.entries(FAMILY).map(async ([key, fam]) => {
      const ff = new FontFace(fam, `url(./fonts/${key}.woff2)`)
      document.fonts.add(await ff.load())
    })).catch(() => {})
  }
  return fontsReady
}

const loadImg = (src: string) => new Promise<HTMLImageElement>((res, rej) => {
  const i = new Image(); i.crossOrigin = 'anonymous'
  i.onload = () => res(i); i.onerror = () => rej(new Error('img ' + src)); i.src = src
})

/** Draws the clean text area and the lines. k = canvas px per 720-page px, (ox, oy) = where page px (0, 0) is. */
function draw(ctx: CanvasRenderingContext2D, pt: PageText, patch: HTMLImageElement, f: NameForms, k: number, ox = 0, oy = 0) {
  const [x0, y0, x1, y1] = pt.box
  ctx.drawImage(patch, ox + x0 * k, oy + y0 * k, (x1 - x0) * k, (y1 - y0) * k)
  const [fx0, fx1] = pt.fit
  const maxw = fx1 - fx0
  ctx.fillStyle = pt.color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const fam = (ln: PageLine) => FAMILY[ln.b ? 'condb' : pt.font]
  const texts = pt.lines.map((ln) => fillName(ln.t, f))
  // a long name can make a line too wide: then the whole block gets a bit smaller, evenly
  let fit = 1
  pt.lines.forEach((ln, i) => {
    ctx.font = `${ln.s * k}px ${fam(ln)}`
    const w = ctx.measureText(texts[i]).width / k
    if (w > maxw) fit = Math.min(fit, maxw / w)
  })
  pt.lines.forEach((ln, i) => {
    const s = ln.s * fit
    ctx.font = `${s * k}px ${fam(ln)}`
    const w = ctx.measureText(texts[i]).width / k
    const cx = Math.min(Math.max(ln.x, fx0 + w / 2), fx1 - w / 2)
    ctx.fillText(texts[i], ox + cx * k, oy + ln.y * k)
  })
}

/** The whole page with the child's name in the text (data URL). Pages without text come back as they are. */
export async function withText(pageSrc: string, base: string, f: NameForms, scale = 2): Promise<string> {
  const blocks = blocksOf(pageSrc)
  if (!blocks.length || !f.nom) return base
  await loadFonts()
  const [img, ...patches] = await Promise.all([loadImg(base), ...blocks.map((b) => loadImg(b.patch))])
  const W = 720 * scale, H = Math.round(img.naturalHeight * (W / img.naturalWidth))
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, W, H)
  blocks.forEach((b, i) => draw(ctx, b.pt, patches[i], f, scale))
  return c.toDataURL('image/jpeg', 0.9)
}

/**
 * The text areas of all pages as one file for the server PDF:
 * 4 bytes (header length, big endian) + JSON [{ page, box, len }] + the JPEGs one after another.
 */
export async function textPack(pageSrcs: string[], f: NameForms, scale = 1.5): Promise<Blob | null> {
  const items = pageSrcs.map((s) => ({ s, blocks: blocksOf(s) })).filter((x) => x.blocks.length)
  if (!items.length || !f.nom) return null
  await loadFonts()
  const head: { page: string; box: number[]; len: number }[] = []
  const parts: Blob[] = []
  for (const { s, blocks } of items) {
    // one box per page (the server lays one image per page): around all the blocks
    const bs = blocks.map((b) => b.pt.box)
    const x0 = Math.min(...bs.map((b) => b[0])), y0 = Math.min(...bs.map((b) => b[1]))
    const x1 = Math.max(...bs.map((b) => b[2])), y1 = Math.max(...bs.map((b) => b[3]))
    const c = document.createElement('canvas'); c.width = (x1 - x0) * scale; c.height = (y1 - y0) * scale
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    if (blocks.length > 1) {
      // between the blocks: the page itself (pages with more blocks have no face)
      const page = await loadImg(`./m/${fileOf(s)}`)
      const k = page.naturalWidth / 720
      ctx.drawImage(page, x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k, 0, 0, c.width, c.height)
    }
    for (const b of blocks) draw(ctx, b.pt, await loadImg(b.patch), f, scale, -x0 * scale, -y0 * scale)
    const jpg = await new Promise<Blob>((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error('jpeg')), 'image/jpeg', 0.8))
    head.push({ page: fileOf(s), box: [x0, y0, x1, y1], len: jpg.size }); parts.push(jpg)
  }
  const json = new TextEncoder().encode(JSON.stringify(head))
  const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, json.length)
  return new Blob([len, json, ...parts], { type: 'application/octet-stream' })
}
