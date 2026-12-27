// Whole-figure swap: fits a redrawn crop back onto its page.
// The model returns the crop with the new child drawn in, but it may shift and rescale the
// picture a little. We find that shift on the background (outside the hero), then build a soft
// mask: the hero and whatever changed around them come from the new picture, the rest of the
// page stays exactly as drawn (text, other people, frames).
// Pure code with no DOM: the server (PDF) and the app (preview) both use it, so they agree.
import type { Box, Hero } from './heroes'

export type Gray = { w: number; h: number; d: Float32Array }
/** Gen px = s * crop px + t, per axis (continuous coordinates, pixel edges at integers). */
export type Fit = { sx: number; sy: number; tx: number; ty: number; err: number }

/** RGBA (4), RGB (3) or gray (1) bytes -> gray. */
export function toGray(px: ArrayLike<number>, w: number, h: number, ch: number): Gray {
  const d = new Float32Array(w * h)
  if (ch === 1) for (let i = 0; i < d.length; i++) d[i] = px[i]
  else for (let i = 0, j = 0; i < d.length; i++, j += ch) d[i] = 0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2]
  return { w, h, d }
}

// 1D resampling weights: area average when shrinking, linear when growing.
function taps(n: number, m: number) {
  const f = n / m
  const out: { i: number[]; k: number[] }[] = []
  for (let j = 0; j < m; j++) {
    const i: number[] = [], k: number[] = []
    if (f >= 1) {
      const a = j * f, b = a + f
      for (let s = Math.floor(a); s < Math.ceil(b); s++) {
        const wgt = Math.min(b, s + 1) - Math.max(a, s)
        if (wgt > 1e-6) { i.push(Math.min(n - 1, s)); k.push(wgt / f) }
      }
    } else {
      const x = Math.max(0, Math.min(n - 1, (j + 0.5) * f - 0.5)), s = Math.floor(x), t = x - s
      i.push(s); k.push(1 - t); i.push(Math.min(n - 1, s + 1)); k.push(t)
    }
    out.push({ i, k })
  }
  return out
}

export function resize(g: Gray, w: number, h: number): Gray {
  const tx = taps(g.w, w), ty = taps(g.h, h)
  const mid = new Float32Array(w * g.h)
  for (let y = 0; y < g.h; y++) {
    const row = y * g.w
    for (let x = 0; x < w; x++) { const t = tx[x]; let s = 0; for (let q = 0; q < t.i.length; q++) s += g.d[row + t.i[q]] * t.k[q]; mid[y * w + x] = s }
  }
  const d = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const t = ty[y]
    for (let x = 0; x < w; x++) { let s = 0; for (let q = 0; q < t.i.length; q++) s += mid[t.i[q] * w + x] * t.k[q]; d[y * w + x] = s }
  }
  return { w, h, d }
}

/** Box blur, radius r, `n` passes (3 passes look like a Gaussian). */
export function blur(src: Float32Array, w: number, h: number, r: number, n = 1): Float32Array {
  let a = Float32Array.from(src)
  if (r < 1) return a
  const tmp = new Float32Array(w * h)
  const pass = (from: Float32Array, to: Float32Array, len: number, lines: number, step: number, lineStep: number) => {
    const inv = 1 / (2 * r + 1)
    for (let l = 0; l < lines; l++) {
      const o = l * lineStep
      let s = 0
      for (let i = -r; i <= r; i++) s += from[o + Math.max(0, Math.min(len - 1, i)) * step]
      for (let i = 0; i < len; i++) {
        to[o + i * step] = s * inv
        s += from[o + Math.min(len - 1, i + r + 1) * step] - from[o + Math.max(0, i - r) * step]
      }
    }
  }
  for (let k = 0; k < n; k++) { pass(a, tmp, w, h, 1, w); pass(tmp, a, h, w, w, 1) }
  return a
}

function sample(g: Gray, x: number, y: number): number {
  // x, y in pixel-center coordinates; outside -> NaN
  if (x < 0 || y < 0 || x > g.w - 1 || y > g.h - 1) return NaN
  const x0 = Math.min(g.w - 2, Math.floor(x)), y0 = Math.min(g.h - 2, Math.floor(y)), fx = x - x0, fy = y - y0
  const i = y0 * g.w + x0, d = g.d
  return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + g.w] * (1 - fx) + d[i + g.w + 1] * fx) * fy
}

function normalize(g: Gray, wgt?: Float32Array): Gray {
  let sw = 0, s = 0, s2 = 0
  for (let i = 0; i < g.d.length; i++) { const k = wgt ? wgt[i] : 1; sw += k; s += k * g.d[i]; s2 += k * g.d[i] * g.d[i] }
  const m = s / Math.max(sw, 1e-6), sd = Math.sqrt(Math.max(s2 / Math.max(sw, 1e-6) - m * m, 1))
  const d = new Float32Array(g.d.length)
  for (let i = 0; i < d.length; i++) d[i] = (g.d[i] - m) / sd
  return { w: g.w, h: g.h, d }
}

type P = [number, number, number, number] // a, b, c, d: u = cx + a (x - cx) + b, v = cy + c (y - cy) + d

/** Gauss-Newton on the weighted, robust squared difference. Returns params and mean error. */
function gn(O: Gray, G: Gray, wgt: Float32Array, p: P, iters: number, step: number): { p: P; err: number } {
  const gx = new Float32Array(G.d.length), gy = new Float32Array(G.d.length)
  for (let y = 0; y < G.h; y++) for (let x = 0; x < G.w; x++) {
    const i = y * G.w + x
    gx[i] = (G.d[y * G.w + Math.min(G.w - 1, x + 1)] - G.d[y * G.w + Math.max(0, x - 1)]) / 2
    gy[i] = (G.d[Math.min(G.h - 1, y + 1) * G.w + x] - G.d[Math.max(0, y - 1) * G.w + x]) / 2
  }
  const Gx: Gray = { w: G.w, h: G.h, d: gx }, Gy: Gray = { w: G.w, h: G.h, d: gy }
  const cx = O.w / 2, cy = O.h / 2
  let err = Infinity
  p = [...p] as P
  for (let it = 0; it <= iters; it++) {
    const A = new Float64Array(16), B = new Float64Array(4)
    let e = 0, n = 0
    for (let y = 0; y < O.h; y += step) for (let x = 0; x < O.w; x += step) {
      const i = y * O.w + x, w0 = wgt[i]
      if (w0 <= 0) continue
      const X = x + 0.5 - cx, Y = y + 0.5 - cy
      const u = cx + p[0] * X + p[1] - 0.5, v = cy + p[2] * Y + p[3] - 0.5
      const g = sample(G, u, v)
      if (Number.isNaN(g)) continue
      const r = g - O.d[i]
      const ar = Math.abs(r), w = w0 * (ar < 1 ? 1 : 1 / ar) // Huber
      e += w0 * Math.min(r * r, 4); n += w0
      const dx = sample(Gx, u, v), dy = sample(Gy, u, v)
      const J = [dx * X, dx, dy * Y, dy]
      for (let a = 0; a < 4; a++) { B[a] -= w * J[a] * r; for (let b = 0; b < 4; b++) A[a * 4 + b] += w * J[a] * J[b] }
    }
    err = n > 0 ? e / n : Infinity
    if (it === iters || n < 50) break
    for (let a = 0; a < 4; a++) A[a * 4 + a] *= 1.0001 // a little damping
    const dp = solve4(A, B)
    if (!dp) break
    p = [p[0] + dp[0], p[1] + dp[1], p[2] + dp[2], p[3] + dp[3]]
    if (Math.abs(dp[1]) + Math.abs(dp[3]) < 0.01 && Math.abs(dp[0]) + Math.abs(dp[2]) < 1e-4) { it = iters - 1 }
  }
  return { p, err }
}

function solve4(A: Float64Array, B: Float64Array): number[] | null {
  const M = [0, 1, 2, 3].map((r) => [A[r * 4], A[r * 4 + 1], A[r * 4 + 2], A[r * 4 + 3], B[r]])
  for (let c = 0; c < 4; c++) {
    let piv = c
    for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r
    if (Math.abs(M[piv][c]) < 1e-9) return null
    ;[M[c], M[piv]] = [M[piv], M[c]]
    for (let r = 0; r < 4; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 5; k++) M[r][k] -= f * M[c][k] }
  }
  return M.map((row, i) => row[4] / row[i])
}

/** Where the model may have changed things: weight 0 inside the hero (grown a bit), 1 elsewhere. */
function bgWeight(w: number, h: number, hero: Box, k: number, grow: number): Float32Array {
  const wgt = new Float32Array(w * h).fill(1)
  const [x0, y0, x1, y1] = hero
  const g = grow * Math.max(x1 - x0, y1 - y0)
  const a = Math.floor((x0 - g) * k), b = Math.floor((y0 - g) * k), c = Math.ceil((x1 + g) * k), d = Math.ceil((y1 + g) * k)
  for (let y = Math.max(0, b); y < Math.min(h, d); y++) wgt.fill(0, y * w + Math.max(0, a), y * w + Math.min(w, c))
  // the very edge of the crop is often redrawn: leave it out too
  const e = Math.max(1, Math.round(Math.min(w, h) * 0.015))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < e || y < e || x >= w - e || y >= h - e) wgt[y * w + x] = 0
  return wgt
}

/** Weights with the pixels that still differ after a fit (blurred difference > 1 sd, grown) set to 0. */
function outliers(O: Gray, G: Gray, W: Float32Array, p: P): Float32Array {
  const cx = O.w / 2, cy = O.h / 2
  const r = new Float32Array(O.w * O.h)
  for (let y = 0; y < O.h; y++) for (let x = 0; x < O.w; x++) {
    const g = sample(G, cx + p[0] * (x + 0.5 - cx) + p[1] - 0.5, cy + p[2] * (y + 0.5 - cy) + p[3] - 0.5)
    r[y * O.w + x] = Number.isNaN(g) ? 0 : Math.abs(g - O.d[y * O.w + x])
  }
  const rb = blur(r, O.w, O.h, 2, 2)
  let bad: Uint8Array = new Uint8Array(O.w * O.h)
  for (let i = 0; i < bad.length; i++) bad[i] = rb[i] > 1 ? 1 : 0
  bad = dilate(bad, O.w, O.h, Math.max(2, Math.round(Math.max(O.w, O.h) * 0.01)))
  const out = Float32Array.from(W)
  let n = 0
  for (let i = 0; i < out.length; i++) { if (bad[i]) out[i] = 0; n += out[i] }
  return n > 0.1 * out.length ? out : W // too little left: keep the first weights
}

/** Exhaustive search over one scale and a shift on a tiny image; returns the best few starts. */
function coarseSearch(O: Gray, G: Gray, W: Float32Array): P[] {
  const cx = O.w / 2, cy = O.h / 2
  const pts: number[] = []
  for (let y = 0; y < O.h; y += 2) for (let x = 0; x < O.w; x += 2) if (W[y * O.w + x] > 0) pts.push(x, y)
  const R = Math.round(0.2 * Math.max(O.w, O.h))
  const found: { p: P; e: number }[] = []
  for (let s = 0.8; s <= 1.351; s += 0.025) {
    for (let b = -R; b <= R; b++) for (let d = -R; d <= R; d++) {
      let e = 0, n = 0
      for (let k = 0; k < pts.length; k += 2) {
        const x = pts[k], y = pts[k + 1]
        const g = sample(G, cx + s * (x + 0.5 - cx) + b - 0.5, cy + s * (y + 0.5 - cy) + d - 0.5)
        if (Number.isNaN(g)) continue
        const r = g - O.d[y * O.w + x]
        e += Math.min(r * r, 4); n++
      }
      if (n > pts.length / 4) found.push({ p: [s, b, s, d], e: e / n })
    }
  }
  found.sort((a, b) => a.e - b.e)
  // the best few that are not near each other
  const out: P[] = []
  for (const f of found) {
    if (out.some((q) => Math.abs(q[0] - f.p[0]) < 0.05 && Math.abs(q[1] - f.p[1]) < 3 && Math.abs(q[3] - f.p[3]) < 3)) continue
    out.push(f.p)
    if (out.length >= 4) break
  }
  return out.length ? out : [[1, 0, 1, 0]]
}

/**
 * O: the original crop in gray (any size, same aspect as the crop), G: the redrawn crop in gray
 * (any size). cw, ch: the crop size in page px; gw, gh: the size of the redrawn picture.
 */
export function align(O: Gray, G: Gray, hero: Hero, gw: number, gh: number): Fit {
  const cw = hero.crop[2], ch = hero.crop[3]
  const Gd = resize(G, O.w, O.h)
  // fit on the background around the hero; when the hero fills almost the whole crop, use the
  // inner hero box too (the second pass below drops what the model changed)
  let wgt: Float32Array = new Float32Array(0)
  for (const grow of [0.06, 0, -0.15, -0.3]) {
    wgt = bgWeight(O.w, O.h, hero.hero, O.w / cw, grow)
    let n = 0
    for (let i = 0; i < wgt.length; i++) n += wgt[i]
    if (n >= 0.08 * wgt.length) break
  }
  // coloring pages are thin lines on white: blur them more, so the fit sees shapes, not single lines
  let white = 0
  for (let i = 0; i < O.d.length; i++) if (O.d[i] > 220) white++
  const r = white > 0.5 * O.d.length ? 2 : 1, n = r > 1 ? 2 : 1
  const On = normalize({ w: O.w, h: O.h, d: blur(O.d, O.w, O.h, r, n) }, wgt)
  const Gn = normalize({ w: O.w, h: O.h, d: blur(Gd.d, O.w, O.h, r, n) }, wgt)
  // pyramid: halve until the long side is at most 64 px
  const levels: { O: Gray; G: Gray; W: Float32Array }[] = [{ O: On, G: Gn, W: wgt }]
  while (Math.max(levels[0].O.w, levels[0].O.h) > 64) {
    const l = levels[0], w = Math.round(l.O.w / 2), h = Math.round(l.O.h / 2)
    levels.unshift({ O: resize(l.O, w, h), G: resize(l.G, w, h), W: resize({ w: l.O.w, h: l.O.h, d: l.W }, w, h).d.map((x) => (x > 0.99 ? 1 : 0)) })
  }
  // coarse: the model sometimes zooms or shifts the whole picture a lot, so search wide first
  const top = levels[0]
  const cands = coarseSearch(top.O, top.G, top.W)
  let best = { p: [1, 0, 1, 0] as P, err: Infinity }
  for (const c of cands) {
    const r = gn(top.O, top.G, top.W, c, 8, 1)
    if (r.err < best.err) best = r
  }
  const refine = (p: P) => {
    let err = Infinity
    for (let l = 1; l < levels.length; l++) {
      const L = levels[l], f = L.O.w / levels[l - 1].O.w
      p = [p[0], p[1] * f, p[2], p[3] * f]
      const r = gn(L.O, L.G, L.W, p, l === levels.length - 1 ? 5 : 6, 1)
      p = r.p; err = r.err
    }
    return { p, err }
  }
  // the tiny coarse level can mislead on line art; the model mostly keeps the framing, so the
  // unchanged framing is always refined too and the better fit at full size wins
  let { p, err } = refine(best.p)
  const id = refine(gn(top.O, top.G, top.W, [1, 0, 1, 0], 8, 1).p)
  if (id.err < err) ({ p, err } = id)
  // second pass: leave out what still differs (the old hair or arms reaching out of the hero box)
  const fin = levels[levels.length - 1]
  const W2 = outliers(fin.O, fin.G, fin.W, p)
  const r2 = gn(fin.O, fin.G, W2, p, 6, 1)
  if (r2.err < Infinity) { p = r2.p; err = r2.err }
  // O px -> crop px: x_o = X * O.w / cw; Gd px -> gen px: u = U_d * gw / O.w (Gd has O's size)
  const cx = O.w / 2, cy = O.h / 2
  return {
    sx: p[0] * gw / cw, tx: (cx * (1 - p[0]) + p[1]) * gw / O.w,
    sy: p[2] * gh / ch, ty: (cy * (1 - p[2]) + p[3]) * gh / O.h,
    err,
  }
}

/**
 * Is a redrawn crop usable? The fit must be close, the model must not have zoomed or stretched the
 * picture much, and the hero (with a little room) must still be inside the redrawn picture.
 */
export function fitOk(f: Fit, hero: Hero, gw: number, gh: number): boolean {
  // a mirror reflection is redrawn too, which leaves more of the picture different
  if (!(f.err < (hero.mirror ? 0.3 : 0.2))) return false
  const cw = hero.crop[2], ch = hero.crop[3]
  const rx = f.sx * cw / gw, ry = f.sy * ch / gh
  if (Math.abs(rx - 1) > 0.25 || Math.abs(ry - 1) > 0.25 || Math.abs(rx / ry - 1) > 0.1) return false
  const [x0, y0, x1, y1] = hero.fig
  const g = 0.04 * Math.max(x1 - x0, y1 - y0), tol = 0.01 * Math.max(gw, gh)
  const a = Math.max(0, x0 - g) * f.sx + f.tx, b = Math.max(0, y0 - g) * f.sy + f.ty
  const c = Math.min(cw, x1 + g) * f.sx + f.tx, d = Math.min(ch, y1 + g) * f.sy + f.ty
  return a >= -tol && b >= -tol && c <= gw + tol && d <= gh + tol
}

// ---- mask ----
function dilate(m: Uint8Array, w: number, h: number, r: number, erode = false): Uint8Array {
  if (r < 1) return m
  const run = (src: Uint8Array, horiz: boolean) => {
    const out = new Uint8Array(w * h)
    const len = horiz ? w : h, lines = horiz ? h : w
    for (let l = 0; l < lines; l++) {
      const at = (i: number) => (horiz ? l * w + i : i * w + l)
      let s = 0
      for (let i = -r; i <= r; i++) s += i >= 0 && i < len ? src[at(i)] : (erode ? 1 : 0)
      for (let i = 0; i < len; i++) {
        out[at(i)] = erode ? (s === 2 * r + 1 ? 1 : 0) : (s > 0 ? 1 : 0)
        const add = i + r + 1, del = i - r
        s += (add < len ? src[at(add)] : (erode ? 1 : 0)) - (del >= 0 ? src[at(del)] : (erode ? 1 : 0))
      }
    }
    return out
  }
  return run(run(m, true), false)
}

/**
 * The soft mask in the redrawn picture's space, at O's resolution (mw x mh = O.w x O.h, stretched
 * over the whole redrawn picture). 255 = take the new picture, 0 = keep the page.
 */
export function buildMask(O: Gray, G: Gray, hero: Hero, fit: Fit, gw: number, gh: number): { w: number; h: number; d: Uint8Array } {
  const mw = O.w, mh = O.h, cw = hero.crop[2], ch = hero.crop[3]
  const Gd = resize(G, mw, mh)
  const kx = mw / gw, ky = mh / gh, ox = O.w / cw, oy = O.h / ch
  // the original crop seen in the redrawn picture's space
  const Ow = new Float32Array(mw * mh), inside = new Uint8Array(mw * mh)
  for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
    const U = (i + 0.5) / kx, V = (j + 0.5) / ky
    const X = (U - fit.tx) / fit.sx, Y = (V - fit.ty) / fit.sy
    const v = sample(O, X * ox - 0.5, Y * oy - 0.5)
    if (!Number.isNaN(v)) { Ow[j * mw + i] = v; inside[j * mw + i] = 1 }
  }
  // crop px box -> mask px box
  const toM = (b: Box): Box => [(b[0] * fit.sx + fit.tx) * kx, (b[1] * fit.sy + fit.ty) * ky, (b[2] * fit.sx + fit.tx) * kx, (b[3] * fit.sy + fit.ty) * ky]
  const fill = (m: Uint8Array, b: Box, v: number) => {
    for (let y = Math.max(0, Math.floor(b[1])); y < Math.min(mh, Math.ceil(b[3])); y++)
      for (let x = Math.max(0, Math.floor(b[0])); x < Math.min(mw, Math.ceil(b[2])); x++) m[y * mw + x] = v
  }
  const hb = toM(hero.hero), size = Math.max(hb[2] - hb[0], hb[3] - hb[1]), L = Math.max(mw, mh)
  // gain and offset between the two (the model may shift the colors a little), on the background
  const bg = bgWeight(mw, mh, [hb[0] / kx, hb[1] / ky, hb[2] / kx, hb[3] / ky], kx, 0.06)
  let n = 0, sa = 0, sb = 0, saa = 0, sab = 0
  for (let i = 0; i < mw * mh; i++) if (bg[i] > 0 && inside[i]) { const a = Ow[i], b = Gd.d[i]; n++; sa += a; sb += b; saa += a * a; sab += a * b }
  const va = saa / Math.max(n, 1) - (sa / Math.max(n, 1)) ** 2
  let gain = va > 1 ? (sab / n - (sa / n) * (sb / n)) / va : 1
  gain = Math.max(0.8, Math.min(1.25, gain))
  const off = n ? sb / n - gain * (sa / n) : 0
  const r1 = Math.max(1, Math.round(L / 200))
  const bo = blur(Ow, mw, mh, r1, 2), bgd = blur(Gd.d, mw, mh, r1, 2)
  let D: Uint8Array = new Uint8Array(mw * mh)
  for (let i = 0; i < D.length; i++) D[i] = inside[i] && Math.abs(bgd[i] - (gain * bo[i] + off)) > 22 ? 1 : 0
  // clean the difference: drop specks, close small gaps
  D = dilate(dilate(D, mw, mh, r1, true), mw, mh, r1)
  D = dilate(dilate(D, mw, mh, 3 * r1), mw, mh, 3 * r1, true)
  // where the difference counts: around the hero (or the whole crop on pages with a mirror)
  const near = new Uint8Array(mw * mh)
  if (hero.mirror) near.fill(1)
  else { const g = 0.3 * size; fill(near, [hb[0] - g, hb[1] - g, hb[2] + g, hb[3] + g], 1) }
  const core = new Uint8Array(mw * mh)
  const e = 0.04 * size
  fill(core, [hb[0] + e, hb[1] + e, hb[2] - e, hb[3] - e], 1)
  let M: Uint8Array = new Uint8Array(mw * mh)
  for (let i = 0; i < M.length; i++) M[i] = inside[i] && (core[i] || (D[i] && near[i])) ? 1 : 0
  M = dilate(M, mw, mh, Math.max(1, Math.round(L * 0.012)))
  // keep areas (text, other faces) stay the page, with a crisp edge
  const keep = new Uint8Array(mw * mh)
  for (const k of hero.keep) fill(keep, toM(k), 1)
  const keepGrown = dilate(keep, mw, mh, 1)
  const F = new Float32Array(mw * mh)
  for (let i = 0; i < F.length; i++) F[i] = M[i] && !keepGrown[i] ? 255 : 0
  const soft = blur(F, mw, mh, Math.max(1, Math.round(L * 0.01)), 3)
  // never touch the edge of the picture or anything outside the crop
  const edge = Math.max(2, Math.round(L * 0.01))
  const out = new Uint8Array(mw * mh)
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    const i = y * mw + x
    const ramp = Math.min(1, Math.min(x, y, mw - 1 - x, mh - 1 - y) / edge)
    out[i] = keep[i] || !inside[i] ? 0 : Math.round(Math.min(255, soft[i]) * ramp)
  }
  return { w: mw, h: mh, d: out }
}
