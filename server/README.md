# 잿빛 조수 비공개 서버

게임 폴더 `EmberTide`에서 Node.js 23.7.0으로 실행합니다. 별도 패키지 설치는 필요 없습니다. 이 버전에서 `node:sqlite` 실험 기능 안내가 출력됩니다.

```sh
/opt/homebrew/bin/node server/index.mjs
```

같은 컴퓨터에서 `http://127.0.0.1:8787/`을 엽니다. 모바일 웹 파일을 배치한 뒤 첫 화면은 `client/index.html`에서 읽습니다. API 주소는 서비스 주소에 `/v1`을 한 번 붙입니다. 예를 들어 `GET /v1/me`는 `Authorization: Bearer <token>`이 필요합니다. 서버 종료는 Ctrl+C를 누릅니다.

## 저장과 복구

기본 DB는 실행 계정의 `~/.ember-tide/game.sqlite`입니다. `DB_PATH`로 영구 저장 위치를 바꿀 수 있습니다. DB와 인증서 개인 키는 게임 폴더 밖에 두고 운영 계정만 읽도록 설정합니다. 같은 DB로 재시작하면 게스트, 기기 세션, 진행 판, 정산 내역과 문의를 이어받습니다. 백업은 서버를 종료한 뒤 DB를 복사하고, 복원은 서버를 끈 상태에서 백업 사본의 경로를 `DB_PATH`로 지정합니다. 삭제 요청 처리 시 백업 보관본도 함께 관리합니다.

모바일은 동작마다 새 UUID 또는 16~32바이트 난수의 16진수 문자열을 `id`로 사용합니다. 전송이 끊기면 같은 본문으로 다시 시도하고, 성공 후 `/v1/me`로 현재 상태를 확인합니다. 요청 ID, 토큰과 계정 연결 코드는 비공개로 보관합니다. 새 코드 발급 즉시 이전 코드는 폐기됩니다. 계정을 삭제하면 해당 계정의 문의도 삭제됩니다.

전투 로그는 저장할 때 마지막 이동 묶음을 닫고 이후 새 묶음을 추가합니다. 서버는 이미 확인한 입력을 고정하고 그 시점의 전투 상태부터 새 입력을 재생합니다. 첫 전투 틱이 서버에 도달하기 전에는 취소 시 돌려줄 티켓을 보유 한도에 포함합니다. 전투 진입 사실과 미전송 로그는 기기에도 즉시 보존해야 합니다. 복구 불가가 확인된 전투 전 판에만 취소를 사용합니다.

전투 전에 카드를 일부 또는 전부 선택해도 전투 시간은 0틱입니다. 이때 `/v1/finish`로 포기하면 서버가 `409 NOT_STARTED`를 반환하며 진행 판과 저장 버전을 유지합니다. 복구가 불가능하면 `/v1/cancel`로 예약한 티켓을 한 번 돌려받습니다. 실제 전투가 한 틱이라도 진행되면 1초 미만도 포기로 정산하고 티켓은 소모됩니다.

## 실험실 기기 연결

- iOS 시뮬레이터에서는 Mac의 `http://127.0.0.1:8787/`을 Safari로 엽니다. Android 에뮬레이터의 개발 PC 주소는 `10.0.2.2`입니다. 에뮬레이터 브라우저에서 `http://10.0.2.2:8787/`로 로컬 연결을 진단할 수 있습니다.
- 두 실기기와 Mac을 같은 사설망에 연결합니다. Mac의 사설 IP 또는 내부 DNS 이름이 인증서 SAN에 있어야 합니다. 기기에서 신뢰하는 인증서 체인과 일치하는 개인 키를 준비합니다. 사설 CA를 쓴다면 실험용 기기의 신뢰 설정과 앱의 인증서 정책을 확인합니다.
- 아래 예시의 주소와 파일 경로를 실제 환경에 맞춥니다. 방화벽은 실험망에서 해당 포트로 들어오는 연결만 허용합니다. 외부 공개와 포트 전달은 필요 없습니다.

```sh
HOST=192.168.1.23 PORT=8787 \
TLS_CERT=/private/lab/fullchain.pem TLS_KEY=/private/lab/key.pem \
DB_PATH=/private/lab/game.sqlite /opt/homebrew/bin/node server/index.mjs
```

두 기기에서 동일한 `https://192.168.1.23:8787/`을 열거나 앱의 서비스 기본 주소를 해당 HTTPS 주소로 지정합니다. 앱 내 웹뷰 출처는 `capacitor://localhost`, `https://localhost`, `http://localhost`를 허용합니다. 계정 연결 코드를 두 번째 기기에 입력한 뒤 기존 기록과 잔액을 확인합니다. 두 기기에 서로 다른 계정을 사용하면 순위 변동을 비교할 수 있습니다.

## 문의 확인

문의 화면에서 접수하면 서버가 접수 번호를 돌려주고 운영 DB의 `inquiries`에 저장합니다. 운영자는 DB가 있는 컴퓨터에서 다음 명령으로 최근 20건의 접수 번호, UTC 시각과 내용을 확인합니다. 다른 DB를 쓰면 첫 줄의 경로를 교체합니다. 접수 내용은 외부로 자동 발송되지 않습니다.

```sh
sqlite3 -readonly -json "$HOME/.ember-tide/game.sqlite" \
  "SELECT receipt, datetime(created/1000, 'unixepoch') AS utc, message FROM inquiries ORDER BY created DESC LIMIT 20"
```

## 검증

```sh
/opt/homebrew/bin/node --check server/index.mjs
/opt/homebrew/bin/node --test tests/server/*.test.mjs
```
