import http from 'node:http'
import https from 'node:https'
import { createReadStream, lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { Failure, requireValid } from './combat.mjs'
import { openStore } from './store.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const defaultPath = join(homedir(), '.ember-tide', 'game.sqlite')
const reads = new Set(['me', 'history', 'ranks'])
const writes = new Map(Object.entries({
  guest: [], login: ['code'], link: [], delete: ['confirm'], support: ['message'],
  buy: ['quantity'], start: ['weapon', 'useAll'], cancel: ['runId', 'rev'],
  save: ['runId', 'rev', 'log'], finish: ['runId', 'rev', 'log', 'reason']
}))
const requestId = /^(?:[a-f0-9]{32,64}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i
const nativeOrigins = new Set(['capacitor://localhost', 'https://localhost', 'http://localhost'])
const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wasm': 'application/wasm'
}))

function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

function missing() {
  throw new Failure(404, 'NOT_FOUND')
}

async function serve(path, res) {
  const parts = path === '/' ? ['client', 'index.html'] : path.slice(1).split('/')
  if (!['client', 'shared'].includes(parts[0]) || parts.length < 2) missing()
  const type = types.get(extname(parts.at(-1)))
  if (!type) missing()
  let file = root
  for (const [i, part] of parts.entries()) {
    if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part)) missing()
    file = join(file, part)
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat || (i === parts.length - 1 ? !stat.isFile() : !stat.isDirectory())) missing()
  }
  res.writeHead(200, { 'Content-Type': type })
  await pipeline(createReadStream(file), res)
}

async function parse(req, path) {
  const replay = path === 'save' || path === 'finish'
  const limit = replay ? 8 * 1024 * 1024 : 32 * 1024
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > limit) throw new Failure(replay ? 422 : 400, replay ? 'REJECTED' : 'INVALID')
    chunks.push(chunk)
  }
  let body
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    throw new Failure(400, 'INVALID')
  }
  requireValid(body && typeof body === 'object' && typeof body.id === 'string' && requestId.test(body.id))
  if (Object.keys(body).some(key => key !== 'id' && !writes.get(path).includes(key))) {
    if (replay) throw new Failure(422, 'REJECTED')
    throw new Failure(400, 'INVALID')
  }
  for (const [key, value] of Object.entries(body)) {
    if (key === 'log') {
      if (!Array.isArray(value) || value.some(entry =>
        !Array.isArray(entry) || entry.length !== 3 || !entry.every(Number.isSafeInteger))) {
        throw new Failure(422, 'REJECTED')
      }
    } else {
      requireValid(value === null || typeof value !== 'object')
    }
  }
  return body
}

function limiter() {
  const sources = new Map()
  return address => {
    const time = Date.now()
    let record = sources.get(address)
    if (!record || time >= record.reset) {
      if (sources.size >= 1024) {
        for (const [key, item] of sources) if (time >= item.reset) sources.delete(key)
        if (sources.size >= 1024) throw new Failure(429, 'RATE_LIMIT')
      }
      record = { reset: time + 10000, count: 0 }
      sources.set(address, record)
    }
    if (++record.count > 1000) throw new Failure(429, 'RATE_LIMIT')
  }
}

function checkPrivate(file) {
  const path = file.toLowerCase()
  for (const name of ['client', 'shared']) {
    const dir = join(root, name).toLowerCase()
    if (path === dir || path.startsWith(dir + '/')) throw new Error('공개 폴더 밖에 DB를 두세요.')
  }
}

export function createService({ dbPath = defaultPath, now = Date.now, tls } = {}) {
  if (dbPath !== ':memory:') {
    const file = resolve(dbPath)
    checkPrivate(file)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    const target = lstatSync(file, { throwIfNoEntry: false })
    checkPrivate(target ? realpathSync(file) : realpathSync(dirname(file)))
  }
  const server = tls ? https.createServer(tls) : http.createServer()
  const store = openStore(dbPath, now)
  const limit = limiter()
  server.requestTimeout = 30000
  server.on('request', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    try {
      const path = req.url.split('?')[0]
      if (!path.startsWith('/v1/')) {
        if (req.method !== 'GET' || !path.startsWith('/')) missing()
        return await serve(path, res)
      }
      const action = path.slice(4)
      const origin = req.headers.origin
      if (origin && nativeOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Vary', 'Origin')
        if (req.method === 'OPTIONS') {
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST')
          res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
          res.writeHead(204).end()
          return
        }
      } else if (origin && origin !== (tls ? 'https://' : 'http://') + req.headers.host) {
        throw new Failure(401, 'AUTH')
      }
      const write = req.method === 'POST' && writes.has(action)
      if (!write && !(req.method === 'GET' && reads.has(action))) missing()
      limit(req.socket.remoteAddress)
      const token = /^Bearer ([0-9a-f]{64})$/i.exec(req.headers.authorization ?? '')?.[1]
      const body = write ? await parse(req, action) : null
      send(res, 200, store.handle(action, body, token))
    } catch (error) {
      if (res.headersSent) return res.destroy()
      if (error instanceof Failure) send(res, error.status, { error: error.message })
      else {
        console.error('서비스 처리 실패', error.code ?? error.name)
        send(res, 500, { error: 'INTERNAL' })
      }
    }
  })

  async function close() {
    if (server.listening) await new Promise(resolve => server.close(resolve))
    store.close()
  }
  return { server, close }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { HOST = '127.0.0.1', PORT = '8787', DB_PATH, TLS_CERT, TLS_KEY } = process.env
  const tls = TLS_CERT && TLS_KEY ? { cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) } : null
  if (Boolean(TLS_CERT) !== Boolean(TLS_KEY)) throw new Error('인증서와 개인 키를 함께 지정하세요.')
  if (!tls && !['127.0.0.1', '::1', 'localhost'].includes(HOST)) throw new Error('외부 연결은 HTTPS가 필요합니다.')
  process.umask(0o077)
  const { server, close } = createService({ dbPath: DB_PATH, tls })
  server.listen(Number(PORT), HOST, () => {
    const host = HOST.includes(':') ? '[' + HOST + ']' : HOST
    console.log((tls ? 'https://' : 'http://') + host + ':' + server.address().port)
  })
  process.once('SIGINT', close)
  process.once('SIGTERM', close)
}
