/**
 * Real garments at real size. A supplier's photo has no ruler in it, so this finds the garment in the
 * picture, measures its body in pixels, and divides by the body width the supplier lists for that
 * style. The print is then drawn at that scale, so a 3.5" chest logo looks like 3.5".
 *
 * Print positions are inches from the middle of the garment and down from its top edge.
 */
export const GARMENTS = {
  tee: { name: 'T-shirt', width: 22, length: 30, spots: { front: { name: 'Full front', x: 0, y: 11, w: 11 }, chest: { name: 'Left chest', x: 4.2, y: 7, w: 3.5 }, back: { name: 'Full back', x: 0, y: 10.6, w: 12, back: true } } },
  hoodie: { name: 'Sweatshirt or jacket', width: 24, length: 28, spots: { front: { name: 'Front', x: 0, y: 13.5, w: 10, h: 10 }, chest: { name: 'Left chest', x: 4.4, y: 10, w: 3.5 }, back: { name: 'Full back', x: 0, y: 13.5, w: 12, back: true } } },
  tote: { name: 'Bag', width: 15, length: 26, spots: { front: { name: 'Front', x: 0, y: 17, w: 9 } } },
  cap: { name: 'Hat', width: 7.5, length: 6, spots: { front: { name: 'Front', x: 0, y: 2.1, w: 4, h: 2.2 } } },
}
/** Plain colors for checking art against, before a real garment is picked. */
export const CHECK_COLORS = [['White', '#f7f7f5'], ['Black', '#17181a'], ['Navy', '#1b2440'], ['Gray', '#9b9ea3'], ['Red', '#b3202c'], ['Royal', '#1f49a8'], ['Forest', '#1f3d2f'], ['Sand', '#d6c8ad'], ['Pink', '#eab6c4'], ['Gold', '#e2a52a']]

/** The body width to use, a large if there is one, and whether the supplier gave it. */
export function bodySize(type, chart) {
  const g = GARMENTS[type], w = chart?.width || {}, size = ['L', 'LG', 'Large', 'M', 'XL'].find((s) => w[s]) || Object.keys(w)[0]
  return size ? { width: w[size], length: chart.length?.[size] || g.length, size, listed: true } : { width: g.width, length: g.length, size: 'L', listed: false }
}

/**
 * Find the garment in a photo taken on a plain background. Everything reachable from the edge of the
 * picture that looks like the background is background, so a white shirt on white still has an inside.
 * Returns pixels: the box, the middle, the body width, and the body's own color.
 */
export function findGarment({ width: W, height: H, data }) {
  const at = (x, y) => (y * W + x) * 4, corners = [[1, 1], [W - 2, 1], [1, H - 2], [W - 2, H - 2]].map(([x, y]) => at(x, y))
  const clear = corners.every((i) => data[i + 3] < 20), px = (i) => [data[i], data[i + 1], data[i + 2]]
  const bg = [0, 1, 2].map((c) => corners.map((i) => px(i)[c]).sort((a, b) => a - b)[1])
  if (!clear && corners.some((i) => px(i).some((v, c) => Math.abs(v - bg[c]) > 14))) return null
  const same = (i) => (clear ? data[i + 3] < 40 : Math.max(Math.abs(data[i] - bg[0]), Math.abs(data[i + 1] - bg[1]), Math.abs(data[i + 2] - bg[2])) <= 7)
  const out = new Uint8Array(W * H), stack = []
  const visit = (p) => { if (!out[p] && same(p * 4)) { out[p] = 1; stack.push(p) } }
  for (let x = 0; x < W; x++) { visit(x); visit((H - 1) * W + x) }
  for (let y = 0; y < H; y++) { visit(y * W); visit(y * W + W - 1) }
  while (stack.length) { const p = stack.pop(), x = p % W; if (x) visit(p - 1); if (x < W - 1) visit(p + 1); if (p >= W) visit(p - W); if (p < W * (H - 1)) visit(p + W) }
  const cols = new Uint32Array(W), rows = new Uint32Array(H); let area = 0
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!out[y * W + x]) { cols[x]++; rows[y]++; area++ }
  const span = (a, min) => { let s = a.findIndex((n) => n >= min), e = a.length - 1; while (e > s && a[e] < min) e--; return [s, e] }
  const [x0, x1] = span(cols, H * 0.02), [y0, y1] = span(rows, W * 0.02)
  if (x0 < 0 || y0 < 0 || x1 - x0 < W * 0.15 || y1 - y0 < H * 0.15 || area < (x1 - x0) * (y1 - y0) * 0.35) return null
  // The body is the run through the middle, read below the sleeves. Hanging sleeves can touch it on
  // some rows, so take a narrow row rather than an average one.
  const mid = Math.round((x0 + x1) / 2), runs = []
  for (let y = Math.round(y0 + (y1 - y0) * 0.55); y < y0 + (y1 - y0) * 0.95; y++) { if (out[y * W + mid]) continue; let a = mid, b = mid; while (a > x0 && !out[y * W + a - 1]) a--; while (b < x1 && !out[y * W + b + 1]) b++; runs.push(b - a + 1) }
  runs.sort((a, b) => a - b)
  const c = [[], [], []]
  for (let y = Math.round(y0 + (y1 - y0) * 0.4); y < y0 + (y1 - y0) * 0.6; y += 2) for (let x = Math.round(mid - (x1 - x0) * 0.12); x < mid + (x1 - x0) * 0.12; x += 2) { const i = at(x, y); if (!out[y * W + x]) for (let k = 0; k < 3; k++) c[k].push(data[i + k]) }
  const hex = c[0].length ? `#${c.map((v) => v.sort((a, b) => a - b)[v.length >> 1].toString(16).padStart(2, '0')).join('')}` : ''
  return { x0, x1, y0, y1, mid, body: runs.length ? runs[Math.floor(runs.length * 0.15)] : 0, hex }
}

/** Pixels per inch in the photo. `sure` is false when the shape did not agree with the size chart. */
export function photoScale(found, type, size, W, H, { worn = false } = {}) {
  // Nothing measurable, such as a photo on a model: assume the garment fills a usual share of it.
  if (!found || worn) return { ppi: H * (worn ? 0.55 : 0.86) / size.length, x: found ? found.mid : W / 2, y: H * (worn ? 0.2 : 0.07), sure: false }
  const { x0, x1, y0, mid, body } = found, tall = (found.y1 - y0) / size.length
  if (type === 'cap' || type === 'tote') return { ppi: (x1 - x0) / size.width, x: mid, y: y0, sure: true }
  const wide = body / size.width, agree = body && wide / tall > 0.8 && wide / tall < 1.25
  return { ppi: agree ? wide : tall, x: mid, y: y0, sure: !!agree }
}

/** Draw the photo to fill w x h, and return where an inch-based position lands on it. */
export function drawPhoto(ctx, photo, scale, W, H) {
  const f = Math.min(W / photo.width, H / photo.height), ox = (W - photo.width * f) / 2, oy = (H - photo.height * f) / 2
  const [r, g, b, a] = photo.getContext('2d', { willReadFrequently: true }).getImageData(1, 1, 1, 1).data
  ctx.fillStyle = a > 200 ? `rgb(${r} ${g} ${b})` : '#eef0f3'; ctx.fillRect(0, 0, W, H)
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(photo, ox, oy, photo.width * f, photo.height * f)
  return { k: scale.ppi * f, x: ox + scale.x * f, y: oy + scale.y * f, f, ox, oy }
}
