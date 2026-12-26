/**
 * Real blanks from the shop's own suppliers: search a style, list its colors, show its photos.
 *
 * S&S Activewear   REST v2     /styles/?search=  ->  /products/?styleid=  +  /specs/?style=
 * SanMar           SOAP        getProductInfoByStyleColorSize (by style number only)
 *
 * No prices leave this module, so nothing here can show one shop's rate card to anyone.
 * Supplier photos are not CORS-readable, so the browser gets them through this server. A photo is
 * asked for by a signed token rather than a URL, and only these two suppliers' image hosts are ever
 * contacted, so the route cannot be used to fetch anything else.
 */
import crypto from 'node:crypto'
import dns from 'node:dns/promises'
import https from 'node:https'
import { pinnedLookupFor } from './webhook.mjs'
import { isPublicCatalogAddress } from './catalog-media.mjs'
import { readRasterHeader, MOCKUP_LIMITS } from '../public/js/shared/raster-header.js'
import { parseGarmentText, ssStyleHitScore } from './suppliers.mjs'

const SS_API = 'https://api.ssactivewear.com/v2'
const SANMAR_API = 'https://ws.sanmar.com:8080/SanMarWebService/SanMarProductInfoServicePort'
const LIMITS = { jsonBytes: 12e6, soapBytes: 40e6, photoBytes: 10 * 1024 * 1024, timeoutMs: 20000, active: 24, perShop: 6, waitMs: 8000, cache: 80, cacheMs: 15 * 60e3, tokenMs: 12 * 3600e3 }
const SS_VIEWS = [['front', 'Front', 'colorFrontImage'], ['back', 'Back', 'colorBackImage'], ['model_front', 'Front, worn', 'colorOnModelFrontImage'], ['model_back', 'Back, worn', 'colorOnModelBackImage']]
const SM_VIEWS = [['front', 'Front', 'frontFlat'], ['back', 'Back', 'backFlat'], ['model_front', 'Front, worn', 'frontModel'], ['model_back', 'Back, worn', 'backModel'], ['model_front', 'Front, worn', 'colorProductImage']]
export const SUPPLIERS = { ss: 'S&S Activewear', sanmar: 'SanMar' }

const fail = (code, message, status = 400) => Object.assign(new Error(message), { code, status, catalogSafe: true })
const text = (v, max = 160) => String(v ?? '').replace(/<[^>]*>/g, ' ').replace(/[\x00-\x1f\s]+/g, ' ').trim().slice(0, max)

/** Only the two suppliers' own picture hosts, only pictures, always https. Anything else is null. */
export function supplierPhotoUrl(supplier, raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 600 || /[\\\x00-\x1f]/.test(raw)) return null
  let u
  try { u = new URL(raw.trim(), supplier === 'ss' ? 'https://www.ssactivewear.com/' : undefined) } catch { return null }
  if (u.protocol === 'http:' && !u.port) u.protocol = 'https:'
  const host = supplier === 'ss' ? /^(www|cdn)\.ssactivewear\.com$/ : /^cdn[a-z]?\.sanmar\.com$/
  if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash || !host.test(u.hostname) || !/\.(jpe?g|png|webp)$/i.test(u.pathname)) return null
  u.search = ''
  return u.href
}

/** What kind of blank it is, which decides where prints go and how its photo is measured. */
export function garmentType(words) {
  const s = ` ${String(words || '').toLowerCase()} `
  if (/\b(caps?|hats?|beanies?|headwear|visors?|truckers?|snapbacks?|knit cap)\b/.test(s)) return 'cap'
  if (/\b(totes?|bags?|backpacks?|duffels?|drawstring)\b/.test(s)) return 'tote'
  if (/\b(hood(ed|ie|ies)?|sweatshirts?|fleece|crewnecks?|jackets?|pullovers?|quarter-zip|full-zip)\b/.test(s)) return 'hoodie'
  return 'tee'
}

/** "20", "20.5", "20 1/2" and '20 1/2"' all mean inches. */
export function inches(v) {
  const m = String(v ?? '').trim().match(/^(\d+(?:\.\d+)?)?(?:[\s-]*(\d+)\/(\d+))?\s*(?:"|in\b|inches)?/i)
  if (!m || (!m[1] && !m[2])) return null
  const n = Number(m[1] || 0) + (Number(m[3]) ? Number(m[2]) / Number(m[3]) : 0)
  return n > 0 ? n : null
}

/** Flat body width and length by size, from S&S's own size chart. */
export function sizeChart(rows) {
  const width = {}, length = {}
  for (const r of Array.isArray(rows) ? rows : []) {
    const size = text(r?.sizeName, 20), name = text(r?.specName, 80).toLowerCase(), n = inches(r?.value)
    if (!size || !n) continue
    if (/sleeve|neck|shoulder|cuff|hem|pocket/.test(name)) continue
    if (/width|chest/.test(name)) {
      // A chest is sometimes given all the way around. Laid flat it is half of that.
      const w = /width|flat/.test(name) || n < 32 ? n : n / 2
      if (w >= 8 && w <= 45) width[size] ??= w
    } else if (/length/.test(name) && n >= 10 && n <= 50) length[size] ??= n
  }
  return { width, length }
}

const xmlText = (s) => String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, +n))).replace(/&amp;/g, '&')
const tag = (xml, name) => { const m = xml.match(new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`)); return m ? xmlText(m[1]).trim() : '' }
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * SanMar answers with one block per color and size, several megabytes for a popular tee. Read it as
 * it arrives and keep one entry per color, instead of holding the whole reply.
 */
export async function readSanMar(body) {
  const colors = new Map(), dec = new TextDecoder()
  let buf = '', head = null, bytes = 0, error = '', done = false
  const take = () => {
    let end
    while ((end = buf.search(/<\/(?:\w+:)?listResponse>/)) >= 0) {
      const start = buf.search(/<(?:\w+:)?listResponse>/), close = buf.indexOf('>', end) + 1
      if (close === 0) return
      if (start >= 0 && start < end) row(buf.slice(start, end))
      buf = buf.slice(close)
    }
  }
  const row = (x) => {
    head ??= { brand: text(tag(x, 'brandName'), 80), style: text(tag(x, 'style'), 40), title: text(tag(x, 'productTitle'), 200), category: text(tag(x, 'category'), 80) }
    const color = text(tag(x, 'color') || tag(x, 'catalogColor'), 80), size = text(tag(x, 'size'), 20)
    if (!color) return
    let c = colors.get(color)
    if (!c) {
      if (colors.size >= 200) return
      c = { name: color, hex: '', swatch: supplierPhotoUrl('sanmar', tag(x, 'colorSquareImage')) || supplierPhotoUrl('sanmar', tag(x, 'colorSwatchImage')), sizes: [], views: [] }
      for (const [view, label, field] of SM_VIEWS) { const url = supplierPhotoUrl('sanmar', tag(x, field)); if (url && !c.views.some((v) => v.view === view)) c.views.push({ view, label, url }) }
      colors.set(color, c)
    }
    if (size && c.sizes.length < 30 && !c.sizes.includes(size)) c.sizes.push(size)
  }
  for await (const chunk of body) {
    bytes += chunk.length
    if (bytes > LIMITS.soapBytes) throw fail('catalog_too_large', 'SanMar sent more than this can read for one style.', 502)
    buf += dec.decode(chunk, { stream: true })
    if (!head && !error && /<(?:\w+:)?errorOccur+ed>\s*true/i.test(buf)) error = text(tag(buf, 'message'), 200) || 'refused'
    if (/<(?:\w+:)?faultstring>/i.test(buf)) error ||= 'fault'
    take()
    if (buf.length > 2e6) throw fail('catalog_unreadable', 'SanMar sent a reply this could not read.', 502)
    if (/<\/(?:\w+:)?Envelope>/.test(buf)) done = true
  }
  error ||= !head ? text(tag(buf, 'message'), 200) : ''
  if (!done) throw fail('catalog_cut_off', 'SanMar stopped partway through. Try again.', 502)
  return { head, error, colors: [...colors.values()] }
}

function send({ url, method, headers, body, lookup, signal }) {
  return new Promise((ok, no) => {
    const req = https.request(url, { method, headers, lookup, signal, agent: false, maxHeaderSize: 16384 }, (res) => ok({ status: res.statusCode, headers: res.headers, body: res }))
    req.once('error', no); req.end(body)
  })
}

/**
 * Whose login to use: the shop's own, or the one the server's owner set aside for looking at garments
 * (CATALOG_*). That second one is kept apart from SS_ACCOUNT and SANMAR_USER on purpose. Those price
 * quotes, and one shop must never be quoted from another's rate card.
 */
export function catalogLogins(settings, env = process.env, { sharedServer = false } = {}) {
  const v = (x) => String(x || '').trim(), own = (key, name) => v(settings?.[key]) || (sharedServer ? '' : v(env[name]))
  const ss = { account: own('ss_account', 'SS_ACCOUNT'), key: own('ss_api_key', 'SS_API_KEY') }
  const sm = { user: own('sanmar_user', 'SANMAR_USER'), pass: own('sanmar_pass', 'SANMAR_PASS'), cust: own('sanmar_cust', 'SANMAR_CUST') }
  const ss2 = { account: v(env.CATALOG_SS_ACCOUNT), key: v(env.CATALOG_SS_API_KEY) }, sm2 = { user: v(env.CATALOG_SANMAR_USER), pass: v(env.CATALOG_SANMAR_PASS), cust: v(env.CATALOG_SANMAR_CUST) }
  return { ss: ss.account && ss.key ? ss : ss2.account && ss2.key ? ss2 : null, sanmar: sm.user && sm.pass ? sm : sm2.user && sm2.pass ? sm2 : null }
}

export function createCatalog({ secret, transport = send, resolver = dns, now = Date.now } = {}) {
  if (Buffer.byteLength(secret || '') < 32) throw new Error('The catalog needs a signing secret of at least 32 bytes')
  const cache = new Map(), busy = new Map()
  let active = 0

  async function call(scope, url, { method = 'GET', headers = {}, body, supplier }, read) {
    // A page of thumbnails asks for more at once than is polite to a supplier, so they take turns.
    for (const until = Date.now() + LIMITS.waitMs; active >= LIMITS.active || (busy.get(scope) || 0) >= LIMITS.perShop;) {
      if (Date.now() > until) throw fail('catalog_busy', 'The catalog is busy. Try again in a moment.', 429)
      await new Promise((ok) => setTimeout(ok, 40))
    }
    active++; busy.set(scope, (busy.get(scope) || 0) + 1)
    const ctl = new AbortController(), name = SUPPLIERS[supplier]
    let timer, res
    const late = new Promise((_, no) => { timer = setTimeout(() => { ctl.abort(); res?.body?.destroy?.(); no(fail('catalog_timeout', `${name} took too long to answer. Try again.`, 504)) }, LIMITS.timeoutMs) })
    const work = (async () => {
      const found = await resolver.lookup(new URL(url).hostname, { all: true })
      if (!found?.length || found.some((r) => !isPublicCatalogAddress(r.address))) throw fail('catalog_address', `${name} could not be reached.`, 502)
      res = await transport({ url, method, body, headers: { 'Accept-Encoding': 'identity', ...headers }, lookup: pinnedLookupFor(found[0].address), signal: ctl.signal })
      const s = Number(res.status)
      if (s === 401 || s === 403) throw fail('catalog_login', `${name} did not accept this login. Check it in Settings.`, 422)
      if (s === 404) throw fail('catalog_missing', `${name} does not have that one.`, 404)
      // SanMar reports a refused login as a SOAP fault with a 500, so its body is still worth reading.
      if (!(s >= 200 && s < 300) && !(supplier === 'sanmar' && method === 'POST' && s === 500)) throw fail('catalog_down', `${name} could not answer just now. Try again.`, 502)
      return read(res)
    })()
    work.catch(() => {})
    try { return await Promise.race([work, late]) } catch (e) {
      ctl.abort(); res?.body?.destroy?.()
      throw e?.catalogSafe ? e : fail('catalog_down', `${name} could not be reached. Try again.`, 502)
    } finally { clearTimeout(timer); active--; const n = busy.get(scope) - 1; if (n) busy.set(scope, n); else busy.delete(scope) }
  }
  const collect = (max) => async (res) => {
    const parts = []; let n = 0
    for await (const c of Buffer.isBuffer(res.body) ? [res.body] : res.body) { n += c.length; if (n > max) throw fail('catalog_too_large', 'That is larger than this can open.', 413); parts.push(c) }
    return Buffer.concat(parts)
  }
  // Answers are kept per shop and per login, so changing a login never shows the old one's results.
  const remember = async (scope, creds, key, make) => {
    const id = crypto.createHash('sha256').update(JSON.stringify([scope, creds, key])).digest('hex'), hit = cache.get(id)
    if (hit && hit.exp > now()) { cache.delete(id); cache.set(id, hit); return hit.value }
    const value = make(); cache.set(id, { value, exp: now() + LIMITS.cacheMs })
    while (cache.size > LIMITS.cache) cache.delete(cache.keys().next().value)
    try { return await value } catch (e) { if (cache.get(id)?.value === value) cache.delete(id); throw e }
  }

  const ssGet = (scope, c, path) => remember(scope, c, path, async () => {
    const buf = await call(scope, SS_API + path, { supplier: 'ss', headers: { Accept: 'application/json', Authorization: `Basic ${Buffer.from(`${c.account}:${c.key}`).toString('base64')}` } }, collect(LIMITS.jsonBytes)).catch((e) => { if (e.code === 'catalog_missing') return Buffer.from('[]'); throw e })
    let rows; try { rows = JSON.parse(buf.toString('utf8')) } catch { rows = null }
    if (!Array.isArray(rows)) throw fail('catalog_unreadable', 'S&S sent a reply this could not read.', 502)
    return rows
  })
  // Asking for just the columns we need makes a big style several times smaller. Take all of them if not.
  const ssRows = async (scope, c, path, fields) => {
    try { const rows = await ssGet(scope, c, path + fields); if (rows[0]?.colorName) return rows } catch (e) { if (!['catalog_down', 'catalog_unreadable'].includes(e.code)) throw e }
    return ssGet(scope, c, path)
  }
  const smStyle = (scope, c, style) => remember(scope, c, `sanmar:${style.toUpperCase()}`, async () => {
    if (!c.cust) throw fail('catalog_customer', 'Add your SanMar customer number in Settings to see SanMar garments.', 422)
    const body = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:impl="http://impl.webservice.integration.sanmar.com/"><soapenv:Header/><soapenv:Body><impl:getProductInfoByStyleColorSize><arg0><style>${esc(style)}</style></arg0><arg1><sanMarCustomerNumber>${esc(c.cust)}</sanMarCustomerNumber><sanMarUserName>${esc(c.user)}</sanMarUserName><sanMarUserPassword>${esc(c.pass)}</sanMarUserPassword></arg1></impl:getProductInfoByStyleColorSize></soapenv:Body></soapenv:Envelope>`
    const r = await call(scope, SANMAR_API, { supplier: 'sanmar', method: 'POST', body, headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '""', 'Content-Length': Buffer.byteLength(body) } }, (res) => readSanMar(Buffer.isBuffer(res.body) ? [res.body] : res.body))
    if (/authenticat|password|user ?name|customer number/i.test(r.error)) throw fail('catalog_login', 'SanMar did not accept this login. Check it in Settings.', 422)
    if (r.error === 'fault') throw fail('catalog_down', 'SanMar could not answer just now. Try again.', 502)
    return r.head ? r : null
  })

  const sign = (scope, supplier, url, big = false) => {
    if (!url) return null
    // Rounded to the hour so the same photo keeps the same address and the browser can reuse it.
    const exp = Math.ceil((now() + LIMITS.tokenMs) / 3600e3) * 3600e3, p = Buffer.from(JSON.stringify([scope, supplier, url, exp, big ? 1 : 0])).toString('base64url')
    return `${p}.${crypto.createHmac('sha256', secret).update(`catalog-photo.${p}`).digest('base64url')}`
  }
  const large = (url) => url.replace(/_f[ms](\.\w+)$/i, '_fl$1')

  async function search({ scope, creds, q }) {
    q = text(q, 80)
    const { brand, style } = parseGarmentText(q), code = style || (/^[a-z]{0,5}\d{2,6}[a-z0-9]{0,5}$/i.test(q) ? q : '')
    if (q.length < 2) throw fail('catalog_query', 'Type a style number or a name, like Gildan 5000.')
    const errors = [], note = (s) => (e) => { errors.push({ supplier: s, error: e.message, code: e.code }); return [] }
    const ss = !creds.ss ? [] : (async () => {
      const hits = await ssGet(scope, creds.ss, `/styles/?search=${encodeURIComponent(code || q)}`)
      const words = q.toLowerCase().split(/\s+/)
      return hits.map((h) => ({ h, n: code ? ssStyleHitScore(h, code, brand) : words.filter((w) => `${h.brandName} ${h.styleName} ${h.title}`.toLowerCase().includes(w)).length }))
        .filter((x) => x.n > 0 && Number.isSafeInteger(Number(x.h.styleID))).sort((a, b) => b.n - a.n).slice(0, 18)
        .map(({ h, n }) => ({ supplier: 'ss', id: String(h.styleID), brand: text(h.brandName, 80), style: text(h.styleName, 40), title: text(h.title), exact: n >= 180, photo: sign(scope, 'ss', supplierPhotoUrl('ss', h.styleImage)) }))
    })().catch(note('ss'))
    const sm = !creds.sanmar || !code ? [] : (async () => {
      // SanMar numbers some brands its own way: Bella+Canvas 3001 is BC3001, Next Level 3600 is NL3600.
      const pre = /^\d/.test(code) ? { 'bella+canvas': 'BC', 'bella canvas': 'BC', bella: 'BC', 'next level': 'NL' }[brand] : ''
      const r = await smStyle(scope, creds.sanmar, (pre || '') + code)
      if (!r) return []
      const c = r.colors.find((x) => x.views.length)
      return [{ supplier: 'sanmar', id: r.head.style || code, brand: r.head.brand, style: r.head.style || code, title: r.head.title.replace(/\.\s*\S+$/, ''), exact: true, photo: sign(scope, 'sanmar', c?.views[0].url) }]
    })().catch(note('sanmar'))
    const items = (await Promise.all([ss, sm])).flat().sort((a, b) => b.exact - a.exact)
    if (!items.length && errors.length) throw fail(errors[0].code, errors.map((e) => e.error).join(' '), 422)
    return { items, errors, note: creds.sanmar && !code ? 'SanMar only looks up by style number, like PC61.' : '' }
  }

  async function style({ scope, creds, supplier, id }) {
    if (!SUPPLIERS[supplier] || !creds[supplier]) throw fail('catalog_not_connected', 'Connect that supplier in Settings first.', 422)
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(String(id || ''))) throw fail('catalog_query', 'That is not a style.')
    let out
    if (supplier === 'ss') {
      if (!/^\d+$/.test(id)) throw fail('catalog_query', 'That is not a style.')
      const [rows, specs, styles] = await Promise.all([
        ssRows(scope, creds.ss, `/products/?styleid=${id}`, `&fields=styleID,brandName,styleName,colorName,color1,colorSwatchImage,colorFrontImage,colorBackImage,colorOnModelFrontImage,colorOnModelBackImage,sizeName,sizeOrder`),
        ssGet(scope, creds.ss, `/specs/?style=${id}`).catch(() => []),
        ssGet(scope, creds.ss, `/styles/${id}`).catch(() => []),
      ])
      if (!rows.length) throw fail('catalog_missing', 'S&S does not have that one any more.', 404)
      const st = styles.find((x) => String(x.styleID) === String(id)) || {}, colors = new Map()
      for (const r of [...rows].sort((a, b) => String(a.sizeOrder || '').localeCompare(String(b.sizeOrder || '')))) {
        const name = text(r.colorName, 80); if (!name) continue
        let c = colors.get(name)
        if (!c) { c = { name, hex: /^#?[0-9a-f]{6}$/i.test(r.color1 || '') ? `#${String(r.color1).replace('#', '').toLowerCase()}` : '', swatch: supplierPhotoUrl('ss', r.colorSwatchImage), sizes: [], views: SS_VIEWS.map(([view, label, f]) => ({ view, label, url: supplierPhotoUrl('ss', r[f]) })).filter((v) => v.url) }; colors.set(name, c) }
        const size = text(r.sizeName, 20); if (size && !c.sizes.includes(size)) c.sizes.push(size)
      }
      const title = text(st.title)
      out = { brand: text(rows[0].brandName || st.brandName, 80), style: text(rows[0].styleName || st.styleName, 40), title, type: garmentType(`${st.baseCategory || ''} ${title}`), chart: sizeChart(specs), colors: [...colors.values()] }
    } else {
      const r = await smStyle(scope, creds.sanmar, id)
      if (!r) throw fail('catalog_missing', 'SanMar does not have that style.', 404)
      out = { brand: r.head.brand, style: r.head.style || id, title: r.head.title.replace(/\.\s*\S+$/, ''), type: garmentType(`${r.head.category} ${r.head.title}`), chart: { width: {}, length: {} }, colors: r.colors }
    }
    const colors = out.colors.filter((c) => c.views.length)
    if (!colors.length) throw fail('catalog_no_photos', `${SUPPLIERS[supplier]} has no color photos for this style.`, 404)
    return { supplier, supplier_name: SUPPLIERS[supplier], id: String(id), ...out, colors: colors.map((c) => ({ name: c.name, hex: c.hex, sizes: c.sizes, swatch: sign(scope, supplier, c.swatch), views: c.views.map((v) => ({ view: v.view, label: v.label, photo: sign(scope, supplier, v.url, true) })) })) }
  }

  async function photo({ scope, token }) {
    const bad = () => fail('catalog_photo_expired', 'This photo link has expired. Open the garment again.', 404)
    const m = /^([A-Za-z0-9_-]{8,2000})\.([A-Za-z0-9_-]{43})$/.exec(String(token || '')); if (!m) throw bad()
    const want = crypto.createHmac('sha256', secret).update(`catalog-photo.${m[1]}`).digest(), got = Buffer.from(m[2], 'base64url')
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) throw bad()
    const [owner, supplier, url, exp, wantsBig] = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'))
    if (owner !== scope || exp < now() || supplierPhotoUrl(supplier, url) !== url) throw bad()
    const get = (u) => call(scope, u, { supplier, headers: { Accept: 'image/jpeg, image/png, image/webp' } }, collect(LIMITS.photoBytes))
    // S&S lists medium photos and keeps a large copy beside each one. Not every photo has it.
    const big = supplier === 'ss' && wantsBig ? large(url) : url
    const bytes = await get(big).catch((e) => { if (big !== url && e.code !== 'catalog_busy') return get(url); throw e })
    let r; try { r = readRasterHeader(bytes) } catch { throw fail('catalog_photo_bad', 'The supplier did not send a photo this can open.', 502) }
    if (r.animated || r.width > MOCKUP_LIMITS.inputEdge || r.height > MOCKUP_LIMITS.inputEdge || r.width * r.height > MOCKUP_LIMITS.combinedPixels) throw fail('catalog_photo_bad', 'The supplier photo is too large to use.', 502)
    const mime = bytes[0] === 0xff ? 'image/jpeg' : bytes[0] === 0x89 ? 'image/png' : 'image/webp'
    return { bytes, mime }
  }
  return { search, style, photo }
}
