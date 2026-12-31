import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { createRun, step, choose, replay } from '../../shared/engine.mjs'
import { createService } from '../../server/index.mjs'

const op = (fields = {}) => ({ id: randomUUID(), ...fields })
const runRef = ({ runId, rev }) => ({ runId, rev })
const finish = (run, log, reason = 'quit') => op({ ...runRef(run), log, reason })

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ember-service-'))
  let time = Date.UTC(2026, 11, 1)
  let service
  let port

  async function open() {
    service = await createService({ dbPath: join(dir, 'private.db'), now: () => time })
    await new Promise((resolve, reject) => {
      service.server.once('error', reject)
      service.server.listen(0, '127.0.0.1', resolve)
    })
    port = service.server.address().port
  }

  t.after(async () => {
    try {
      await service?.close()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  await open()

  // Send the path verbatim so the HTTP client cannot normalize traversal probes.
  function http(path, token, body) {
    const headers = {}
    if (token) headers.Authorization = 'Bearer ' + token
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    return new Promise((resolve, reject) => {
      const req = request({
        host: '127.0.0.1', port, method: body === undefined ? 'GET' : 'POST', path, headers
      }, res => {
        let data = ''
        res.setEncoding('utf8')
        res.on('data', chunk => { data += chunk })
        res.on('error', reject)
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data }))
      })
      req.on('error', reject)
      req.setTimeout(10_000, () => req.destroy(new Error('HTTP timeout: ' + path)))
      req.end(body)
    })
  }

  async function api(token, path, body, status = 200, error) {
    const res = await http('/v1/' + path, token, JSON.stringify(body))
    assert.equal(res.status, status, path + ' got HTTP ' + res.status + ' ' + res.data.slice(0, 100))
    assert.match(res.headers['content-type'], /application\/json/i)
    assert.match(res.headers['cache-control'], /no-store/i)
    assert.notEqual(res.headers['access-control-allow-origin'], '*')
    const value = JSON.parse(res.data)
    if (error) assert.deepEqual(value, { error })
    return value
  }

  return {
    http, api, now: () => time,
    advance(ms) { time += ms },
    async restart() {
      await service.close()
      await open()
    },
    guest: (id = randomUUID()) => api(null, 'guest', { id }),
    async second(token) {
      const { code } = await api(token, 'link', op())
      return (await api(null, 'login', op({ code }))).token
    },
    async start(token, weapon = 1, useAll = false) {
      const { active } = await api(token, 'start', op({ weapon, useAll }))
      assert.equal(active.weapon, weapon)
      assert.equal(active.rev, 0)
      assert.deepEqual(active.log, [])
      assert.ok(Number.isInteger(active.seed) && active.seed > 0 && active.seed <= 0xffffffff)
      assert.equal(active.startedAt, time)
      return active
    }
  }
}

// Only player inputs and the public engine determine the trace. Never seed the ledger.
function initial({ seed, weapon, tickets }) {
  return { seed, weapon, tickets }
}

function play(run, ticks, card = 0) {
  const state = createRun(initial(run))
  const log = []
  while (state.phase !== 'dead' && state.ticks < ticks) {
    if (state.phase === 'choice') {
      log.push([0, card, 0])
      choose(state, card)
    } else {
      const last = log.at(-1)
      if (last?.[0] > 0) last[0]++
      else log.push([1, 0, 0])
      step(state, 0, 0)
    }
  }
  if (ticks === Infinity) assert.equal(state.phase, 'dead')
  else assert.equal(state.ticks, ticks)
  return { log, state }
}

function expected(run, state, endedAt, reason) {
  const seconds = Math.floor(state.ticks / 30)
  return {
    runId: run.runId, endedAt, weapon: run.weapon, tickets: run.tickets,
    seconds, score: seconds, level: state.level, kills: state.kills, bosses: state.bossKills,
    gold: Math.floor(state.ticks / 300), reason, lastHit: state.lastHit,
    build: { skills: state.skills, passives: state.passives }
  }
}

async function settle(f, token, run, ticks) {
  const { state, log } = play(run, ticks)
  const reason = state.phase === 'dead' ? 'death' : 'quit'
  f.advance(Math.ceil(state.ticks * 1000 / 30))
  const receipt = await f.api(token, 'finish', finish(run, log, reason))
  assert.deepEqual(receipt.result, expected(run, state, f.now(), reason))
  return receipt.result
}

async function earn(f, token, gold) {
  const before = await f.api(token, 'me')
  let remaining = gold
  while (remaining > 0) {
    const amount = Math.min(remaining, 6)
    await settle(f, token, await f.start(token), amount * 300)
    remaining -= amount
  }
  assert.equal((await f.api(token, 'me')).gold, before.gold + gold)
}

async function ledger(f, token) {
  return Promise.all(['me', 'history', 'ranks'].map(path => f.api(token, path)))
}

test('S01 S08 X06 | isolate guests, rotate recovery codes and revoke every device on deletion', async t => {
  const f = await fixture(t)
  const guestId = randomUUID()
  const a = await f.guest(guestId)
  assert.deepEqual(await f.guest(guestId), a)
  const b = await f.guest()
  assert.notEqual(a.me.userId, b.me.userId)
  assert.notEqual(a.me.name, b.me.name)
  assert.notEqual(a.token, b.token)
  for (const { me, token } of [a, b]) {
    assert.ok(me.name && me.userId && token)
    assert.deepEqual(me, {
      userId: me.userId, name: me.name, linked: false, gold: 0, tickets: 0, best: null, active: null
    })
  }
  for (const token of [null, randomUUID()]) await f.api(token, 'me', undefined, 401, 'AUTH')
  const link = op()
  const old = await f.api(a.token, 'link', link)
  assert.deepEqual(await f.api(a.token, 'link', link), old)
  await earn(f, a.token, 7)
  const active = await f.start(a.token)
  const login = op({ code: old.code })
  const device = await f.api(null, 'login', login)
  assert.deepEqual(device.me, await f.api(a.token, 'me'))
  assert.equal(device.me.linked, true)
  const other = await ledger(f, b.token)
  await f.api(b.token, 'finish', finish(active, [[1, 0, 0]]), 404, 'NO_RUN')
  await f.api(b.token, 'save', op({ ...runRef(active), log: [] }), 404, 'NO_RUN')
  await f.api(b.token, 'cancel', op(runRef(active)), 404, 'NO_RUN')
  assert.deepEqual(await ledger(f, b.token), other)
  const next = await f.api(a.token, 'link', op())
  assert.notEqual(next.code, old.code)
  await f.api(null, 'login', op({ code: old.code }), 401, 'AUTH')
  await f.api(null, 'login', login, 401, 'AUTH')
  const inquiry = op({ message: 'Please check my account.' })
  const answer = await f.api(device.token, 'support', inquiry)
  assert.ok(answer.receipt)
  await f.restart()
  assert.deepEqual(await f.api(device.token, 'support', inquiry), answer)
  const before = await ledger(f, device.token)
  await f.api(device.token, 'delete', op({ confirm: false }), 400, 'INVALID')
  assert.deepEqual(await ledger(f, a.token), before)
  assert.deepEqual(await f.api(device.token, 'delete', op({ confirm: true })), { ok: true })
  await f.restart()
  for (const token of [a.token, device.token]) await f.api(token, 'me', undefined, 401, 'AUTH')
  await f.api(null, 'login', op({ code: next.code }), 401, 'AUTH')
  const revoked = await f.http('/v1/guest', null, JSON.stringify({ id: guestId }))
  assert.ok([401, 409].includes(revoked.status), 'A deleted guest credential must stay revoked')
  assert.deepEqual(await f.api(b.token, 'me'), b.me)
  assert.deepEqual(await f.api(b.token, 'ranks'), { top: [], mine: null, around: [] })
})

test('S02 S03 X03 X06 | atomic purchases, one active run and one pre-combat refund across devices', async t => {
  const f = await fixture(t)
  const { token } = await f.guest()
  const other = await f.second(token)
  const buy = quantity => op({ quantity })
  for (const n of [0, -1, 1.5, '1']) await f.api(token, 'buy', buy(n), 400, 'INVALID')
  await f.api(token, 'buy', buy(1), 409, 'FUNDS')
  await earn(f, token, 5)
  await f.api(other, 'buy', buy(1), 409, 'FUNDS')
  assert.equal((await f.api(token, 'me')).gold, 5)
  await earn(f, other, 1)
  const race = async (path, left, right) => {
    const responses = await Promise.all([token, other].map((auth, i) =>
      f.http('/v1/' + path, auth, JSON.stringify(i ? right : left))))
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 409])
    return JSON.parse(responses.find(r => r.status === 409).data).error
  }
  assert.equal(await race('buy', buy(1), buy(1)), 'FUNDS')
  await earn(f, token, 48)
  await f.api(token, 'buy', buy(8), 409, 'LIMIT')
  const purchase = buy(6)
  const seven = await f.api(token, 'buy', purchase)
  assert.equal(seven.gold, 12)
  assert.equal(seven.tickets, 7)
  assert.deepEqual(await f.api(other, 'buy', purchase), seven)
  await f.api(token, 'buy', { ...purchase, quantity: 2 }, 409, 'CONFLICT')
  await f.api(other, 'buy', buy(2), 409, 'LIMIT')
  assert.deepEqual(await f.api(other, 'me'), seven)
  assert.equal(await race('buy', buy(1), buy(1)), 'LIMIT')
  const full = await f.api(token, 'me')
  assert.equal(full.tickets, 8)
  assert.equal(full.gold, 6)
  const start = useAll => op({ weapon: 1, useAll })
  assert.equal(await race('start', start(true), start(false)), 'ACTIVE')
  const winner = await f.api(other, 'me')
  assert.ok([0, 8].includes(winner.active.tickets))
  assert.equal(winner.tickets + winner.active.tickets, 8)
  await f.api(token, 'start', start(true), 409, 'ACTIVE')
  const cancel = op(runRef(winner.active))
  await f.api(token, 'cancel', cancel)
  await f.api(other, 'cancel', cancel)
  assert.deepEqual(await f.api(token, 'me'), full)
  const debit = start(true)
  const charged = await f.api(token, 'start', debit)
  assert.equal(charged.tickets, 0)
  assert.equal(charged.active.tickets, 8)
  assert.deepEqual(await f.api(other, 'start', debit), charged)
  const run = charged.active
  const prefix = [[0, 2, 0], [0, 1, 0]]
  const saved = await f.api(token, 'save', op({ ...runRef(run), log: prefix }))
  await f.restart()
  assert.deepEqual((await f.api(other, 'me')).active, saved)
  const resumed = replay(initial(saved), saved.log)
  assert.equal(resumed.pending, 6)
  await f.api(other, 'buy', buy(1), 409, 'LIMIT')
  assert.deepEqual(await f.api(token, 'me'), { ...charged, active: saved })
  assert.equal(resumed.ticks, 0)
  assert.equal(resumed.gold, 0)
  assert.equal(resumed.score, 0)
  const restore = op(runRef(saved))
  await f.api(other, 'cancel', restore)
  await f.api(token, 'cancel', restore)
  assert.deepEqual(await f.api(token, 'me'), full)
  assert.equal((await f.api(token, 'history')).recent.length, 10)

  const entered = await f.start(other, 0, true)
  const { log, state } = play(entered, Infinity)
  f.advance(Math.ceil(state.ticks * 1000 / 30))
  const receipt = await f.api(token, 'finish', finish(entered, log, 'death'))
  assert.deepEqual(receipt.result, expected(entered, state, f.now(), 'death'))
  await f.api(other, 'cancel', restore)
  const after = await f.api(token, 'me')
  assert.equal(after.tickets, 0)
  assert.equal(after.gold, full.gold + receipt.result.gold)
  assert.equal(after.active, null)
})

test('S04 X03 | zero-tick quits leave the run, reservation and public records intact', async t => {
  const f = await fixture(t)
  const { token } = await f.guest()
  const other = await f.second(token)

  async function rejectAndCancel(ticketCount, chosen, save) {
    const before = await ledger(f, token)
    let run = await f.start(token, 1, ticketCount > 0)
    assert.equal(run.tickets, ticketCount)
    const log = Array.from({ length: chosen }, (_, i) => [0, i % 3, 0])
    const state = replay(initial(run), log)
    assert.equal(state.ticks, 0)
    assert.equal(state.pending, ticketCount - chosen)
    if (save) {
      run = await f.api(token, 'save', op({ ...runRef(run), log }))
      assert.deepEqual(run.log, log)
      assert.equal(run.rev, 1)
    }
    f.advance(120_000)
    const reserved = await ledger(f, other)
    assert.deepEqual(reserved[0].active, run)
    assert.equal(reserved[0].tickets, 0)
    const quit = finish(run, log)
    await f.api(token, 'finish', quit, 409, 'NOT_STARTED')
    await f.api(other, 'finish', quit, 409, 'NOT_STARTED')
    assert.deepEqual(await ledger(f, token), reserved)

    const cancel = op(runRef(run))
    const rival = op(runRef(run))
    const cancelOn = (auth, body) => f.http('/v1/cancel', auth, JSON.stringify(body))
    const attempts = await Promise.all([cancelOn(token, cancel), cancelOn(other, rival)])
    assert.deepEqual(attempts.map(response => response.status).sort(), [200, 404])
    assert.deepEqual(JSON.parse(attempts.find(response => response.status === 404).data), { error: 'NO_RUN' })
    assert.deepEqual(JSON.parse(attempts.find(response => response.status === 200).data), before[0])
    const winner = attempts[0].status === 200 ? cancel : rival
    assert.deepEqual(await f.api(other, 'cancel', winner), before[0])
    assert.deepEqual(await ledger(f, other), before)
  }

  for (const save of [false, true]) await rejectAndCancel(0, 0, save)
  await earn(f, token, 12)
  for (const n of [1, 2]) {
    await f.api(token, 'buy', op({ quantity: 1 }))
    for (let i = 0; i <= n; i++) {
      for (const save of [false, true]) await rejectAndCancel(n, i, save)
    }
  }
})

test('S04 X03 | first combat tick settles at zero seconds, cancel and finish cannot both commit', async t => {
  const f = await fixture(t)
  const { token } = await f.guest()
  const other = await f.second(token)
  await earn(f, token, 12)
  for (const race of [false, true]) {
    await f.api(token, 'buy', op({ quantity: 1 }))
    const [before, history, ranks] = await ledger(f, token)
    const start = await f.start(token, 1, true)
    const { log, state } = play(start, 1)
    assert.equal(state.ticks, 1)
    assert.deepEqual(log, [[0, 0, 0], [1, 0, 0]])
    const run = await f.api(token, 'save', op({ ...runRef(start), log: log.slice(0, 1) }))
    f.advance(34)
    const quit = finish(run, log)
    const cancel = op(runRef(run))
    const post = (path, auth, body) => f.http('/v1/' + path, auth, JSON.stringify(body))
    const [settled, refunded] = race
      ? await Promise.all([post('finish', token, quit), post('cancel', other, cancel)])
      : [await post('finish', token, quit), await post('cancel', other, cancel)]
    assert.equal(Number(settled.status === 200) + Number(refunded.status === 200), 1)
    const [me, after, board] = await ledger(f, other)
    assert.deepEqual(board, ranks)
    if (settled.status === 200) {
      assert.ok([404, 409].includes(refunded.status))
      const result = expected(run, state, f.now(), 'quit')
      assert.deepEqual(JSON.parse(settled.data).result, result)
      assert.equal(result.seconds, 0)
      assert.deepEqual(me, { ...before, tickets: 0 })
      assert.deepEqual(after, { ...history, recent: [result, ...history.recent] })
    } else {
      assert.ok(race && [404, 409].includes(settled.status))
      assert.deepEqual(me, before)
      assert.deepEqual(after, history)
    }
  }
})

test('E11 S04 S05 X05 | exact combat clock boundaries and unconfirmed funds', async t => {
  const f = await fixture(t)
  const { token } = await f.guest()
  let gold = 0
  for (const ticks of [29, 30, 31, 299, 300, 301]) {
    const run = await f.start(token)
    f.advance(60_000)
    const { log, state } = play(run, ticks)
    const active = await f.api(token, 'save', op({ ...runRef(run), log }))
    f.advance(90_000)
    await f.api(token, 'cancel', op(runRef(active)), 409, 'STARTED')
    assert.equal((await f.api(token, 'me')).gold, gold)
    const { result } = await f.api(token, 'finish', finish(active, log))
    assert.deepEqual(result, expected(run, state, f.now(), 'quit'))
    gold += Math.floor(ticks / 300)
    assert.equal((await f.api(token, 'me')).gold, gold)
  }
  const run = await f.start(token)
  const { log } = play(run, 1800)
  f.advance(60_000)
  await f.api(token, 'buy', op({ quantity: 1 }), 409, 'FUNDS')
  await f.api(token, 'start', op({ weapon: 0, useAll: false }), 409, 'ACTIVE')
  await f.restart()
  const queued = finish(run, log)
  const paid = await f.api(token, 'finish', queued)
  assert.deepEqual(await f.api(token, 'finish', queued), paid)
  assert.equal((await f.api(token, 'me')).gold, gold + 6)
})

test('S04 S05 M04 X04 X05 | invalid traces, stale saves and one death receipt after restart', async t => {
  const f = await fixture(t)
  const { token } = await f.guest()
  const other = await f.second(token)
  const run = await f.start(token, 0)
  const { log, state } = play(run, Infinity)
  const before = await ledger(f, token)
  assert.equal(before[2].mine, null)
  await f.api(token, 'finish', finish(run, log, 'death'), 422, 'REJECTED')
  await f.api(other, 'save', op({ ...runRef(run), log }), 422, 'REJECTED')
  f.advance(3_600_000)
  for (const invalid of [
    [[0, 1, 0]], [[1, 101, 0]], [[1, 0.25, 0]], [[-1, 0, 0]], [[1, 0]],
    [[1, 0, 0, 0]], [[0, 3, 0]], [[Number.MAX_SAFE_INTEGER + 1, 0, 0]],
    [...log, [1, 0, 0]], [[log[0][0] + 1, 0, 0]]
  ]) {
    await f.api(token, 'finish', finish(run, invalid), 422, 'REJECTED')
  }
  await f.api(token, 'finish', finish(run, [[1, 0, 0]], 'death'), 422, 'REJECTED')
  await f.api(token, 'finish', finish(run, log, 'quit'), 422, 'REJECTED')
  await f.api(token, 'finish', { ...finish(run, log, 'death'), score: 999999, gold: 999999 }, 422, 'REJECTED')
  assert.deepEqual(await ledger(f, other), before)
  const prefix = log.slice(0, 1)
  const save = op({ ...runRef(run), log: prefix })
  const saved = await f.api(token, 'save', save)
  assert.deepEqual(saved, { ...run, log: prefix, rev: 1 })
  assert.deepEqual(await f.api(other, 'save', save), saved)
  await f.api(token, 'save', op({ ...runRef(run), log }), 409, 'STALE')
  await f.api(other, 'finish', finish(run, log, 'death'), 409, 'STALE')
  const fork = [[prefix[0][0], 1, 0]]
  await f.api(token, 'save', op({ ...runRef(saved), log: fork }), 409, 'STALE')
  await f.api(token, 'finish', finish(saved, fork), 409, 'STALE')
  await f.api(token, 'cancel', op(runRef(saved)), 409, 'STARTED')
  await f.restart()
  assert.deepEqual((await f.api(other, 'me')).active, saved)
  assert.deepEqual(replay(initial(saved), saved.log), replay(initial(run), prefix))
  const pending = finish(saved, log, 'death')
  const [receipt, duplicate] = await Promise.all([
    f.api(token, 'finish', pending),
    f.api(other, 'finish', { ...pending, id: randomUUID() })
  ])
  assert.deepEqual(receipt, duplicate)
  assert.deepEqual(receipt.result, expected(run, state, f.now(), 'death'))
  assert.match(receipt.result.lastHit, /[가-힣]/)
  assert.equal(receipt.improved, true)
  assert.deepEqual(receipt.best, receipt.result)
  await f.restart()
  f.advance(86_400_000)
  assert.deepEqual(await f.api(other, 'finish', pending), receipt)
  await f.api(token, 'finish', finish(saved, prefix), 409, 'CONFLICT')
  const [me, history, ranks] = await ledger(f, token)
  assert.equal(me.active, null)
  assert.equal(me.gold, receipt.result.gold)
  assert.deepEqual(history, { recent: [receipt.result], best: receipt.result })
  assert.equal(ranks.top.length, 1)
  assert.equal(ranks.mine.score, receipt.result.score)
})

test('X02 X03 X04 E11 | one to eight tickets, ordinary retries and a real one-minute boss checkpoint', async t => {
  const f = await fixture(t)
  const { token } = await f.guest()
  await earn(f, token, 48)
  for (let n = 1; n <= 8; n++) {
    const paid = await f.api(token, 'buy', op({ quantity: 1 }))
    assert.equal(paid.tickets, n)
    assert.equal(paid.gold, 48 - 6 * n)
    const ordinary = await f.start(token)
    assert.equal(ordinary.tickets, 0)
    assert.equal((await f.api(token, 'me')).tickets, n)
    await f.api(token, 'cancel', op(runRef(ordinary)))
    const run = await f.start(token, 1, true)
    assert.equal(run.tickets, n)
    const choices = []
    for (let i = 0; i < n; i++) {
      const state = replay(initial(run), choices)
      assert.equal(state.pending, n - i)
      assert.equal(state.ticks, 0)
      assert.equal(state.fieldTicks, 450 * n)
      assert.equal(state.score, 0)
      assert.equal(state.gold, 0)
      choices.push([0, 0, 0])
    }
    const ready = replay(initial(run), choices)
    assert.equal(ready.level, n + 1)
    assert.equal(ready.xp, 0)
    assert.equal(ready.nextBoss.inTicks, 5400 - 450 * n)
    if (n < 8) {
      await f.api(token, 'cancel', op(runRef(run)))
      continue
    }
    const { log, state } = play(run, 1800)
    assert.equal(state.fieldTicks, 5400)
    assert.ok(state.boss)
    f.advance(60_000)
    const saved = await f.api(token, 'save', op({ ...runRef(run), log }))
    await f.restart()
    f.advance(60_000)
    const me = await f.api(token, 'me')
    assert.deepEqual(me.active, saved)
    assert.deepEqual(replay(initial(me.active), me.active.log), state)
    await f.api(token, 'cancel', op(runRef(saved)), 409, 'STARTED')
    const receipt = await f.api(token, 'finish', finish(saved, log))
    assert.deepEqual(receipt.result, expected(run, state, f.now(), 'quit'))
    assert.equal(receipt.result.score, 60)
    assert.equal(receipt.result.gold, 6)
    assert.equal((await f.api(token, 'me')).tickets, 0)
  }
})

test('S06 X06 | latest twenty by settlement order, personal best outside that window', async t => {
  const f = await fixture(t)
  const { token } = await f.guest()
  const second = await f.second(token)
  const best = await settle(f, token, await f.start(token), 600)
  const recent = []
  for (let i = 1; i <= 21; i++) {
    const run = await f.start(token, i % 3)
    recent.unshift(await settle(f, token, run, 30 + i))
  }
  await f.restart()
  assert.deepEqual(await f.api(second, 'history'), { recent: recent.slice(0, 20), best })
  assert.deepEqual((await f.api(second, 'me')).best, best)
})

test('S07 X06 | world top 100, personal neighbors, first-confirmed tie order and public fields', async t => {
  const f = await fixture(t)
  const viewer = await f.guest()
  assert.deepEqual(await f.api(viewer.token, 'ranks'), { top: [], mine: null, around: [] })
  const players = []
  const rows = []
  for (let i = 0; i < 103; i++) {
    f.advance(61_000)
    const p = await f.guest()
    players.push(p)
    const weapon = i % 3
    await settle(f, p.token, await f.start(p.token, weapon), 60)
    rows.push({ rank: i + 1, name: p.me.name, score: 2, weapon, tickets: 0 })
  }
  async function check(index) {
    const ranks = await f.api(players[index].token, 'ranks')
    const i = rows.findIndex(row => row.name === players[index].me.name)
    assert.deepEqual(ranks.top, rows.slice(0, 100))
    assert.deepEqual(ranks.mine, rows[i])
    assert.deepEqual(ranks.around, rows.slice(Math.max(0, i - 2), i + 3))
  }
  for (const index of [0, 50, 99, 100, 102]) await check(index)
  const a = players[0].token
  for (const ticks of [60, 30]) {
    await settle(f, a, await f.start(a, 2), ticks)
    await check(0)
  }
  const run = await f.start(a)
  await f.api(a, 'finish', finish(run, [[3000, 0, 0]]), 422, 'REJECTED')
  await check(0)
  await settle(f, a, run, 90)
  Object.assign(rows[0], { score: 3, weapon: 1 })
  await check(1)
  const newcomer = players[102].token
  await settle(f, newcomer, await f.start(newcomer, 2), 120)
  const promoted = rows.pop()
  rows.unshift({ ...promoted, score: 4, weapon: 2 })
  rows.forEach((row, i) => { row.rank = i + 1 })
  await check(0)
  await check(102)
  assert.deepEqual(await f.api(viewer.token, 'ranks'), { top: rows.slice(0, 100), mine: null, around: [] })
})

test('X01 S01 | public module MIME, malformed requests and private file boundary', async t => {
  const f = await fixture(t)
  const module = await f.http('/shared/engine.mjs')
  assert.equal(module.status, 200)
  assert.match(module.headers['content-type'], /javascript/i)
  for (const path of [
    '/server/index.mjs', '/server/README.md', '/tests/server/service.test.mjs',
    '/private.db', '/shared/../server/index.mjs', '/shared/%2e%2e%2fserver/index.mjs',
    '/client/..%5Cserver%5Cindex.mjs', '/shared/%00', '/shared/', '/.env'
  ]) {
    const res = await f.http(path)
    assert.ok([400, 403, 404].includes(res.status), path + ' returned ' + res.status)
  }
  const malformed = await f.http('/v1/guest', null, '{')
  assert.equal(malformed.status, 400)
  assert.deepEqual(JSON.parse(malformed.data), { error: 'INVALID' })
  await f.api(null, 'guest', { id: 'short' }, 400, 'INVALID')
  const { token } = await f.guest()
  for (const weapon of [-1, 3, 1.5]) {
    await f.api(token, 'start', op({ weapon, useAll: false }), 400, 'INVALID')
  }
  assert.equal((await f.api(token, 'me')).active, null)
})
