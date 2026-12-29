import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nextStep } from '../lib/run-next.mjs'
import { plainPrintSpec } from '../public/js/shared/plain-words.js'
globalThis.document ??= { querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => ({}) }
globalThis.window ??= { addEventListener() {} }
const { totalUp, toCsv } = await import('../public/js/views/to-order.js')
const { firstWeekday } = await import('../public/js/views/calendar.js')
const { statusOptions, statusValue, stageOfChoice, statusChip } = await import('../public/js/shared/job-status.js')

const line = (style, color, size, qty, more = {}) => ({ style, color, size, qty, unit_cost: 3, ...more })
test('the buying list adds up the same shirt across jobs and keeps unknown colors apart', () => {
  const rows = totalUp([
    { job_number: 'JOB-1', lines: [line('Gildan 5000', 'Black', 'M', 10), line('Gildan 5000', 'Black', 'L', 4)] },
    { job_number: 'JOB-2', lines: [line('gildan 5000 ', 'black', 'M', 5), line('Gildan 5000', '', 'M', 7, { note: 'Athletic gold' })] },
    { job_number: 'JOB-3', lines: [line('Gildan 5000', '', 'M', 2)] },
    { job_number: 'JOB-4', lines: [line('Gildan 5000', '', 'M', 2, { unit_cost: null })] }])
  assert.equal(rows.length, 4, 'two jobs with no color recorded are two questions, not one row of four')
  assert.deepEqual([rows[0].sizes, rows[0].qty, rows[0].cost, [...rows[0].jobs]], [{ M: 15, L: 4 }, 19, 57, ['JOB-1', 'JOB-2']])
  assert.equal(rows.some((r) => !r.priced), true)
  const csv = toCsv(totalUp([{ job_number: 'JOB-1', lines: [line('=HYPERLINK("x")', 'Black', 'M', 1)] }]))
  assert.match(csv, /^Style,Color,Size,Quantity,Jobs\r\n"'=HYPERLINK\(""x""\)","Black","M",1,"JOB-1"\r\n$/)
})
test('one control offers the columns with the shop\'s statuses under their own column, escaped', () => {
  const stages = [{ key: 'prepress', label: 'Prepress' }, { key: 'production', label: 'Production' }]
  const mine = [{ id: 7, name: '<b>On press</b>', color: 'blue', stage: 'production' }]
  const html = statusOptions(stages, mine, { stage: 'production', shop_status: mine[0] })
  assert.ok(html.indexOf('stage:production') < html.indexOf('status:7')); assert.match(html, /value="status:7" selected/); assert.doesNotMatch(html, /<b>/); assert.doesNotMatch(statusChip(mine[0]), /<b>/)
  assert.equal(statusValue({ stage: 'qc' }), 'stage:qc'); assert.equal(stageOfChoice('status:7', mine), 'production'); assert.equal(stageOfChoice('stage:qc', mine), 'qc')
})
test('weeks start where the shop\'s country starts them', () => {
  assert.equal(firstWeekday('en-US'), 0); assert.equal(firstWeekday('en-GB'), 1); assert.equal(firstWeekday('de-DE'), 1)
})
test('ink shorthand is said in plain words', () => {
  assert.equal(plainPrintSpec('Tee — 2/0 Front + 1/0 Back'), 'Tee — 2-color Front + 1-color Back'); assert.equal(plainPrintSpec(null), '')
})
test('a job page names one next step, from art to the unpaid invoice', () => {
  const base = { id: 3, stage: 'prepress', pieces: 10, art_count: 1, art_status: 'approved', art_approved_at: '2026-12-01', po_ordered: 10, po_received: 10, po_short: 0 }
  const say = (more) => nextStep({ ...base, ...more })
  assert.deepEqual([say({ art_count: 0, art_approved_at: null }).state, say({ art_count: 0, art_approved_at: null }).key], ['stop', 'art'])
  assert.match(say({ art_status: 'sent', stage: 'art_approval' }).label, /Waiting for the customer/)
  assert.equal(say({ po_ordered: 0 }).key, 'blanks'); assert.match(say({ po_ordered: 0, customer_supplied: 1 }).label, /customer is bringing/)
  assert.match(say({}).label, /Cleared to print/); assert.match(say({ stage: 'production' }).label, /Move it to QC/)
  assert.equal(say({ stage: 'complete' }), null); assert.match(say({ stage: 'complete', invoice_id: 9, invoice_status: 'partial' }).href, /invoices\/9/); assert.equal(nextStep(undefined), null)
})
test('Home never hides a customer who said yes behind the first-day welcome', () => {
  assert.match(readFileSync(new URL('../public/js/views/today.js', import.meta.url), 'utf8'), /isFirstRun\(lite, counts\) && !d\.actions\.length/)
})
test('search finds every everyday screen by the word a shop types for it', async () => {
  const { matchCommands } = await import('../public/js/views/search.js')
  for (const [q, title] of [['calendar', 'Go to Calendar'], ['status', 'Go to Job statuses'], ['blanks', 'Go to Blanks to order'], ['purchase', 'Go to Purchase orders'], ['reports', 'Go to Reports'], ['import', 'Bring your data in'], ['studio', 'Go to Studio'], ['stripe', 'Setup & connections'], ['settings', 'Go to Settings']])
    assert.equal(matchCommands(q)[0].title, title, q)
  assert.equal(matchCommands('reports', false).some((c) => c.title === 'Go to Reports'), false, 'staff are not sent to a page that refuses them')
})
