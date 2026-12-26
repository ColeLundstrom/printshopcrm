import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHttpTestServer } from './helpers/http-test-server.mjs'

test('garments need a signed-in shop, use its own login, and stay off the website until turned on', { timeout: 120000 }, async () => {
  const temp = mkdtempSync(join(tmpdir(), 'psc-catalog-')), dest = join(temp, 'demo'), server = await createHttpTestServer(), { port, base } = server
  try {
    const built = spawnSync(process.execPath, ['bin/demo.mjs', dest, String(port)], { cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 90000 })
    assert.equal(built.status, 0, built.stderr)
    // A login set aside for looking at garments, but without the switch that lets the website use it.
    const env = { ...JSON.parse(readFileSync(join(dest, 'demo-env.json'), 'utf8')), PSC_FAKE_SUPPLIERS: '1', CATALOG_SS_ACCOUNT: 'demo', CATALOG_SS_API_KEY: 'demo-key' }
    await server.start({ cwd: dest, env, args: ['--no-warnings', '--import', './bin/demo-network-guard.mjs', '--import', new URL('./fixtures/catalog/fake-suppliers.mjs', import.meta.url).href, 'server.mjs'], onOutput() {} })
    const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'dylan@example.test', password: readFileSync(join(dest, 'LOGIN.txt'), 'utf8').match(/Password: (.+)/)[1] }) })
    const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
    const get = async (path, h = { cookie }) => { const r = await fetch(base + path, { headers: h }); return { status: r.status, type: r.headers.get('content-type'), body: /json/.test(r.headers.get('content-type')) ? await r.json() : Buffer.from(await r.arrayBuffer()) } }
    assert.equal((await get('/api/garments/search?q=Gildan%205000', {})).status, 401)
    assert.deepEqual((await get('/api/embed/garments/status', {})).body, { ss: false, sanmar: false })
    assert.equal((await get('/api/embed/garments/search?q=Gildan%205000', {})).status, 422)

    const found = await get('/api/garments/search?q=Gildan%205000'); assert.equal(found.status, 200); assert.equal(found.body.items[0].brand, 'Gildan')
    const style = await get('/api/garments/style/ss/16'); assert.equal(style.body.colors.length, 4)
    const token = style.body.colors[0].views[0].photo, photo = await get(`/api/garments/photo?t=${encodeURIComponent(token)}`)
    assert.equal(photo.status, 200); assert.equal(photo.type, 'image/png'); assert.equal(photo.body.subarray(1, 4).toString(), 'PNG')
    assert.equal((await get(`/api/embed/garments/photo?t=${encodeURIComponent(token)}`, {})).status, 404, 'a shop photo link does not work on the public route')

    // The shop's own login wins over the shared one, so a wrong one is reported instead of hidden.
    const put = await fetch(base + '/api/settings', { method: 'PUT', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ ss_account: 'demo', ss_api_key: 'wrong' }) }); assert.equal(put.status, 200)
    const refused = await get('/api/garments/search?q=Gildan%205000'); assert.equal(refused.status, 422); assert.equal(refused.body.code, 'catalog_login'); assert.doesNotMatch(JSON.stringify(refused.body), /wrong|demo-key/)
  } finally { await server.close(); rmSync(temp, { recursive: true, force: true, maxRetries: 5 }) }
})
