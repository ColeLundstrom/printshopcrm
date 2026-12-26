import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createHttpTestServer } from './helpers/http-test-server.mjs'

test('a file imported by an older version is still a duplicate after the upgrade, so no balance is ever doubled', { timeout: 120000 }, async () => {
  const temp = mkdtempSync(join(tmpdir(), 'psc-reimport-')), dest = join(temp, 'demo'), server = await createHttpTestServer(), { port, base } = server
  let db
  try {
    const built = spawnSync(process.execPath, ['bin/demo.mjs', dest, String(port)], { cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 90000 })
    assert.equal(built.status, 0, built.stderr)
    db = new DatabaseSync(join(dest, 'data/tenants', readdirSync(join(dest, 'data/tenants'))[0], 'printshop.db')); db.exec('PRAGMA busy_timeout=5000')
    await server.start({ cwd: dest, env: JSON.parse(readFileSync(join(dest, 'demo-env.json'), 'utf8')), args: ['--no-warnings', '--import', './bin/demo-network-guard.mjs', 'server.mjs'], onOutput() {} })
    const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'dylan@example.test', password: readFileSync(join(dest, 'LOGIN.txt'), 'utf8').match(/Password: (.+)/)[1] }) })
    const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
    const csv = 'Date,Num,Customer,Amount,Balance,Status\n01/05/2026,5001,Reimport One,600.00,600.00,Unpaid\n01/06/2026,5002,Reimport Two,500.00,500.00,Unpaid\n'
    const send = async () => { const r = await fetch(base + '/api/import/orders', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: csv, status_policy: 'strict' }) }); const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j)); return j }
    const owed = () => db.prepare("SELECT ROUND(SUM(i.amount_due-i.amount_paid),2) v FROM invoices i JOIN contacts c ON c.id=i.contact_id WHERE c.name LIKE 'Reimport%'").get().v
    assert.equal((await send()).imported, 2); assert.equal(owed(), 1100)
    // Exactly how 1.40.x recorded this file: by its contents and row, because it could not read "Num".
    const tag = createHash('sha1').update(csv).digest('hex').slice(0, 12)
    db.prepare("UPDATE estimates SET source_ref=? WHERE source_ref='5001'").run(`csv:${tag}:0`); db.prepare("UPDATE estimates SET source_ref=? WHERE source_ref='5002'").run(`csv:${tag}:1`)
    const again = await send(); assert.equal(again.imported, 0); assert.equal(again.skipped_duplicates, 2); assert.equal(owed(), 1100)
    // Cut off partway on the old version: rows sharing a number, and a row with none. The rest must arrive.
    const cut = 'Date,Num,Customer,Amount,Balance,Status\n01/05/2026,7001,Partial A,200.00,200.00,Unpaid\n01/05/2026,7001,Partial A,50.00,50.00,Unpaid\n01/06/2026,,Partial B,70.00,70.00,Unpaid\n01/07/2026,7003,Partial C,30.00,30.00,Unpaid\n'
    const cutTag = createHash('sha1').update(cut).digest('hex').slice(0, 12), post = async () => (await fetch(base + '/api/import/orders', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: cut, status_policy: 'strict' }) })).json()
    const cid = Number(db.prepare("INSERT INTO contacts(name) VALUES('Partial A')").run().lastInsertRowid), eid = Number(db.prepare("INSERT INTO estimates(contact_id,estimate_number,status,total,source_ref) VALUES(?,'EST-CUT','approved',200,?)").run(cid, `csv:${cutTag}:0`).lastInsertRowid)
    db.prepare("INSERT INTO invoices(estimate_id,contact_id,invoice_number,status,amount_due,amount_paid) VALUES(?,?,'INV-CUT','unpaid',200,0)").run(eid, cid)
    const due = () => db.prepare("SELECT ROUND(SUM(i.amount_due-i.amount_paid),2) v FROM invoices i JOIN contacts c ON c.id=i.contact_id WHERE c.name LIKE 'Partial%'").get().v
    const rest = await post(); assert.equal(rest.imported, 3, JSON.stringify(rest)); assert.equal(rest.skipped_duplicates, 1); assert.equal(due(), 350)
    assert.equal((await post()).imported, 0); assert.equal(due(), 350)
  } finally { db?.close(); await server.close(); rmSync(temp, { recursive: true, force: true, maxRetries: 5 }) }
})
