import { createRun, choose, step } from '../shared/engine.mjs'
import { randomInt, randomUUID } from 'node:crypto'

export class Failure extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
  }
}

export function requireValid(condition) {
  if (!condition) throw new Failure(400, 'INVALID')
}

function reject() {
  throw new Failure(422, 'REJECTED')
}

export function launch(weapon, tickets, startedAt) {
  const seed = randomInt(1, 2 ** 32)
  const run = { runId: randomUUID(), seed, weapon, tickets, rev: 0, log: [], startedAt }
  return { run, state: createRun(run) }
}

// Only a server-generated checkpoint may replace replaying a committed prefix.
export function extend({ run, state }, { rev, log }, now) {
  if (rev !== run.rev) throw new Failure(409, 'STALE')
  if (!Array.isArray(log)) reject()
  if (log.length < run.log.length) throw new Failure(409, 'STALE')
  const maxTicks = Math.floor((now - run.startedAt + 250) * 30 / 1000)
  let ticks = 0
  for (const [i, tuple] of log.entries()) {
    if (!Array.isArray(tuple) || tuple.length !== 3 || !tuple.every(Number.isSafeInteger)) reject()
    const [count, x, y] = tuple
    if (count < 0 || Math.abs(x) > 100 || Math.abs(y) > 100) reject()
    if (!count && (x < 0 || x > 2 || y !== 0)) reject()
    if (i < run.log.length && tuple.some((v, j) => v !== run.log[i][j])) {
      throw new Failure(409, 'STALE')
    }
    ticks += count
    if (ticks > maxTicks) reject()
  }
  try {
    for (let i = run.log.length; i < log.length; i++) {
      const [count, x, y] = log[i]
      if (!count) choose(state, x)
      for (let j = 0; j < count; j++) step(state, x, y)
    }
  } catch (error) {
    if (error instanceof RangeError) reject()
    throw error
  }
  run.log = log
  run.rev++
  return state
}

export function settle(run, state, reason, endedAt) {
  if (reason !== 'quit' && reason !== 'death') reject()
  if ((state.phase === 'dead') !== (reason === 'death')) reject()
  const { ticks, level, kills, bossKills, lastHit, skills, passives } = state
  const seconds = Math.floor(ticks / 30)
  return {
    runId: run.runId, endedAt, weapon: run.weapon, tickets: run.tickets,
    seconds, score: seconds, level, kills, bosses: bossKills, gold: Math.floor(ticks / 300),
    build: { skills, passives }, reason, lastHit
  }
}
