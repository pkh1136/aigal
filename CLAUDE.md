# AI갤 보관함 작업 규칙

이 저장소는 매일 받는 패러디 메일을 암호화해 보관하는 정적 사이트다 (GitHub Pages, main 브랜치 루트에서 배포).
매일 아침 루틴이 scripts/sync.mjs로 새 글을 추가해 main에 push한다.

## 절대 지킬 것
- data/key.json을 덮어쓰거나 새로 만들지 않는다. 새로 만들면 기존 글을 열 수 없다.
- 암호화 방식, lib/crypto.js의 키 구조, data/ 파일 형식과 파일 이름 규칙을 바꾸지 않는다. data/는 읽기 전용으로 다룬다.
- scripts/sync.mjs는 사용자 승인 없이 바꾸지 않는다.
- noindex/nofollow, no-referrer 설정을 없애거나 완화하지 않는다. OG 태그를 추가하지 않는다.
- 기존 주소 #/, #/p/<글 ID>는 계속 열려야 한다.

## 평문 보호
- 복호화된 제목·본문, 비밀번호, 키를 커밋, 콘솔, localStorage·sessionStorage·IndexedDB, 캐시, URL, 외부 서비스 어디에도 남기지 않는다.
- localStorage에는 설정값, 글 ID, 횟수만 저장한다 (js/store.js).
- 외부 API·CDN·폰트·분석 도구 요청을 새로 만들지 않는다.
- 메일 HTML은 js/mail.js로 정리한 뒤 sandbox iframe에 넣는다. innerHTML에 평문을 직접 넣지 않는다.

## 작업 방식
- 수정은 main에 바로 커밋해 push한다. PR은 만들지 않는다.
- push 전에 최신 main을 받아 합친다 (매일 아침 루틴도 main에 push한다). push가 거절되면 `git pull --rebase origin main` 후 다시 push한다.
- 테스트에는 실제 data/와 비밀번호를 쓰지 않는다. scripts/dev/make-fixture.mjs로 가짜 보관함을 만들고 scripts/dev/serve.mjs로 확인한다.
- 수정이 끝나면 사용자에게 묻지 말고 main에 push하고, GitHub Pages 배포가 끝났는지 확인한 뒤 결과를 알린다.
- 커밋 전 git diff로 data/, data/key.json, lib/crypto.js, scripts/sync.mjs에 변경이 없는지 확인한다.
