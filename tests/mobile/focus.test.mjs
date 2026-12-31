import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createService } from '../../server/index.mjs'
import { createRun, step, choose } from '../../shared/engine.mjs'

const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_PATH || join(homedir(),
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
)

// A legitimate round on the same guest session changes both visible counters.
// Advance only the private server clock for the elapsed-time validation.
async function fund(call, advance) {
  const { active } = await call('start', { weapon: 1, useAll: false })
  const state = createRun(active)
  const log = []
  while (state.gold < 8 && state.phase !== 'dead') {
    if (state.phase === 'choice') {
      choose(state, 0)
      log.push([0, 0, 0])
    } else {
      step(state, 0, 0)
      const tail = log.at(-1)
      if (tail?.[0]) tail[0]++
      else log.push([1, 0, 0])
    }
  }
  advance(Math.ceil(state.ticks * 1000 / 30))
  await call('finish', { runId: active.runId, rev: active.rev, log,
    reason: state.phase === 'dead' ? 'death' : 'quit' })
  return call('buy', { quantity: 1 })
}

test('M01 M02 QA3 R1: delayed home refresh updates wallet and retains keyboard action', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ember-focus-'))
  let offset = 0
  const service = createService({ dbPath: join(dir, 'guest.sqlite'), now: () => Date.now() + offset })
  let browser
  const release = Promise.withResolvers()
  t.after(async () => {
    release.resolve()
    await browser?.close()
    await service.close()
    await rm(dir, { recursive: true, force: true })
  })
  service.server.listen(0, '127.0.0.1')
  await once(service.server, 'listening')
  const origin = 'http://127.0.0.1:' + service.server.address().port
  browser = await chromium.launch({
    executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true
  })
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, locale: 'ko-KR'
  })
  page.setDefaultTimeout(6000)
  const guest = page.waitForResponse(origin + '/v1/guest')
  await page.goto(origin)
  const { token, me } = await (await guest).json()
  assert.equal(me.gold, 0)
  assert.equal(me.tickets, 0)
  const action = name => page.getByRole('button', { name, exact: true })
  await action('도움말').tap()
  await page.getByText(/공격은 자동/).first().waitFor()
  const wallet = await fund(async (path, payload) => {
    const response = await fetch(origin + '/v1/' + path, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ id: crypto.randomUUID(), ...payload })
    })
    assert.equal(response.status, 200, path)
    return response.json()
  }, ms => { offset += ms })
  assert.equal(wallet.gold, 2)
  assert.equal(wallet.tickets, 1)

  // Hold a genuine response. Release it only after the keyboard has reached
  // the requested action. Wait on observable wallet changes, never a sleep.
  const endpoint = origin + '/v1/me'
  await page.route(endpoint, async route => {
    const response = await route.fetch()
    await release.promise
    await route.fulfill({ response })
  })
  const pending = page.waitForRequest(endpoint)
  await action('뒤로').tap()
  await pending
  await action('출격').waitFor()
  const account = action('계정')
  for (let i = 0; i < 12 && !await account.evaluate(el => document.activeElement === el); i++) {
    await page.keyboard.press('Tab')
  }
  assert.ok(await account.evaluate(el => document.activeElement === el), 'Tab must reach account')
  const readout = () => page.getByRole('main').innerText()
  assert.match(await readout(), /\b0\s*0\b/)
  const delivered = page.waitForResponse(endpoint)
  release.resolve()
  const refreshed = await (await delivered).json()
  assert.equal(refreshed.userId, me.userId)
  assert.equal(refreshed.gold, wallet.gold)
  assert.equal(refreshed.tickets, wallet.tickets)
  await page.waitForFunction(() => /\b2\s*1\b/.test(document.body.innerText))
  assert.match(await readout(), /\b2\s*1\b/)
  assert.ok(await account.isEnabled())
  assert.ok(await account.evaluate(el => document.activeElement === el), 'account lost focus on refresh')
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: '계정', exact: true }).waitFor()
  await page.getByText(/연결|복구/).first().waitFor()
})
