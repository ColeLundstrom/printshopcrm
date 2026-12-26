/**
 * PNG writer that builds a sheet in bands. Browsers cap a canvas at about 16,384 pixels, so a
 * 22 x 100 inch roll at 300 DPI (6,600 x 30,000) could only be exported by dropping the DPI.
 * Rendering a strip at a time and compressing as it goes has no such limit and stays at 300.
 */
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
function crc(...parts) { let c = 0xffffffff; for (const p of parts) for (let i = 0; i < p.length; i++) c = TABLE[(c ^ p[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const u32 = (n) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n])
function chunk(type, data) { const t = new TextEncoder().encode(type); return [u32(data.length), t, data, u32(crc(t, data))] }

/**
 * @param renderBand (y, rows) => RGBA bytes for those rows (width * rows * 4), or a promise of them
 * @returns {Promise<Blob>} a PNG with its real print size recorded
 */
export async function pngFromBands({ width, height, dpi = 300, bandRows = 512, renderBand, onProgress = () => {} }) {
  if (!(width > 0 && height > 0) || width > 60000 || height > 300000) throw new Error('That sheet size is not possible.')
  if (typeof CompressionStream !== 'function') throw new Error('This browser is too old to build a sheet. Update it and try again.')
  const ihdr = new Uint8Array(13); ihdr.set(u32(width)); ihdr.set(u32(height), 4); ihdr.set([8, 6, 0, 0, 0], 8)
  const phys = new Uint8Array(9), ppm = Math.round(dpi / 0.0254); phys.set(u32(ppm)); phys.set(u32(ppm), 4); phys[8] = 1
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...chunk('IHDR', ihdr), ...chunk('pHYs', phys)]
  const z = new CompressionStream('deflate'), writer = z.writable.getWriter()
  const drained = (async () => { const r = z.readable.getReader(); for (;;) { const { done, value } = await r.read(); if (done) return; parts.push(...chunk('IDAT', value)) } })()
  try {
    for (let y = 0; y < height; y += bandRows) {
      const rows = Math.min(bandRows, height - y), rgba = await renderBand(y, rows), stride = width * 4
      if (rgba.length !== stride * rows) throw new Error('A strip of the sheet came back the wrong size.')
      const raw = new Uint8Array((stride + 1) * rows)
      // Filter 2 (each row minus the one above) shrinks flat art and empty film to almost nothing.
      for (let r = 0; r < rows; r++) {
        const o = r * (stride + 1), s = r * stride
        if (r === 0) { raw[o] = 0; raw.set(rgba.subarray(s, s + stride), o + 1) }
        else { raw[o] = 2; for (let i = 0; i < stride; i++) raw[o + 1 + i] = rgba[s + i] - rgba[s - stride + i] }
      }
      await writer.write(raw)
      onProgress(Math.min(1, (y + rows) / height))
    }
    await writer.close()
  } catch (e) { writer.abort(e).catch(() => {}); drained.catch(() => {}); throw e }
  await drained
  parts.push(...chunk('IEND', new Uint8Array(0)))
  return new Blob(parts, { type: 'image/png' })
}
