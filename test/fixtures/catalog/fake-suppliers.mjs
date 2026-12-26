/**
 * Stand-ins for S&S and SanMar, loaded before the server with `node --import`. The replies follow the
 * field names in each supplier's published guide; the "photos" are plain shapes made here, so no
 * supplier picture is stored in this repository.
 */
import https from 'node:https'
import dns from 'node:dns/promises'
import zlib from 'node:zlib'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'

const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0 }
const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o }
/** A flat-lay tee, 20 pixels to the inch: a body 22" across and 30" long, with sleeves. */
export function teePixels(rgb, W = 800, H = 720, bg = [255, 255, 255]) {
  const data = new Uint8ClampedArray(W * H * 4).fill(255), x0 = 180, x1 = 620, y0 = 60, y1 = 660
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const body = x >= x0 && x < x1 && y >= y0 && y < y1, sleeve = y >= y0 + 30 && y < y0 + 200 && x >= x0 - 110 && x < x1 + 110, edge = body && (x < x0 + 3 || x >= x1 - 3 || y < y0 + 3 || y >= y1 - 3)
    const c = body || sleeve ? rgb.map((v) => v - (edge || (!body && (x < x0 - 106 || x >= x1 + 106 || y < y0 + 34 || y >= y0 + 196)) ? 14 : 0)) : bg, i = (y * W + x) * 4
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]
  }
  return { width: W, height: H, data }
}
export function png({ width, height, data }) {
  const raw = Buffer.alloc((width * 4 + 1) * height); for (let y = 0; y < height; y++) Buffer.from(data.buffer, y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1)
  const h = Buffer.alloc(13); h.writeUInt32BE(width, 0); h.writeUInt32BE(height, 4); h[8] = 8; h[9] = 6
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const COLORS = [['Black', '25282a', [37, 40, 42]], ['White', 'ffffff', [250, 250, 250]], ['Navy', '1f2a44', [31, 42, 68]], ['Red', 'c8102e', [200, 16, 46]]]
const row = ([name, hex], n, size, o) => ({ styleID: 16, brandName: 'Gildan', styleName: '5000', colorName: name, color1: `#${hex}`, colorSwatchImage: `Images/ColorSwatch/${n}_fm.png`, colorFrontImage: `Images/Color/${n}_f_fm.png`, colorBackImage: name === 'Red' ? '' : `Images/Color/${n}_b_fm.png`, colorOnModelFrontImage: '', colorOnModelBackImage: '', sizeName: size, sizeOrder: o, customerPrice: 1.23 })
export const SS = {
  styles: [{ styleID: 99, brandName: 'Bayside', styleName: '5000', title: 'Union Tee', baseCategory: 'T-Shirts', styleImage: 'Images/Style/99_fm.png' }, { styleID: 16, brandName: 'Gildan', styleName: '5000', title: 'Heavy Cotton™ T-Shirt', baseCategory: 'T-Shirts', styleImage: 'Images/Style/16_fm.png' }],
  products: COLORS.flatMap((c, n) => [['S', 'B1'], ['L', 'B3'], ['M', 'B2']].map(([s, o]) => row(c, n, s, o))),
  specs: [['L', 'Body Length', '30'], ['L', 'Body Width', '22'], ['S', 'Body Width', '18'], ['L', 'Sleeve Length', '8 1/2']].map(([sizeName, specName, value]) => ({ sizeName, specName, value })),
}
export const sanmarXml = (style = 'PC61', colors = ['Jet Black', 'Red & White']) => `<?xml version="1.0"?><S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body><ns2:getProductInfoByStyleColorSizeResponse xmlns:ns2="http://impl.webservice.integration.sanmar.com/"><return><errorOccured>false</errorOccured><message>Information returned successfully</message>${colors.flatMap((c, n) => ['S', 'M', 'L'].map((s) => `<listResponse><productBasicInfo><brandName>Port &amp; Company</brandName><category>T-Shirts</category><color>${c.replace('&', '&amp;')}</color><productTitle>Port &amp; Company - Essential Tee. ${style}</productTitle><size>${s}</size><style>${style}</style></productBasicInfo><productImageInfo><colorSquareImage>http://cdnm.sanmar.com/swatch/gifs/${n}.gif</colorSquareImage><colorSwatchImage>https://cdnm.sanmar.com/catalog/images/${n}sw.png</colorSwatchImage><frontFlat>http://cdnm.sanmar.com/imglib/mresjpg/${style}_${n}_flat_front.png</frontFlat><backFlat>https://cdnm.sanmar.com/imglib/mresjpg/${style}_${n}_flat_back.png</backFlat><frontModel>https://evil.example/x.png</frontModel></productImageInfo><productPriceInfo><piecePrice>9.87</piecePrice></productPriceInfo></listResponse>`)).join('')}</return></ns2:getProductInfoByStyleColorSizeResponse></S:Body></S:Envelope>`

export function answer(url, { headers = {}, body = '' } = {}) {
  const u = new URL(url), json = (v) => ({ status: 200, body: Buffer.from(JSON.stringify(v)) })
  if (u.hostname === 'api.ssactivewear.com') {
    if (headers.Authorization !== `Basic ${Buffer.from('demo:demo-key').toString('base64')}`) return { status: 401, body: Buffer.from('{}') }
    if (u.pathname.endsWith('/styles/') && u.searchParams.has('search')) return json(/5000|cotton/i.test(u.searchParams.get('search')) ? SS.styles : [])
    if (/\/styles\/\d+$/.test(u.pathname)) return json(SS.styles.filter((s) => u.pathname.endsWith(`/${s.styleID}`)))
    if (u.pathname.endsWith('/products/')) return json(u.searchParams.get('styleid') === '16' ? SS.products : [])
    if (u.pathname.endsWith('/specs/')) return json(SS.specs)
    return { status: 404, body: Buffer.from('{}') }
  }
  if (u.hostname === 'ws.sanmar.com') {
    if (!body.includes('<sanMarUserPassword>demo-pass<')) return { status: 200, body: Buffer.from('<S:Envelope xmlns:S="x"><S:Body><return><errorOccured>true</errorOccured><message>ERROR: User authentication failed</message></return></S:Body></S:Envelope>') }
    if (!/<style>pc61</i.test(body)) return { status: 200, body: Buffer.from('<S:Envelope xmlns:S="x"><S:Body><return><errorOccured>true</errorOccured><message>Invalid Style + Color + Size specified.</message></return></S:Body></S:Envelope>') }
    return { status: 200, body: Buffer.from(sanmarXml()) }
  }
  if (/_fl\.png$/.test(u.pathname) && u.pathname.includes('/3_')) return { status: 404, body: Buffer.alloc(0) }
  const n = Number(u.pathname.match(/(\d)_(?:f|b)_f|(?:PC61_)(\d)_flat/)?.slice(1).find(Boolean) ?? 0)
  return { status: 200, body: png(teePixels(COLORS[n % 4][2])) }
}
if (process.env.PSC_FAKE_SUPPLIERS === '1') {
  const real = https.request, look = dns.lookup, ours = /(ssactivewear|sanmar)\.com$/
  dns.lookup = async (h, o) => (ours.test(h) ? [{ address: '8.8.8.8', family: 4 }] : look(h, o))
  https.request = (url, opts, cb) => {
    if (!(url instanceof URL || typeof url === 'string') || !ours.test(new URL(url).hostname)) return real(url, opts, cb)
    const req = new EventEmitter()
    req.end = (body) => { const a = answer(url, { headers: opts.headers, body: String(body || '') }), res = Readable.from([a.body]); res.statusCode = a.status; res.headers = {}; setTimeout(() => cb(res), 15) }
    return req
  }
}
