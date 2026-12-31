import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createService } from '../../server/index.mjs'
import { createRun, step, choose } from '../../shared/engine.mjs'

const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_PATH || join(homedir(),
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
)
const original = {
  battle: '8078ac02a3715c9cdfd59d4a23393cec8dde924ee910f81ecea2b45b24bdfa0d',
  boss: '9dd2c9adc24952fee17029c307b67be1b9aa65a443a13d9f986f0167a20296d1',
  effects: '89fe60f85f96dbe251f10fe8900c7e9efce24a1dcf126f7e53a138b2c762fbc7'
}

// Passive tap. Keep the original destination edge, add a parallel meter with
// silent output. No audio source, event or game state is injected.
function observeSpeaker() {
  const buses = new Map()
  const voices = []
  const connect = AudioNode.prototype.connect
  const start = AudioBufferSourceNode.prototype.start
  AudioNode.prototype.connect = function (target, ...ports) {
    const result = connect.call(this, target, ...ports)
    if (target instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      let bus = buses.get(target)
      if (!bus) {
        const meter = this.context.createScriptProcessor(1024, 2, 1)
        bus = { meter, pcm: [], levels: [], context: this.context }
        buses.set(target, bus)
        meter.onaudioprocess = ({ inputBuffer }) => {
          const data = inputBuffer.getChannelData(0)
          let sum = 0
          for (const x of data) sum += x * x
          bus.levels.push(Math.sqrt(sum / data.length))
          if (bus.pcm.length < 3200) bus.pcm.push(data.slice())
        }
        connect.call(meter, target)
      }
      connect.call(this, bus.meter, ports[0] || 0, 0)
    }
    return result
  }
  AudioBufferSourceNode.prototype.start = function (...args) {
    const result = start.apply(this, args)
    const buffer = this.buffer
    if (buffer) {
      const data = buffer.getChannelData(0)
      const limit = Math.min(data.length, Math.floor(buffer.sampleRate / 4))
      let peak = 0
      for (let i = 0; i < limit; i++) peak = Math.max(peak, Math.abs(data[i]))
      const fingerprint = Array.from({ length: 8 }, (_, i) => Math.round(data[(i + 1) * 1000] * 32768))
      const identity = {
        '-6,1005,4644,2792,-3162,-3805,992,-2421': 'battle',
        '21,-1811,-5002,476,-3119,-722,-1872,-1048': 'boss',
        '1,-12,39,4043,12414,4148,-5,741': 'effects'
      }[fingerprint.join(',')]
      voices.push({ identity, fingerprint, at: performance.now(), duration: buffer.duration, loop: this.loop,
        rate: this.playbackRate.value, offset: args[1] || 0, length: args[2],
        start: args[0] || 0, time: this.context.currentTime, peak })
    }
    return result
  }
  window.speakerSample = (clear, dump) => {
    const channels = [...buses.values()].map(({ levels, context, pcm }) => {
      let raw = ''
      if (dump) for (const chunk of pcm) raw += String.fromCharCode(...new Uint8Array(chunk.buffer))
      const out = { rate: context.sampleRate, state: context.state, frames: levels.length,
        rms: Math.sqrt(levels.reduce((s, v) => s + v * v, 0) / (levels.length || 1)),
        peakBlock: Math.max(0, ...levels), data: dump ? btoa(raw) : undefined }
      if (clear) { levels.length = 0; pcm.length = 0 }
      return out
    })
    return { channels, voices: clear ? voices.splice(0) : voices.slice() }
  }
}

async function lab(t) {
  const scratch = process.env.MOBILE_EVIDENCE_DIR || join(tmpdir(), 'ember-audio')
  await mkdir(scratch, { recursive: true })
  const dir = await mkdtemp(join(scratch, 'isolated-'))
  let elapsed = 0
  const server = createService({ dbPath: join(dir, 'audio.sqlite'), now: () => Date.now() + elapsed })
  let browser
  t.after(async () => {
    await browser?.close()
    await server.close()
    await rm(dir, { recursive: true, force: true })
  })
  server.server.listen(0, '127.0.0.1')
  await once(server.server, 'listening')
  const origin = 'http://127.0.0.1:' + server.server.address().port
  browser = await chromium.launch({
    executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true, ignoreDefaultArgs: ['--autoplay-policy=no-user-gesture-required'],
    args: ['--autoplay-policy=user-gesture-required']
  })
  const page = await browser.newPage({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true })
  page.setDefaultTimeout(7000)
  const faults = []
  let auth
  page.on('pageerror', e => faults.push(e.message))
  await page.route(/^https?:/, route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) {
      faults.push('remote request: ' + url.origin)
      return route.abort()
    }
    if (url.pathname.startsWith('/v1/')) auth = request.headers().authorization || auth
    return route.continue()
  })
  t.after(() => assert.deepEqual(faults, []))
  await page.addInitScript(observeSpeaker)
  await page.goto(origin)
  const button = name => page.getByRole('button', { name }).first()
  const tap = name => button(name).tap()
  await button(/^출격$/).waitFor()
  async function api(path, body) {
    const response = await fetch(origin + '/v1/' + path, {
      headers: { authorization: auth, 'content-type': 'application/json' },
      method: body ? 'POST' : 'GET',
      body: body && JSON.stringify({ id: crypto.randomUUID(), ...body })
    })
    assert.equal(response.status, 200, path)
    return response.json()
  }
  async function sample(name) {
    const frame = await page.evaluate(dump => window.speakerSample(true, dump), !!name && !!process.env.MOBILE_EVIDENCE_DIR)
    for (const [index, channel] of frame.channels.entries()) {
      if (channel.data) await writeFile(join(scratch, name + '-' + index + '.f32le'), Buffer.from(channel.data, 'base64'), { mode: 0o600 })
      delete channel.data
    }
    const rms = Math.max(0, ...frame.channels.map(c => c.rms))
    if (name) t.diagnostic(JSON.stringify({ name, rms, ...frame }))
    return { rms, ...frame }
  }
  async function volume(label, value) {
    const control = page.getByRole('slider', { name: label }).first()
    await control.waitFor()
    assert.deepEqual(await control.evaluate(el => [Number(el.min), Number(el.max)]), [0, 100])
    await control.press('Home')
    if (value === 100) await control.press('End')
    assert.equal(await control.inputValue(), String(value))
  }
  return { page, api, tap, button, sample, volume, origin, advance: ms => { elapsed += ms } }
}

test('A01 QA3: exact WAV identity and local MIME', async t => {
  const { origin } = await lab(t)
  for (const [name, digest] of Object.entries(original)) {
    const response = await fetch(origin + '/client/' + name + '.wav')
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /^audio\/wav\b/i)
    const hash = createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex')
    assert.equal(hash, digest)
    t.diagnostic(name + '.wav ' + hash)
  }
})

async function settings(device, bg, fx) {
  const { tap, volume } = device
  await tap(/설정/)
  await volume(/배경음|음악/, bg)
  await volume(/효과음/, fx)
  await tap(/^뒤로$/)
}

async function enter(device) {
  const { tap, button } = device
  await tap(/출격/)
  const intro = button(/무기 선택/)
  await intro.or(button(/출격 확정/)).first().waitFor()
  if (await intro.isVisible()) await intro.tap()
  await tap(/원거리/)
  await tap(/출격 확정/)
  await button(/일시\s*정지/).waitFor()
}

// Establish saved positions using the same legal replay protocol as a paired
// device. No private DB writes, synthetic event dispatch or audio calls.
async function checkpoint(device, until) {
  const { api, advance, page } = device
  const { active } = await api('start', { weapon: 1, useAll: false })
  const state = createRun(active)
  const log = []
  while (state.phase !== 'dead' && state.ticks < until) {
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
  advance(Math.ceil(state.ticks * 1000 / 30))
  const body = { runId: active.runId, rev: active.rev, log }
  if (state.phase === 'dead' || until === 1800) {
    await api('finish', { ...body, reason: state.phase === 'dead' ? 'death' : 'quit' })
    return false
  }
  await api('save', body)
  await page.reload()
  return true
}

test('A02 A05 A06 QA3: no autoplay, battle signal, pause and single resume', async t => {
  const d = await lab(t)
  const { sample, page, tap } = d
  await page.waitForTimeout(500)
  const untouched = await sample('untouched')
  assert.equal(untouched.rms, 0)
  assert.equal(untouched.voices.length, 0)
  await settings(d, 100, 0)
  await enter(d)
  await page.getByText(/00:01/).first().waitFor()
  await page.waitForTimeout(900)
  const normal = await sample('normal')
  assert.ok(normal.rms > 0.0001, 'audible combat signal')
  assert.ok(normal.voices.some(v => v.identity === 'battle' && v.loop && Math.abs(v.duration - 48) < 0.01))
  await tap(/일시\s*정지/)
  await page.waitForTimeout(400)
  await sample()
  await page.waitForTimeout(420)
  assert.equal((await sample('paused')).rms, 0)
  await tap(/계속하기/)
  await page.getByText(/전투 준비/).first().waitFor({ state: 'hidden' })
  await page.waitForTimeout(1300)
  const resumed = await sample('resumed')
  assert.ok(resumed.rms > 0.0001)
  assert.ok(resumed.rms < normal.rms * 2.5)
})

test('A03 QA3: real boss entry from a legal pre-boss checkpoint', async t => {
  const d = await lab(t)
  const { page, tap, sample } = d
  await settings(d, 100, 0)
  let prepared = false
  for (let i = 0; i < 3 && !prepared; i++) prepared = await checkpoint(d, 5370)
  assert.ok(prepared, 'need a live run just before the three-minute boss')
  await tap(/이어/)
  const deadline = Date.now() + 12000
  while (Date.now() < deadline && !await page.getByText(/03:0[1-9]/).first().isVisible()) {
    const card = d.button(/신규 획득|진화|패시브/)
    if (await card.isVisible()) await card.tap()
    await page.waitForTimeout(180)
  }
  assert.ok(await page.getByText(/03:0[1-9]/).first().isVisible())
  await page.waitForTimeout(750)
  const boss = await sample('boss')
  assert.ok(boss.rms > 0.0001)
  const first = boss.voices.findIndex(v => v.identity === 'battle')
  const next = boss.voices.findIndex(v => v.identity === 'boss')
  assert.ok(first >= 0 && next > first)
  assert.ok(boss.voices[next].loop && Math.abs(boss.voices[next].duration - 48) < 0.01)
  await tap(/일시\s*정지/)
  await page.waitForTimeout(500)
  await sample()
  await page.waitForTimeout(460)
  assert.equal((await sample('boss-paused')).rms, 0)
  await tap(/계속하기/)
  await page.getByText(/전투 준비/).first().waitFor({ state: 'hidden' })
  await page.waitForTimeout(850)
  const returned = await sample('boss-return')
  assert.ok(returned.voices.some(v => v.identity === 'boss'))
  assert.ok(returned.rms > 0.0001 && returned.rms < boss.rms * 2.5)
})

function cue(frame) {
  const sources = frame.voices.filter(v => !v.loop && v.identity === 'effects' && v.offset + (v.length ?? v.duration) <= 0.251 && v.peak > 0)
  assert.ok(frame.voices.every(v => v.identity === 'effects' || v.loop), 'original effects required')
  assert.ok(sources.length && frame.rms > 0.00001, 'active effect onset expected')
  return sources.map(v => [v.duration, v.offset, v.rate, v.length])
}

test('A04 A05 QA3: isolated purchase and real level selection with music off', async t => {
  const d = await lab(t)
  const { page, api, tap, sample } = d
  await settings(d, 0, 100)
  await checkpoint(d, 1800)
  await page.reload()
  await tap(/상점/)
  await page.waitForTimeout(400)
  await sample()
  await tap(/^구매$/)
  const pay = d.button(/구매 확정|확인/)
  if (await pay.isVisible()) await pay.tap()
  await page.waitForTimeout(480)
  const buy = cue(await sample('purchase'))
  assert.equal((await api('me')).tickets, 1)
  await tap(/^뒤로$/)
  await tap(/출격/)
  const intro = d.button(/무기 선택/)
  await intro.or(d.button(/출격 확정/)).first().waitFor()
  if (await intro.isVisible()) await intro.tap()
  await tap(/전부 사용|모두 사용/)
  await tap(/출격 확정/)
  const option = d.button(/신규 획득|진화|패시브/)
  await option.waitFor()
  await page.waitForTimeout(550)
  await sample()
  await option.tap()
  await page.waitForTimeout(420)
  const growth = cue(await sample('growth'))
  assert.notDeepEqual(buy, growth)
})

test('A04 QA3: visible warning then HP loss, independently predicted from server seed', async t => {
  const d = await lab(t)
  const { api, page, tap, advance, sample } = d
  await settings(d, 0, 100)
  const { active } = await api('start', { weapon: 0, useAll: false })
  const state = createRun(active)
  const log = []
  const events = []
  while (state.ticks < 2400 && state.phase !== 'dead') {
    if (state.phase === 'choice') {
      choose(state, 0)
      log.push([0, 0, 0])
      events.push({ tick: state.ticks, kind: 'choice' })
    } else {
      step(state, 0, 0)
      for (const event of state.events) {
        if (['danger', 'hit', 'level'].includes(event.kind)) {
          events.push({ tick: state.ticks, kind: event.kind })
        }
      }
      const last = log.at(-1)
      if (last?.[0]) last[0]++
      else log.push([1, 0, 0])
    }
  }
  const index = events.findIndex((e, i) => i > 0 && e.kind === 'danger'
    && events[i + 1]?.kind === 'hit' && events[i + 1].tick - e.tick >= 24
    && e.tick - events[i - 1].tick >= 12)
  assert.ok(index >= 0, 'no isolated warning/hit pair in this seed')
  const [danger, hit] = events.slice(index, index + 2)
  const from = danger.tick - 10
  let remaining = from
  const prefix = []
  for (const [count, x, y] of log) {
    if (!remaining) break
    prefix.push([Math.min(count, remaining), x, y])
    remaining -= Math.min(count, remaining)
  }
  advance(Math.ceil(from * 1000 / 30))
  await api('save', { runId: active.runId, rev: active.rev, log: prefix })
  t.diagnostic(JSON.stringify({ from, danger, hit }))
  await page.reload()
  await tap(/이어/)
  await page.getByText(/전투 준비/).first().waitFor({ state: 'hidden' })
  const health = page.getByText(/체력\s*\d+\s*\//).first()
  const initial = (await health.innerText()).match(/체력\s*(\d+)/)[1]
  await sample()
  await page.waitForFunction(() => window.speakerSample(false).voices.some(v => !v.loop))
  await page.waitForTimeout(260)
  const warning = cue(await sample('warning'))
  await page.waitForTimeout((hit.tick - danger.tick) * 1000 / 30)
  const damage = cue(await sample('damage'))
  assert.notDeepEqual(warning, damage)
  assert.ok(Number((await health.innerText()).match(/체력\s*(\d+)/)[1]) < Number(initial))
})

test('A05 QA3: both channels muted across reload, combat and growth remain playable', async t => {
  const d = await lab(t)
  const { page, sample } = d
  await settings(d, 0, 0)
  await page.reload()
  await enter(d)
  const card = d.button(/신규 획득|진화|패시브/)
  await card.waitFor({ timeout: 31000 })
  await card.tap()
  await page.waitForTimeout(500)
  const muted = await sample('both-muted')
  assert.equal(muted.rms, 0)
  assert.ok(await d.button(/일시\s*정지/).isVisible())
})
