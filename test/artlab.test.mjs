import test from 'node:test'
import assert from 'node:assert/strict'
import { readBackground, removeBackground, cleanEdges, artBounds, crop, mainColors, printCheck, contrast } from '../public/js/shared/artlab.js'
import { pack } from '../public/js/shared/packer.js'
import { nest } from '../public/js/shared/gangnest.js'

const paint = (w, h, fn) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fn(x, y), (y * w + x) * 4); return { width: w, height: h, data } }
const at = (img, x, y) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)]
// A soft-edged navy ring on white, white in the middle: the shape that catches naive cut-outs.
const ring = () => paint(120, 100, (x, y) => {
  const d = Math.hypot(x - 60, y - 50), a = Math.max(0, Math.min(1, 35.5 - d)) * Math.max(0, Math.min(1, d - 14.5))
  return [255 + (20 - 255) * a, 255 + (30 - 255) * a, 255 + (90 - 255) * a, 255].map(Math.round)
})

test('a flat background is recognised and an already clear one is left alone', () => {
  assert.deepEqual(readBackground(ring()).color, [255, 255, 255])
  assert.equal(readBackground(ring()).flat, true)
  assert.equal(readBackground(paint(40, 40, (x, y) => (Math.hypot(x - 20, y - 20) < 9 ? [200, 0, 0, 255] : [0, 0, 0, 0]))).transparent, true)
  assert.equal(readBackground(paint(80, 80, (x, y) => [(x * 37) % 256, (y * 53) % 256, (x * y) % 256, 255])).flat, false)
})

test('removing the background keeps white inside the art, says so, and only knocks it out when asked', () => {
  const src = ring(), before = src.data.slice()
  const kept = removeBackground(src)
  assert.equal(at(kept.image, 2, 2)[3], 0); assert.equal(at(kept.image, 60, 50)[3], 255); assert.ok(kept.interior > 300)
  assert.deepEqual(at(kept.image, 85, 50), [20, 30, 90, 255])
  assert.deepEqual(src.data, before, 'the original file is never modified')
  const out = removeBackground(src, { holes: true })
  assert.equal(at(out.image, 60, 50)[3], 0); assert.equal(out.interior, 0)
})

test('no pale halo is left: every edge pixel that will print is close to the ink colour', () => {
  const { image } = removeBackground(ring(), { holes: true })
  const firm = cleanEdges(image).image
  for (let i = 0; i < firm.data.length; i += 4) if (firm.data[i + 3] > 128) assert.ok(firm.data[i] < 130, `pixel ${i / 4} is still pale (${firm.data[i]})`)
})

test('a thin outline in another colour is art, not a halo', () => {
  const src = paint(60, 60, (x, y) => { const m = Math.max(Math.abs(x - 30), Math.abs(y - 30)); return m <= 14 ? [10, 10, 10, 255] : m <= 17 ? [250, 210, 30, 255] : [255, 255, 255, 255] })
  const { image } = removeBackground(src)
  assert.deepEqual(at(image, 30, 13), [250, 210, 30, 255]); assert.deepEqual(at(image, 30, 15), [250, 210, 30, 255]); assert.equal(at(image, 30, 12)[3], 0)
})

test('trim finds the art, crop is exact, and edges below printable strength go', () => {
  const b = artBounds(removeBackground(ring()).image)
  assert.ok(Math.abs(b.w - 71) <= 3 && Math.abs(b.h - 71) <= 3, JSON.stringify(b))
  assert.equal(crop(ring(), b).data.length, b.w * b.h * 4)
  const c = cleanEdges({ width: 3, height: 1, data: new Uint8ClampedArray([0, 0, 0, 12, 0, 0, 0, 120, 0, 0, 0, 240]) })
  assert.deepEqual([c.image.data[3], c.image.data[7], c.image.data[11], c.faint, c.firmed], [0, 120, 255, 1, 1])
  assert.equal(artBounds({ width: 2, height: 2, data: new Uint8ClampedArray(16) }), null)
})

test('the print check stops the four mistakes that ruin jobs', () => {
  const white = [{ rgb: [250, 250, 250], share: 1 }]
  assert.equal(printCheck({ widthPx: 3600, widthIn: 12, colors: white, garment: '#111111' }).level, 'ok')
  assert.equal(printCheck({ widthPx: 400, widthIn: 12, colors: white, garment: '#111111' }).level, 'stop', 'blurry')
  assert.equal(printCheck({ widthPx: 3600, widthIn: 12, colors: white, garment: '#ffffff' }).level, 'stop', 'white on white')
  assert.equal(printCheck({ widthPx: 3600, widthIn: 12, colors: white, garment: '#111111', background: { transparent: false, flat: true } }).level, 'stop', 'leftover box')
  assert.equal(printCheck({ widthPx: 3600, widthIn: 12, colors: white, garment: '#111111', faint: 20 }).level, 'warn', 'haze')
  assert.equal(printCheck({ widthPx: 3600, widthIn: 12, colors: [{ rgb: [20, 31, 89], share: .5 }, { rgb: [255, 255, 255], share: .5 }], garment: '#17181a' }).level, 'warn', 'navy on black')
  assert.equal(printCheck({ widthPx: 3600, widthIn: 12, colors: [{ rgb: [200, 20, 30], share: 1 }], garment: '#17181a' }).level, 'ok', 'red on black')
  assert.equal(printCheck({ widthPx: 3000, widthIn: 12 }).sharpAt, 10)
  assert.ok(contrast([0, 0, 0], [255, 255, 255]) > 20)
  assert.equal(mainColors(ring()).length >= 2, true)
})

test('packing never overlaps, never leaves the roll, and keeps the gap', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let run = 0; run < 40; run++) {
    const items = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => ({ w: 1 + rnd() * 13, h: 1 + rnd() * 13, qty: 1 + Math.floor(rnd() * 9) }))
    const gap = [0, 0.25, 0.5][run % 3], width = run % 2 ? 22 : 13.5, maxLength = 60
    const p = pack(items, { width, gap, maxLength })
    const want = items.reduce((t, it, i) => t + (p.tooBig.includes(i) ? 0 : it.qty), 0)
    assert.equal(p.sheets.reduce((t, s) => t + s.placements.length, 0), want, 'every copy is placed once')
    for (const s of p.sheets) for (const [i, a] of s.placements.entries()) {
      assert.ok(a.x >= -0.002 && a.y >= -0.002 && a.x + a.w <= width + 0.002 && a.y + a.h <= maxLength + 0.002, 'inside the roll')
      for (const b of s.placements.slice(i + 1)) assert.ok(a.x + a.w + gap <= b.x + 0.003 || b.x + b.w + gap <= a.x + 0.003 || a.y + a.h + gap <= b.y + 0.003 || b.y + b.h + gap <= a.y + 0.003, 'spaced')
    }
  }
})

test('it uses less film than the shelf packer on ordinary mixed orders, and flags what cannot fit', () => {
  const mixed = [{ w: 11, h: 13, qty: 6 }, { w: 3.5, h: 3.5, qty: 24 }, { w: 12, h: 4, qty: 8 }]
  const mine = pack(mixed, { width: 22, gap: 0.25, maxLength: 200 }), old = nest(mixed, { sheetWidth: 22, gap: 0.25 })
  assert.ok(mine.length < old.usedHeight, `${mine.length} vs ${old.usedHeight}`)
  assert.deepEqual(pack([{ w: 30, h: 30, qty: 1 }], { width: 22 }).tooBig, [0])
  assert.equal(pack([{ w: 30, h: 10, qty: 1 }], { width: 22 }).sheets[0].placements[0].rotated, true)
})
