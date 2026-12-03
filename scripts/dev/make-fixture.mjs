// 테스트용 가짜 보관함을 만든다. 실제 data/ 와 data/key.json 은 읽지도 쓰지도 않는다.
// 임시 키쌍 + 가짜 글(홍길동, 000-0000-0000 같은 가상 값)만 쓴다.
//
//   node scripts/dev/make-fixture.mjs [--out _fixture] [--count 24] [--broken]
//
//   --count 0   글 0건 상태
//   --broken    메타 1건을 깨뜨리고 본문 파일 1건을 지워 "일부 복호화 실패"를 만든다
//   --no-today  오늘 도착한 글을 빼서 "오늘 편지는 아직 오는 중" 상태를 만든다
//
// 비밀번호는 아래 FAKE_PASSWORD (가짜 값)다.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const { createKeyFile, encryptPost, mergeIndex, postId } = await import('../../lib/crypto.js');

export const FAKE_PASSWORD = 'fake-password-0000';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const out = new URL(`../../${opt('--out', '_fixture')}/`, import.meta.url);
const count = Number(opt('--count', 24));
const broken = args.includes('--broken');
const noToday = args.includes('--no-today');

const TITLES = [
  'GPT-9가 내 점심 메뉴를 정해 줌', '프롬프트 엔지니어 자격증 1급 후기', '토큰 아끼려고 반말 쓰는 사람 있음?',
  '어제 AI한테 고백했다가 컨텍스트 초과당함', '할루시네이션으로 회의록 쓰면 생기는 일', '우리 회사 AI 도입 3일 차 근황',
  '모델이 사과만 50번 하는 버그 발견', '파인튜닝한 고양이 사진 보고 가라', 'AGI 오면 제일 먼저 할 일 투표',
  '벤치마크 1등 했는데 아무도 모름', '임베딩 벡터로 냉장고 정리하는 법', 'GPU 대신 손난로 쓰는 법 (실패)',
  '에이전트가 내 메일함을 정리해 줌 (반쯤)', '로컬 모델 돌리다 방이 따뜻해짐', '시스템 프롬프트 유출된 척하는 글',
  '오늘의 뇌절 프롬프트 모음', 'AI가 쓴 사직서 검토 부탁', '컨텍스트 창 1억 토큰 써 본 후기',
  '모델 버전 이름 짓기 대회', '양자화했더니 성격이 바뀜', '자동완성이 내 비밀을 알고 있음', '튜링 테스트 떨어진 썰',
  '토큰 가격 오른 날의 갤러리', '추론 모델에게 점심 추천받기',
];
const WORDS = ['프롬프트', '토큰', '모델', '컨텍스트', '에이전트', '벤치마크', '할루시네이션', 'GPU', '파인튜닝',
  '임베딩', '추론', '양자화', '갤러리', '점심', '회의', '고양이', '커피', '월요일', '야근', '데이터'];

const pad = (n) => String(n).padStart(2, '0');
const kstNow = new Date(Date.now() + 9 * 3600e3);
const dayString = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

// 가짜 도착 일시: 오늘부터 과거로. 빠진 날, 하루 두 통, 저녁 도착, 1년 전 오늘을 섞는다.
function fakeDates(n) {
  const dates = [];
  let cursor = new Date(Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate()));
  if (noToday) cursor = new Date(cursor.getTime() - 864e5);
  for (let i = 0; dates.length < n; i++) {
    if (i === 6 || i === 11) { cursor = new Date(cursor.getTime() - 864e5); continue; } // 빠진 날
    const minute = 3 + ((i * 7) % 50);
    dates.push(`${dayString(cursor)} 07:${pad(minute)}`);
    if (i === 3 && dates.length < n) dates.push(`${dayString(cursor)} 20:07`); // 하루 두 통
    cursor = new Date(cursor.getTime() - 864e5);
    if (i === 15) cursor = new Date(cursor.getTime() - 300 * 864e5); // 오래된 글 구간으로 점프
  }
  // 정확히 1년 전 오늘 글 하나
  if (n >= 20) {
    const ago = new Date(Date.UTC(kstNow.getUTCFullYear() - 1, kstNow.getUTCMonth(), kstNow.getUTCDate()));
    dates[n - 1] = `${dayString(ago)} 06:58`;
  }
  return dates;
}

// 추천·비추 배치는 메일마다 다를 수 있어 세 가지를 번갈아 쓴다.
// 0: 서로 다른 칸 / 1: 한 칸에 나란히 / 2: 비추를 감싼 칸 안에 추천이 들어 있음
function voteHtml(i) {
  const up = `<div><table><tr><td bgcolor="#3b4890" style="color:#fff">${i % 7}</td></tr></table></div><div>개념 추천</div>`;
  const down = `<div><table><tr><td bgcolor="#888" style="color:#fff">${i % 3}</td></tr></table></div><div>비추</div>`;
  if (i % 3 === 1) return `<tr><td><table><tr><td>${up}${down}</td></tr></table></td></tr>`;
  if (i % 3 === 2) return `<tr><td><table><tr><td><table><tr><td>${up}</td></tr></table>${down}</td></tr></table></td></tr>`;
  return `<tr><td><table><tr><td>\n  ${up}\n</td><td>\n  ${down}\n</td></tr></table></td></tr>`;
}

function fakeHtml(i, title) {
  const para = (k) => Array.from({ length: 8 }, (_, j) => WORDS[(i * 3 + k * 5 + j * 7) % WORDS.length]).join('은 ') + '이다.';
  return `<table width="100%" style="font-family:sans-serif;background:url(https://tracker.example/bg.png)">
<tr><td style="padding:8px;color:#888">AI 가짜 마이너 갤러리 | 일반</td></tr>
<tr><td><h2>${title}</h2><div>홍길동 | 조회 ${100 + i} | 연락처 000-0000-0000</div></td></tr>
<tr><td><p>${para(1)}</p><p>${para(2)}</p>
<p><img src="https://images.example/fake-${i}.png" width="320" height="180" alt="가짜 이미지"></p>
<p>${para(3)} <a href="https://example.com/link-${i}">가짜 링크</a></p>
<img src="https://tracker.example/pixel.gif" width="1" height="1">
<script>alert('이 스크립트는 실행되면 안 된다')</script>
<p onclick="alert(1)">이 문단의 onclick도 지워져야 한다.</p></td></tr>
${voteHtml(i)}
<tr><td style="font-size:11px;color:#999">이 메일은 개인용 패러디 게시글입니다. (가짜 데이터)</td></tr>
</table>`;
}

await rm(out, { recursive: true, force: true });
await mkdir(new URL('data/posts/', out), { recursive: true });
const keyFile = await createKeyFile(FAKE_PASSWORD);
await writeFile(new URL('data/key.json', out), JSON.stringify(keyFile, null, 1) + '\n');

let index = { v: 1, posts: [] };
const dates = fakeDates(count);
for (const [i, date] of dates.entries()) {
  const id = postId(date);
  const title = TITLES[i % TITLES.length];
  const { entry, file } = await encryptPost(keyFile, id, { title, date, gallery: 'AI 가짜 마이너 갤러리' }, { html: fakeHtml(i, title) });
  await writeFile(new URL(`data/posts/${id}.json`, out), JSON.stringify(file) + '\n');
  index = mergeIndex(index, entry);
}
if (broken && index.posts.length >= 4) {
  const victim = index.posts[2];
  victim.meta.data = victim.meta.data.slice(0, -8) + 'AAAAAAA='; // 메타 복호화 실패
  await rm(new URL(`data/posts/${index.posts[3].id}.json`, out)); // 본문 파일 없음
}
await writeFile(new URL('data/index.json', out), JSON.stringify(index, null, 1) + '\n');
console.log(`가짜 보관함 ${out.pathname}: 글 ${index.posts.length}편${broken ? ' (일부 깨짐)' : ''}`);
