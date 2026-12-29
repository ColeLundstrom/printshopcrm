/**
 * Art Lab: the pixel work behind the Studio. Background removal, edge clean-up, trimming and the
 * print check, as pure functions over { width, height, data } so the same code runs in the browser,
 * in a worker and in the tests. Nothing here uploads or calls a model.
 *
 * The rule the Studio is built on: never change a customer's art silently. Every function returns
 * what it did, and says when it is not sure.
 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0')
export const toHex = ([r, g, b]) => `#${hex2(r)}${hex2(g)}${hex2(b)}`
export const fromHex = (h) => { const s = String(h).replace('#', ''); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) || 0) }
/** Weighted RGB distance ("redmean"), 0 to about 765: close to how different two inks look. */
export function colorDistance(r1, g1, b1, r2, g2, b2) {
  const rm = (r1 + r2) / 2, r = r1 - r2, g = g1 - g2, b = b1 - b2
  return Math.sqrt((2 + rm / 256) * r * r + 4 * g * g + (2 + (255 - rm) / 256) * b * b)
}
const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
export const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }

/** Does the art already have a real transparent background, and if not, what colour is behind it? */
export function readBackground(img) {
  const { width: w, height: h, data: d } = img
  const edge = []
  const step = Math.max(1, Math.floor((w + h) / 600))
  for (let x = 0; x < w; x += step) edge.push(x, (h - 1) * w + x)
  for (let y = 0; y < h; y += step) edge.push(y * w, y * w + w - 1)
  let clear = 0
  const bins = new Map()
  for (const p of edge) {
    const i = p * 4
    if (d[i + 3] < 16) { clear++; continue }
    const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4)
    const b = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 }
    b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2]; bins.set(k, b)
  }
  if (clear / edge.length > 0.6) return { transparent: true, color: null, share: clear / edge.length, flat: true }
  const top = [...bins.values()].sort((a, b) => b.n - a.n)[0]
  const color = [top.r / top.n, top.g / top.n, top.b / top.n].map(Math.round)
  let near = 0
  for (const p of edge) { const i = p * 4; if (d[i + 3] >= 16 && colorDistance(d[i], d[i + 1], d[i + 2], ...color) < 60) near++ }
  const share = near / edge.length
  return { transparent: false, color, share, flat: share >= 0.85 }
}

/**
 * Take a flat background off. Works inward from the edges, so white inside a logo stays white
 * unless `holes` is on. Edge pixels are un-mixed from the background colour rather than cut, which
 * is what removes the pale halo that shows up on dark shirts.
 */
export function removeBackground(img, { color = null, tolerance = 48, holes = false } = {}) {
  const { width: w, height: h } = img
  const n = w * h
  const out = new Uint8ClampedArray(img.data)
  const bg = color || readBackground(img).color
  if (!bg) return { image: { width: w, height: h, data: out }, removed: 0, share: 0, color: null, interior: 0 }
  const [br, bgG, bb] = bg
  const t0 = tolerance
  const dist = new Float32Array(n)
  for (let p = 0, i = 0; p < n; p++, i += 4) dist[p] = out[i + 3] < 8 ? 0 : colorDistance(out[i], out[i + 1], out[i + 2], br, bgG, bb)
  const mark = new Uint8Array(n)           // 1 = background reached, 2 = soft edge touching it
  const stack = new Int32Array(n)
  let top = 0
  const push = (p) => { if (!mark[p] && dist[p] <= t0) { mark[p] = 1; stack[top++] = p } }
  if (holes) for (let p = 0; p < n; p++) { if (dist[p] <= t0) mark[p] = 1 }
  else {
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x) }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1) }
    while (top) {
      const p = stack[--top], x = p % w
      if (x > 0) push(p - 1)
      if (x < w - 1) push(p + 1)
      if (p >= w) push(p - w)
      if (p < n - w) push(p + w)
    }
  }
  // Background-coloured areas the edges could not reach: the inside of an O, or white ink.
  let interior = 0
  if (!holes) for (let p = 0; p < n; p++) if (!mark[p] && dist[p] <= t0 && out[p * 4 + 3] >= 8) interior++
  // Two rings of anti-aliasing: any pixel touching the background and still partly its colour.
  let front = []
  for (let p = 0; p < n; p++) if (mark[p] === 1) front.push(p)
  const ringOf = (list) => {
    const next = []
    for (const p of list) {
      const x = p % w
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1]) {
        if (q >= 0 && !mark[q]) { mark[q] = 2; next.push(q) }
      }
    }
    return next
  }
  const ring1 = ringOf(front), ring2 = ringOf(ring1)
  let removed = 0
  for (const p of front) { if (out[p * 4 + 3] !== 0) removed++; out[p * 4 + 3] = 0 }
  // An edge pixel is ink mixed with background. The true ink is the strongest colour just inside,
  // so measure how much of that ink is present, use it as the opacity, and paint the pure ink.
  const src = img.data
  for (const p of [...ring1, ...ring2]) {
    const x = p % w, y = (p - x) / w
    let bestP = p, solid = false
    for (let yy = Math.max(0, y - 3); yy <= Math.min(h - 1, y + 3) && !solid; yy++) for (let xx = Math.max(0, x - 3); xx <= Math.min(w - 1, x + 3); xx++) {
      const q = yy * w + xx
      if (mark[q] !== 1 && dist[q] > dist[bestP]) bestP = q
      // The same colour carries on inside the art, so this is a real outline and not a blended edge.
      if (!mark[q] && colorDistance(src[p * 4], src[p * 4 + 1], src[p * 4 + 2], src[q * 4], src[q * 4 + 1], src[q * 4 + 2]) < 30) { solid = true; break }
    }
    if (solid) continue
    const i = p * 4, f = bestP * 4
    let num = 0, den = 0
    for (let c = 0; c < 3; c++) { const df = src[f + c] - bg[c]; num += (src[i + c] - bg[c]) * df; den += df * df }
    const a = den ? clamp(num / den, 0, 1) : 1
    // Not a mix of this ink and the background (a yellow line round a black logo, say): leave it.
    let off = 0
    for (let c = 0; c < 3; c++) off += (src[i + c] - (bg[c] + (src[f + c] - bg[c]) * a)) ** 2
    if (off > 45 * 45) continue
    for (let c = 0; c < 3; c++) out[i + c] = src[f + c]
    out[i + 3] = Math.round(src[i + 3] * a)
  }
  return { image: { width: w, height: h, data: out }, removed, share: removed / n, color: bg, interior }
}

/** DTF white ink cannot print a 10% pixel. Drop the dust and firm up the near-solid. */
export function cleanEdges(img, { floor = 40, solid = 215 } = {}) {
  const data = new Uint8ClampedArray(img.data)
  let faint = 0, firmed = 0
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i]
    if (a > 0 && a < floor) { data[i] = 0; faint++ }
    else if (a >= solid && a < 255) { data[i] = 255; firmed++ }
  }
  return { image: { width: img.width, height: img.height, data }, faint, firmed }
}

/** The box around what will really print. */
export function artBounds(img, floor = 8) {
  const { width: w, height: h, data: d } = img
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > floor) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}
export function crop(img, b) {
  const data = new Uint8ClampedArray(b.w * b.h * 4)
  for (let y = 0; y < b.h; y++) { const s = ((b.y + y) * img.width + b.x) * 4; data.set(img.data.subarray(s, s + b.w * 4), y * b.w * 4) }
  return { width: b.w, height: b.h, data }
}

/** The few inks that make up the art, largest first. Used for screen counts and "will it show?". */
export function mainColors(img, { max = 8, merge = 70 } = {}) {
  const { data: d } = img
  const bins = new Map()
  const step = Math.max(1, Math.floor(d.length / 4 / 120000)) * 4
  let total = 0
  for (let i = 0; i < d.length; i += step) {
    if (d[i + 3] < 200) continue
    total++
    const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4)
    const b = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 }
    b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2]; bins.set(k, b)
  }
  const out = []
  for (const b of [...bins.values()].sort((a, c) => c.n - a.n)) {
    const rgb = [b.r / b.n, b.g / b.n, b.b / b.n]
    const twin = out.find((o) => colorDistance(...o.rgb, ...rgb) < merge)
    if (twin) twin.n += b.n
    else if (out.length < 64) out.push({ rgb, n: b.n })
  }
  return out.map((o) => ({ rgb: o.rgb.map(Math.round), hex: toHex(o.rgb), share: total ? o.n / total : 0 }))
    .filter((o) => o.share >= 0.01).sort((a, b) => b.share - a.share).slice(0, max)
}

/**
 * The print check: what a careful press operator would say before this went anywhere near a shirt.
 * Each line is { level: ok | warn | stop, text }. The verdict is the worst line.
 */
export function printCheck({ widthPx, heightPx, widthIn, colors = [], garment = '#ffffff', background = null, faint = 0, interior = 0 }) {
  const lines = []
  const dpi = widthIn > 0 ? Math.round(widthPx / widthIn) : 0
  const sharpAt = Math.floor((widthPx / 300) * 10) / 10
  if (dpi >= 250) lines.push({ key: 'sharp', level: 'ok', text: `Sharp at ${widthIn}" wide (${dpi} DPI)` })
  else if (dpi >= 150) lines.push({ key: 'sharp', level: 'warn', text: `A little soft at ${widthIn}" wide (${dpi} DPI). Full quality up to ${sharpAt}"` })
  else lines.push({ key: 'sharp', level: 'stop', text: `Will print blurry at ${widthIn}" wide (${dpi} DPI). Ask for a bigger file, or print it at ${sharpAt}"` })
  if (background && !background.transparent) lines.push(background.flat
    ? { key: 'bg', level: 'stop', text: 'Has a solid background. It will print as a box unless you remove it' }
    : { key: 'bg', level: 'warn', text: 'Looks like a photo or a busy background. Cut it out by hand if only part of it should print' })
  else lines.push({ key: 'bg', level: 'ok', text: 'Background is clear' })
  const g = fromHex(garment)
  // Close in colour, or close in brightness and dark or light together: navy on black is "a
  // different colour" and still cannot be seen from three feet away.
  const lost = colors.filter((c) => { const d = colorDistance(...c.rgb, ...g); return d < 90 || (d < 210 && contrast(c.rgb, g) < 1.35) })
  const lostShare = lost.reduce((s, c) => s + c.share, 0)
  if (lostShare > 0.5) lines.push({ key: 'show', level: 'stop', text: 'Most of this art is the same color as the garment. It will disappear' })
  else if (lostShare > 0.03) lines.push({ key: 'show', level: 'warn', text: `${Math.round(lostShare * 100)}% of the art is too close to the garment color to see` })
  else if (colors.length) lines.push({ key: 'show', level: 'ok', text: 'Every color shows on this garment' })
  if (faint > 0) lines.push({ key: 'faint', level: 'warn', text: 'Has faint see-through pixels that print as a white haze. Clean the edges' })
  if (interior > 0) lines.push({ key: 'interior', level: 'warn', text: 'Some background color is left inside the art. Keep it if it is meant to print' })
  const level = lines.some((l) => l.level === 'stop') ? 'stop' : lines.some((l) => l.level === 'warn') ? 'warn' : 'ok'
  return { level, dpi, sharpAt, lines, label: { ok: 'Ready to print', warn: 'Check these first', stop: 'Do not print yet' }[level] }
}
