import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseCsv, importMapping, mapOrderRows, importPaymentState } from '../lib/csv.mjs'
const rows = parseCsv(readFileSync(new URL('./fixtures/import-presets/printavo-invoices.csv', import.meta.url), 'utf8'))
test('the Printavo Quotes/Invoices export maps with no manual matching', () => {
  const { mapping } = importMapping(rows, 'orders')
  assert.equal(mapping.customer_name?.toLowerCase(), 'customer full name'); assert.equal(mapping.customer_email?.toLowerCase(), 'customer email')
  assert.equal(mapping.order_number?.toLowerCase(), 'invoice #'); assert.equal(mapping.total?.toLowerCase(), 'total')
  assert.equal(mapping.subtotal?.toLowerCase(), 'total untaxed'); assert.equal(mapping.status?.toLowerCase(), 'invoice status')
  assert.equal(mapping.title?.toLowerCase(), 'nickname'); assert.equal(mapping.po_number?.toLowerCase(), 'po #')
})
test('money, dates and names arrive exactly, and paid, part-paid and quotes stay apart', () => {
  const { orders } = mapOrderRows(rows)
  assert.deepEqual(orders.map((o) => [o.customer_name, o.order_number, o.total, o.subtotal, o.amount_paid, o.date]), [
    ['Jamie Rivera', '4101', 1299, 1200, 1299, '2026-03-02'], ['Dana Cole', '4102', 1082.5, 1000, 500, '2026-04-02'], ['Sam Ortiz', '4103', 300, 300, 0, '2026-05-02']])
  assert.deepEqual(orders.map((o) => importPaymentState(o, { strict: true, statusColumn: true }).kind), ['paid', 'partial', 'quote'])
})
