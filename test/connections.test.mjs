import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
globalThis.document ??= { querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => ({}) }
globalThis.window ??= { addEventListener() {} }
test('files are recognised from their headings, whatever order they are dropped in', async () => {
  const { guessKind } = await import('../public/js/views/move-in.js')
  const head = (f) => readFileSync(new URL(`./fixtures/import-presets/${f}`, import.meta.url), 'utf8').split('\n')[0].split(',')
  assert.equal(guessKind(head('printavo-invoices.csv')).kind, 'orders'); assert.equal(guessKind(head('printavo-customers.csv')).kind, 'contacts')
  assert.equal(guessKind(['Style Number', 'Brand', 'Color', 'Case Price']).kind, 'skip'); assert.equal(guessKind(['ID', 'Payment Processor', 'Amount', 'Invoice #']).kind, 'skip')
  assert.equal(guessKind(['name', 'email', 'phone']).kind, 'contacts'); assert.equal(guessKind(['customer', 'order_number', 'grand_total']).kind, 'orders')
})
test('a failed check says what to do, and saved credentials are never shown as working', async () => {
  const { plainError } = await import('../public/js/views/connections.js')
  assert.match(plainError('535 5.7.8 Username and Password not accepted'), /app password/); assert.match(plainError('getaddrinfo ENOTFOUND smtp.gmial.com'), /typo/)
  const src = readFileSync(new URL('../public/js/views/connections.js', import.meta.url), 'utf8')
  assert.match(src, /as: r\.ok \? 'ok' : r\.saved \? 'saved'/)
})
