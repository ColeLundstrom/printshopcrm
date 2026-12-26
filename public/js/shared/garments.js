/**
 * Garments drawn in code at a known scale, so a mockup shows a 3.5" chest logo at 3.5" and not at
 * whatever size looked nice. Units are inches. Original shapes, no supplier photos, any colour.
 */
export const GARMENTS = {
  tee: { name: 'T-shirt', w: 34, h: 32, spots: {
    front: { name: 'Full front', x: 17, y: 13.2, w: 11 }, chest: { name: 'Left chest', x: 21.2, y: 8.6, w: 3.5 }, back: { name: 'Full back', x: 17, y: 12.6, w: 12, back: true } } },
  hoodie: { name: 'Hoodie', w: 38, h: 34, spots: {
    front: { name: 'Front', x: 19, y: 16, w: 10, h: 11 }, chest: { name: 'Left chest', x: 23.4, y: 12.4, w: 3.5 }, back: { name: 'Full back', x: 19, y: 16.5, w: 12, back: true } } },
  tote: { name: 'Tote bag', w: 20, h: 28, spots: { front: { name: 'Front', x: 10, y: 18.6, w: 9 } } },
  cap: { name: 'Cap', w: 12, h: 9, spots: { front: { name: 'Front', x: 6, y: 3.55, w: 4, h: 2.2 } } },
}
export const GARMENT_COLORS = [['White', '#f7f7f5'], ['Black', '#17181a'], ['Navy', '#1b2440'], ['Gray', '#9b9ea3'], ['Red', '#b3202c'], ['Royal', '#1f49a8'], ['Forest', '#1f3d2f'], ['Sand', '#d6c8ad'], ['Pink', '#eab6c4'], ['Gold', '#e2a52a']]
const shapes = {
  tee(p, back) {
    p.moveTo(12, 2); if (back) p.quadraticCurveTo(17, 3.6, 22, 2); else p.quadraticCurveTo(17, 7.2, 22, 2)
    p.lineTo(25.4, 3.2); p.quadraticCurveTo(27.4, 4.2, 28.6, 6.6); p.lineTo(32.6, 13.4); p.lineTo(27.6, 16); p.lineTo(26.6, 14)
    p.quadraticCurveTo(26.4, 22, 27, 30.4); p.quadraticCurveTo(17, 31.6, 7, 30.4); p.quadraticCurveTo(7.6, 22, 7.4, 14); p.lineTo(6.4, 16); p.lineTo(1.4, 13.4); p.lineTo(5.4, 6.6); p.quadraticCurveTo(6.6, 4.2, 8.6, 3.2); p.closePath()
  },
  hoodie(p) {
    p.moveTo(14, 6.4); p.lineTo(24, 6.4); p.lineTo(28, 7.4); p.quadraticCurveTo(30.4, 8.6, 31.4, 11.4); p.lineTo(36.4, 28.6); p.lineTo(32.4, 30); p.lineTo(28.8, 19.6)
    p.lineTo(29, 32.4); p.quadraticCurveTo(19, 33.6, 9, 32.4); p.lineTo(9.2, 19.6); p.lineTo(5.6, 30); p.lineTo(1.6, 28.6); p.lineTo(6.6, 11.4); p.quadraticCurveTo(7.6, 8.6, 10, 7.4); p.closePath()
  },
  tote(p) { p.moveTo(2.4, 11); p.lineTo(17.6, 11); p.lineTo(18, 26.4); p.quadraticCurveTo(10, 27.2, 2, 26.4); p.closePath() },
  cap(p) { p.moveTo(1.9, 6.1); p.bezierCurveTo(1.7, .2, 10.3, .2, 10.1, 6.1); p.quadraticCurveTo(6, 4.9, 1.9, 6.1); p.closePath() },
}
const light = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255 }

/** Draw a garment filling w x h pixels and return pixels per inch plus the offset used. */
export function drawGarment(ctx, kind, color, W, H, { back = false } = {}) {
  const g = GARMENTS[kind], k = Math.min(W / (g.w + 2), H / (g.h + 2)), ox = (W - g.w * k) / 2, oy = (H - g.h * k) / 2
  const dark = light(color) < 0.45, line = dark ? 'rgba(255,255,255,.2)' : 'rgba(20,24,35,.2)', fold = dark ? 'rgba(255,255,255,.055)' : 'rgba(20,24,35,.06)'
  ctx.save(); ctx.translate(ox, oy); ctx.scale(k, k); ctx.lineJoin = 'round'; ctx.lineCap = 'round'
  if (kind === 'tote') { ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(6, 12.4); ctx.bezierCurveTo(6, -1.6, 14, -1.6, 14, 12.4); ctx.stroke(); ctx.strokeStyle = line; ctx.lineWidth = .08; for (const d of [-.5, .5]) { ctx.beginPath(); ctx.moveTo(6 + d, 12.4); ctx.bezierCurveTo(6 + d, -1.6 + d, 14 - d, -1.6 + d, 14 - d, 12.4); ctx.stroke() } }
  if (kind === 'hoodie') { ctx.beginPath(); ctx.moveTo(12.6, 8.2); ctx.bezierCurveTo(12, -.6, 26, -.6, 25.4, 8.2); ctx.quadraticCurveTo(19, 12.4, 12.6, 8.2); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.fillStyle = 'rgba(0,0,0,.22)'; if (!back) { ctx.beginPath(); ctx.ellipse(19, 6, 3.9, 3.2, 0, 0, 7); ctx.fill() } ctx.strokeStyle = line; ctx.lineWidth = .1; ctx.stroke() }
  const path = new Path2D(); shapes[kind](path, back)
  ctx.shadowColor = 'rgba(12,16,28,.28)'; ctx.shadowBlur = k * 1.2; ctx.shadowOffsetY = k * .5
  ctx.fillStyle = color; ctx.fill(path); ctx.shadowColor = 'transparent'
  if (kind === 'cap') { ctx.beginPath(); ctx.moveTo(1.5, 6.2); ctx.quadraticCurveTo(6, 4.8, 10.5, 6.2); ctx.quadraticCurveTo(11.6, 8.2, 9.2, 8.1); ctx.quadraticCurveTo(6, 7.1, 2.8, 8.1); ctx.quadraticCurveTo(.4, 8.2, 1.5, 6.2); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.fill(); ctx.strokeStyle = line; ctx.lineWidth = .05; ctx.stroke() }
  ctx.save(); ctx.clip(path)
  const sh = ctx.createLinearGradient(0, 0, g.w, 0); sh.addColorStop(0, 'rgba(0,0,0,.2)'); sh.addColorStop(.24, 'rgba(0,0,0,0)'); sh.addColorStop(.76, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.2)'); ctx.fillStyle = sh; ctx.fillRect(0, 0, g.w, g.h)
  ctx.strokeStyle = fold; ctx.lineWidth = g.w / 40
  for (const [a, b, c, d] of [[.3, .45, .27, .95], [.7, .5, .73, .95], [.42, .72, .4, .98], [.6, .7, .62, .98]]) { ctx.beginPath(); ctx.moveTo(a * g.w, b * g.h); ctx.quadraticCurveTo((a + c) / 2 * g.w + .5, (b + d) / 2 * g.h, c * g.w, d * g.h); ctx.stroke() }
  ctx.restore()
  ctx.strokeStyle = line; ctx.lineWidth = kind === 'cap' ? .05 : .1; ctx.stroke(path)
  const stitch = (f) => { ctx.beginPath(); f(); ctx.stroke() }
  if (kind === 'tee') { stitch(() => { ctx.moveTo(11.2, 2.3); if (back) ctx.quadraticCurveTo(17, 4.7, 22.8, 2.3); else ctx.quadraticCurveTo(17, 8.6, 22.8, 2.3) }); stitch(() => { ctx.moveTo(8.6, 3.4); ctx.quadraticCurveTo(7.4, 9, 7.4, 14) }); stitch(() => { ctx.moveTo(25.4, 3.4); ctx.quadraticCurveTo(26.6, 9, 26.6, 14) }); stitch(() => { ctx.moveTo(7.1, 29.4); ctx.quadraticCurveTo(17, 30.6, 26.9, 29.4) }) }
  if (kind === 'hoodie') { stitch(() => { ctx.moveTo(9.1, 30.2); ctx.quadraticCurveTo(19, 31.2, 28.9, 30.2) }); if (!back) { stitch(() => { ctx.moveTo(13.4, 22.4); ctx.lineTo(24.6, 22.4); ctx.lineTo(27, 27); ctx.lineTo(27, 29.8); ctx.lineTo(11, 29.8); ctx.lineTo(11, 27); ctx.closePath() }); ctx.strokeStyle = dark ? 'rgba(255,255,255,.55)' : 'rgba(20,24,35,.4)'; ctx.lineWidth = .18; stitch(() => { ctx.moveTo(17.2, 9.4); ctx.lineTo(16.9, 13.4) }); stitch(() => { ctx.moveTo(20.8, 9.4); ctx.lineTo(21.1, 13) }) } }
  if (kind === 'tote') stitch(() => { ctx.moveTo(2.4, 12.4); ctx.lineTo(17.6, 12.4) })
  if (kind === 'cap') { stitch(() => { ctx.moveTo(6, 1.7); ctx.lineTo(6, 5.4) }); ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(6, 1.6, .3, .16, 0, 0, 7); ctx.fill(); ctx.stroke() }
  ctx.restore()
  return { k, ox, oy }
}
