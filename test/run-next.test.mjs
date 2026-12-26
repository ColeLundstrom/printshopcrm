import test from 'node:test'
import assert from 'node:assert/strict'
import { runNext, gates } from '../lib/run-next.mjs'
const base = { stage: 'prepress', pieces: 48, art_count: 1, art_status: 'approved', art_approved_at: '2026-12-01', po_ordered: 48, po_received: 48, po_short: 0, garment: 'Gildan 5000', decoration: 'Screen Print' }
const job = (id, more = {}) => ({ id, job_number: `JOB-${id}`, title: `Job ${id}`, due_date: '2027-01-15', ...base, ...more })
const run = (jobs) => runNext(jobs, { today: '2026-12-25' })

test('only jobs with approved art and blanks in hand are ready', () => {
  const r = run([job(1), job(2, { art_approved_at: null, art_status: 'sent' }), job(3, { po_received: 45, po_short: 3 }), job(4, { stage: 'production' }), job(5, { stage: 'shipping' })])
  assert.deepEqual([r.ready.map((x) => x.id), r.blocked.map((x) => x.id), r.running.map((x) => x.id)], [[1], [2, 3], [4]])
  assert.equal(r.blocked.find((x) => x.id === 3).waiting[0].label, '3 blanks short')
  assert.deepEqual(r.waiting_on, { art: 1, blanks: 1 })
})
test('an approval that a newer proof replaced does not count', () => {
  assert.equal(gates(job(1, { art_status: 'sent' }))[0].state, 'stop')
})
test('a missing purchase order is asked about, not treated as blanks in hand or as a hard stop', () => {
  const g = gates(job(1, { po_ordered: 0 })).find((x) => x.key === 'blanks')
  assert.equal(g.state, 'ask'); assert.equal(run([job(1, { po_ordered: 0 })]).ready.length, 1)
})
test('matching setups are grouped only when it cannot make an urgent job late', () => {
  const r = run([job(1, { due_date: '2027-01-02' }), job(2, { due_date: '2027-01-04', garment: 'Hoodie' }), job(3, { due_date: '2027-01-09' })])
  assert.deepEqual(r.ready.map((x) => x.id), [1, 3, 2]); assert.equal(r.totals.saved_changeovers, 1)
  const u = run([job(1, { due_date: '2026-12-26' }), job(2, { due_date: '2026-12-27', garment: 'Hoodie' }), job(3, { due_date: '2027-01-09' })])
  assert.deepEqual(u.ready.map((x) => x.id), [1, 2, 3], 'the job due in two days keeps its place')
})
test('a rush job goes first and no due date goes last', () => {
  assert.deepEqual(run([job(1, { due_date: null, garment: 'A' }), job(2, { garment: 'B' }), job(3, { rush: 1, garment: 'C' })]).ready.map((x) => x.id), [3, 2, 1])
})
test('a job whose print files still need a staff release is never called ready', () => {
  const r = run([job(1, { release_needed: true }), job(2)])
  assert.deepEqual([r.ready.map((x) => x.id), r.blocked.map((x) => x.id)], [[2], [1]]); assert.equal(r.blocked[0].waiting[0].key, 'release')
})
test('it agrees with the work ticket and the queue: no proof on file, a payment hold and rejected art all stop a job', () => {
  assert.equal(gates(job(1, { art_count: 0, art_status: null }))[0].state, 'stop')
  assert.equal(run([job(1, { payment_review: 'dispute', invoice_id: 4 })]).blocked[0].waiting[0].key, 'hold')
  const r = run([job(1, { stage: 'production', art_status: 'rejected' })]); assert.equal(r.running[0].waiting[0].label, 'Customer asked for changes')
})
test('a short delivery is pointed out, and unconfirmed blanks are counted, never hidden', () => {
  const r = run([job(1, { pieces: 100, po_ordered: 24, po_received: 24 }), job(2, { po_ordered: 0, po_received: 0 }), job(3)])
  assert.equal(r.totals.ready, 3); assert.equal(r.totals.confirm_blanks, 2); assert.match(r.ready.find((x) => x.id === 1).ask[0].label, /24 blanks in for 100/)
})
