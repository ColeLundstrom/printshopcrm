#!/usr/bin/env node
/** Real Chrome, synthetic tenant, local-only network: saved fee setup and estimate selection. */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createHttpTestServer } from '../helpers/http-test-server.mjs'
import { isolateBrowser, redact } from './isolation.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const artifacts = join(root, 'browser-artifacts')
const report = { source: 'Disposable synthetic demo', scenarios: [] }
const secrets = []
let server, browser, temp
try {
  mkdirSync(artifacts, { recursive: true })
  const { chromium } = await import(pathToFileURL(join(root, '.browser-tools/node_modules/playwright/index.mjs')).href)
  temp = mkdtempSync(join(tmpdir(), 'psc-fee-browser-'))
  const dest = join(temp, 'demo')
  server = await createHttpTestServer()
  const built = spawnSync(process.execPath, ['bin/demo.mjs', dest, String(server.port)], { cwd: root, encoding: 'utf8', timeout: 120000 })
  assert.equal(built.status, 0, built.stderr)
  const env = JSON.parse(readFileSync(join(dest, 'demo-env.json'), 'utf8'))
  const password = readFileSync(join(dest, 'LOGIN.txt'), 'utf8').match(/^Password: (.+)$/m)?.[1]
  assert(password)
  secrets.push(password, env.PSC_SECRET)
  await server.start({ cwd: dest, env, args: ['--no-warnings', '--import', './bin/demo-network-guard.mjs', 'server.mjs'] })
  const login = await fetch(server.base + '/api/auth/login', { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'dylan@example.test', password }) })
  assert.equal(login.status, 200)
  const session = login.headers.getSetCookie().find(c => c.startsWith('psc_session='))?.split(';')[0].slice('psc_session='.length)
  assert(session)
  secrets.push(session)
  browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true })
  for (const viewport of [{ name: 'desktop', width: 1440, height: 900, mobile: false }, { name: 'mobile', width: 390, height: 844, mobile: true }]) {
    const scenario = { name: viewport.name, blockedRequests: [], networkErrors: [], mockedWebSockets: [], pageErrors: [], consoleErrors: [] }
    report.scenarios.push(scenario)
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.mobile, hasTouch: viewport.mobile, serviceWorkers: 'block' })
    const isolation = await isolateBrowser(context, server.base, scenario)
    await context.addCookies([{ name: 'psc_session', value: session, url: server.base, httpOnly: true, sameSite: 'Lax' }])
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror', e => scenario.pageErrors.push(redact(e.stack || e, secrets)))
    page.on('console', m => { if (m.type() === 'error') scenario.consoleErrors.push(redact(m.text(), secrets)) })
    const name = `Screen setup ${viewport.name}`
    try {
      await page.goto(server.base + '/#/pricing', { waitUntil: 'domcontentloaded' })
      await page.locator('#pm-tabs [data-c="book"]').click()
      await page.locator('#fee-presets').waitFor()
      await page.locator('#fee-new').click()
      await page.locator('#fee-name').fill(name)
      await page.locator('#fee-amount').fill('25.50')
      await page.locator('#fee-description').fill('One-time screen setup')
      await page.locator('#fee-save').click()
      await page.locator('#fee-presets').getByText(name, { exact: true }).waitFor()
      assert.match(await page.locator('#fee-presets').innerText(), /\$25\.50/)
      await page.locator('#fee-presets').screenshot({ path: join(artifacts, `fee-presets-${viewport.name}-pricing.png`), animations: 'disabled' })
      const id = await page.locator('#fee-presets .prod-task').filter({ hasText: name }).locator('[data-fee-toggle]').getAttribute('data-fee-toggle')
      await page.locator(`[data-fee-toggle="${id}"]`).click()
      await page.locator('#fee-presets details').waitFor()
      await page.locator('#fee-presets details summary').click()
      await page.locator(`[data-fee-toggle="${id}"]`).click()
      await page.locator('#fee-presets details').waitFor({ state: 'detached' })
      const rush = 'Rush ' + viewport.name
      await page.locator('#fee-new').click()
      await page.locator('#fee-name').fill(rush)
      await page.locator('#fee-kind').selectOption('percent')
      await page.locator('#fee-rate').fill('15')
      await page.locator('#fee-min').fill('25')
      await page.locator('#fee-after').check()
      await page.locator('.modal-b').screenshot({ path: join(artifacts, 'rush-' + viewport.name + '-setup.png'), animations: 'disabled' })
      await page.locator('#fee-save').click()
      await page.locator('#fee-presets').getByText(rush, { exact: true }).waitFor()
      await page.goto(server.base + '/#/estimates/new', { waitUntil: 'domcontentloaded' })
      await page.locator('#add-fee').click()
      const pick = page.locator(`[data-pick-fee="${id}"]`)
      await pick.waitFor()
      assert.match(await pick.innerText(), /\$25\.50/)
      await page.locator('.modal-b').screenshot({ path: join(artifacts, `fee-presets-${viewport.name}-picker.png`), animations: 'disabled' })
      await pick.click()
      const row = page.locator('#rows .ir').last()
      assert.equal(await row.locator('[data-f="description"]').inputValue(), name)
      assert.equal(await row.locator('[data-f="unit_price"]').inputValue(), '25.5')
      assert.equal(await row.locator('[data-f="detail"]').inputValue(), 'One-time screen setup')
      const qty = page.locator('[data-size="M"][data-i="0"]')
      await page.locator('#contact').selectOption({ index: 1 })
      await page.locator('#rows .ir').first().locator('[data-f="description"]').fill('Gildan 5000')
      await qty.fill('10')
      await page.locator('#rows .ir').first().locator('[data-f="unit_price"]').fill('10')
      await page.locator('#add-fee').click()
      await page.locator('[data-pick-fee]').filter({ hasText: rush }).click()
      const applied = page.locator('#rows .ir').nth(2).locator('[data-f="unit_price"]')
      assert.equal(await applied.inputValue(), '25')
      assert(await applied.evaluate(el => el.readOnly))
      assert.match(await page.locator('[data-fee-summary]').innerText(), /minimum applied/)
      await qty.fill('20')
      assert.equal(await applied.inputValue(), '30')
      await page.locator('#add-disc').click()
      await page.locator('#rows .ir').last().locator('[data-f="unit_price"]').fill('-20')
      assert.equal(await applied.inputValue(), '27')
      assert.match(await page.locator('#sub').innerText(), /232[.]50/)
      await page.locator('[data-fee-base]').selectOption('gross')
      assert.equal(await applied.inputValue(), '30')
      await page.locator('[data-fee-summary]').scrollIntoViewIfNeeded()
      assert(await page.locator('[data-fee-summary]').evaluate(el => el.getBoundingClientRect().right <= innerWidth))
      await page.screenshot({ path: join(artifacts, 'rush-' + viewport.name + '-quote.png'), animations: 'disabled' })
      await page.locator('#save').click()
      await page.locator('#edit').click()
      await page.locator('[data-fee-fixed]').waitFor()
      assert.equal(await applied.inputValue(), '30')
      await qty.fill('30')
      assert.equal(await applied.inputValue(), '45')
      await page.locator('[data-fee-fixed]').click()
      await applied.fill('32')
      await qty.fill('25')
      assert.equal(await applied.inputValue(), '32')
      if (viewport.name === 'desktop') {
        const slug = readdirSync(join(dest, 'data/tenants'))[0]
        const db = new DatabaseSync(join(dest, 'data/tenants', slug, 'printshop.db'))
        const original = db.prepare("SELECT value FROM settings WHERE key='fee_presets'").get().value
        let fallback
        try {
          db.prepare("UPDATE settings SET value='broken-json' WHERE key='fee_presets'").run()
          fallback = await context.newPage()
          await fallback.goto(server.base + '/#/pricing', { waitUntil: 'domcontentloaded' })
          await fallback.locator('#pm-tabs [data-c="book"]').click()
          await fallback.getByText('Saved fees are unavailable right now. Price matrices and custom estimate fees still work.').waitFor()
          assert(await fallback.locator('.pb-svc').count() > 0, 'Price book remains usable when presets are unavailable')
          await fallback.goto(server.base + '/#/estimates/new', { waitUntil: 'domcontentloaded' })
          await fallback.getByText('Saved fees are unavailable. You can still add a custom fee line.').waitFor()
          await fallback.locator('#add-fee').click()
          assert.equal(await fallback.locator('#rows .ir').count(), 2, 'Manual fee entry survives a broken optional preset list')
        } finally {
          await fallback?.close()
          db.prepare("UPDATE settings SET value=? WHERE key='fee_presets'").run(original)
          db.close()
        }
      }
      await isolation.waitForIdle()
      assert.deepEqual(scenario.blockedRequests, [])
      assert.deepEqual(scenario.networkErrors, [])
      assert.deepEqual(scenario.pageErrors, [])
      assert.deepEqual(scenario.consoleErrors, [])
      console.log('PASS fee presets ' + viewport.name)
    } finally { await isolation.close() }
  }
  report.status = 'passed'
} catch (e) {
  report.status = 'failed'; report.error = redact(e.stack || e, secrets)
  console.error(report.error); process.exitCode = 1
} finally {
  try { await browser?.close(); await server?.close(); if (temp) rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) }
  catch (e) { report.status = 'failed'; report.cleanupError = redact(e.stack || e, secrets); process.exitCode = 1 }
  writeFileSync(join(artifacts, 'fee-presets-report.json'), redact(JSON.stringify(report, null, 2), secrets) + '\n')
}
