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

/** Girl fairy-tale cover: gold title on top and the name on the red ribbon, same as the preview. */
export async function burnCover(src: string, title: string, ribbon: string) {
  await document.fonts?.load('italic 800 40px Nunito').catch(() => {})
  const img = await loadImg(src)
  const W = img.naturalWidth, H = img.naturalHeight
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'

  let size = W * 0.096
  ctx.font = `italic 800 ${size}px Nunito, sans-serif`
  let lines = wrap(ctx, title, W * 0.74)
  while (lines.length * size * 1.1 > H * 0.135 && size > W * 0.05) {
    size *= 0.92; ctx.font = `italic 800 ${size}px Nunito, sans-serif`; lines = wrap(ctx, title, W * 0.74)
  }
  const cy = H * (0.076 + 0.135 / 2)
  const top = cy - (lines.length - 1) * size * 0.55
  const g = ctx.createLinearGradient(0, cy - size, 0, cy + size)
  g.addColorStop(0, '#FFF4C2'); g.addColorStop(0.45, '#F7CF61'); g.addColorStop(1, '#C98A1E')
  lines.forEach((l, i) => {
    const y = top + i * size * 1.1
    ctx.fillStyle = '#6B3F08'; ctx.fillText(l, W / 2, y + size * 0.06)
    ctx.save(); ctx.shadowColor = 'rgba(255,210,110,.45)'; ctx.shadowBlur = size * 0.3
    ctx.fillStyle = g; ctx.fillText(l, W / 2, y); ctx.restore()
  })

  let rs = W * 0.052
  ctx.font = `italic 800 ${rs}px Nunito, sans-serif`
  while (ctx.measureText(ribbon).width > W * 0.6 && rs > W * 0.03) { rs *= 0.94; ctx.font = `italic 800 ${rs}px Nunito, sans-serif` }
  const ry = H * (0.897 + 0.054 / 2)
  ctx.fillStyle = '#5A1208'; ctx.fillText(ribbon, W / 2, ry + rs * 0.06)
  ctx.fillStyle = '#FBD978'; ctx.fillText(ribbon, W / 2, ry)
  return c.toDataURL('image/jpeg', 0.9)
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
