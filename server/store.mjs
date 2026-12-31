import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { Failure, requireValid, launch, extend, settle } from './combat.mjs'

const hash = value => createHash('sha256').update(value).digest('hex')
const conflict = code => { throw new Failure(409, code) }
const unauthorized = () => { throw new Failure(401, 'AUTH') }

// The client keeps the high-entropy request ID. Only digests go into the journal.
// Reconstruct the same credential on retry without storing it in a response blob.
function credential(user, path, id) {
  return hash([user.salt, path, id].join(':'))
}

function initialize(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS players (
      uid TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, salt TEXT NOT NULL,
      code TEXT UNIQUE, gold INTEGER NOT NULL DEFAULT 0 CHECK (gold >= 0),
      tickets INTEGER NOT NULL DEFAULT 0 CHECK (tickets BETWEEN 0 AND 8),
      best TEXT, score INTEGER, achieved INTEGER
    );
    CREATE INDEX IF NOT EXISTS standings ON players(score DESC, achieved ASC);
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES players ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS guests (
      request TEXT PRIMARY KEY, uid TEXT REFERENCES players ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS operations (
      uid TEXT NOT NULL REFERENCES players ON DELETE CASCADE,
      request TEXT NOT NULL, fingerprint TEXT NOT NULL, response TEXT NOT NULL,
      PRIMARY KEY (uid, request)
    );
    CREATE TABLE IF NOT EXISTS active (
      uid TEXT PRIMARY KEY REFERENCES players ON DELETE CASCADE,
      run TEXT NOT NULL, checkpoint TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS saved_inputs (
      uid TEXT NOT NULL REFERENCES players ON DELETE CASCADE,
      runId TEXT NOT NULL, rev INTEGER NOT NULL, entries TEXT NOT NULL,
      PRIMARY KEY (uid, runId, rev)
    );
    CREATE TABLE IF NOT EXISTS results (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL REFERENCES players ON DELETE CASCADE,
      runId TEXT UNIQUE NOT NULL, fingerprint TEXT NOT NULL, receipt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history ON results(uid, seq DESC);
    CREATE TABLE IF NOT EXISTS inquiries (
      receipt TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES players ON DELETE CASCADE,
      created INTEGER NOT NULL, message TEXT NOT NULL
    );
  `)
}

export function openStore(dbPath, now) {
  const db = new DatabaseSync(dbPath)
  initialize(db)
  const statements = new Map()
  function query(sql) {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql))
    return statements.get(sql)
  }

  function me(uid) {
    const { name, code, gold, tickets, best } = query('SELECT * FROM players WHERE uid = ?').get(uid)
    const active = query('SELECT run FROM active WHERE uid = ?').get(uid)
    return {
      userId: uid, name, linked: code !== null, gold, tickets,
      active: active ? JSON.parse(active.run) : null, best: JSON.parse(best)
    }
  }

  function ranks(player) {
    const rows = query(`WITH ranked AS (
      SELECT uid, name, score, json_extract(best,'$.weapon') AS weapon,
        json_extract(best,'$.tickets') AS tickets,
        row_number() OVER (ORDER BY score DESC, achieved ASC) AS rank
      FROM players WHERE score IS NOT NULL
    ), self AS (SELECT rank FROM ranked WHERE uid = ?)
    SELECT name, score, weapon, tickets, rank, (SELECT rank FROM self) AS position
      FROM ranked WHERE rank <= 100 OR abs(rank - (SELECT rank FROM self)) <= 2
      ORDER BY rank`).all(player.uid)
    const position = rows[0]?.position
    const visible = rows.map(({ rank, name, score, weapon, tickets }) =>
      ({ rank, name, score, weapon, tickets }))
    return {
      top: visible.slice(0, 100),
      mine: visible.find(row => row.rank === position) ?? null,
      around: position ? visible.filter(row => Math.abs(row.rank - position) <= 2) : []
    }
  }

  function read(path, user) {
    if (path === 'me') return me(user.uid)
    if (path === 'ranks') return ranks(user)
    const rows = query('SELECT receipt FROM results WHERE uid = ? ORDER BY seq DESC LIMIT 20').all(user.uid)
    return { recent: rows.map(row => JSON.parse(row.receipt).result), best: JSON.parse(user.best) }
  }

  function identify(path, body, token, request) {
    if (path === 'guest') {
      const existing = query('SELECT uid FROM guests WHERE request = ?').get(request)
      if (existing) {
        if (!existing.uid) unauthorized()
        return query('SELECT * FROM players WHERE uid = ?').get(existing.uid)
      }
      const uid = randomUUID()
      const name = '등대지기 ' + randomBytes(8).toString('hex')
      query('INSERT INTO players(uid, name, salt) VALUES (?,?,?)')
        .run(uid, name, randomBytes(32).toString('hex'))
      query('INSERT INTO guests VALUES (?,?)').run(request, uid)
      return query('SELECT * FROM players WHERE uid = ?').get(uid)
    }
    if (path === 'login') {
      requireValid(typeof body.code === 'string')
      const user = query('SELECT * FROM players WHERE code = ?').get(hash(body.code))
      if (!user) unauthorized()
      return user
    }
    if (!token) unauthorized()
    const user = query('SELECT * FROM players JOIN sessions USING(uid) WHERE token = ?').get(hash(token))
    if (!user) unauthorized()
    return user
  }

  function updateRun(path, user, body, fingerprint, time) {
    const { uid } = user
    if (path === 'start') {
      requireValid([0, 1, 2].includes(body.weapon) && typeof body.useAll === 'boolean')
      if (query('SELECT 1 FROM active WHERE uid = ?').get(uid)) conflict('ACTIVE')
      const tickets = body.useAll ? user.tickets : 0
      const { run, state } = launch(body.weapon, tickets, time)
      query('UPDATE players SET tickets = tickets - ? WHERE uid = ?').run(tickets, uid)
      query('INSERT INTO active VALUES (?,?,?)').run(uid, JSON.stringify(run), JSON.stringify(state))
      return me(uid)
    }

    const { runId, rev } = body
    requireValid(typeof runId === 'string' && Number.isSafeInteger(rev) && rev >= 0)
    if (path === 'finish') {
      const previous = query('SELECT fingerprint, receipt FROM results WHERE uid = ? AND runId = ?').get(uid, runId)
      if (previous) {
        if (previous.fingerprint !== fingerprint) conflict('CONFLICT')
        return JSON.parse(previous.receipt)
      }
    }
    const row = query('SELECT * FROM active WHERE uid = ?').get(uid)
    const run = row && JSON.parse(row.run)
    if (!run || run.runId !== runId) throw new Failure(404, 'NO_RUN')
    const state = JSON.parse(row.checkpoint)
    if (rev !== run.rev) conflict('STALE')
    if (path === 'cancel') {
      if (state.ticks) conflict('STARTED')
      query('DELETE FROM active WHERE uid = ?').run(uid)
      query('UPDATE players SET tickets = tickets + ? WHERE uid = ?').run(run.tickets, uid)
      return me(uid)
    }

    const previousLength = run.log.length
    extend({ run, state }, body, time)
    if (path === 'save') {
      // Journal only new tuples. Full snapshots at every save grow quadratically.
      query('INSERT INTO saved_inputs VALUES (?,?,?,?)')
        .run(uid, runId, run.rev, JSON.stringify(run.log.slice(previousLength)))
      query('UPDATE active SET run = ?, checkpoint = ? WHERE uid = ?')
        .run(JSON.stringify(run), JSON.stringify(state), uid)
      return run
    }

    const result = settle(run, state, body.reason, time)
    if (state.ticks === 0) conflict('NOT_STARTED')
    const improved = user.best === null || result.score > user.score
    const best = improved ? result : JSON.parse(user.best)
    const receipt = { result, best, improved }
    const { lastInsertRowid } = query('INSERT INTO results(uid,runId,fingerprint,receipt) VALUES (?,?,?,?)')
      .run(uid, runId, fingerprint, JSON.stringify(receipt))
    if (improved) {
      query('UPDATE players SET best = ?, score = ?, achieved = ? WHERE uid = ?')
        .run(JSON.stringify(result), result.score, lastInsertRowid, uid)
    }
    query('UPDATE players SET gold = gold + ? WHERE uid = ?').run(result.gold, uid)
    query('DELETE FROM active WHERE uid = ?').run(uid)
    return receipt
  }

  function mutate(path, user, body, fingerprint) {
    const { uid } = user
    switch (path) {
      case 'guest':
      case 'login':
        query('INSERT INTO sessions VALUES (?,?)').run(hash(credential(user, path, body.id)), uid)
        return { me: me(uid) }
      case 'link':
        query('UPDATE players SET code = ? WHERE uid = ?')
          .run(hash(credential(user, path, body.id)), uid)
        return {}
      case 'delete':
        requireValid(body.confirm === true)
        query('DELETE FROM players WHERE uid = ?').run(uid)
        return { ok: true }
      case 'support': {
        requireValid(typeof body.message === 'string' && body.message.trim() && body.message.length <= 4000)
        const receipt = randomUUID()
        query('INSERT INTO inquiries VALUES (?,?,?,?)').run(receipt, uid, now(), body.message.trim())
        return { receipt }
      }
      case 'buy': {
        const { quantity } = body
        requireValid(Number.isInteger(quantity) && quantity >= 1 && quantity <= 8)
        // A pre-combat cancellation must always be able to return every reserved ticket.
        const reserved = query(`SELECT json_extract(run, '$.tickets') AS tickets FROM active
          WHERE uid = ? AND json_extract(checkpoint, '$.ticks') = 0`).get(uid)
        if (quantity + user.tickets + (reserved?.tickets ?? 0) > 8) conflict('LIMIT')
        if (quantity * 6 > user.gold) conflict('FUNDS')
        query('UPDATE players SET tickets = tickets + ?, gold = gold - ? WHERE uid = ?')
          .run(quantity, quantity * 6, uid)
        return me(uid)
      }
      default:
        return updateRun(path, user, body, fingerprint, now())
    }
  }

  function transact(path, body, token) {
    const request = body && hash(body.id)
    const user = identify(path, body, token, request)
    if (!body) return read(path, user)
    const { id, ...args } = body
    const fingerprint = hash(JSON.stringify([path, Object.entries(args).sort(([a], [b]) => a.localeCompare(b))]))
    const prior = query('SELECT fingerprint, response FROM operations WHERE uid = ? AND request = ?')
      .get(user.uid, request)
    let response
    if (prior) {
      if (prior.fingerprint !== fingerprint) conflict('CONFLICT')
      response = JSON.parse(prior.response)
      if (path === 'save') {
        const parts = query(`SELECT entries FROM saved_inputs
          WHERE uid = ? AND runId = ? AND rev <= ? ORDER BY rev`)
          .all(user.uid, response.runId, response.rev)
        response.log = parts.flatMap(part => JSON.parse(part.entries))
      }
    } else {
      response = mutate(path, user, body, fingerprint)
      if (path === 'delete') return response
      const snapshot = path === 'save' ? { ...response, log: [] } : response
      query('INSERT INTO operations VALUES (?,?,?,?)')
        .run(user.uid, request, fingerprint, JSON.stringify(snapshot))
    }
    if (path === 'guest' || path === 'login') {
      return { token: credential(user, path, id), ...response }
    }
    if (path === 'link') {
      const code = credential(user, path, id)
      if (prior && user.code !== hash(code)) conflict('CONFLICT')
      return { code }
    }
    return response
  }

  return {
    handle(path, body, token) {
      db.exec(body ? 'BEGIN IMMEDIATE' : 'BEGIN')
      try {
        const response = transact(path, body, token)
        db.exec('COMMIT')
        return response
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    close: () => db.close()
  }
}
