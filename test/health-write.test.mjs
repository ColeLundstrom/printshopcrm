import test from 'node:test'
import assert from 'node:assert/strict'
import { createHealthWriter } from '../lib/health-write.mjs'

function fixture() {
  let clock = 0
  const timers = []
  const check = createHealthWriter({
    now: () => clock,
    schedule: (callback, delay) => timers.push({ callback, delay }),
  })
  return { check, timers, advance(ms) { clock += ms }, fire() {
    const timer = timers.shift()
    clock += timer.delay
    timer.callback()
  } }
}

test('ordinary checks and spaced import probes always write immediately', () => {
  const { check, advance, timers } = fixture()
  let count = 0
  const write = () => ++count
  assert.equal(check(write, false), 1)
  assert.equal(check(write, false), 2)
  advance(50)
  assert.equal(check(write, true), 3)
  assert.equal(timers.length, 0)
})

test('a burst waits for one fresh write, propagates disk failure and recovers', async () => {
  const { check, advance, timers, fire } = fixture()
  let ok = true, writes = 0
  const write = () => { writes++; return { ok } }
  assert.equal(check(write, true).ok, true)
  advance(9)
  const burst = Array.from({ length: 100 }, () => check(write, true))
  assert.deepEqual(timers.map(t => t.delay), [41])
  assert.equal(writes, 1)
  ok = false
  fire()
  assert.equal((await Promise.all(burst)).every(result => !result.ok), true)
  assert.equal(writes, 2)
  ok = true
  const next = check(write, true)
  fire()
  assert.equal((await next).ok, true)
  assert.equal(writes, 3)
})

test('a slow flush counts toward the spacing and an exception never poisons later requests', async () => {
  const { check, advance, fire } = fixture()
  check(() => advance(75), true)
  assert.equal(check(() => true, true), true)
  const pending = check(() => { throw Error('fixture error') }, true)
  fire()
  await assert.rejects(pending, /fixture error/)
  assert.equal(check(() => true, false), true)
})
