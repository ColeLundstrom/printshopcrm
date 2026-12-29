import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createHttpTestServer } from './helpers/http-test-server.mjs'

async function shop(name, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'psc-210-')), server = await createHttpTestServer()
  try {
    await server.start({ cwd: fileURLToPath(new URL('..', import.meta.url)), preloadDir: dir, args: ['--no-warnings', 'server.mjs'],
      env: { ...process.env, PSC_DEMO: '1', PSC_DB: join(dir, 'printshop.db'), PSC_AUTH: '1', PSC_SECRET: 'release-210-fixture', PSC_TICK_MS: '3600000' } })
    const session = async (path, body) => {
      const r = await fetch(server.base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      assert.equal(r.status, 200, `${path}: ${await r.clone().text()}`)
      return r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
    }
    const as = (cookie) => async (method, path, body) => {
      const r = await fetch(server.base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
      let json = null; try { json = await r.json() } catch { /* not JSON */ }
      return { status: r.status, json }
    }
    const signup = (shopName, email) => session('/api/auth/signup', { shop_name: shopName, owner_name: 'Olive Owner', owner_email: email, password: 'fixture-pass-1' })
    const owner = as(await signup(name, 'olive@example.test'))
    assert.equal((await owner('POST', '/api/members', { name: 'Sam Staff', email: 'sam@example.test', password: 'fixture-pass-2', role: 'staff' })).status, 200)
    const staff = as(await session('/api/auth/login', { email: 'sam@example.test', password: 'fixture-pass-2' }))
    const db = () => { const d = new DatabaseSync(join(dir, 'tenants', readdirSync(join(dir, 'tenants')).sort()[0], 'printshop.db')); d.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON'); return d }
    await fn({ owner, staff, as, signup, db, server })
  } finally { await server.stop?.(); await server.close?.(); rmSync(dir, { recursive: true, force: true }) }
}
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.json)); return r.json }

test('a shop\'s own job statuses live inside the board columns, follow the job, and drive rules', { timeout: 120000 }, () => shop('Status Shop', async ({ owner, staff, as, signup, db }) => {
  const customer = ok(await owner('POST', '/api/contacts', { name: 'Dana Fields', email: 'dana@example.test' }))
  const mk = async (title, stage = 'new') => ok(await owner('POST', '/api/jobs', { contact_id: customer.id, title, stage, quantities: '10 M / 10 L', garment: 'Gildan 5000 — Black' }))
  const a = await mk('A'), b = await mk('B', 'prepress')

  // Nothing is installed for the shop, and with no statuses the rule builder does not offer the trigger.
  let list = ok(await owner('GET', '/api/job-statuses'))
  assert.deepEqual(list.statuses, []); assert.ok(list.suggestions.length); assert.equal(list.can_manage, true)
  assert.equal(ok(await owner('GET', '/api/automations')).triggers.some((t) => t.key === 'job.status'), false)

  const want = [{ name: 'Waiting on blanks', color: 'amber', stage: 'prepress' }, { name: ' On  press ', color: 'blue', stage: 'production' }]
  assert.equal((await staff('PUT', '/api/job-statuses', { statuses: want })).status, 403, 'staff use the list, managers change it')
  for (const bad of [null, 'x', [{ name: '', color: 'blue', stage: 'new' }], [{ name: 'X', color: '#fff', stage: 'new' }], [{ name: 'X', color: 'blue', stage: 'nope' }], [{ name: 'X', color: 'blue', stage: 'new' }, { name: 'x', color: 'red', stage: 'qc' }], [{ name: { a: 1 }, color: 'blue', stage: 'new' }], [{ name: 'y'.repeat(41), color: 'blue', stage: 'new' }]])
    assert.equal((await owner('PUT', '/api/job-statuses', { statuses: bad })).status, 400, JSON.stringify(bad))
  assert.deepEqual(ok(await owner('GET', '/api/job-statuses')).statuses, [], 'a refused list saves nothing')
  const [blanks, press] = ok(await owner('PUT', '/api/job-statuses', { statuses: want })).statuses
  assert.equal(press.name, 'On press', 'extra spaces are tidied')

  // Choosing a status from another column moves the job there, with the same history a drag leaves.
  let j = ok(await staff('PUT', `/api/jobs/${a.id}/status`, { status_id: press.id }))
  assert.equal(j.stage, 'production'); assert.equal(j.shop_status.name, 'On press')
  j = ok(await owner('GET', `/api/jobs/${a.id}`))
  assert.ok(j.activities.some((x) => /moved to Production/.test(x.description)) && j.activities.some((x) => /now “On press”/.test(x.description)))
  const board = ok(await staff('GET', '/api/board'))
  assert.equal(board.columns.find((c) => c.key === 'production').jobs[0].shop_status.id, press.id)
  assert.deepEqual(ok(await staff('GET', `/api/board?status=${press.id}`)).columns.flatMap((c) => c.jobs.map((x) => x.id)), [a.id])
  const calendar = ok(await staff('GET', '/api/production/calendar?start=2026-01-01&end=2026-02-01'))
  assert.equal(calendar.unscheduled.find((x) => x.job_id === a.id).status.name, 'On press')

  // Whatever moves the job next, a status never survives in a column it does not belong to.
  ok(await owner('PATCH', `/api/jobs/${a.id}/stage`, { stage: 'qc' }))
  assert.equal(ok(await owner('GET', `/api/jobs/${a.id}`)).shop_status, null)
  ok(await owner('PATCH', `/api/jobs/${a.id}/stage`, { stage: 'production' }))
  assert.equal(ok(await owner('GET', `/api/jobs/${a.id}`)).shop_status, null, 'and an old one does not come back')

  for (const bad of [999, 'x', 0, -1, { id: 1 }]) assert.ok([400, 404].includes((await owner('PUT', `/api/jobs/${b.id}/status`, { status_id: bad })).status))
  assert.equal((await owner('PUT', '/api/jobs/9999/status', { status_id: press.id })).status, 404)

  // A rule on a status fires for that status only, once per change.
  const triggers = ok(await owner('GET', '/api/automations')).triggers.find((t) => t.key === 'job.status')
  assert.equal(triggers.param.labels[press.id], 'On press')
  ok(await owner('POST', '/api/automations', { name: 'Tell me', trigger: 'job.status', params: { status_id: String(blanks.id) }, conditions: [], actions: [{ key: 'note.log', config: { body: '{{job_number}} is {{status}}' } }] }))
  ok(await owner('PUT', `/api/jobs/${b.id}/status`, { status_id: blanks.id }))
  ok(await owner('PUT', `/api/jobs/${b.id}/status`, { status_id: blanks.id }))
  ok(await owner('PUT', `/api/jobs/${a.id}/status`, { status_id: press.id }))
  const d = db()
  try {
    const notes = d.prepare("SELECT description FROM activities WHERE description LIKE '%is Waiting on blanks'").all()
    assert.deepEqual(notes.map((n) => n.description), [`${b.job_number} is Waiting on blanks`])
  } finally { d.close() }

  // Renaming keeps the jobs, removing keeps the column, and a rule left behind says so.
  let saved = ok(await owner('PUT', '/api/job-statuses', { statuses: [{ ...blanks, name: 'Blanks not in' }, press] })).statuses
  assert.equal(saved[0].id, blanks.id); assert.equal(saved[0].jobs, 1)
  assert.equal(ok(await owner('GET', `/api/jobs/${b.id}`)).shop_status.name, 'Blanks not in')
  saved = ok(await owner('PUT', '/api/job-statuses', { statuses: [press] })).statuses
  const after = ok(await owner('GET', `/api/jobs/${b.id}`))
  assert.equal(after.shop_status, null); assert.equal(after.stage, 'prepress')
  assert.equal(ok(await owner('GET', '/api/automations')).automations.find((x) => x.name === 'Tell me').needs_setup, true)
  assert.equal((await owner('PUT', '/api/job-statuses', { statuses: [{ ...blanks }] })).status, 409, 'a stale page cannot bring a deleted status back')

  // Deleting the job takes the mark with it, and another shop sees none of this.
  assert.equal((await owner('DELETE', `/api/jobs/${a.id}`)).status, 200)
  const e = db(); try { assert.equal(e.prepare('SELECT COUNT(*) AS n FROM job_status_marks').get().n, 0) } finally { e.close() }
  const other = as(await signup('Other Shop', 'otto@example.test'))
  assert.deepEqual(ok(await other('GET', '/api/job-statuses')).statuses, [])
  assert.equal((await as('')('GET', '/api/job-statuses')).status, 401)
}))

test('blanks to order adds jobs up, records one supplier order on all of them, and never twice', { timeout: 120000 }, () => shop('Blank Shop', async ({ owner, staff, as, signup, db }) => {
  const customer = ok(await owner('POST', '/api/contacts', { name: 'Dana Fields', email: 'dana@example.test' }))
  const mk = async (body) => ok(await owner('POST', '/api/jobs', { contact_id: customer.id, stage: 'prepress', ...body }))
  const a = await mk({ title: 'A', garment: 'Gildan 5000 Tee — Black', quantities: '10 M / 10 L', due_date: '2027-02-02' })
  const b = await mk({ title: 'B', garment: 'Gildan 5000 Tee — Black', quantities: '5 M / 1 2XL', due_date: '2027-02-01' })
  const plain = await mk({ title: 'No color', garment: 'Gildan 5000 Tee', quantities: '3 M' })
  const empty = await mk({ title: 'No sizes', garment: 'Gildan 5000 Tee — Black' })
  const own = await mk({ title: 'Customer garments', garment: 'Gildan 5000 Tee — Black', quantities: '7 M' })
  await mk({ title: 'On the press', stage: 'production', garment: 'Gildan 5000 Tee — Black', quantities: '9 M' })
  const d = db(); d.prepare('INSERT INTO costing_jobs(job_id,customer_supplied) VALUES(?,1)').run(own.id); d.close()

  let r = ok(await staff('GET', '/api/purchasing/to-order'))
  assert.deepEqual(r.jobs.map((j) => j.id), [b.id, a.id, plain.id], 'due first; not the press, not the customer\'s own garments')
  assert.deepEqual(r.unsized.map((j) => j.id), [empty.id]); assert.equal(r.can_manage, false)
  assert.equal(r.jobs[0].lines.find((l) => l.size === 'M').qty, 5); assert.equal(r.jobs[0].lines[0].color.toLowerCase(), 'black')

  const pick = (...ids) => r.jobs.filter((j) => ids.includes(j.id)).map((j) => ({ id: j.id, review_key: j.review_key }))
  const order = { confirmed: true, supplier: 'Fixture Supply', reference: 'SO-1001' }
  assert.equal((await staff('POST', '/api/purchasing/to-order', { ...order, jobs: pick(a.id) })).status, 403)
  for (const bad of [{ ...order, jobs: [] }, { ...order, jobs: pick(a.id, b.id), confirmed: false }, { ...order, jobs: pick(a.id), reference: '' }, { ...order, jobs: [...pick(a.id), ...pick(a.id)] }])
    assert.equal((await owner('POST', '/api/purchasing/to-order', bad)).status, 400)

  // One job changed after the page loaded: nothing at all is recorded, and it says which one.
  const stale = pick(a.id, b.id)
  ok(await owner('PUT', `/api/jobs/${a.id}`, { quantities: '12 M / 10 L' }))
  const refused = await owner('POST', '/api/purchasing/to-order', { ...order, jobs: stale })
  assert.equal(refused.status, 409); assert.match(refused.json.error, new RegExp(a.job_number))
  assert.deepEqual(ok(await owner('GET', `/api/jobs/${b.id}/purchase-orders`)).purchase_orders, [])

  r = ok(await owner('GET', '/api/purchasing/to-order'))
  const body = { ...order, jobs: pick(a.id, b.id) }
  assert.deepEqual(ok(await owner('POST', '/api/purchasing/to-order', body)), { ok: true, jobs: 2, recorded: 2 })
  assert.deepEqual(ok(await owner('POST', '/api/purchasing/to-order', body)), { ok: true, jobs: 2, recorded: 0 }, 'a double click records nothing new')
  for (const [id, qty] of [[a.id, 22], [b.id, 6]]) {
    const { purchase_orders: pos } = ok(await owner('GET', `/api/jobs/${id}/purchase-orders`))
    assert.equal(pos.length, 1); assert.equal(pos[0].ordered, qty); assert.equal(pos[0].received, 0); assert.equal(pos[0].manual_confirmation.reference, 'SO-1001')
  }
  assert.deepEqual(ok(await owner('GET', '/api/purchasing/to-order')).jobs.map((j) => j.id), [plain.id], 'ordered jobs leave the list')
  assert.match(ok(await owner('GET', `/api/jobs/${own.id}`)).next_step.label, /No art yet/)
  const other = as(await signup('Other Shop', 'otto@example.test'))
  assert.deepEqual(ok(await other('GET', '/api/purchasing/to-order')).jobs, [])
  assert.equal((await other('POST', '/api/purchasing/to-order', body)).status, 404)
}))

test('an approved estimate is on Home at once, Orders follows the real job, and a link never promises card payment the shop cannot take', { timeout: 120000 }, () => shop('Front Desk', async ({ owner, db }) => {
  const customer = ok(await owner('POST', '/api/contacts', { name: 'Dana Fields', email: 'dana@example.test' }))
  const est = ok(await owner('POST', '/api/estimates', { contact_id: customer.id, items: [{ description: 'Gildan 5000 T-shirt — Black — 1/0 Front', sizes: { M: 10 }, unit_price: 10, taxable: true, blank_cost: 3.2, blank_source: 'catalog' }] }))
  ok(await owner('POST', `/api/estimates/${est.id}/send`, { recipient_revision: est.recipient_revision }))
  ok(await owner('POST', `/api/estimates/${est.id}/approve`, { expected_revision: est.revision }))
  const home = ok(await owner('GET', '/api/today'))
  assert.match(home.actions[0].title, /Dana Fields approved/); assert.equal(home.total, home.actions.length)

  const conv = ok(await owner('POST', `/api/estimates/${est.id}/convert`, {}))
  const jobId = conv.job?.id ?? conv.job_id, invoiceId = conv.invoice?.id ?? conv.invoice_id
  const at = async () => ok(await owner('GET', '/api/orders')).columns.find((c) => c.cards.some((x) => x.id === est.id)).key
  assert.equal(await at(), 'quote')
  ok(await owner('PATCH', `/api/jobs/${jobId}/stage`, { stage: 'production' })); assert.equal(await at(), 'printing')
  // Somebody drags the card: it is theirs now, until the job really gets further.
  ok(await owner('PUT', `/api/orders/${est.id}/stage`, { stage: 'mockup' })); assert.equal(await at(), 'mockup')
  ok(await owner('PATCH', `/api/jobs/${jobId}/stage`, { stage: 'shipping' })); assert.equal(await at(), 'shipped')
  ok(await owner('PATCH', `/api/jobs/${jobId}/stage`, { stage: 'production' })); assert.equal(await at(), 'shipped', 'never backwards')

  const roi = ok(await owner('GET', `/api/roi/${jobId}`))
  assert.equal(roi.blank_basis, 'catalog', 'a catalog guess is not a live distributor cost')
  const po = ok(await owner('GET', `/api/jobs/${jobId}/po`))
  assert.match(String(po.lines[0].color), /black/i); assert.equal(po.lines[0].style, 'Gildan 5000 T-shirt')

  const inv = ok(await owner('GET', `/api/invoices/${invoiceId}`))
  const asked = ok(await owner('POST', `/api/invoices/${invoiceId}/request-payment`, { recipient_revision: inv.recipient_revision }))
  assert.equal(asked.stripe_ready, false)
  const d = db()
  try {
    const mail = d.prepare("SELECT * FROM email_log ORDER BY id DESC LIMIT 1").get()
    assert.doesNotMatch(JSON.stringify(mail), /securely online|Payment link/); assert.match(JSON.stringify(mail), /Reply to this email to arrange payment/)
  } finally { d.close() }
}))
