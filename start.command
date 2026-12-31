#!/bin/bash
set -eu
cd -P -- "$(dirname -- "$0")"
umask 077
unset NODE_OPTIONS NODE_PATH
for runtime in /opt/homebrew/bin/node /usr/local/bin/node "$(command -v node || true)" /opt/homebrew/opt/node@24/bin/node /opt/homebrew/opt/node@22/bin/node; do
  if [[ -x "$runtime" ]] && "$runtime" --input-type=module -e '
      import { DatabaseSync } from "node:sqlite"
      if (!DatabaseSync || typeof fetch !== "function") process.exit(1)
    ' >/dev/null 2>&1; then
    exec "$runtime" --input-type=module <<'PORT'
import { createService } from './server/index.mjs'
import { execFile } from 'node:child_process'
import { once } from 'node:events'

const host = '127.0.0.1'
const port = Number(process.env.PORT || 8788)
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error('포트 번호는 1024~65535 사이로 지정하세요.')
  process.exit(1)
}
const url = 'http://' + host + ':' + port + '/'
const {server, close} = createService({dbPath: process.env.DB_PATH})
let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  await close()
}
try {
  server.listen(port, host)
  await once(server, 'listening')
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  const response = await fetch(url, {redirect:'error', signal:AbortSignal.timeout(5000)})
  const page = await response.text()
  if (!response.ok || !page.includes('client/game.mjs')) throw Error('게임 화면을 찾을 수 없습니다.')
  if (!stopping && server.listening) {
    console.log('잿빛 조수 · ' + url)
    console.log('플레이 중에는 이 창을 열어 두세요. 종료하려면 Ctrl+C를 누르세요.')
    if (process.env.EMBER_NO_OPEN !== '1') execFile('/usr/bin/open', [url], error => {
      if (error) console.error('브라우저에서 위 주소를 직접 열어 주세요.')
    })
  }
} catch (error) {
  if (!stopping) {
    console.error(error.code === 'EADDRINUSE'
      ? port + ' 포트가 사용 중입니다. 기존 게임 서버가 켜져 있다면 그 창에서 종료한 뒤 다시 실행하세요.'
      : '게임을 시작할 수 없습니다. ' + error.message)
    process.exitCode = 1
    await stop()
  }
}
PORT
  fi
done
echo 'node:sqlite를 지원하는 Node.js 24 이상이 필요합니다. README.md를 확인하세요.' >&2
exit 1
