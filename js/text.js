// 검색·하이라이트·자주 나온 말. 모두 잠금 해제 후 메모리에서만 쓰고, 결과는 저장하지 않는다.
import STOPWORDS from './stopwords.js';

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';

// 글자 수(UTF-16 길이)를 바꾸지 않는 소문자화 → 찾은 위치를 원문에 그대로 쓸 수 있다.
export const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

// 한글 음절을 초성으로 바꾼다. 다른 글자는 그대로 (길이 유지).
export function choseong(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out += c >= 0xac00 && c <= 0xd7a3 ? CHO[Math.floor((c - 0xac00) / 588)] : asciiLower(s[i]);
  }
  return out;
}

export const isChoseongQuery = (q) => /^[ㄱ-ㅎ]+$/.test(q.replace(/\s+/g, ''));

export function findRanges(hay, needle, max = 50, from = 0) {
  const out = [];
  if (!needle) return out;
  let i = hay.indexOf(needle, from);
  while (i >= 0 && out.length < max) {
    out.push([i, i + needle.length]);
    i = hay.indexOf(needle, i + needle.length);
  }
  return out;
}

// min: 스니펫이 이 위치보다 앞으로 가지 않는다 (메일 머리말을 끌어오지 않게).
export function snippetOf(text, [start, end], before = 30, after = 80, min = 0) {
  const a = Math.max(Math.min(min, start), start - before);
  const b = Math.min(text.length, end + after);
  const pre = a > min ? '…' : '';
  const post = b < text.length ? '…' : '';
  return { text: pre + text.slice(a, b) + post, ranges: [[start - a + pre.length, end - a + pre.length]] };
}

// innerHTML 없이 텍스트 노드와 <mark>로만 그린다.
export function highlight(node, text, ranges = []) {
  let at = 0;
  for (const [s, e] of [...ranges].sort((x, y) => x[0] - y[0])) {
    if (s < at) continue;
    if (s > at) node.append(text.slice(at, s));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(s, e);
    node.append(mark);
    at = e;
  }
  if (at < text.length) node.append(text.slice(at));
}

// 메일 HTML → 검색용 평문. DOMParser 문서는 스크립트를 실행하지 않고 이미지도 불러오지 않는다.
function textDoc(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,template,head').forEach((n) => n.remove());
  doc.querySelectorAll('br,p,div,tr,td,li,h1,h2,h3,h4').forEach((n) => n.append(' '));
  return doc;
}

const squash = (s) => s.replace(/\s+/g, ' ').trim();

export function htmlToText(html) {
  return squash(textDoc(html).body?.textContent ?? '');
}

// 메일 머리말(제목이 다시 나오는 칸과 바로 뒤의 '작성자 | 날짜 | 조회' 같은 줄)을 찾는다. 못 찾으면 null.
function findHeader(body, title) {
  const want = squash(title);
  if (!want) return null;
  let head = null;
  for (const el of body.querySelectorAll('*')) {
    if (squash(el.textContent) !== want) continue;
    if (head && !head.contains(el)) break; // 처음 나온 제목 칸 안에서 가장 안쪽 요소만 쓴다
    head = el;
  }
  if (!head) return null;
  let meta = head.nextElementSibling;
  while (meta && !squash(meta.textContent)) meta = meta.nextElementSibling;
  const metaText = meta ? squash(meta.textContent) : '';
  return metaText.includes('|') && metaText.length <= 200 ? meta : head;
}

// 검색 색인용 평문과 본문이 시작하는 위치(start). 본문 스니펫은 start 뒤에서 고른다.
export function mailText(html, title = '') {
  const doc = textDoc(html);
  const body = doc.body;
  if (!body) return { text: '', start: 0 };
  const MARK = '\u0000';
  const head = findHeader(body, title);
  if (head) head.after(MARK);
  const raw = squash(body.textContent ?? '');
  const at = raw.indexOf(MARK);
  if (at < 0) return { text: raw, start: 0 };
  const before = raw.slice(0, at).trimEnd();
  const after = raw.slice(at + 1).trimStart();
  return { text: before && after ? `${before} ${after}` : before + after, start: before && after ? before.length + 1 : before.length };
}

// 단순 조사 제거 (형태소 분석 아님). 긴 것부터 확인한다.
// '데이터이다'·'모델입니다'처럼 서술격 조사가 붙은 말도 같은 말로 센다.
const PARTICLES = ['에서는', '으로는', '에게서', '이라고', '이라는', '입니다', '이에요', '이었다', '에서', '으로', '에게', '한테',
  '까지', '부터', '처럼', '보다', '이랑', '라고', '라는', '하고', '이다', '였다', '예요', '은', '는', '이', '가', '을', '를', '에',
  '의', '도', '로', '와', '과', '만', '랑', '요'];

export function tokenize(text) {
  const out = [];
  for (let word of text.split(/[^0-9A-Za-z가-힣]+/)) {
    if (!word) continue;
    word = asciiLower(word);
    if (/[가-힣]$/.test(word)) { // 'ai가'·'gpt는'처럼 영문 뒤에 붙은 조사도 뗀다
      for (const p of PARTICLES) {
        if (word.length - p.length >= 2 && word.endsWith(p)) {
          word = word.slice(0, -p.length);
          break;
        }
      }
    }
    // 숫자로 시작하는 말(12월, 7시, 30분, 100점, 3일 …)은 날짜·시각·점수라 뺀다.
    if (word.length < 2 || /^\d/.test(word) || STOPWORDS.has(word)) continue;
    out.push(word);
  }
  return out;
}

// 거의 모든 글에 나오는 말(메일 틀에 박힌 문구)은 따로 골라 뺀다.
export function templateWords(texts, ratio = 0.9) {
  if (texts.length < 5) return new Set();
  const df = new Map();
  for (const t of texts) for (const w of new Set(tokenize(t))) df.set(w, (df.get(w) ?? 0) + 1);
  return new Set([...df].filter(([, n]) => n / texts.length >= ratio).map(([w]) => w));
}

export function topWords(texts, exclude = new Set(), limit = 20) {
  const freq = new Map();
  for (const t of texts) {
    for (const w of tokenize(t)) if (!exclude.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  return [...freq].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).slice(0, limit);
}
