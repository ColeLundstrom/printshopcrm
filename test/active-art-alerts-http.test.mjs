import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHttpTestServer } from './helpers/http-test-server.mjs'

test('art attention follows the newest proof and active job lifecycle without losing history', { timeout: 120000 }, async () => {
  const temp = mkdtempSync(join(tmpdir(), 'psc-art-attention-'))
  const dest = join(temp, 'demo')
  const server = await createHttpTestServer()
  let db
  try {
    const built = spawnSync(process.execPath, ['bin/demo.mjs', dest, String(server.port)], {
      cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 90000,
    })
    assert.equal(built.status, 0, built.stderr)
    const env = JSON.parse(readFileSync(join(dest, 'demo-env.json'), 'utf8'))
    env.PSC_TICK_MS = '3600000'
    db = new DatabaseSync(join(dest, 'data/tenants', readdirSync(join(dest, 'data/tenants'))[0], 'printshop.db'))
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON')
    // Keep the demo's unrelated work from crowding the twelve-item Home queue in this fixture.
    db.exec("UPDATE jobs SET status='complete', stage='complete'; UPDATE invoices SET status='void'; UPDATE estimates SET status='draft'; UPDATE messages SET read=1")
    await server.start({ cwd: dest, env, args: ['--no-warnings', '--import', './bin/demo-network-guard.mjs', 'server.mjs'] })
    const login = await fetch(server.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dylan@example.test', password: readFileSync(join(dest, 'LOGIN.txt'), 'utf8').match(/Password: (.+)/)[1] }) })
    assert.equal(login.status, 200)
    const cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
    const get = async (path, session = cookie) => {
      const response = await fetch(server.base + path, { headers: session ? { cookie: session } : {}, signal: AbortSignal.timeout(10000) })
      return { status: response.status, body: await response.json() }
    }
    const baseBadge = (await get('/api/chrome/badges')).body.art_pending
    const basePulse = (await get('/api/today')).body.pulse.approvals
    const baseProofs = (await get('/api/followups')).body.proofs.length

    const addJob = db.prepare('INSERT INTO jobs(job_number,title,stage,status,due_date) VALUES(?,?,?,?,date(\'now\'))')
    const addArt = db.prepare('INSERT INTO art_versions(job_id,version,status,filename,mime,sent_at) VALUES(?,?,?, ?,\'image/png\',datetime(\'now\',\'-1 day\'))')
    const job = (code, stage = 'art_approval', status = 'active') => Number(addJob.run(code, code, stage, status).lastInsertRowid)
    const art = (id, version, status) => Number(addArt.run(id, version, status, `${id}-${version}.png`).lastInsertRowid)
    const change = job('ATTN-REVISE'); art(change, 1, 'sent'); const rejected = art(change, 2, 'rejected')
    const waiting = job('ATTN-WAIT'); art(waiting, 1, 'sent')
    const finished = job('ATTN-DONE', 'complete', 'complete'); art(finished, 1, 'rejected')
    const shipping = job('ATTN-SHIP', 'shipping'); art(shipping, 1, 'rejected')
    const approved = job('ATTN-OK'); art(approved, 1, 'approved')
    const newJob = job('ATTN-NEW')
    const draft = job('ATTN-DRAFT'); art(draft, 1, 'draft')
    const superseded = job('ATTN-SUPERSEDED'); art(superseded, 1, 'rejected'); art(superseded, 2, 'draft')
    const beforeRead = JSON.stringify(db.prepare('SELECT id,job_id,version,status FROM art_versions ORDER BY id').all())

    assert.equal((await get('/api/chrome/badges')).body.art_pending, baseBadge + 3)
    const today = (await get('/api/today')).body
    assert.equal(today.pulse.approvals, basePulse + 3)
    const titles = today.actions.filter(a => a.kind === 'approval').map(a => a.title)
    assert(titles.some(t => t.startsWith('Revise artwork') && t.includes('ATTN-REVISE')))
    assert(titles.some(t => t.startsWith('Chase proof approval') && t.includes('ATTN-WAIT')))
    assert(titles.some(t => t.startsWith('Revise artwork') && t.includes('ATTN-SHIP')), 'shipping remains active work')
    assert(titles.some(t => t.startsWith('Add artwork for approval') && t.includes('ATTN-NEW')))
    assert(titles.some(t => t.startsWith('Send proof') && t.includes('ATTN-DRAFT')))
    for (const code of ['ATTN-DONE', 'ATTN-OK']) assert(!titles.some(t => t.includes(code)), code)
    const proofs = (await get('/api/followups')).body.proofs
    assert.equal(proofs.length, baseProofs + 1)
    assert(proofs.some(p => p.job_number === 'ATTN-WAIT'))
    const queue = (await get('/api/art')).body
    assert(queue.some(p => p.id === rejected && p.job_status === 'active'))
    assert(queue.some(p => p.job_number === 'ATTN-DONE' && p.job_status === 'complete'))
    assert(!queue.some(p => p.job_number === 'ATTN-REVISE' && p.version === 1), 'older proof stays in job history, not the queue')
    assert.equal((await get(`/api/jobs/${change}`)).body.art.length, 2, 'the job retains both proof versions')
    assert.equal(JSON.stringify(db.prepare('SELECT id,job_id,version,status FROM art_versions ORDER BY id').all()), beforeRead)

    const neighbor = await fetch(server.base + '/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shop_name: 'Neighbor art fixture', owner_name: 'Neighbor', owner_email: 'art-neighbor@example.test', password: 'fixture-password-123' }) })
    assert.equal(neighbor.status, 200, await neighbor.clone().text())
    const neighborCookie = neighbor.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
    assert.equal((await get('/api/chrome/badges', neighborCookie)).body.art_pending, 0)
    assert.equal((await get('/api/today', neighborCookie)).body.pulse.approvals, 0)
    assert.equal((await get('/api/art', neighborCookie)).body.length, 0)
    assert.equal((await get('/api/chrome/badges', '')).status, 401)
  } finally {
    await server.close()
    db?.close()
    rmSync(temp, { recursive: true, force: true })
  }
})
