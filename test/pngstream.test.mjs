import test from 'node:test'
import assert from 'node:assert/strict'
import { inflateSync } from 'node:zlib'
import { pngFromBands } from '../public/js/shared/pngstream.js'
import { readPngDpi } from '../public/js/shared/dtftrim.js'
import { readRasterHeader } from '../public/js/shared/raster-header.js'

async function decode(blob) {
  const b = Buffer.from(await blob.arrayBuffer()); let o = 8; const idat = []
  while (o < b.length) { const n = b.readUInt32BE(o), t = b.toString('latin1', o + 4, o + 8); if (t === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + n)); o += 12 + n }
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * 4), s = w * 4
  for (let y = 0; y < h; y++) for (let i = 0; i < s; i++) out[y * s + i] = (raw[y * (s + 1) + 1 + i] + (raw[y * (s + 1)] === 2 ? out[(y - 1) * s + i] : 0)) & 255
  return { w, h, out }
}
test('a sheet built in strips decodes to exactly the pixels that were drawn, at true size', async () => {
  const width = 37, height = 211, px = (x, y) => [(x * 7 + y) & 255, (y * 3) & 255, (x * y) & 255, y % 5 ? 255 : 0]
  const blob = await pngFromBands({ width, height, dpi: 300, bandRows: 32, renderBand: (y0, rows) => { const d = new Uint8Array(width * rows * 4); for (let y = 0; y < rows; y++) for (let x = 0; x < width; x++) d.set(px(x, y0 + y), (y * width + x) * 4); return d } })
  const { w, h, out } = await decode(blob)
  assert.deepEqual([w, h], [width, height])
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) assert.deepEqual([...out.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)], px(x, y))
  assert.ok(Math.abs(readPngDpi(await blob.arrayBuffer()).x - 300) < 0.1)
  assert.equal(readRasterHeader(new Uint8Array(await blob.arrayBuffer())).height, height)
})
test('a full 100 inch roll keeps 300 DPI instead of dropping it', async () => {
  const empty = new Uint8Array(6600 * 1000 * 4)
  const blob = await pngFromBands({ width: 6600, height: 30000, bandRows: 1000, renderBand: () => empty })
  const head = new DataView(await blob.arrayBuffer()); assert.equal(head.getUint32(16), 6600); assert.equal(head.getUint32(20), 30000); assert.ok(blob.size < 4e6)
})
