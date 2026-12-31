import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createService } from '../../server/index.mjs'
import { createRun, step, choose, replay, weapons } from '../../shared/engine.mjs'

const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_PATH || join(homedir(),
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
)
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const evidence = process.env.MOBILE_EVIDENCE_DIR || join(tmpdir(), 'ember-portrait')
const compact = { width: 320, height: 568 }
const tall = { width: 430, height: 932 }

async function session(t, viewport = compact) {
  const dir = await mkdtemp(join(tmpdir(), 'ember-mobile-'))
  let browser
  let service
  t.after(async () => {
    await browser?.close()
    await service?.close()
    await rm(dir, { recursive: true, force: true })
  })
  let offset = 0
  service = createService({ dbPath: join(dir, 'empty.sqlite'), now: () => Date.now() + offset })
  service.server.listen(0, '127.0.0.1')
  await once(service.server, 'listening')
  const origin = 'http://127.0.0.1:' + service.server.address().port
  browser = await chromium.launch({ executablePath: chrome, headless: true })
  const context = await browser.newContext({
    viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'ko-KR'
  })
  const page = await context.newPage()
  const faults = []
  const external = new Set()
  let authorization
  page.setDefaultTimeout(6000)
  page.on('pageerror', err => faults.push(err.message))
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.origin === origin && url.pathname.startsWith('/v1/')) {
      authorization = request.headers().authorization || authorization
    }
  })
  await context.route(/^https?:/, route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    external.add(url.origin)
    return route.abort()
  })
  t.after(() => {
    assert.deepEqual([...external], [], 'unexpected online dependency')
    assert.deepEqual(faults, [], 'uncaught browser errors')
  })
  const response = await page.goto(origin)
  assert.equal(response.status(), 200, 'F3 client required at /')
  await page.getByRole('heading', { name: /잿빛\s*조수/ }).waitFor()
  async function api(path, body) {
    assert.ok(authorization, 'expected an authenticated UI request')
    const response = await fetch(origin + '/v1/' + path, {
      headers: { authorization, 'content-type': 'application/json' },
      method: body ? 'POST' : 'GET',
      body: body && JSON.stringify({ id: crypto.randomUUID(), ...body })
    })
    assert.equal(response.status, 200, path + ' HTTP status')
    return response.json()
  }
  return { page, api, advanceServer: ms => { offset += ms } }
}

function button(page, name) {
  return page.getByRole('button', { name }).first()
}

async function tap(page, name) {
  const target = button(page, name)
  await target.waitFor()
  await target.tap()
}

async function photo(page, name) {
  await mkdir(evidence, { recursive: true })
  await page.screenshot({ path: join(evidence, name + '.png') })
}

async function checkLayout(page) {
  const issues = await page.evaluate(() => {
    const errors = []
    if (document.documentElement.scrollWidth > innerWidth + 1) errors.push('horizontal overflow')
    for (const el of document.querySelectorAll('button, [role=button]')) {
      if (!el.checkVisibility() || el.disabled) continue
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top >= innerHeight) continue
      const name = el.getAttribute('aria-label') || el.innerText
      if (!name.trim() || el.tabIndex < 0 || rect.left < -1 || rect.right > innerWidth + 1) {
        errors.push(name || 'missing label')
      }
    }
    return errors
  })
  assert.deepEqual(issues, [])
}

async function home(page) {
  await button(page, /^출격$/).waitFor()
}

async function back(page) {
  await tap(page, /^뒤로$/)
}

async function selectWeapon(page, weapon) {
  await tap(page, /출격/)
  const intro = button(page, /무기 선택/)
  await intro.or(button(page, /출격 확정/)).first().waitFor()
  if (await intro.isVisible()) await intro.tap()
  await tap(page, new RegExp(weapons[weapon].name))
}

async function launch(page) {
  await tap(page, /출격 확정/)
  await button(page, /일시\s*정지/).waitFor()
}

async function waitUntil(read, matches, timeout = 7000) {
  const deadline = Date.now() + timeout
  do {
    const value = await read()
    if (matches(value)) return value
    await new Promise(resolve => setTimeout(resolve, 120))
  } while (Date.now() < deadline)
  assert.fail('Expected state did not arrive in ' + timeout + ' ms')
}

async function quit(page) {
  await tap(page, /포기/)
  await tap(page, /확정|확인|포기하기|정산|예,? 포기/)
}

test('M01 M02 X01 S01 S07: compact Korean home, empty records and keyboard access', async t => {
  const { page, api } = await session(t)
  await photo(page, 'compact-first')
  await home(page)
  await checkLayout(page)
  await photo(page, 'compact-home')
  await tap(page, /도움말/)
  await page.getByText(/공격은 자동/).first().waitFor()
  await back(page)
  for (const name of [/출격/, /상점/, /기록/, /순위/, /설정/, /계정/]) {
    const target = button(page, name)
    await target.waitFor()
    assert.ok(await target.isEnabled(), String(name))
    await target.focus()
    assert.ok(await target.evaluate(element => element === document.activeElement))
  }
  await page.keyboard.press('Enter')
  await page.getByText(/연결|복구/).first().waitFor()
  await back(page)
  await tap(page, /순위/)
  await page.getByText(/기록 없음|첫 기록 전/).first().waitFor()
  assert.deepEqual(await api('ranks'), { top: [], around: [], mine: null })
  const me = await api('me')
  assert.equal(me.gold, 0)
  assert.equal(me.tickets, 0)
  assert.equal(me.active, null)
  assert.equal(me.best, null)
  await photo(page, 'empty-ranks')
})

async function verifySettings(t, labels) {
  const { page } = await session(t, tall)
  await home(page)
  await tap(page, /설정/)
  await checkLayout(page)
  await photo(page, 'tall-settings')
  const expected = []
  for (const label of labels) {
    const control = page.getByRole('checkbox', { name: label })
      .or(page.getByRole('switch', { name: label }))
      .or(page.getByRole('button', { name: label }))
      .or(page.getByRole('slider', { name: label })).first()
    await control.waitFor()
    const state = () => control.evaluate(el => [
      el.checked, el.getAttribute('aria-checked'), el.getAttribute('aria-pressed'),
      el.value, el.innerText, el.getAttribute('aria-label'), el.getAttribute('aria-valuenow')
    ])
    const before = await state()
    if (await control.evaluate(el => el.type === 'range')) {
      await control.press(before[3] === '0' ? 'End' : 'Home')
    } else {
      await control.tap()
    }
    await waitUntil(state, current => JSON.stringify(current) !== JSON.stringify(before))
    expected.push({ state, value: await state() })
  }
  await back(page)
  await page.reload()
  await home(page)
  await tap(page, /설정/)
  for (const { state, value } of expected) assert.deepEqual(await state(), value)
}

test('M06 X01: vibration, shake and effects survive reload', async t => {
  await verifySettings(t, [/진동/, /흔들/, /공격 효과|연출|효과 강도/])
})

test('M06: music and sound effects controls survive reload', async t => {
  await verifySettings(t, [/배경음|음악/, /효과음/])
})

test('S02 S04 S08 X01: insufficient funds, prelaunch cancellation and deletion warning', async t => {
  const { page, api } = await session(t)
  await home(page)
  await tap(page, /상점/)
  await page.getByText(/부족|모자라|골드가 필요/).first().waitFor()
  await checkLayout(page)
  await photo(page, 'compact-shop')
  await back(page)
  await selectWeapon(page, 2)
  await back(page)
  assert.equal((await api('me')).active, null)
  assert.deepEqual((await api('history')).recent, [])
  await tap(page, /계정/)
  await page.getByText(/개인정보|개인 정보/).first().waitFor()
  await page.getByText(/문의/).first().waitFor()
  await tap(page, /삭제/)
  await page.getByText(/기록.*골드|골드.*기록/).first().waitFor()
  await tap(page, /취소|아니/)
  assert.equal((await api('me')).gold, 0)
})

async function touch(page) {
  const cdp = await page.context().newCDPSession(page)
  return (type, points = []) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map(([x, y], id) => ({ x, y, id: id + 1 }))
  })
}

async function drag(page, start, delta, end) {
  const send = await touch(page)
  const [x, y] = start
  const [dx, dy] = delta
  await send('touchStart', [start])
  await send('touchMove', [[x + dx, y + dy]])
  await page.waitForTimeout(400)
  await send(end)
  await page.waitForTimeout(450)
}

function secondsPattern(seconds) {
  const minutes = Math.floor(seconds / 60)
  const rest = String(seconds % 60).padStart(2, '0')
  return new RegExp('(?:^|[^0-9])(?:0?' + minutes + ':' + rest + '|' + seconds + '초)(?![0-9])')
}

test('M02 M03 E01 E11 X04: touch origin, lift, cancel, pause and resume', async t => {
  const { page, api } = await session(t)
  await home(page)
  await selectWeapon(page, 0)
  await photo(page, 'compact-weapon')
  await launch(page)
  await page.getByText(secondsPattern(1)).first().waitFor()
  await drag(page, [65, 365], [65, 0], 'touchEnd')
  await drag(page, [250, 280], [-62, 0], 'touchCancel')
  await tap(page, /일시\s*정지/)
  await checkLayout(page)
  await page.getByText(weapons[0].name, { exact: false }).first().waitFor()
  const saved = await waitUntil(() => api('me'), me => me.active?.log.some(([, x]) => x < 0))
  const run = saved.active
  assert.equal(run.tickets, 0)
  assert.equal(run.weapon, 0)
  const positive = run.log.findIndex(([n, x]) => n > 0 && x > 0)
  const negative = run.log.findIndex(([n, x]) => n > 0 && x < 0)
  assert.ok(positive >= 0 && negative > positive, 'both thumb origins control movement')
  const resting = ([count, x, y]) => count >= 3 && x === 0 && y === 0
  assert.ok(run.log.slice(positive + 1, negative).some(resting), 'lift stops movement')
  assert.ok(run.log.slice(negative + 1).some(resting), 'cancel stops movement')
  const paused = replay(run, run.log)
  assert.equal(paused.score, Math.floor(paused.ticks / 30))
  await photo(page, 'combat-paused')
  await page.waitForTimeout(1200)
  assert.deepEqual((await api('me')).active.log, run.log)
  await page.reload()
  await tap(page, /이어|재개/)
  if (await button(page, /계속하기/).isVisible()) await button(page, /계속하기/).tap()
  await button(page, /일시\s*정지/).waitFor()
  await page.getByText(/전투 준비/).first().waitFor({ state: 'hidden' })
  await page.waitForTimeout(1300)
  await tap(page, /일시\s*정지/)
  const resumed = (await api('me')).active
  assert.equal(resumed.runId, run.runId)
  assert.deepEqual(resumed.log.slice(0, run.log.length), run.log)
  const restored = replay(resumed, resumed.log)
  assert.ok(restored.ticks - paused.ticks < 90, 'exclude reload and paused time')
  assert.ok(resumed.log.slice(run.log.length).every(([, x, y]) => !x && !y), 'no tap leakage')
  await tap(page, /포기/)
  await tap(page, /취소|아니/)
  assert.equal((await api('me')).active.runId, run.runId)
  assert.equal((await api('history')).recent.length, 0)
})

test('M03 M04 S04 X05: lose a real finish response, reload with API down, recover once', async t => {
  const { page, api } = await session(t, tall)
  await home(page)
  await selectWeapon(page, 1)
  await launch(page)
  await page.getByText(secondsPattern(2)).first().waitFor()
  await photo(page, 'tall-combat')
  let disconnected = true
  let interruptedSaves = 0
  let payment
  const sent = []
  await page.route('**/v1/**', async route => {
    const request = route.request()
    if (new URL(request.url()).pathname === '/v1/finish') {
      sent.push(request.postDataJSON())
      if (!payment) {
        const receipt = await route.fetch()
        assert.equal(receipt.status(), 200)
        payment = await receipt.json()
        disconnected = true
        return route.abort('connectionfailed')
      }
    }
    if (disconnected) {
      if (request.url().endsWith('/save')) interruptedSaves++
      return route.abort('internetdisconnected')
    }
    await route.continue()
  })
  const card = button(page, /신규 획득|진화|패시브/)
  const deadline = Date.now() + 18000
  while (!await page.getByText(secondsPattern(11)).first().isVisible() && Date.now() < deadline) {
    if (await card.isVisible()) await card.tap()
    await page.waitForTimeout(150)
  }
  assert.ok(interruptedSaves > 0, 'gameplay continued with API unavailable')
  disconnected = false
  await tap(page, /일시\s*정지/)
  await quit(page)
  await page.getByText(/대기/).first().waitFor()
  await waitUntil(() => payment, Boolean)
  const { result } = payment
  assert.equal(result.weapon, 1)
  assert.equal(result.reason, 'quit')
  assert.ok(result.gold >= 1)
  assert.equal(result.gold, Math.floor(result.seconds / 10))
  assert.equal(result.score, result.seconds)
  await photo(page, 'pending-finish')
  await page.reload()
  await page.getByText(/대기/).first().waitFor()
  disconnected = false
  await waitUntil(() => sent.length, count => count >= 2, 20000)
  assert.ok(sent.every(item => item.id === sent[0].id), 'same retry id')
  for (const item of sent) assert.deepEqual(item, sent[0])
  await waitUntil(() => page.getByText(/대기/).first().isVisible(), visible => !visible, 15000)
  const me = await api('me')
  assert.equal(me.gold, result.gold)
  assert.equal(me.active, null)
  assert.equal(me.best.runId, result.runId)
  const history = await api('history')
  assert.deepEqual(history.recent, [result])
  assert.equal((await api('ranks')).mine.score, result.score)
})

// Replay a legal, server-acknowledged prefix. The browser renders the last
// combat interval and submits the actual death through the normal UI.
async function saveBeforeDeath({api, advanceServer}) {
  const { active } = await api('start', { weapon: 0, useAll: false })
  const state = createRun(active)
  const log = []
  while (state.phase !== 'dead' && state.ticks < 30 * 600) {
    if (state.phase === 'choice') {
      const passive = state.cards.findIndex(card => card.id === 13 || card.id === 14)
      const index = passive < 0 ? 0 : passive
      choose(state, index)
      log.push([0, index, 0])
    } else {
      step(state, 0, 0)
      const last = log.at(-1)
      if (last?.[0]) last[0]++
      else log.push([1, 0, 0])
    }
  }
  assert.equal(state.phase, 'dead')
  const end = log.at(-1)
  end[0] -= Math.min(45, end[0] - 1)
  advanceServer(Math.ceil(state.ticks * 1000 / 30))
  const saved = await api('save', { runId: active.runId, rev: active.rev, log })
  assert.equal(saved.runId, active.runId)
  return active
}

test('M04 S04 S06 E11: resume before natural death and retry with the same weapon', async t => {
  const device = await session(t)
  const { page, api } = device
  await home(page)
  const initial = await saveBeforeDeath(device)
  await page.reload()
  const finish = page.waitForResponse(response =>
    response.url().endsWith('/v1/finish') && response.ok(), { timeout: 14000 })
  await tap(page, /이어|재개/)
  const retry = button(page, /재도전|다시 도전/)
  const receipt = await finish
  const { result, improved } = await receipt.json()
  const log = receipt.request().postDataJSON().log
  const state = replay(initial, log)
  assert.equal(state.phase, 'dead')
  assert.equal(result.lastHit, state.lastHit)
  assert.equal(result.score, Math.floor(state.ticks / 30))
  assert.equal(result.gold, Math.floor(state.ticks / 300))
  assert.equal(result.kills, state.kills)
  assert.equal(result.bosses, state.bossKills)
  assert.deepEqual(result.build, { skills: state.skills, passives: state.passives })
  assert.equal(improved, true)
  await retry.waitFor()
  await page.getByText(result.lastHit, { exact: false }).first().waitFor()
  await page.getByText(/최고/).first().waitFor()
  await button(page, /상점/).waitFor()
  await button(page, /순위/).waitFor()
  await checkLayout(page)
  await photo(page, 'death-result')
  await retry.tap()
  const confirm = button(page, /출격 확정/)
  await confirm.waitFor()
  assert.equal(await button(page, new RegExp(weapons[initial.weapon].name)).getAttribute('aria-pressed'), 'true')
  await confirm.tap()
  const me = await waitUntil(() => api('me'), me => me.active)
  assert.equal(me.active.weapon, initial.weapon)
  assert.equal(me.active.tickets, 0)
  assert.notEqual(me.active.runId, initial.runId)
})

// Earn through real start/finish requests. Only the disposable server's elapsed
// time advances during setup. Browser timers and gameplay are never accelerated.
async function earn({ api, advanceServer }, amount) {
  const { active } = await api('start', { weapon: 1, useAll: false })
  const state = createRun(active)
  const log = []
  while (state.gold < amount && state.phase !== 'dead') {
    if (state.phase === 'choice') {
      choose(state, 0)
      log.push([0, 0, 0])
    } else {
      step(state, 0, 0)
      const last = log.at(-1)
      if (last?.[0]) last[0]++
      else log.push([1, 0, 0])
    }
  }
  advanceServer(Math.ceil(state.ticks * 1000 / 30))
  await api('finish', {
    runId: active.runId, rev: active.rev, log,
    reason: state.phase === 'dead' ? 'death' : 'quit'
  })
  return (await api('me')).gold
}

test('S02 S03 X02 X03 E03: full ticket preview, sequential choices and durable prefix', async t => {
  const device = await session(t, tall)
  const { page, api } = device
  await home(page)
  let gold = 0
  for (let i = 0; i < 4 && gold < 48; i++) gold = await earn(device, 48 - gold)
  assert.equal(gold, 48)
  await api('buy', { quantity: 8 })
  await page.reload()
  await home(page)
  await selectWeapon(page, 0)
  await tap(page, /전부 사용|모두 사용/)
  for (const label of [/8\s*장/, /(?:레벨|Lv\.?)\s*9/i, /2:00|2분|120초/, /1:00|1분|60초/]) {
    await page.getByText(label).first().waitFor()
  }
  await photo(page, 'ticket-preview')
  await tap(page, /출격 확정/)
  const me = await waitUntil(() => api('me'), me => me.active)
  assert.equal(me.active.tickets, 8)
  assert.equal(me.tickets, 0)
  const initial = me.active
  let state = createRun(initial)
  for (let choice = 0; choice < 8; choice++) {
    assert.equal(state.pending, 8 - choice)
    assert.equal(state.ticks, 0)
    assert.equal(state.fieldTicks, 3600)
    assert.equal(state.score, 0)
    assert.equal(state.gold, 0)
    assert.equal(new Set(state.cards.map(card => card.id)).size, 3)
    await page.getByText(new RegExp('남은 선택\\s*' + (8 - choice) + '회')).first().waitFor()
    for (const { name, kind, before, after, warning } of state.cards) {
      const option = button(page, new RegExp(name))
      await option.waitFor()
      for (const detail of [kind, before, after, warning].filter(Boolean)) {
        await option.getByText(detail, { exact: false }).first().waitFor()
      }
    }
    if (choice === 0) await photo(page, 'first-growth')
    if (choice === 3) {
      const saved = await waitUntil(() => api('me'), me => me.active?.log.length === choice)
      await page.reload()
      await tap(page, /이어|재개/)
      const restored = (await api('me')).active
      assert.equal(restored.runId, initial.runId)
      assert.deepEqual(restored.log, saved.active.log)
      assert.deepEqual(replay(restored, restored.log), state)
    }
    // A fresh finger after the previous choice transition.
    await page.waitForTimeout(480)
    await tap(page, new RegExp(state.cards[0].name))
    choose(state, 0)
  }
  await button(page, /일시\s*정지/).waitFor()
  assert.equal(state.level, 9)
  assert.equal(state.xp, 0)
  await page.getByText(/전투 준비/).first().waitFor({ state: 'hidden' })
  await page.waitForTimeout(500)
  await tap(page, /일시\s*정지/)
  const current = (await api('me')).active
  assert.equal(current.runId, initial.runId)
  assert.deepEqual(current.log.slice(0, 8), Array.from({ length: 8 }, () => [0, 0, 0]))
  await quit(page)
  const settled = await waitUntil(() => api('me'), me => !me.active)
  assert.equal(settled.tickets, 0)
  const latest = (await api('history')).recent[0]
  assert.equal(latest.tickets, 8)
  assert.ok(latest.score < 15, 'no skipped field time in score')
})

test('S07 X06: an open ranking updates within five seconds of a separate receipt', async t => {
  const { page } = await session(t)
  await home(page)
  await tap(page, /순위/)
  await page.getByText(/기록 없음|첫 기록 전/).first().waitFor()
  const base = page.url().split('/').slice(0, 3).join('/') + '/v1/'
  const guest = await fetch(base + 'guest', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: crypto.randomUUID() })
  })
  assert.ok(guest.ok)
  const { token, me } = await guest.json()
  const post = async (path, data) => {
    const response = await fetch(base + path, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ id: crypto.randomUUID(), ...data })
    })
    assert.ok(response.ok)
    return response.json()
  }
  const { active } = await post('start', { weapon: 2, useAll: false })
  await page.waitForTimeout(1200)
  await post('finish', { runId: active.runId, rev: 0, log: [[30, 0, 0]], reason: 'quit' })
  const start = performance.now()
  await page.getByText(me.name, { exact: false }).first().waitFor({ timeout: 5000 })
  const elapsed = performance.now() - start
  t.diagnostic('visible ranking update after receipt in ms: ' + elapsed.toFixed(1))
  assert.ok(elapsed <= 5000)
  await page.getByText(weapons[2].name, { exact: false }).first().waitFor()
  assert.ok(!(await page.locator('body').innerText()).includes(token))
  await photo(page, 'live-ranks')
})

test('M05 M06 M07: foreground canvas changes, audio graph activation and frame sample', async t => {
  const { page } = await session(t, tall)
  const cdp = await page.context().newCDPSession(page)
  const running = new Set()
  function observe({ context }) {
    if (context.contextState === 'running') running.add(context.contextId)
  }
  cdp.on('WebAudio.contextCreated', observe)
  cdp.on('WebAudio.contextChanged', observe)
  await cdp.send('WebAudio.enable')
  await home(page)
  await selectWeapon(page, 1)
  await launch(page)
  const world = page.locator('canvas:visible').first()
  await world.waitFor()
  const before = await world.screenshot()
  const sample = await page.evaluate(() => new Promise(resolve => {
    const frames = []
    function frame(time) {
      frames.push(time)
      if (time - frames[0] >= 1000) {
        const gaps = frames.slice(1).map((time, i) => time - frames[i])
        resolve({ fps: gaps.length * 1000 / (time - frames[0]), maxGap: Math.max(...gaps) })
      } else requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }))
  assert.notDeepEqual(await world.screenshot(), before)
  t.diagnostic('Headless foreground frame callbacks, early combat: ' + JSON.stringify(sample))
  const playingMedia = await page.evaluate(() =>
    [...document.querySelectorAll('audio,video')].some(media => !media.paused && !media.muted))
  await photo(page, 'tall-world')
  assert.ok(running.size || playingMedia, 'audio should be active after user gesture')
})

// QA2 S04/X03. Use real earned tickets and compare all three public ledgers,
// including the pre-existing score and history used to fund this run.
async function reserveTickets(t, count) {
  const device = await session(t, tall)
  const { page, api } = device
  await home(page)
  const cost = 6 * count
  assert.equal(await earn(device, cost), cost)
  await api('buy', { quantity: count })
  await page.reload()
  await home(page)
  const before = await ledger(api)
  assert.equal(before.tickets, count)
  const actions = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path === '/v1/cancel' || path === '/v1/finish') {
      actions.push({ path, body: request.postDataJSON() })
    }
  })
  await selectWeapon(page, 0)
  await tap(page, /전부 사용|모두 사용/)
  await tap(page, /출격 확정/)
  await page.getByRole('heading', { name: /성장 선택/ }).waitFor()
  const { active, tickets } = await api('me')
  assert.equal(active.tickets, count)
  assert.equal(tickets, 0)
  return { ...device, before, active, actions }
}

async function ledger(api) {
  const { gold, tickets, best } = await api('me')
  return { gold, tickets, best, history: await api('history'), ranks: await api('ranks') }
}

async function confirmRefund({ page, api, before, actions }, active) {
  assert.equal(replay(active, active.log).ticks, 0)
  assert.deepEqual(actions, [])
  await page.waitForTimeout(500)
  await tap(page, /출격 취소|포기/)
  await tap(page, /취소 확정/)
  await waitUntil(() => api('me'), me => !me.active)
  assert.equal(actions[0].path, '/v1/cancel')
  const { id, runId, rev } = actions[0].body
  assert.ok(id)
  assert.equal(runId, active.runId)
  assert.equal(rev, active.rev)
  assert.deepEqual(actions.map(item => item.path), ['/v1/cancel'])
  assert.deepEqual(await ledger(api), before)
  const retry = await api('cancel', { id, runId, rev })
  assert.equal(retry.active, null)
  assert.deepEqual(await ledger(api), before)
  await page.reload()
  await home(page)
  assert.equal((await api('me')).active, null)
  assert.deepEqual(await ledger(api), before)
}

test('B1 S04 X03: decline during growth, then cancel with a durable partial choice', async t => {
  const run = await reserveTickets(t, 2)
  const { page, api, active } = run
  await page.waitForTimeout(480)
  const first = createRun(active).cards[0]
  await tap(page, new RegExp(first.name))
  const saved = await waitUntil(() => api('me'), me => me.active?.log.length === 1)
  await page.waitForTimeout(500)
  await tap(page, /출격 취소/)
  await tap(page, /취소하지 않기/)
  assert.deepEqual((await api('me')).active, saved.active)
  assert.equal((await api('me')).tickets, 0)
  await confirmRefund(run, saved.active)
})

test('B1 S04 X03: pre-tick home restores the full reservation after every choice was saved', async t => {
  const run = await reserveTickets(t, 1)
  const { page, api, active } = run
  const saved = await api('save', { runId: active.runId, rev: active.rev, log: [[0, 0, 0]] })
  assert.equal(replay(saved, saved.log).pending, 0)
  await page.reload()
  await button(page, /이어/).waitFor()
  await confirmRefund(run, saved)
})

test('B1 S04 X03: readiness countdown still permits a refund before the first tick', async t => {
  const run = await reserveTickets(t, 1)
  const { page, api, active } = run
  await api('save', { runId: active.runId, rev: active.rev, log: [[0, 0, 0]] })
  await page.reload()
  await tap(page, /이어/)
  await page.getByText(/전투 준비/).first().waitFor()
  await tap(page, /일시\s*정지/)
  await button(page, /출격 취소/).waitFor()
  await confirmRefund(run, (await api('me')).active)
})

test('B1 S04 X03: a single saved combat tick settles at zero seconds without refund', async t => {
  const { page, api, active, before, actions, advanceServer } = await reserveTickets(t, 1)
  advanceServer(34)
  const log = [[0, 0, 0], [1, 0, 0]]
  const saved = await api('save', { runId: active.runId, rev: active.rev, log })
  assert.equal(replay(saved, saved.log).ticks, 1)
  await page.reload()
  await button(page, /이어/).waitFor()
  await quit(page)
  const me = await waitUntil(() => api('me'), me => !me.active)
  assert.deepEqual(actions.map(item => item.path), ['/v1/finish'])
  assert.equal(actions[0].body.rev, saved.rev)
  assert.deepEqual(actions[0].body.log, log)
  assert.equal(actions[0].body.reason, 'quit')
  assert.equal(me.tickets, 0)
  assert.equal(me.gold, before.gold)
  const { recent } = await api('history')
  assert.equal(recent.length, before.history.recent.length + 1)
  assert.equal(recent[0].runId, active.runId)
  assert.equal(recent[0].tickets, 1)
  assert.equal(recent[0].seconds, 0)
  assert.equal(recent[0].score, 0)
  assert.equal(recent[0].gold, 0)
  assert.deepEqual(await api('ranks'), before.ranks)
})

// B2 QA2 X05/X06/S04. The second device has its own server-issued session.
// Only HTTP and the public Ledger interface participate in conflict setup.
async function linkedPair(t) {
  const device = await session(t, tall)
  const { page, api } = device
  await home(page)
  const { code } = await api('link', {})
  const base = new URL('/v1/', page.url())
  async function send(path, body, token) {
    const headers = { 'content-type': 'application/json' }
    if (token) headers.authorization = 'Bearer ' + token
    const response = await fetch(new URL(path, base), {
      method: body ? 'POST' : 'GET', headers,
      body: body && JSON.stringify({ id: crypto.randomUUID(), ...body })
    })
    assert.equal(response.status, 200, path)
    return response.json()
  }
  const { token, me } = await send('login', { code })
  assert.equal(me.userId, (await api('me')).userId)
  return { ...device, remote: (path, body) => send(path, body, token) }
}

async function queueOffline(device, local, useAll = false) {
  const { page, api, advanceServer } = device
  const { active } = await api('start', { weapon: 1, useAll })
  if (typeof local === 'function') local = local(active)
  const elapsed = replay(active, local).ticks
  advanceServer(Math.ceil(elapsed * 1000 / 30))
  await page.reload()
  await button(page, /이어/).waitFor()
  // A same-origin document with no game running isolates one public Ledger.
  await page.goto(new URL('/v1/me', page.url()).href)
  await page.route('**/v1/**', route => route.abort('internetdisconnected'))
  const pending = await page.evaluate(async log => {
    const { Ledger } = await import('/client/tide.mjs')
    const book = new Ledger(() => {})
    book.restore()
    for (const tuple of log) book.append(...tuple)
    book.checkpoint('quit')
    try {
      await book.flush()
    } catch {
      // Simulated outage. A new instance must recover the queued operation.
    }
    const restored = new Ledger(() => {})
    restored.restore()
    return { log: restored.run?.log, reason: restored.ending, pending: !!restored.pending }
  }, local)
  assert.deepEqual(pending, { log: local, reason: 'quit', pending: true })
  await page.unroute('**/v1/**')
  return active
}

async function remoteSave(device, run, log) {
  const saved = await device.remote('save', { runId: run.runId, rev: run.rev, log })
  assert.deepEqual(saved.log, log)
  return saved
}

async function reopen(page) {
  await page.goto(new URL('/', page.url()).href)
  await page.getByRole('heading', { name: /잿빛\s*조수/ }).waitFor()
}

async function settledOnce(device, active, ticks) {
  const { remote, page } = device
  const me = await waitUntil(() => remote('me'), me => !me.active, 12000)
  const { recent } = await remote('history')
  assert.equal(recent.length, 1)
  assert.equal(recent[0].runId, active.runId)
  assert.equal(recent[0].seconds, Math.floor(ticks / 30))
  assert.equal(recent[0].score, Math.floor(ticks / 30))
  assert.equal(recent[0].gold, Math.floor(ticks / 300))
  assert.equal(me.gold, recent[0].gold)
  assert.deepEqual(me.best, recent[0])
  assert.equal((await remote('ranks')).mine.score, recent[0].score)
  await page.reload()
  await button(page, /재도전|다시 도전|^출격$/).waitFor()
  assert.deepEqual((await remote('history')).recent, recent)
  assert.equal((await remote('me')).gold, me.gold)
}

test('B2 X05 X06 S04: 1 vs 300 ticks, failed refresh, restart and lost settlement response', async t => {
  const device = await linkedPair(t)
  const { page } = device
  // Idle combat can require growth before ten seconds. Keep every mandatory
  // choice, while splitting the first neutral movement at exactly one tick.
  const local = []
  const run = await queueOffline(device, active => {
    const state = createRun(active)
    while (state.ticks < 300) {
      if (state.phase === 'choice') {
        choose(state, 0)
        local.push([0, 0, 0])
      } else {
        step(state, 0, 0)
        if (local.at(-1)?.[0]) local.at(-1)[0]++
        else local.push([1, 0, 0])
      }
    }
    return local
  })
  const saved = await remoteSave(device, run, [[1, 0, 0]])
  const attempts = []
  let failedRefresh = false
  let lostReceipt
  let down = true
  await page.route('**/v1/**', async route => {
    const request = route.request()
    if (request.url().endsWith('/finish')) {
      attempts.push(request.postDataJSON())
      const response = await route.fetch()
      if (response.status() === 200 && !lostReceipt) {
        lostReceipt = await response.json()
        return route.abort('connectionfailed')
      }
      return route.fulfill({ response })
    }
    if (down && request.url().endsWith('/me')) {
      failedRefresh = true
      return route.abort('internetdisconnected')
    }
    return route.continue()
  })
  const conflict = page.waitForResponse(r => r.url().endsWith('/finish') && r.status() === 409)
  await page.evaluate(async () => {
    const { Ledger } = await import('/client/tide.mjs')
    const client = new Ledger(() => {})
    client.restore()
    try { await client.flush() } catch { /* refresh is offline */ }
  })
  assert.equal((await (await conflict).json()).error, 'STALE')
  assert.deepEqual(attempts[0].log, local)
  await reopen(page)
  await waitUntil(() => failedRefresh, Boolean)
  assert.deepEqual((await device.remote('me')).active, saved)
  down = false
  await page.reload()
  await waitUntil(() => lostReceipt, Boolean, 12000)
  await page.reload()
  await waitUntil(() => attempts.filter(a => a.rev === saved.rev).length, n => n >= 2, 12000)
  const retries = attempts.filter(a => a.rev === saved.rev)
  assert.deepEqual(retries[0].log, [[1, 0, 0], [local[0][0] - 1, 0, 0], ...local.slice(1)])
  assert.notEqual(retries[0].id, attempts[0].id)
  for (const attempt of retries) assert.deepEqual(attempt, retries[0])
  assert.ok(attempts.length <= 5, 'bounded recovery')
  await settledOnce(device, run, 300)
  assert.deepEqual(lostReceipt.result, (await device.remote('me')).best)
})

test('B2 X05 X06: regrouped movement after a ticket choice keeps each choice once', async t => {
  const device = await linkedPair(t)
  const { api, page, remote } = device
  assert.equal(await earn(device, 6), 6)
  await api('buy', { quantity: 1 })
  const local = [[0, 1, 0], [90, 50, 0], [30, 0, 0]]
  const active = await queueOffline(device, local, true)
  const saved = await remoteSave(device, active, [[0, 1, 0], [20, 50, 0], [15, 50, 0]])
  const response = page.waitForResponse(r => r.url().endsWith('/finish') && r.ok(), { timeout: 10000 })
  await reopen(page)
  const receipt = await response
  const body = receipt.request().postDataJSON()
  assert.equal(body.rev, saved.rev)
  assert.deepEqual(body.log, [...saved.log, [55, 50, 0], [30, 0, 0]])
  assert.deepEqual(replay(active, body.log), replay(active, local))
  assert.equal((await remote('me')).tickets, 0)
  assert.equal((await remote('history')).recent.length, 2)
})

for (const [scenario, prefix] of [
  ['divergent', [[1, 80, 0]]],
  ['longer', [[91, 0, 0]]],
  ['different run', [[1, 0, 0]]]
]) {
  test('B2 X05 X06: preserve authoritative ' + scenario + ' after restart', async t => {
    const device = await linkedPair(t)
    const { remote, page } = device
    const run = await queueOffline(device, [[90, 0, 0]])
    if (scenario === 'different run') {
      await remote('cancel', { runId: run.runId, rev: run.rev })
      await remote('start', { weapon: 0, useAll: false })
    }
    const saved = await remoteSave(device, (await remote('me')).active, prefix)
    const writes = []
    page.on('request', req => {
      if (/\/v1\/(finish|save|cancel)$/.test(req.url())) writes.push(req.postDataJSON())
    })
    await reopen(page)
    await button(page, /이어/).waitFor()
    await page.reload()
    await button(page, /이어/).waitFor()
    assert.ok(writes.length <= 2, 'bounded stale attempts')
    assert.ok(writes.every(body => body.runId === run.runId && body.rev === run.rev))
    assert.deepEqual((await remote('me')).active, saved)
    assert.deepEqual((await remote('history')).recent, [])
    assert.equal((await remote('me')).gold, 0)
    assert.equal((await remote('ranks')).mine, null)
  })
}

test('B2 X05 X06 S04: linked browser combat, interrupted quit and automatic recovery', async t => {
  const device = await linkedPair(t)
  const { page, remote } = device
  await selectWeapon(page, 1)
  const bodies = []
  await page.route('**/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/start')) return route.continue()
    if (path.endsWith('/finish')) bodies.push(route.request().postDataJSON())
    return route.abort('internetdisconnected')
  })
  await launch(page)
  const { active } = await remote('me')
  await page.getByText(secondsPattern(1)).first().waitFor()
  const saved = await remoteSave(device, active, [[1, 0, 0]])
  const deadline = Date.now() + 20000
  while (!await page.getByText(secondsPattern(11)).first().isVisible()) {
    assert.ok(Date.now() < deadline, 'expected at least ten seconds of combat')
    const card = button(page, /신규 획득|진화|패시브/)
    if (await card.isVisible()) await card.tap()
    await page.waitForTimeout(120)
  }
  await tap(page, /일시\s*정지/)
  await quit(page)
  await page.getByText(/정산 대기/).first().waitFor()
  await page.reload()
  await page.getByText(/정산 대기/).first().waitFor()
  assert.deepEqual((await remote('me')).active, saved)
  assert.deepEqual((await remote('history')).recent, [])
  await page.unroute('**/v1/**')
  const receipt = page.waitForResponse(r => r.url().endsWith('/finish') && r.ok(), { timeout: 12000 })
  await page.reload()
  const response = await receipt
  const submitted = response.request().postDataJSON()
  assert.equal(submitted.runId, saved.runId)
  assert.ok(submitted.rev >= saved.rev)
  assert.deepEqual(submitted.log.slice(0, 1), saved.log)
  const seconds = (await response.json()).result.seconds
  assert.ok(seconds >= 10 && seconds < 15)
  const ticks = replay(active, submitted.log).ticks
  if (bodies.length) assert.equal(ticks, replay(active, bodies[0].log).ticks)
  await settledOnce(device, active, ticks)
})
