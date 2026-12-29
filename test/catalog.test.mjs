import test from 'node:test'
import assert from 'node:assert/strict'
import { createCatalog, catalogLogins, supplierPhotoUrl, garmentType, sizeChart, inches, readSanMar } from '../lib/catalog.mjs'
import { findGarment, photoScale, bodySize } from '../public/js/shared/garments.js'
import { answer, teePixels, sanmarXml } from './fixtures/catalog/fake-suppliers.mjs'

const creds = { ss: { account: 'demo', key: 'demo-key' }, sanmar: { user: 'demo', pass: 'demo-pass', cust: '123' } }
function setup(over = {}) {
  const calls = []; let clock = Date.parse('2026-12-01T12:00:00Z')
  const c = createCatalog({ secret: 'x'.repeat(40), now: () => clock, resolver: { lookup: async () => [{ address: '8.8.8.8', family: 4 }] }, transport: async (r) => { calls.push(r); return (over.answer || answer)(r.url, r) }, ...over.opts })
  return { c, calls, tick: (ms) => { clock += ms } }
}
const code = (c) => (e) => { assert.equal(e.code, c); assert.equal(e.catalogSafe, true); assert.doesNotMatch(e.message, /demo-key|demo-pass/); return true }

test('a style number finds the right brand at both suppliers, and never shows a price', async () => {
  const { c } = setup()
  const r = await c.search({ scope: 'a', creds, q: 'Gildan 5000' })
  assert.deepEqual(r.items.map((i) => `${i.brand} ${i.style}`), ['Gildan 5000', 'Bayside 5000'])
  const s = await c.search({ scope: 'a', creds, q: 'pc61' })
  assert.deepEqual(s.items.map((i) => [i.supplier, i.id, i.brand, i.title]), [['sanmar', 'PC61', 'Port & Company', 'Port & Company - Essential Tee']])
  const st = await c.style({ scope: 'a', creds, supplier: 'ss', id: '16' })
  assert.doesNotMatch(JSON.stringify([r, s, st]), /1\.23|9\.87|price/i)
})

test('a style lists each color once, with sizes in order, both sides, and the size chart', async () => {
  const { c } = setup(), s = await c.style({ scope: 'a', creds, supplier: 'ss', id: '16' })
  assert.equal(s.type, 'tee'); assert.deepEqual(s.colors.map((x) => x.name), ['Black', 'White', 'Navy', 'Red'])
  assert.deepEqual(s.colors[0].sizes, ['S', 'M', 'L']); assert.equal(s.colors[2].hex, '#1f2a44')
  assert.deepEqual(s.colors[0].views.map((v) => v.view), ['front', 'back']); assert.deepEqual(s.colors[3].views.map((v) => v.view), ['front'])
  assert.deepEqual(s.chart, { width: { L: 22, S: 18 }, length: { L: 30 } })
  const m = await c.style({ scope: 'a', creds, supplier: 'sanmar', id: 'PC61' })
  assert.deepEqual(m.colors.map((x) => x.name), ['Jet Black', 'Red & White']); assert.deepEqual(m.colors[0].views.map((v) => v.view), ['front', 'back'])
})

test('S&S still works if it refuses the short list of columns', async () => {
  const { c, calls } = setup({ answer: (u, r) => (/fields=/.test(u) ? { status: 400, body: Buffer.from('{}') } : answer(u, r)) })
  assert.equal((await c.style({ scope: 'a', creds, supplier: 'ss', id: '16' })).colors.length, 4); assert.ok(calls.some((x) => /fields=/.test(x.url)))
})

test('photos come back large when there is one, and medium when there is not', async () => {
  const { c, calls } = setup(), s = await c.style({ scope: 'a', creds, supplier: 'ss', id: '16' })
  const get = async (i) => { calls.length = 0; const r = await c.photo({ scope: 'a', token: s.colors[i].views[0].photo }); assert.equal(r.mime, 'image/png'); return calls.map((x) => x.url.split('/').pop()) }
  assert.deepEqual(await get(0), ['0_f_fl.png']); assert.deepEqual(await get(3), ['3_f_fl.png', '3_f_fm.png'])
  assert.ok(calls.every((x) => !x.headers.Authorization), 'the shop login never goes to an image host')
})

test('a photo link only works for the shop it was made for, unchanged, and for a while', async () => {
  const { c, tick } = setup(), s = await c.style({ scope: 'a', creds, supplier: 'ss', id: '16' }), t = s.colors[0].views[0].photo
  await assert.rejects(c.photo({ scope: 'b', token: t }), code('catalog_photo_expired'))
  await assert.rejects(c.photo({ scope: 'a', token: `${t.slice(0, -2)}xx` }), code('catalog_photo_expired'))
  await assert.rejects(c.photo({ scope: 'a', token: 'http://127.0.0.1/' }), code('catalog_photo_expired'))
  tick(14 * 3600e3); await assert.rejects(c.photo({ scope: 'a', token: t }), code('catalog_photo_expired'))
})

test('only the suppliers\' own picture hosts are ever contacted', async () => {
  assert.equal(supplierPhotoUrl('ss', 'Images/Color/1_f_fm.jpg'), 'https://www.ssactivewear.com/Images/Color/1_f_fm.jpg')
  assert.equal(supplierPhotoUrl('sanmar', 'http://cdnm.sanmar.com/a/b.jpg'), 'https://cdnm.sanmar.com/a/b.jpg')
  for (const [s, u] of [['ss', 'https://evil.example/a.jpg'], ['ss', '//evil.example/a.jpg'], ['sanmar', 'https://cdnm.sanmar.com.evil.example/a.jpg'], ['sanmar', 'https://ws.sanmar.com:8080/a.jpg'], ['sanmar', 'https://u:p@cdnm.sanmar.com/a.jpg'], ['sanmar', 'file:///etc/passwd'], ['ss', 'Images/a.svg'], ['ss', '']]) assert.equal(supplierPhotoUrl(s, u), null, u)
  const { c, calls } = setup({ opts: { resolver: { lookup: async () => [{ address: '10.0.0.5', family: 4 }] } } })
  await assert.rejects(c.search({ scope: 'a', creds, q: 'Gildan 5000' }), code('catalog_address')); assert.equal(calls.length, 0)
})

test('a refused login says so for that supplier and still shows the other one', async () => {
  const { c } = setup(), bad = { ...creds, sanmar: { ...creds.sanmar, pass: 'nope' } }
  const r = await c.search({ scope: 'a', creds: bad, q: 'Gildan 5000' })
  assert.equal(r.items.length, 2); assert.deepEqual(r.errors.map((e) => e.code), ['catalog_login'])
  await assert.rejects(c.search({ scope: 'a', creds: { ss: null, sanmar: bad.sanmar }, q: 'PC61' }), code('catalog_login'))
  const none = await c.search({ scope: 'a', creds: { ss: null, sanmar: creds.sanmar }, q: 'ZZ999' }); assert.deepEqual(none.items, []); assert.deepEqual(none.errors, [])
  await assert.rejects(c.search({ scope: 'a', creds: { ss: null, sanmar: { ...creds.sanmar, cust: '' } }, q: 'PC61' }), code('catalog_customer'))
})

test('answers are reused, but never across shops or a changed login', async () => {
  const { c, calls } = setup()
  await c.search({ scope: 'a', creds, q: 'PC61' }); const n = calls.length
  await c.search({ scope: 'a', creds, q: 'PC61' }); assert.equal(calls.length, n)
  await c.search({ scope: 'b', creds, q: 'PC61' }); assert.equal(calls.length, n * 2)
  await assert.rejects(c.search({ scope: 'a', creds: { ss: null, sanmar: { ...creds.sanmar, pass: 'other' } }, q: 'PC61' }), code('catalog_login'))
})

test('SanMar replies are read as they arrive, wherever they are cut, and a cut-off one is refused', async () => {
  const whole = Buffer.from(sanmarXml('PC61', ['Jet Black', 'Café & Crème']))
  for (const n of [1, 7, 1000]) {
    const r = await readSanMar((async function* () { for (let i = 0; i < whole.length; i += n) yield whole.subarray(i, i + n) })())
    assert.deepEqual(r.colors.map((x) => [x.name, x.sizes.join()]), [['Jet Black', 'S,M,L'], ['Café & Crème', 'S,M,L']])
  }
  await assert.rejects(readSanMar([whole.subarray(0, whole.length - 200)]), code('catalog_cut_off'))
})

test('a shared server never lends one shop the login that prices another', () => {
  const env = { SS_ACCOUNT: 'house', SS_API_KEY: 'k', CATALOG_SS_ACCOUNT: 'look', CATALOG_SS_API_KEY: 'k2' }
  assert.equal(catalogLogins({ ss_account: 'mine', ss_api_key: 'z' }, env, { sharedServer: true }).ss.account, 'mine')
  assert.equal(catalogLogins({}, env, { sharedServer: true }).ss.account, 'look')
  assert.equal(catalogLogins({}, env).ss.account, 'house'); assert.equal(catalogLogins({}, {}).ss, null)
})

test('garment types and size charts read the way suppliers write them', () => {
  assert.deepEqual(['T-Shirts Heavy Cotton', 'Fleece Hooded Sweatshirt', 'Headwear Trucker Cap', 'Bags Canvas Tote', 'Polo'].map(garmentType), ['tee', 'hoodie', 'cap', 'tote', 'tee'])
  assert.deepEqual(['20', '20 1/2', '20-1/4"', '', 'n/a'].map(inches), [20, 20.5, 20.25, null, null])
  assert.deepEqual(sizeChart([{ sizeName: 'L', specName: 'Chest', value: '44' }, { sizeName: 'M', specName: 'Chest Width (Laid Flat)', value: '20' }]).width, { L: 22, M: 20 })
})

test('the print scale comes from the garment in the photo, not the size of the photo', () => {
  const size = bodySize('tee', { width: { S: 18, L: 22 }, length: { L: 30 } })
  assert.deepEqual([size.width, size.size, size.listed], [22, 'L', true])
  for (const rgb of [[37, 40, 42], [250, 250, 250], [200, 16, 46]]) {
    const img = teePixels(rgb), f = findGarment(img), s = photoScale(f, 'tee', size, img.width, img.height)
    assert.ok(Math.abs(s.ppi - 20) < 0.3, `${rgb}: ${s.ppi}`); assert.equal(s.sure, true); assert.ok(Math.abs(s.x - 400) <= 1); assert.ok(Math.abs(s.y - 60) <= 1)
  }
  assert.equal(findGarment(teePixels([200, 16, 46])).hex, '#c8102e')
  const blank = { width: 50, height: 50, data: new Uint8ClampedArray(10000).fill(255) }
  assert.equal(findGarment(blank), null); assert.equal(photoScale(null, 'tee', size, 50, 50).sure, false)
})
