/**
 * Roll packer. Skyline bottom-left with rotation, split over as many sheets as the job needs.
 * The shelf packer in gangnest.js stays exactly as it is because customer checkouts are priced
 * from it; this one is for the shop's own sheets, where a tighter roll is money saved.
 */
const EPS = 1e-6
const r3 = (n) => Math.round(n * 1000) / 1000
export function pack(items, { width = 22, maxLength = 100, gap = 0.25, rotate = true } = {}) {
  const boxes = [], tooBig = []; let left = 0
  for (const [i, it] of items.entries()) {
    const w = Number(it.w), h = Number(it.h), qty = Math.min(2000, Math.max(0, Math.floor(Number(it.qty) || 0)))
    if (!(w > 0) || !(h > 0) || !qty) continue
    const fits = (w <= width + EPS && h <= maxLength + EPS) || (rotate && h <= width + EPS && w <= maxLength + EPS)
    if (!fits) { tooBig.push(i); continue }
    for (let k = 0; k < qty; k++) { if (boxes.length < 4000) boxes.push({ i, w, h }); else left++ }
  }
  boxes.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h)
  const sheets = []
  const fresh = () => ({ sky: [{ x: 0, y: 0, w: width + gap }], placements: [], length: 0 })
  // Everything is packed with the gap attached to its right and bottom edge, on a roll one gap
  // wider, so spacing between neighbours is exact and the last piece still reaches the edge.
  const best = (s, w, h) => {
    let hit = null
    for (let k = 0; k < s.sky.length; k++) {
      const x = s.sky[k].x
      if (x + w > width + gap + EPS) break
      let y = 0, left = w
      for (let j = k; left > EPS; j++) { y = Math.max(y, s.sky[j].y); left -= s.sky[j].w }
      if (y + h > maxLength + gap + EPS) continue
      if (!hit || y + h < hit.bottom - EPS || (Math.abs(y + h - hit.bottom) <= EPS && x < hit.x)) hit = { x, y, bottom: y + h }
    }
    return hit
  }
  const place = (s, b) => {
    const a = best(s, b.w + gap, b.h + gap)
    const c = rotate && Math.abs(b.w - b.h) > EPS ? best(s, b.h + gap, b.w + gap) : null
    const turn = c && (!a || c.bottom < a.bottom - EPS)
    const at = turn ? c : a
    if (!at) return false
    const w = turn ? b.h : b.w, h = turn ? b.w : b.h
    s.placements.push({ i: b.i, x: r3(at.x), y: r3(at.y), w, h, rotated: !!turn })
    s.length = Math.max(s.length, at.y + h)
    const nx = at.x + w + gap, sky = []
    for (const seg of s.sky) {
      const end = seg.x + seg.w
      if (end <= at.x + EPS || seg.x >= nx - EPS) { sky.push(seg); continue }
      if (seg.x < at.x - EPS) sky.push({ x: seg.x, y: seg.y, w: at.x - seg.x })
      if (end > nx + EPS) sky.push({ x: nx, y: seg.y, w: end - nx })
    }
    sky.push({ x: at.x, y: at.y + h + gap, w: w + gap })
    sky.sort((p, q) => p.x - q.x)
    s.sky = sky.reduce((list, seg) => { const l = list.at(-1); if (l && Math.abs(l.y - seg.y) < EPS) l.w += seg.w; else list.push({ ...seg }); return list }, [])
    return true
  }
  for (const b of boxes) {
    if (sheets.some((s) => place(s, b))) continue
    const s = fresh(); sheets.push(s); place(s, b)
  }
  const out = sheets.map(({ placements, length }) => {
    const used = placements.reduce((t, p) => t + p.w * p.h, 0)
    return { placements, length: r3(length), used: length ? used / (width * length) : 0 }
  })
  const length = r3(out.reduce((t, s) => t + s.length, 0))
  const area = boxes.reduce((t, b) => t + b.w * b.h, 0)
  return { sheets: out, count: boxes.length, length, used: length ? area / (width * length) : 0, tooBig, left }
}
