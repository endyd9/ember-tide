# 잿빛 조수 · Ember Tide

등불을 든 항구지기가 밀려오는 적을 상대하는 세로형 도트 생존 게임입니다. 세 무기 중 하나를 고르고, 이동하며 경험치를 모아 최대 여덟 가지 스킬을 조합합니다.

<p>
  <img src="preview/home.png" width="210" alt="달빛 아래 항구와 등불을 든 주인공">
  <img src="preview/growth.png" width="210" alt="스킬별 현재 단계와 다음 효과">
  <img src="preview/battle.png" width="210" alt="항구에서 펼쳐지는 전투">
</p>

## 왜 만들었나요?

같은 기획에서 작업 분담과 독립 검토가 결과에 어떤 영향을 주는지 살펴봤습니다. 잿빛 조수는 **Codex 12개 세션이 역할을 나눈 거버넌스 실험작**입니다. 한 세션에서 제작한 [밤등대](https://github.com/endyd9/night-beacon)와 비교할 수 있습니다.

## 어떻게 만들었나요?

QA 리드가 요구사항에서 검증 시나리오를 설계했습니다. 전투·서버·모바일 각 팀이 구현과 테스트 작성을 분담하고, 독립 리뷰에서 발견한 티켓 반환과 오프라인 정산 문제를 수정했습니다.

게임 화면은 JavaScript와 HTML Canvas로 만들고 Android WebView와 iOS WKWebView에 내장했습니다. 클라이언트와 Node.js 서버가 전투 엔진을 공유하며, 서버가 입력을 재생해 점수를 검증하고 SQLite에 기록합니다.

## 실행

`node:sqlite`를 지원하는 Node.js가 필요합니다. 24 LTS를 권장합니다. Mac에서는 `./start.command`를 실행하세요. macOS 또는 Linux에서 직접 시작하려면 저장소 루트에서 아래 명령을 실행하고 [잿빛 조수 열기](http://127.0.0.1:8788/)를 누르세요.

```sh
PORT=8788 node server/index.mjs
```

서버는 `Ctrl+C`로 종료합니다. 휴대폰 연결에는 [사설망 HTTPS 설정](server/README.md)이 필요합니다. 서버를 포트 설정 없이 직접 실행하면 기본값은 `8787`입니다.

[Android](scripts/android.sh)와 [iOS](scripts/ios.sh) 빌드 스크립트를 포함합니다. 실험용 소스이며 기기용 서명과 공개 서버는 제공하지 않습니다.
