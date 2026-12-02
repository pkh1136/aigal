# AI갤 보관함

매일 아침 받는 패러디 게시글을 모아 보는 정적 웹페이지입니다. 글은 암호화되어 있어 비밀번호가 있어야 보입니다.

## 새 글 추가

매일 도는 Claude Code 루틴이 Gmail에서 아직 없는 글을 읽은 뒤 실행합니다.

```
node scripts/sync.mjs check <메일 date> ...
node scripts/sync.mjs add
git add data && git commit -m "새 글" && git push
```

글을 추가할 때는 비밀번호가 필요 없습니다(`data/key.json`의 공개키로 잠급니다).
`data/key.json`을 새로 만들면 기존 글은 열 수 없게 되므로 덮어쓰지 마세요.

- 평문 메일, 제목, 비밀번호는 커밋하지 않습니다.
- 파일 이름에는 글을 보낸 날짜·시각이 드러납니다.

## 화면 구성

| 주소 | 화면 |
|---|---|
| `#/` | 오늘의 편지 · 오늘의 추천 · 이날의 패러디 · 전체글(검색·날짜·정렬). 날짜·정렬만 `#/?from=&to=&sort=`에 남고 검색어는 남지 않습니다 |
| `#/p/<글 ID>` | 글 보기 (기존 주소 그대로) |
| `#/stats` | 도착 달력 · 도착 시각 통계 · 자주 나온 말 |
| `#/badges` | 업적 배지 |
| `#/quiz` | 도착일 퀴즈 |

단축키: `/` 검색 · `j` `k` 다음·이전 글 · `r` 랜덤 · `l` 잠그기 · `?` 도움말 · `Esc` 두 번 보스 키

## 평문을 다루는 원칙

- 복호화는 Web Worker(`js/vault-worker.js`)에서 합니다. 개인키와 글별 키는 워커 안에만 있고, 잠그면 워커를 통째로 종료합니다.
- 복호화된 제목·본문, 검색 색인, 통계는 메모리에만 두고 잠그면 버립니다. 비밀번호는 입력 직후 입력창에서 지웁니다.
- `localStorage`에는 테마·자동 잠금 설정, 글 ID(읽음·최근 본 글·마지막 방문), 횟수(배지)만 저장합니다 (`js/store.js`).
- 예전 "이 기기에서 기억하기"가 IndexedDB에 남긴 키는 페이지를 열 때 지웁니다.
- 메일 HTML은 스크립트가 막힌 iframe에 넣기 전에 정리합니다(`js/mail.js`): 스크립트·폼·on* 속성·원격 CSS 제거, 추적 픽셀 제거, 원격 이미지는 [보기]를 눌렀을 때만 불러옵니다.
- 잠금 화면에는 글 수·날짜·시각을 보여주지 않습니다. 외부 폰트·CDN·분석 도구는 쓰지 않습니다.

## 로컬에서 확인하기 (가짜 데이터)

실제 `data/`와 비밀번호를 쓰지 않고, 임시 키쌍으로 만든 가짜 글로 확인합니다. 만들어진 폴더는 `.gitignore`에 들어 있습니다.

```
node scripts/dev/make-fixture.mjs --out _fixture --broken     # 가짜 글 24편, 일부 깨짐
node scripts/dev/make-fixture.mjs --out _fixture-empty --count 0
node scripts/dev/serve.mjs --fixture _fixture --port 8787    # --delay 2500, --fail index, --hang 으로 느림·실패·타임아웃 재현
```

가짜 보관함의 비밀번호는 `scripts/dev/make-fixture.mjs`의 `FAKE_PASSWORD`입니다.
