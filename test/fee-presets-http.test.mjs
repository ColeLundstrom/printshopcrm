import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHttpTestServer } from './helpers/http-test-server.mjs'
import { setMoneyDigits } from '../public/js/shared/pricing.js'
import { feeLineSnapshot, pricePercentageFees, raiseWithFees } from '../public/js/shared/fee-presets.js'
import { updateFeePreset } from '../lib/fee-presets.mjs'

test('percentage fees include sized work, never other fees, and round once in shop currency', () => {
  const gross = feeLineSnapshot({ kind: 'percent', rate: 12.5, minimum: 0, after_discounts: false })
  const net = { ...gross, fee_rule: { ...gross.fee_rule, after_discounts: true } }
  const lines = [{ sizes: { M: 1, '2XL': 1 }, unit_price: 10.02, size_upcharges: { '2XL': 2 } },
    { qty: 1, unit_price: 500 }, { qty: 1, unit_price: -10 }, gross, net]
  assert.deepEqual(pricePercentageFees(lines).map(f => [f.base, f.amount]), [[22.04, 2.76], [12.04, 1.51]])
  const rush = { ...gross, fee_rule: { rate: 15, minimum: 25, after_discounts: true } }
  assert.equal(pricePercentageFees([rush])[0].amount, 0)
  assert.equal(pricePercentageFees([{ sizes: { S: 1 }, unit_price: 5 }, lines[2], rush])[0].amount, 0)
  const underpriced = [{ sizes: { S: 10 }, unit_price: 10 }, { ...rush, unit_price: 25 }]
  const raised = raiseWithFees(underpriced, 230, {})
  assert.equal(raised.changes[0].to, 20, 'Target includes the fee rising above its minimum')
  assert.equal(underpriced[1].unit_price, 25, 'Preview leaves the quote untouched')
  const decorated = { sizes: { M: 10 }, decoration_pricing: { version: 1, garment_price: 10,
    locations: [{ location: 'Sleeve', method: 'DTF', unit: 'piece', price: 2 },
      { location: 'Front', method: 'Embroidery', unit: 'flat', price: 40 }] } }
  assert.equal(pricePercentageFees([decorated, gross])[0].amount, 20)
  try {
    setMoneyDigits(0)
    assert.equal(pricePercentageFees([{ sizes: { M: 1 }, unit_price: 100 }, gross])[0].amount, 13)
  } finally { setMoneyDigits(2) }
})

test('archiving a fee after a currency change does not round its saved price', () => {
  const old = { id: 1, name: 'Setup', description: '', amount: 25.5, taxable: false, archived: false }
  assert.equal(updateFeePreset([old], 1, { archived: true }, 0).amount, 25.5)
  assert.throws(() => updateFeePreset([old], 1, { amount: 25.5 }, 0), /decimal places/)
})

test('saved flat and percentage fees are tenant-owned, manager-edited and copied into immutable invoice prices', { timeout: 120000 }, async () => {
  const temp = mkdtempSync(join(tmpdir(), 'psc-fees-')), dest = join(temp, 'demo'), server = await createHttpTestServer()
  let db, control
  try {
    const built = spawnSync(process.execPath, ['bin/demo.mjs', dest, String(server.port)], { cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 90000 })
    assert.equal(built.status, 0, built.stderr)
    const env = JSON.parse(readFileSync(join(dest, 'demo-env.json'), 'utf8')); env.PSC_TICK_MS = '3600000'
    const slug = readdirSync(join(dest, 'data/tenants'))[0]
    db = new DatabaseSync(join(dest, 'data/tenants', slug, 'printshop.db'))
    control = new DatabaseSync(join(dest, 'data/control.db'))
    db.exec('PRAGMA busy_timeout=5000'); control.exec('PRAGMA busy_timeout=5000')
    const owner = control.prepare('SELECT * FROM members LIMIT 1').get()
    const session = control.prepare("INSERT INTO sessions(token,tenant_id,member_id,expires_at) VALUES(?,?,?,datetime('now','+1 hour'))")
    session.run('fees-owner', owner.tenant_id, owner.id)
    for (const role of ['staff', 'manager']) {
      const id = Number(control.prepare('INSERT INTO members(tenant_id,name,email,password_hash,role,status) VALUES(?,?,?,?,?,?)')
        .run(owner.tenant_id, role, `fees-${role}@example.test`, owner.password_hash, role, 'active').lastInsertRowid)
      session.run(`fees-${role}`, owner.tenant_id, id)
    }
    const other = spawnSync(process.execPath, ['--no-warnings', '--import', './bin/demo-network-guard.mjs', '--input-type=module', '-e',
      "const t=await import('./lib/tenants.mjs');const x=await t.createTenant({shop_name:'Other fee shop',owner_email:'fees-other@example.test',password:'fixture-password-123'});t.createSession(x.id,t.firstOwnerId(x.id));"],
    { cwd: dest, env, encoding: 'utf8', timeout: 30000 })
    assert.equal(other.status, 0, other.stderr)
    const otherToken = control.prepare('SELECT token FROM sessions WHERE tenant_id!=? LIMIT 1').get(owner.tenant_id).token
    await server.start({ cwd: dest, env, args: ['--no-warnings', '--import', './bin/demo-network-guard.mjs', 'server.mjs'] })
    const req = async (path, body, token = 'fees-owner', method = body === undefined ? 'GET' : 'POST') => {
      const r = await fetch(server.base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { cookie: 'psc_session=' + token } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000) })
      return { status: r.status, body: await r.json() }
    }
    // Rehearse an older tenant with no setting row. The normal seed may add only an empty default.
    db.prepare("DELETE FROM settings WHERE key='fee_presets'").run()
    const settingsBefore = JSON.stringify(db.prepare("SELECT key,value FROM settings WHERE key!='fee_presets' ORDER BY key").all())
    assert.deepEqual((await req('/api/fee-presets')).body.items, [])
    assert.equal(JSON.stringify(db.prepare("SELECT key,value FROM settings WHERE key!='fee_presets' ORDER BY key").all()), settingsBefore)
    assert.equal((await req('/api/fee-presets', undefined, null)).status, 401)
    assert.equal((await req('/api/fee-presets', undefined, 'fees-staff')).status, 200)
    assert.equal((await req('/api/fee-presets', { name: 'Setup', amount: 25 }, 'fees-staff')).status, 403)
    assert.equal((await req('/api/settings', { fee_presets: '[{"id":99,"name":"Injected"}]' }, 'fees-manager', 'PUT')).status, 200)
    assert.deepEqual((await req('/api/fee-presets')).body.items, [], 'General settings cannot bypass preset validation')

    const created = await req('/api/fee-presets', { name: 'Screen setup', description: 'One screen', amount: 25, taxable: false }, 'fees-manager')
    assert.equal(created.status, 201, JSON.stringify(created.body))
    const preset = created.body.preset
    assert.equal(preset.id, 1)
    assert.deepEqual((await req('/api/fee-presets', undefined, 'fees-staff')).body.items, [preset])
    const beforeBad = db.prepare("SELECT value FROM settings WHERE key='fee_presets'").get().value
    for (const amount of ['', null, -1, 1.234, '1e400', 'oops', 1_000_001])
      assert.equal((await req('/api/fee-presets', { name: 'Invalid fee', amount })).status, 400, String(amount))
    assert.equal((await req('/api/fee-presets', { name: 'screen SETUP', amount: 10 })).status, 400)
    assert.equal((await req('/api/fee-presets', { name: { value: 'Injected' }, amount: 10 })).status, 400)
    assert.equal((await req('/api/fee-presets', { name: 'Other', amount: 10, taxable: 'false' })).status, 400)
    assert.equal(db.prepare("SELECT value FROM settings WHERE key='fee_presets'").get().value, beforeBad)

    const customer = await req('/api/contacts', { name: 'Synthetic buyer', email: 'fee-buyer@example.test' })
    assert.equal(customer.status, 200)
    const line = feeLineSnapshot(preset)
    const quote = await req('/api/estimates', { contact_id: customer.body.id, items: [
      { description: 'Printed shirts', decoration: 'Screen Print', sizes: { M: 12 }, unit_price: 15, taxable: true }, line,
    ], tax_rate: 0 })
    assert.equal(quote.status, 200, JSON.stringify(quote.body))
    assert.equal(quote.body.subtotal, 205)
    assert.deepEqual(quote.body.items[1], line)
    const quoteStored = db.prepare('SELECT items,subtotal,total FROM estimates WHERE id=?').get(quote.body.id)
    const edited = await req(`/api/fee-presets/${preset.id}`, { amount: 37, description: 'New price' }, 'fees-manager', 'PUT')
    assert.equal(edited.status, 200)
    assert.equal(edited.body.preset.amount, 37)
    assert.equal((await req(`/api/fee-presets/${preset.id}`, { archived: true }, 'fees-manager', 'PUT')).status, 200)
    assert.deepEqual((await req('/api/fee-presets', undefined, 'fees-staff')).body.items, [], 'Staff cannot pick archived fees')
    assert.equal((await req('/api/fee-presets')).body.items[0].archived, true, 'Manager can restore it')
    assert.deepEqual(db.prepare('SELECT items,subtotal,total FROM estimates WHERE id=?').get(quote.body.id), quoteStored,
      'Editing or archiving a preset never changes an existing quote')
    const converted = await req(`/api/estimates/${quote.body.id}/convert`, { title: 'Fee snapshot job' })
    assert.equal(converted.status, 200, JSON.stringify(converted.body))
    const invoice = await req(`/api/invoices/${converted.body.invoice_id}`)
    assert.equal(invoice.status, 200)
    assert.equal(invoice.body.items[1].unit_price, 25, 'Invoice inherits the original fee amount')
    assert.equal(invoice.body.amount_due, quote.body.total)

    // Rehearse adding percent pricing alongside an existing flat fee and issued invoice.
    const existingInvoice = db.prepare('SELECT * FROM invoices WHERE id=?').get(converted.body.invoice_id)
    const oldPreset = (await req('/api/fee-presets')).body.items[0]
    const rule = { kind: 'percent', name: 'Rush', rate: 15, minimum: 25, taxable: true, after_discounts: true }
    for (const bad of [{ rate: 0 }, { rate: 100.01 }, { rate: 1.123 }, { rate: true }, { minimum: -1 },
      { minimum: '' }, { minimum: 1.123 }, { amount: 10 }, { after_discounts: 'false' }]) {
      assert.equal((await req('/api/fee-presets', { ...rule, ...bad })).status, 400)
    }
    assert.equal((await req('/api/fee-presets', rule, 'fees-staff')).status, 403)
    const saved = await req('/api/fee-presets', rule, 'fees-manager')
    assert.equal(saved.status, 201)
    const fee = saved.body.preset
    assert.deepEqual((await req('/api/fee-presets', undefined, otherToken)).body.items, [])
    const rush = { ...feeLineSnapshot(fee), unit_price: 30 }
    const work = { description: 'Batch', sizes: { M: 22 }, unit_price: 10, taxable: true }
    const discount = { description: 'Discount', qty: 1, unit_price: -20, taxable: true }
    const input = { contact_id: customer.body.id, tax_rate: 10, items: [work, discount, line, rush] }
    for (const bad of [{ unit_price: 33 }, { qty: 2 }, { sizes: { M: 2 } }, { fee_rule: { ...rush.fee_rule, rate: -15 } }]) {
      const response = await req('/api/estimates', { ...input, items: [work, discount, line, { ...rush, ...bad }] })
      assert.equal(response.body.code, 'invalid_percentage_fee')
    }
    const order = await req('/api/estimates', input, 'fees-staff')
    assert.equal(order.status, 200, JSON.stringify(order.body))
    assert.equal(order.body.subtotal, 255)
    assert.equal(order.body.tax, 23)
    assert.equal(order.body.total, 278)
    const url = '/api/estimates/' + order.body.id
    const revised = order.body.items
    revised[0].sizes.M = 10
    assert.equal((await req(url, { items: revised }, 'fees-owner', 'PUT')).status, 400)
    assert.equal((await req(url)).body.total, 278)
    revised[3].unit_price = 25
    assert.equal((await req(url, { items: revised }, 'fees-owner', 'PUT')).status, 200)
    const before = (await req(url)).body
    assert.equal(before.total, 140.5)
    assert.equal((await req(url + '/convert', { commercial_revision: order.body.commercial_revision })).status, 409)
    const invoiceId = (await req(url + '/convert', { title: 'Rush batch', commercial_revision: before.commercial_revision })).body.invoice_id
    assert.ok(invoiceId)
    assert.equal((await req('/api/fee-presets/' + fee.id, { rate: 22, archived: true }, 'fees-manager', 'PUT')).status, 200)
    assert.deepEqual((await req(url)).body.items, before.items)
    assert.equal((await req('/api/invoices/' + invoiceId)).body.amount_due, 140.5)
    assert.deepEqual((await req('/api/fee-presets')).body.items[0], oldPreset)
    assert.deepEqual(db.prepare('SELECT * FROM invoices WHERE id=?').get(converted.body.invoice_id), existingInvoice)
    assert.deepEqual(db.prepare('SELECT items,subtotal,total FROM estimates WHERE id=?').get(quote.body.id), quoteStored)

    const simultaneous = await Promise.all(['Artwork', 'Digitizing'].map(name => req('/api/fee-presets', { name, amount: 15 })))
    assert.deepEqual(simultaneous.map(r => r.status), [201, 201])
    assert.equal(new Set(simultaneous.map(r => r.body.preset.id)).size, 2, 'Concurrent additions keep distinct IDs')

    const otherCreate = await req('/api/fee-presets', { name: 'Neighbor fee', amount: 9 }, otherToken)
    assert.equal(otherCreate.status, 201)
    assert.equal(otherCreate.body.preset.id, 1)
    assert.equal((await req('/api/fee-presets', undefined, otherToken)).body.items[0].name, 'Neighbor fee')
    assert.equal((await req('/api/fee-presets')).body.items[0].name, 'Screen setup')
    assert.equal((await req('/api/fee-presets/999', { amount: 5 }, 'fees-manager', 'PUT')).status, 404)
    assert.equal((await req('/api/fee-presets/nope', { amount: 5 }, 'fees-manager', 'PUT')).status, 400)
    assert.equal((await req('/api/fee-presets/1', { amount: 5 }, 'fees-staff', 'PUT')).status, 403)
    await server.stop()
    await server.start({ cwd: dest, env, args: ['--no-warnings', '--import', './bin/demo-network-guard.mjs', 'server.mjs'] })
    assert.equal((await req('/api/fee-presets')).body.items[0].amount, 37, 'Preset persists through restart')
    assert.equal((await req(`/api/invoices/${converted.body.invoice_id}`)).body.items[1].unit_price, 25)
  } finally { await server.close(); db?.close(); control?.close(); rmSync(temp, { recursive: true, force: true }) }
})
