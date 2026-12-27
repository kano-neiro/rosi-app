// Finished book: cover text burned into the image, and the A4 PDF.
const loadImg = (src: string) => new Promise<HTMLImageElement>((res, rej) => {
  const i = new Image(); i.crossOrigin = 'anonymous'
  i.onload = () => res(i); i.onerror = () => rej(new Error('img')); i.src = src
})

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const words = text.split(' '); const lines: string[] = []; let cur = ''
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w
    if (ctx.measureText(t).width > max && cur) { lines.push(cur); cur = w } else cur = t
  }
  if (cur) lines.push(cur)
  return lines
}

export type CoverStyle = 'gold' | 'blue' | 'purple' | 'scroll' | 'night' | 'day'
// Title box as parts of the page: top, height; side margin. Same numbers as the .ct-* CSS.
const BOX: Record<CoverStyle, { top: number; h: number; side: number; size: number }> = {
  gold: { top: 0.076, h: 0.135, side: 0.13, size: 0.096 },
  blue: { top: 0.025, h: 0.12, side: 0.06, size: 0.092 },
  purple: { top: 0.035, h: 0.125, side: 0.07, size: 0.092 },
  scroll: { top: 0.047, h: 0.11, side: 0.14, size: 0.082 }, // Alikhan: on the cream scroll
  night: { top: 0.03, h: 0.135, side: 0.15, size: 0.09 }, // Ansar: gold on the night sky
  day: { top: 0.062, h: 0.125, side: 0.21, size: 0.1 }, // Aidai's fun day: burgundy on the cream plaque
}
// The second line on some covers: centre y, width, letter size as parts of the page; colours.
const RIBBON: Partial<Record<CoverStyle, { y: number; w: number; size: number; fill: string; shade: string }>> = {
  gold: { y: 0.924, w: 0.6, size: 0.052, fill: '#FBD978', shade: '#5A1208' },
  day: { y: 0.223, w: 0.42, size: 0.046, fill: '#8A1F3D', shade: 'rgba(255,255,255,.7)' },
}
/** The ribbon line under the title, or nothing for covers without one. */
export function coverRibbon(style: string, nom: string, lat: string): string | undefined {
  if (style === 'gold') return `Жаңа жылыңмен, ${nom}!`
  if (style === 'day') return `${lat}'s Wonderful Day`
  return undefined
}

function drawTitle(ctx: CanvasRenderingContext2D, W: number, H: number, style: CoverStyle, title: string, ribbon?: string) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  const bx = BOX[style]
  const font = (px: number) => `${style === 'gold' ? 'italic ' : ''}800 ${px}px Nunito, sans-serif`
  let size = W * bx.size
  const maxW = W * (1 - bx.side * 2)
  ctx.font = font(size)
  let lines = wrap(ctx, title, maxW)
  while ((lines.length * size * 1.1 > H * bx.h || lines.some((l) => ctx.measureText(l).width > maxW)) && size > W * 0.04) {
    size *= 0.92; ctx.font = font(size); lines = wrap(ctx, title, maxW)
  }
  const cy = H * (bx.top + bx.h / 2)
  const top = cy - (lines.length - 1) * size * 0.55
  lines.forEach((l, i) => {
    const y = top + i * size * 1.1
    if (style === 'day') {
      ctx.save(); ctx.shadowColor = 'rgba(255,255,255,.8)'; ctx.shadowBlur = size * 0.15
      ctx.fillStyle = '#7B1530'; ctx.fillText(l, W / 2, y); ctx.restore()
    } else if (style === 'gold' || style === 'night') {
      const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2)
      g.addColorStop(0, '#FFF4C2'); g.addColorStop(0.45, '#F7CF61'); g.addColorStop(1, '#C98A1E')
      ctx.fillStyle = '#6B3F08'; ctx.fillText(l, W / 2, y + size * 0.06)
      ctx.save(); ctx.shadowColor = 'rgba(255,210,110,.45)'; ctx.shadowBlur = size * 0.3
      ctx.fillStyle = g; ctx.fillText(l, W / 2, y); ctx.restore()
    } else {
      // white outline + soft shadow, like the original printed covers
      ctx.lineJoin = 'round'
      ctx.save(); ctx.shadowColor = 'rgba(40,20,80,.35)'; ctx.shadowBlur = size * 0.25; ctx.shadowOffsetY = size * 0.05
      ctx.lineWidth = size * 0.2; ctx.strokeStyle = '#fff'; ctx.strokeText(l, W / 2, y); ctx.restore()
      const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2)
      if (style === 'blue' || style === 'scroll') { g.addColorStop(0, '#3F86E8'); g.addColorStop(1, '#1D4FA6') } else { g.addColorStop(0, '#B04FD6'); g.addColorStop(1, '#6A2AA8') }
      ctx.fillStyle = g; ctx.fillText(l, W / 2, y)
    }
  })
  const rb = RIBBON[style]
  if (ribbon && rb) {
    let rs = W * rb.size
    ctx.font = `italic 800 ${rs}px Nunito, sans-serif`
    while (ctx.measureText(ribbon).width > W * rb.w && rs > W * 0.03) { rs *= 0.94; ctx.font = `italic 800 ${rs}px Nunito, sans-serif` }
    const ry = H * rb.y
    ctx.fillStyle = rb.shade; ctx.fillText(ribbon, W / 2, ry + rs * 0.06)
    ctx.fillStyle = rb.fill; ctx.fillText(ribbon, W / 2, ry)
  }
}

/** Burns the book title (and the gold ribbon line on the girl fairy tale) into the cover. */
export async function burnCover(src: string, style: CoverStyle, title: string, ribbon?: string) {
  await document.fonts?.load('italic 800 40px Nunito').catch(() => {})
  const img = await loadImg(src)
  const W = img.naturalWidth, H = img.naturalHeight
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  drawTitle(ctx, W, H, style, title, ribbon)
  return c.toDataURL('image/jpeg', 0.9)
}

/** The cover title as two JPEGs (colour + grayscale alpha), so the server can lay it over the cover in the PDF. */
export async function titleLayer(style: CoverStyle, title: string, ribbon?: string) {
  await document.fonts?.load('italic 800 40px Nunito').catch(() => {})
  await document.fonts?.load('800 40px Nunito').catch(() => {})
  const W = 1440, H = 2036
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  drawTitle(ctx, W, H, style, title, ribbon)
  const d = ctx.getImageData(0, 0, W, H)
  const rgb = new ImageData(W, H)
  const gray = new Uint8Array(W * H)
  for (let i = 0, j = 0; i < d.data.length; i += 4, j++) {
    const a = d.data[i + 3]
    // colour where the title is; white elsewhere (hidden by the mask anyway)
    rgb.data[i] = a ? d.data[i] : 255; rgb.data[i + 1] = a ? d.data[i + 1] : 255; rgb.data[i + 2] = a ? d.data[i + 2] : 255; rgb.data[i + 3] = 255
    gray[j] = a
  }
  const k = document.createElement('canvas'); k.width = W; k.height = H
  k.getContext('2d')!.putImageData(rgb, 0, 0)
  const rgbJpeg = await new Promise<Blob>((res, rej) => k.toBlob((b) => b ? res(b) : rej(new Error('jpeg')), 'image/jpeg', 0.9))
  // the alpha as raw 8-bit gray, zlib-compressed: a PDF reads it as is (FlateDecode)
  const mask = await new Response(new Blob([gray]).stream().pipeThrough(new CompressionStream('deflate'))).blob()
  return { rgb: rgbJpeg, mask, w: W, h: H }
}

/** A4 PDF, one picture per page, edge to edge. */
export async function makePdf(pages: string[]) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  for (let i = 0; i < pages.length; i++) {
    if (i) doc.addPage('a4')
    let data = pages[i]
    if (!data.startsWith('data:')) {
      const img = await loadImg(data)
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
      c.getContext('2d')!.drawImage(img, 0, 0); data = c.toDataURL('image/jpeg', 0.9)
    }
    doc.addImage(data, 'JPEG', 0, 0, 210, 297)
  }
  return doc.output('blob')
}
