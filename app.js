// AI갤 보관함 화면.
// 원칙: 복호화된 제목·본문, 비밀번호, 키는 메모리에만 둔다. 잠그면 모두 버린다.
//       localStorage에는 설정값, 글 ID, 횟수만 둔다. 콘솔에는 인사말 말고 아무것도 찍지 않는다.
import { openVault } from './js/vault.js';
import { load, loadIds, loadVote, purgeLegacyKeyStore, save, saveVote } from './js/store.js';
import {
  asciiLower, choseong, findRanges, highlight, isChoseongQuery, mailText, snippetOf, templateWords, topWords,
} from './js/text.js';
import {
  addDays, dayOf, daysBetween, dotted, isDay, localDay, normalizeDate, ON_THIS_DAY_RANGE, pickOnThisDay, seededIndex,
  timeOf, todayKst, weekday,
} from './js/dates.js';
import { computeStats } from './js/stats.js';
import { revealImage, sanitizeMail } from './js/mail.js';
import BADGES from './js/badges.js';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
// replaceChildren에 null이 들어가면 "null" 글자가 찍히므로 걸러서 채운다.
const fill = (node, ...children) => node.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));

// ---------------------------------------------------------------- 저장해도 되는 것 (설정·ID·횟수)
const settings = {
  autolock: [0, 5, 10, 30, 60].includes(load('autolock', 10)) ? load('autolock', 10) : 10,
  hidelock: [0, 1, 5, 15].includes(load('hidelock', 0)) ? load('hidelock', 0) : 0,
};
const readSet = new Set(loadIds('read'));
const counts = { unlocks: 0, nightReads: 0, oldReads: 0, konami: 0, randoms: 0 };
for (const [k, v] of Object.entries(load('counts', {}) ?? {})) if (k in counts && Number.isFinite(v)) counts[k] = v;
const earned = new Set(loadIds('badges'));
const saveCounts = () => save('counts', counts);

// ---------------------------------------------------------------- 테마
const THEMES = ['auto', 'light', 'dark', 'gallery', 'terminal', 'crt'];
function applyTheme(name) {
  const theme = THEMES.includes(name) ? name : 'auto';
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  $('theme').value = theme;
}
applyTheme(load('theme', 'auto'));
$('theme').addEventListener('change', (e) => {
  applyTheme(e.target.value);
  save('theme', e.target.value);
});

// ---------------------------------------------------------------- 상태 (잠금 해제 중에만 존재)
let vault = null;
let session = null;
const current = { view: null, post: null };
let listScroll = 0;
let postToken = 0;
let quiz = null;

function newSession() {
  return {
    posts: [], byId: new Map(), total: 0, failed: 0, loaded: false, revealed: false,
    bodies: new Map(), texts: new Map(), indexing: null, stats: null, newCount: 0, recent: [],
  };
}

const VIEWS = ['gate', 'loading', 'error', 'home', 'view', 'stats', 'badges', 'quiz', 'notfound'];
function show(name) {
  for (const id of VIEWS) $(id).hidden = id !== name;
  $('nav').hidden = !session;
  $('footer').hidden = !session?.loaded;
  $('progress').hidden = name !== 'view';
  $('to-top').hidden = true;
  current.view = name;
  if (name !== 'view') current.post = null;
  if (name !== 'loading') stopQuips();
}

function toast(message, ms = 2800) {
  const node = h('div', { class: 'toast', text: message });
  $('toasts').append(node);
  setTimeout(() => node.classList.add('out'), ms);
  setTimeout(() => node.remove(), ms + 400);
}

function restart(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}

// ---------------------------------------------------------------- [A] 잠금 화면
const WRONG = [
  '열리지 않아요. 자물쇠가 고개를 절레절레 흔드네요.',
  '열리지 않아요. 토큰이 모자랐나 봐요.',
  '열리지 않아요. 프롬프트를 다시 다듬어 볼까요?',
  '열리지 않아요. 할루시네이션 아니고 진짜 안 열려요.',
  '열리지 않아요. 편지들이 아직 낯을 가리네요.',
  '열리지 않아요. 심호흡 한 번 하고 다시!',
];
let wrongTurn = Math.floor(Math.random() * WRONG.length);

function askPassword(message = '') {
  show('gate');
  document.title = 'AI갤 보관함';
  $('gate-error').textContent = message;
  $('lock-icon').classList.remove('open', 'working');
  $('password').value = '';
  $('password').type = 'password';
  $('peek').textContent = '보기';
  $('peek').setAttribute('aria-pressed', 'false');
  $('peek').setAttribute('aria-label', '비밀번호 보기');
  $('open-btn').disabled = false;
  $('open-btn').textContent = '열기';
  setTimeout(() => $('password').focus(), 0);
}

$('password').addEventListener('input', () => restart($('lock-icon'), 'wiggle'));
for (const type of ['keydown', 'keyup']) {
  $('password').addEventListener(type, (e) => {
    if (typeof e.getModifierState === 'function') $('caps').hidden = !e.getModifierState('CapsLock');
  });
}
$('password').addEventListener('blur', () => { $('caps').hidden = true; });
$('peek').addEventListener('click', () => {
  const input = $('password');
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  $('peek').textContent = showing ? '보기' : '숨기기';
  $('peek').setAttribute('aria-pressed', String(!showing));
  $('peek').setAttribute('aria-label', showing ? '비밀번호 보기' : '비밀번호 숨기기');
  input.focus();
});

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (vault) return;
  const input = $('password');
  const password = input.value.trim();
  input.value = ''; // 입력창에 남기지 않는다
  input.type = 'password';
  if (!password) {
    $('gate-error').textContent = '비밀번호를 입력해 주세요.';
    input.focus();
    return;
  }
  const button = $('open-btn');
  button.disabled = true;
  button.textContent = '자물쇠 푸는 중…';
  $('gate-error').textContent = '';
  $('lock-icon').classList.add('working');

  const v = openVault((message) => onVaultEvent(v, message));
  let result;
  try {
    result = await v.unlock(password, location.href);
  } catch {
    result = { ok: false, reason: 'locked' };
  }
  $('lock-icon').classList.remove('working');
  if (!result.ok) {
    v.close();
    button.disabled = false;
    button.textContent = '열기';
    if (result.reason === 'network') {
      $('gate-error').textContent = '편지함 서버에 닿지 못했어요. 연결을 확인하고 다시 눌러 주세요.';
    } else {
      $('gate-error').textContent = WRONG[wrongTurn++ % WRONG.length];
      restart($('gate'), 'shake');
    }
    input.focus();
    return;
  }

  vault = v;
  session = newSession();
  onUnlocked();
  v.load();
  $('lock-icon').classList.add('open');
  $('gate-error').textContent = '';
  await wait(reduceMotion() ? 0 : 520);
  if (vault !== v || !session) return;
  session.revealed = true;
  if (session.loadFailed) showLoadError();
  else if (session.posts.length || session.loaded) route();
  else {
    show('loading');
    startQuips();
    updateProgress();
  }
});

// ---------------------------------------------------------------- [B] 로딩·해독 진행
const QUIPS = ['자물쇠 푸는 중…', '아침 편지 말리는 중…', '토큰 세는 중…', '프롬프트 다듬는 중…', '봉투 풀칠 녹이는 중…', 'GPU 예열 중…'];
let quipTimer = null;
function startQuips() {
  stopQuips();
  let i = 0;
  $('quip').textContent = QUIPS[0];
  if (reduceMotion()) return;
  quipTimer = setInterval(() => { $('quip').textContent = QUIPS[++i % QUIPS.length]; }, 1600);
}
function stopQuips() {
  clearInterval(quipTimer);
  quipTimer = null;
}

function updateProgress() {
  if (!session) return;
  const { total, failed, loaded } = session;
  const opened = session.posts.length + failed;
  const text = total ? `🔓 ${opened}/${total}` : '🔓 …';
  $('loading-count').textContent = total ? `${text} 해독 중` : '';
  $('decrypt-progress').hidden = loaded || !total;
  $('decrypt-progress').textContent = text;
  $('failed-chip').hidden = !failed;
  $('failed-chip').textContent = `열리지 않는 글 ${failed}건`;
}

function onVaultEvent(v, message) {
  if (v !== vault || !session) return;
  if (message.type === 'total') {
    session.total = message.total;
    updateProgress();
  } else if (message.type === 'metas') {
    addMetas(message.metas);
    session.failed += message.failed;
    updateProgress();
    if (session.revealed) scheduleRender();
  } else if (message.type === 'loaded') {
    finishLoad();
  } else if (message.type === 'load-failed') {
    session.loadFailed = true;
    if (session.revealed) showLoadError();
  }
}

function addMetas(metas) {
  for (const meta of metas) {
    if (session.byId.has(meta.id)) continue;
    const post = { ...meta, date: normalizeDate(meta.date, meta.id) };
    session.byId.set(post.id, post);
    session.posts.push(post);
  }
  session.posts.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  session.stats = null;
}

function finishLoad() {
  const s = session;
  s.loaded = true;
  const newest = s.posts[0]?.id;
  const lastSeen = load('lastseen', null);
  // 덮어쓰기 전 값은 이번 잠금 해제 동안 메모리에만 두고 'NEW' 표시에 쓴다.
  s.lastSeen = typeof lastSeen === 'string' ? lastSeen : null;
  s.newCount = s.lastSeen ? s.posts.filter((p) => p.id > s.lastSeen).length : 0;
  if (newest) save('lastseen', newest);
  $('footer').textContent = s.posts.length
    ? `📮 ${s.posts.length}통 보관 중, 마지막 도착 ${dayOf(s.posts[0])}`
    : '📮 아직 보관 중인 편지가 없어요';
  updateProgress();
  checkBadges();
  if (s.revealed) {
    $('footer').hidden = false;
    if (current.view === 'loading' || current.view === 'error') route();
    else scheduleRender();
  }
}

function showLoadError() {
  show('error');
  $('error-title').textContent = '편지함에 닿지 못했어요';
  $('error-text').textContent = '우체국(네트워크)이 잠깐 쉬는 중인가 봐요. 연결을 확인하고 다시 시도해 주세요.';
  $('retry').hidden = false;
  $('retry').focus();
}

function retryLoad() {
  if (!vault || !session) {
    askPassword();
    return;
  }
  const revealed = session.revealed;
  session = Object.assign(newSession(), { revealed });
  show('loading');
  startQuips();
  updateProgress();
  vault.load();
}

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (!session) return;
    if (current.view === 'loading' || current.view === 'notfound') route();
    else if (current.view === 'home') renderHome();
    else if (current.view === 'stats') renderStats();
  });
}

// ---------------------------------------------------------------- 라우팅 (기존 #/, #/p/<id> 유지)
function parseHash() {
  let raw = location.hash.replace(/^#/, '');
  try { raw = decodeURIComponent(raw); } catch { /* 잘못된 % 인코딩은 그대로 둔다 */ }
  raw ||= '/';
  const [path, query = ''] = raw.split('?');
  return { path: path || '/', params: new URLSearchParams(query) };
}

function route() {
  if (!session || !session.revealed) return;
  const { path, params } = parseHash();
  const ready = session.loaded || session.posts.length > 0;
  if (!ready) {
    if (session.loadFailed) showLoadError();
    return;
  }
  const match = path.match(/^\/p\/([\w-]+)$/);
  if (path === '/') showHome(params);
  else if (match) {
    const post = session.byId.get(match[1]);
    if (post) showPost(post);
    else if (!session.loaded) {
      if (current.view !== 'loading') {
        show('loading');
        startQuips();
      }
    } else showNotFound('post');
  } else if (path === '/stats') showStats();
  else if (path === '/badges') showBadges();
  else if (path === '/quiz') showQuiz();
  else showNotFound('route');
}

let homeHash = '#/';
window.addEventListener('hashchange', (e) => {
  if (current.view === 'home') {
    listScroll = window.scrollY;
    homeHash = new URL(e.oldURL).hash || '#/';
  }
  route();
});

// ---------------------------------------------------------------- [C] 없는 주소
function showNotFound(kind) {
  show('notfound');
  const post = kind === 'post';
  $('nf-icon').textContent = post ? '📪' : '🛸';
  $('nf-title').textContent = post ? '그런 편지는 도착한 적이 없어요' : '여긴 아무것도 없는 주소예요';
  $('nf-text').textContent = post
    ? '주소가 잘못됐거나, 아직 배달 중일지도 몰라요.'
    : '프롬프트를 잘못 넣은 것 같아요. 할루시네이션 아니고 진짜 없어요.';
  document.title = '없는 페이지 - AI갤 보관함';
}

// ---------------------------------------------------------------- 홈 [E][F][H][I]
const getStats = () => {
  if (!session.stats) session.stats = computeStats(session.posts);
  return session.stats;
};

function showHome(params) {
  const from = current.view;
  show('home');
  document.title = 'AI갤 보관함';
  const f = params.get('from');
  const t = params.get('to');
  const sort = params.get('sort');
  $('from').value = isDay(f) ? f : '';
  $('to').value = isDay(t) ? t : '';
  $('sort').value = ['new', 'old', 'title'].includes(sort) ? sort : 'new';
  $('hide-read').checked = load('hideread', false) === true;
  renderHome();
  const y = from === 'view' || from === 'home' ? listScroll : 0;
  requestAnimationFrame(() => window.scrollTo(0, y));
}

function renderHome() {
  const s = session;
  const empty = s.loaded && s.posts.length === 0;
  $('home-empty').hidden = !empty;
  $('home-main').hidden = empty;
  if (empty) {
    $('home-empty-text').textContent = s.failed
      ? `열리지 않는 글 ${s.failed}건 말고는 아직 도착한 편지가 없어요.`
      : '비둘기가 길을 헤매는 중일지도 몰라요. 내일 아침을 기대해 주세요.';
    return;
  }
  if (!s.posts.length) return;
  renderToday();
  renderPick();
  renderOnThisDay();
  renderList();
}

const postLink = (post, cls = '') => h('a', { class: cls, href: `#/p/${post.id}` }, post.title || '(제목 없음)');
// 지난 방문 이후 도착했고 아직 안 읽은 글
const isNew = (post) => Boolean(session?.lastSeen) && post.id > session.lastSeen && !readSet.has(post.id);
const newTag = () => h('span', { class: 'tag-new', title: '지난 방문 이후 새로 온 편지' }, 'NEW');
const metaLine = (post, ...extra) => [`${dotted(dayOf(post))} ${timeOf(post)}`, post.gallery, ...extra].filter(Boolean).join(' · ');

function renderToday() {
  const s = session;
  const latest = s.posts[0];
  const isToday = dayOf(latest) === todayKst();
  const st = getStats();
  fill($('today'),
    h('p', { class: 'eyebrow' }, isToday ? '☀️ 오늘 아침 도착' : '📭 오늘 편지는 아직 오는 중', isNew(latest) ? newTag() : null),
    postLink(latest, 'today-title'),
    h('p', { class: 'meta' }, isToday ? metaLine(latest) : `가장 최근 편지 · ${metaLine(latest)}`),
    h('div', { class: 'chips' },
      st.current > 0 ? h('span', { class: 'chip hot' }, `🔥 ${st.current}일 연속 도착`) : null,
      s.newCount > 0 ? h('span', { class: 'chip new' }, `✉️ 지난 방문 이후 새 글 ${s.newCount}통`) : null,
      h('span', { class: 'chip' }, readSet.has(latest.id) ? '✔ 읽음' : '● 안 읽음')),
  );
}

function renderPick() {
  const pool = session.posts.length > 1 ? session.posts.slice(1) : session.posts;
  const ordered = [...pool].sort((a, b) => a.id.localeCompare(b.id));
  const pick = ordered[seededIndex(todayKst(), ordered.length)];
  fill($('pick'),
    h('p', { class: 'eyebrow' }, '🎯 오늘의 추천'),
    postLink(pick, 'mini-title'),
    h('p', { class: 'meta' }, metaLine(pick)),
    h('p', { class: 'hint' }, '오늘 하루 동안은 이 편지로 고정이에요.'),
  );
}

function renderOnThisDay() {
  const pick = pickOnThisDay(session.posts, todayKst());
  const box = $('onthisday');
  const eyebrow = h('p', { class: 'eyebrow' }, '📆 이날의 패러디');
  if (pick.state === 'waiting') {
    fill(box, eyebrow,
      h('p', { class: 'mini-title' }, '아직 1년 묵은 편지가 없어요'),
      h('p', { class: 'hint' }, `${dotted(pick.opens)}부터 "1년 전 오늘"이 열려요. 숙성 중 ⏳`));
    return;
  }
  if (pick.state === 'none') {
    fill(box, eyebrow,
      h('p', { class: 'mini-title' }, '1년 전 이맘때 편지는 없어요'),
      h('p', { class: 'hint' }, `앞뒤 ${ON_THIS_DAY_RANGE}일 안에 도착한 편지가 없었어요. 랜덤으로 하나 뽑아 볼까요? 🎲`));
    return;
  }
  const exact = pick.state === 'exact';
  const items = pick.items.map(({ post, years }) => h('li', {},
    h('span', { class: 'ago' }, exact ? `${years}년 전 오늘` : `${years}년 전 ${dotted(dayOf(post)).slice(5)}`), ' ', postLink(post)));
  fill(box, eyebrow,
    h('ul', { class: 'ago-list' }, items),
    exact ? null : h('p', { class: 'hint' }, '같은 날 편지가 없어서 가장 가까운 날로 골랐어요.'));
}

// ----- 검색 (메모리에서만. 검색어는 해시·저장소에 넣지 않는다)
// 본문 스니펫은 메일 머리말(제목 반복·작성자·조회수 줄) 뒤에서 고른다.
// 머리말에만 있는 말이면 글은 찾되, 제목에서 이미 보인 경우에는 스니펫을 생략한다.
function bodyHit(text, hay, needle, titleHit) {
  if (!text) return { found: false, snip: null };
  const after = findRanges(hay, needle, 1, text.start);
  if (after.length) return { found: true, snip: snippetOf(text.text, after[0], 30, 80, text.start) };
  const anywhere = findRanges(hay, needle, 1);
  if (!anywhere.length) return { found: false, snip: null };
  return { found: true, snip: titleHit ? null : snippetOf(text.text, anywhere[0]) };
}

function matchPost(post, query) {
  const text = session.texts.get(post.id);
  if (isChoseongQuery(query)) {
    const needle = query.replace(/\s+/g, '');
    const title = findRanges(choseong(post.title), needle);
    const body = bodyHit(text, text?.cho, needle, title.length > 0);
    if (!title.length && !body.found) return null;
    return { title, snip: body.snip };
  }
  const needle = asciiLower(query);
  const title = findRanges(asciiLower(post.title), needle);
  const gallery = findRanges(asciiLower(post.gallery), needle, 1);
  const body = bodyHit(text, text?.lower, needle, title.length > 0 || gallery.length > 0);
  if (!title.length && !gallery.length && !body.found) return null;
  return { title, snip: body.snip };
}

function renderList() {
  const s = session;
  const query = $('search').value.trim();
  const from = $('from').value;
  const to = $('to').value;
  const sort = $('sort').value;
  const hideRead = $('hide-read').checked;
  let results = s.posts
    .filter((p) => (!from || dayOf(p) >= from) && (!to || dayOf(p) <= to) && (!hideRead || !readSet.has(p.id)))
    .map((p) => ({ post: p, hit: query ? matchPost(p, query) : {} }))
    .filter((r) => r.hit);
  // 검색 중에는 위쪽 카드(오늘 편지·오늘의 추천·이날의 패러디)를 숨겨서 결과가 바로 보이게 한다.
  const searching = query.length > 0;
  const wasSearching = $('today').hidden;
  $('today').hidden = searching;
  $('home-grid').hidden = searching;
  if (searching && !wasSearching && current.view === 'home') $('search').scrollIntoView({ block: 'nearest' });
  if (sort === 'old') results = results.reverse();
  else if (sort === 'title') results.sort((a, b) => a.post.title.localeCompare(b.post.title, 'ko'));

  $('count').textContent = results.length;
  $('rows').replaceChildren(...results.map(({ post, hit }) => {
    const title = h('span', { class: 'title' });
    if (isNew(post)) title.append(newTag());
    highlight(title, post.title || '(제목 없음)', hit.title);
    const read = readSet.has(post.id);
    const kids = [title, h('span', { class: 'meta' }, metaLine(post, read ? '읽음' : null))];
    if (hit.snip) {
      const snip = h('span', { class: 'snippet' });
      highlight(snip, hit.snip.text, hit.snip.ranges);
      kids.push(snip);
    }
    return h('li', { class: read ? 'read' : '' }, h('a', { href: `#/p/${post.id}` }, kids));
  }));
  $('no-results').hidden = results.length > 0;
  $('no-results-text').textContent = query
    ? '그런 말은 어느 편지에도 없네요. 프롬프트를 바꿔 볼까요?'
    : '이 조건에 맞는 편지가 없어요.';
  const indexing = query && s.texts.size < s.posts.length;
  $('index-hint').hidden = !indexing;
  if (indexing) $('index-hint').textContent = `본문 살펴보는 중… ${s.texts.size}/${s.posts.length} (제목은 이미 찾았어요)`;
}

function writeFilterHash() {
  const params = new URLSearchParams();
  if ($('from').value) params.set('from', $('from').value);
  if ($('to').value) params.set('to', $('to').value);
  if ($('sort').value !== 'new') params.set('sort', $('sort').value);
  const qs = params.toString();
  history.replaceState(null, '', `#/${qs ? `?${qs}` : ''}`);
}

let searchTimer = null;
$('search').addEventListener('input', () => {
  if (!session) return;
  if ($('search').value.trim()) ensureIndexing();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(renderList, 80);
});
for (const id of ['from', 'to', 'sort']) {
  $(id).addEventListener('change', () => {
    if (!session) return;
    writeFilterHash();
    renderList();
  });
}
$('hide-read').addEventListener('change', () => {
  save('hideread', $('hide-read').checked);
  if (session) renderList();
});

function clearFilters() {
  $('search').value = '';
  $('from').value = '';
  $('to').value = '';
  $('sort').value = 'new';
  $('hide-read').checked = false;
  save('hideread', false);
  writeFilterHash();
  renderList();
  $('search').focus();
}

// 본문 검색·자주 나온 말을 위해 필요할 때 한 번만 본문을 풀어서 평문 색인을 만든다 (메모리 전용).
function ensureIndexing() {
  const s = session;
  if (!s || s.indexing) return;
  s.indexing = (async () => {
    while (!s.loaded) {
      await wait(150);
      if (s !== session) return;
    }
    const queue = [...s.posts];
    const worker = async () => {
      while (queue.length && s === session) {
        const post = queue.shift();
        if (s.texts.has(post.id)) continue;
        let text = '';
        let start = 0;
        try {
          ({ text, start } = mailText(await getBody(post.id), post.title));
        } catch {
          if (s !== session) return;
        }
        s.texts.set(post.id, { text, start, lower: asciiLower(text), cho: choseong(text) });
        s.words = null;
        onIndexProgress();
      }
    };
    await Promise.all([worker(), worker()]);
  })();
}

let indexQueued = false;
function onIndexProgress() {
  if (indexQueued) return;
  indexQueued = true;
  setTimeout(() => {
    indexQueued = false;
    if (!session) return;
    if (current.view === 'home' && $('search').value.trim()) renderList();
    if (current.view === 'stats') renderWords();
  }, 120);
}

async function getBody(id) {
  const s = session;
  if (!s || !vault) throw new Error('LOCKED');
  if (s.bodies.has(id)) return s.bodies.get(id);
  const result = await vault.body(id);
  if (!result.ok) throw Object.assign(new Error('BODY'), { network: result.network });
  if (s === session) s.bodies.set(id, result.html);
  return result.html;
}

// ---------------------------------------------------------------- 글 보기 [K][Q]
async function showPost(post) {
  const token = ++postToken;
  show('view');
  current.post = post;
  window.scrollTo(0, 0);
  updateReadProgress();
  document.title = `${post.title} - AI갤 보관함`;
  const i = session.posts.indexOf(post);
  // 위쪽 pager와 글 끝 pager가 같은 링크를 쓴다.
  for (const [ids, other] of [[['older', 'older-bottom'], session.posts[i + 1]], [['newer', 'newer-bottom'], session.posts[i - 1]]]) {
    for (const id of ids) {
      if (other) $(id).href = `#/p/${other.id}`;
      else $(id).removeAttribute('href');
    }
  }
  let frame = freshFrame();
  frame.hidden = true;
  $('pager-bottom').hidden = true;
  $('show-images').hidden = true;
  $('frame-status').replaceChildren(h('p', { class: 'quip' }, '✉️ 봉투 여는 중…'));

  let html;
  try {
    html = await getBody(post.id);
  } catch (error) {
    if (token !== postToken || !session) return;
    const retry = error.network
      ? h('button', { type: 'button', onclick: () => showPost(post) }, '다시 시도')
      : null;
    $('frame-status').replaceChildren(h('div', { class: 'center-state small' },
      h('div', { class: 'big', 'aria-hidden': 'true' }, '🥲'),
      h('p', {}, error.network ? '편지를 가져오지 못했어요. 연결을 확인해 주세요.' : '이 편지는 열리지 않아요.'),
      h('p', { class: 'actions' }, retry, ' ', h('a', { class: 'btn secondary', href: '#/' }, '목록으로'), ' ',
        h('button', { type: 'button', class: 'secondary', 'data-action': 'random' }, '🎲 랜덤 열기'))));
    return;
  }
  if (token !== postToken || !session || current.post !== post) return;
  const clean = sanitizeMail(html);
  $('frame-status').replaceChildren();
  $('pager-bottom').hidden = false;
  frame = freshFrame(clean.page);
  frame.hidden = false;
  imagesLeft = clean.images;
  updateImageButton();
  noteRead(post);
}

let imagesLeft = 0;
function updateImageButton() {
  $('show-images').hidden = imagesLeft <= 0;
  $('show-images').textContent = `🖼 가린 이미지 보기 (${imagesLeft})`;
}

// iframe의 srcdoc을 바꾸면 브라우저가 "뒤로가기" 기록을 한 칸 더 쌓는다. 그 칸으로 돌아가면
// 주소는 글 그대로인데 본문 틀만 비어 보인다. 새 iframe은 첫 탐색이 기록을 쌓지 않으므로,
// 글을 열 때마다 틀을 새로 만들어 끼운다. (sandbox 등 속성은 그대로 복사)
function freshFrame(srcdoc) {
  const old = $('frame');
  const next = old.cloneNode(false);
  next.style.height = '';
  next.removeAttribute('srcdoc');
  if (srcdoc != null) next.srcdoc = srcdoc;
  next.addEventListener('load', onFrameLoad);
  old.replaceWith(next);
  return next;
}

function fitFrame() {
  const frame = $('frame');
  const body = frame.contentDocument?.body;
  if (!body || current.view !== 'view') return;
  frame.style.height = '0';
  frame.style.height = `${body.scrollHeight + 2}px`;
}

// 메일 원본은 그대로 두고, 화면에 보일 때만 안내문을 빼고 추천/비추 버튼을 살린다. (기존 동작 유지)
function enhanceFrame(doc, post) {
  for (const row of doc.querySelectorAll('tr')) {
    if (!row.querySelector('tr') && row.textContent.includes('개인용 패러디 게시글입니다')) row.remove();
  }
  let mine = loadVote(post.id);
  // 메일마다 버튼 글자("개념 추천 👍", "👍 개추", "비추 👎" …)와 태그(div·td)가 달라서,
  // 이모지·공백을 뺀 글자가 정확히 버튼 이름인 가장 안쪽 요소를 찾는다.
  // ("개념글추천위원"처럼 단어가 들어 있기만 한 글자는 버튼이 아니다.)
  const KIND = { 개념추천: 'up', 개추: 'up', 추천: 'up', 비추: 'down', 비추천: 'down' };
  const kindOf = (el) => KIND[el.textContent.replace(/[^\p{L}\p{N}]/gu, '')] ?? null;
  const isCount = (el) => el.children.length === 0 && /^\d[\d,]*$/.test(el.textContent.trim());
  const buttons = {};
  for (const label of doc.body.querySelectorAll('*')) {
    const kind = kindOf(label);
    if (!kind || buttons[kind] || [...label.children].some(kindOf)) continue;
    // 라벨에서 위로 올라가며 처음 만나는 숫자(동그라미)를 그 버튼의 숫자로 쓴다.
    let circle = null;
    for (let up = label.parentElement; up && up !== doc.body && !circle; up = up.parentElement) {
      const counts = [...up.querySelectorAll('*')].filter(isCount);
      circle = counts.filter((c) => c.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).pop() ?? counts[0] ?? null;
    }
    if (circle) buttons[kind] = { circle, label, n: Number(circle.textContent.replace(/,/g, '')) || 0 };
  }
  // 누를 곳은 "다른 버튼을 품지 않는 가장 큰 조상"으로 잡는다. 메일마다 두 버튼이 다른 칸에
  // 있기도, 한 칸에 나란히 있기도, 한쪽 칸 안에 다른 쪽이 들어 있기도 해서, 단순히 부모나 표를
  // 잡으면 한 번 클릭에 두 버튼이 다 반응해 늦게 붙은 쪽(비추)만 남는다.
  const all = Object.values(buttons);
  for (const b of all) {
    const others = all.filter((o) => o !== b);
    const clashes = (el) => others.some((o) => el.contains(o.label) || el.contains(o.circle));
    let box = b.label;
    while (box.parentElement && box.parentElement !== doc.body && !clashes(box.parentElement)) box = box.parentElement;
    // 라벨 혼자 남았다면(부모를 다른 버튼과 공유) 숫자 칸과 라벨을 각각 누를 곳으로 쓴다.
    b.parts = box === b.label ? [b.circle, b.label] : [box];
  }
  const paint = () => {
    for (const [kind, b] of Object.entries(buttons)) {
      b.circle.textContent = (b.n + (mine === kind ? 1 : 0)).toLocaleString('en-US');
      for (const part of b.parts) {
        part.style.cursor = 'pointer';
        part.style.userSelect = 'none';
        part.style.background = mine === kind ? '#e8ebfa' : '';
      }
    }
  };
  for (const [kind, b] of Object.entries(buttons)) {
    for (const part of b.parts) {
      part.addEventListener('click', (e) => {
        e.stopPropagation(); // 바깥 칸에 붙은 다른 버튼까지 올라가지 않게
        mine = mine === kind ? null : kind;
        saveVote(post.id, mine);
        paint();
      });
    }
  }
  paint();
}

function onFrameLoad() {
  const frame = $('frame');
  const doc = frame.contentDocument;
  const post = current.post;
  if (!doc || !post || !frame.getAttribute('srcdoc')) return;
  enhanceFrame(doc, post);
  doc.addEventListener('keydown', onKey);
  for (const type of ACTIVITY) doc.addEventListener(type, markActive, { passive: true });
  const reveal = (target) => {
    const ph = target.closest?.('.aigal-ph');
    if (!ph) return false;
    if (revealImage(doc, ph.getAttribute('data-ph'))) imagesLeft--;
    updateImageButton();
    fitFrame();
    return true;
  };
  doc.addEventListener('click', (e) => { if (reveal(e.target)) e.preventDefault(); });
  doc.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && reveal(e.target)) e.preventDefault();
  });
  doc.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') fitFrame(); }, true);
  fitFrame();
}
window.addEventListener('resize', fitFrame);

function showAllImages() {
  const doc = $('frame').contentDocument;
  if (!doc) return;
  for (const ph of doc.querySelectorAll('.aigal-ph')) revealImage(doc, ph.getAttribute('data-ph'));
  imagesLeft = 0;
  updateImageButton();
  fitFrame();
}

function noteRead(post) {
  readSet.add(post.id);
  save('read', [...readSet].slice(-5000));
  const recent = loadIds('recent').filter((id) => id !== post.id);
  recent.push(post.id);
  save('recent', recent.slice(-5));
  if (new Date().getHours() === 3) counts.nightReads++;
  if (daysBetween(dayOf(post), todayKst()) >= 365) counts.oldReads++;
  saveCounts();
  checkBadges();
}

function updateReadProgress() {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
  $('progress').style.transform = `scaleX(${ratio})`;
}
window.addEventListener('scroll', () => {
  if (current.view === 'view') updateReadProgress();
  $('to-top').hidden = !session || window.scrollY < 500;
}, { passive: true });

async function sharePost() {
  const post = current.post;
  if (!post) return;
  // 링크에는 글 ID만. 제목·본문·비밀번호는 넣지 않는다.
  const url = `${location.origin}${location.pathname}#/p/${post.id}`;
  let ok = false;
  try {
    await navigator.clipboard.writeText(url);
    ok = true;
  } catch {
    const area = h('textarea', { class: 'sr-only', readonly: true });
    area.value = url;
    document.body.append(area);
    area.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
  }
  toast(ok ? '🔗 링크를 복사했어요. 비밀번호는 링크에 들어 있지 않아요.' : '복사하지 못했어요. 주소창의 링크를 직접 복사해 주세요.');
}

// ---------------------------------------------------------------- [H] 랜덤
function openRandom() {
  const s = session;
  if (!s) return;
  if (!s.posts.length) {
    toast('아직 뽑을 편지가 없어요 🎲');
    return;
  }
  const recent = new Set([...loadIds('recent'), current.post?.id]);
  let pool = s.posts.filter((p) => !recent.has(p.id));
  if (!pool.length) pool = s.posts.filter((p) => p !== current.post);
  if (!pool.length) pool = s.posts;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  counts.randoms++;
  saveCounts();
  checkBadges();
  location.hash = `#/p/${pick.id}`;
}

// ---------------------------------------------------------------- [G][J] 달력·통계·자주 나온 말
function showStats() {
  show('stats');
  document.title = '도착 달력 - AI갤 보관함';
  renderStats();
  ensureIndexing();
  const wrap = $('heat-wrap');
  requestAnimationFrame(() => { wrap.scrollLeft = wrap.scrollWidth; });
}

const CALENDAR_COMPACT_WEEKS = 12;

function renderStats() {
  const st = getStats();
  const calendar = $('calendar');
  const months = $('heat-months');
  if (!st.total) {
    calendar.replaceChildren(h('p', { class: 'hint' }, '아직 칠할 잔디가 없어요.'));
    months.replaceChildren();
    $('stat-cards').replaceChildren();
    renderWords();
    return;
  }
  const today = todayKst();
  const start = addDays(st.first, -weekday(st.first));
  const end = addDays(today, 6 - weekday(today));
  const weeks = (daysBetween(start, end) + 1) / 7;
  // 12주가 안 되면 잔디 대신 큰 칸의 달력(한 줄 = 한 주)으로 그려 카드 폭을 채운다.
  const compact = weeks < CALENDAR_COMPACT_WEEKS;
  calendar.classList.toggle('cal', compact);
  months.classList.toggle('cal', compact);
  calendar.style.setProperty('--weeks', weeks);
  months.style.setProperty('--weeks', weeks);

  if (compact) {
    months.replaceChildren(...['일', '월', '화', '수', '목', '금', '토'].map((d) => h('span', {}, d)));
  } else {
    // 1일이 들어 있는 주에만 월 이름을 단다. 바로 앞 이름과 너무 가까우면 건너뛴다.
    const labels = [];
    let lastAt = -9;
    for (let w = 0; w < weeks; w++) {
      const firstOfMonth = Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)).find((day) => day.endsWith('-01'));
      if (!firstOfMonth || w - lastAt < 3) continue;
      lastAt = w;
      const label = h('span', {}, `${Number(firstOfMonth.slice(5, 7))}월`);
      label.style.gridColumn = `${w + 1} / span 3`;
      label.style.gridRow = '1';
      labels.push(label);
    }
    months.replaceChildren(...labels);
  }

  // 칸 색은 읽음 여부: 모두 읽음 = 채움, 안 읽은 글이 있음 = 테두리, 글 없음 = 빈칸. 2통 이상인 날은 점.
  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const day = addDays(start, i);
    const list = st.byDay.get(day) ?? [];
    const unread = list.filter((p) => !readSet.has(p.id)).length;
    const off = day > today || day < st.first;
    const state = !list.length ? '' : unread ? ' unread' : ' read';
    const status = !list.length ? '' : unread ? `안 읽음 ${unread}통` : '모두 읽음';
    const label = day.endsWith('-01') || i === 0 ? `${Number(day.slice(5, 7))}/${Number(day.slice(8))}` : String(Number(day.slice(8)));
    const cell = h('button', {
      type: 'button',
      class: `cell${state}${list.length > 1 ? ' multi' : ''}${off ? ' off' : ''}${day === today ? ' today' : ''}`,
      title: `${dotted(day)} · ${list.length}통${status ? ` · ${status}` : ''}`,
      'aria-label': `${dotted(day)} 편지 ${list.length}통${status ? `, ${status}` : ''}`,
      disabled: !list.length,
    }, compact ? h('span', { class: 'cell-day', 'aria-hidden': 'true' }, label) : null);
    if (list.length) {
      cell.addEventListener('click', () => {
        location.hash = list.length === 1 ? `#/p/${list[0].id}` : `#/?from=${day}&to=${day}`;
      });
    }
    cells.push(cell);
  }
  calendar.replaceChildren(...cells);

  const card = (label, value, extra) => h('div', { class: 'card stat' }, h('p', { class: 'stat-label' }, label), h('p', { class: 'stat-value' }, value), extra ?? null);
  const dayLink = (post) => h('a', { class: 'stat-sub', href: `#/p/${post.id}` }, dotted(dayOf(post)));
  fill($('stat-cards'),
    card('📮 총 보관', `${st.total}통`),
    card('⏰ 평균 도착', st.avg),
    card('🐓 가장 일찍', timeOf(st.earliest), dayLink(st.earliest)),
    card('🦉 가장 늦게', timeOf(st.latest), dayLink(st.latest)),
    card('🕳 빠진 날', `${st.missing}일`, h('p', { class: 'stat-sub' }, `첫 편지 ${dotted(st.first)} 이후`)),
    card('🔥 연속 도착', `${st.current}일`, h('p', { class: 'stat-sub' }, `최장 ${st.longest}일`)),
  );
  renderWords();
}

function renderWords() {
  const s = session;
  const select = $('month');
  const monthsList = [...new Set(s.posts.map((p) => dayOf(p).slice(0, 7)))].sort().reverse();
  const options = ['all', ...monthsList];
  const before = select.value || 'all';
  if (select.options.length !== options.length) {
    select.replaceChildren(...options.map((m) => h('option', { value: m }, m === 'all' ? '전체 기간' : `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`)));
  }
  select.value = options.includes(before) ? before : 'all';

  const done = s.texts.size;
  const total = s.posts.length;
  $('words-progress').textContent = done < total ? `편지 읽는 중… ${done}/${total}` : '';
  const month = select.value;
  if (!s.words) s.words = new Map();
  let top = s.words.get(month);
  if (!top) {
    const all = s.posts.map((p) => s.texts.get(p.id)?.text).filter(Boolean);
    const texts = s.posts.filter((p) => month === 'all' || dayOf(p).startsWith(month)).map((p) => s.texts.get(p.id)?.text).filter(Boolean);
    top = topWords(texts, templateWords(all));
    s.words.set(month, top);
  }
  if (!top.length) {
    $('words').replaceChildren(h('p', { class: 'hint' }, done < total ? '세는 중이에요…' : '셀 만한 말이 없어요.'));
    return;
  }
  const max = top[0][1];
  fill($('words'),
    h('ol', { class: 'bars' }, top.map(([w, n]) => {
      const bar = h('span', { class: 'bar-fill' });
      bar.style.width = `${Math.max(4, (n / max) * 100)}%`;
      return h('li', {}, h('button', {
        type: 'button', class: 'bar-row', title: `"${w}"(으)로 검색`, 'aria-label': `${w} ${n}번, 이 말로 검색`, onclick: () => searchFor(w),
      }, h('span', { class: 'bar-label' }, w), h('span', { class: 'bar-track' }, bar), h('span', { class: 'bar-n' }, String(n))));
    })),
  );
}
$('month').addEventListener('change', () => { if (session) renderWords(); });

// 자주 나온 말을 누르면 홈 검색으로 넘긴다. 검색어는 해시·저장소에 넣지 않고 입력창 값으로만 쓴다.
function searchFor(word) {
  if (!session) return;
  $('search').value = word;
  ensureIndexing();
  if (current.view === 'home') renderList();
  else location.hash = '#/';
  setTimeout(() => $('search').focus(), 30);
}

// ---------------------------------------------------------------- [M] 배지
function badgeContext() {
  const visit = load('visit', {});
  return { ...counts, readCount: readSet.size, visitStreak: Number(visit?.streak) || 0 };
}

function checkBadges() {
  if (!session) return;
  const ctx = badgeContext();
  for (const badge of BADGES) {
    let ok = false;
    try { ok = badge.test(ctx); } catch { ok = false; }
    if (ok && !earned.has(badge.id)) {
      earned.add(badge.id);
      toast(`${badge.icon} 배지 획득: ${badge.name}`);
    }
  }
  save('badges', [...earned]);
}

function showBadges() {
  show('badges');
  document.title = '업적 배지 - AI갤 보관함';
  $('badge-count').textContent = `${BADGES.filter((b) => earned.has(b.id)).length}/${BADGES.length}`;
  $('badge-list').replaceChildren(...BADGES.map((b) => {
    const got = earned.has(b.id);
    const hidden = b.secret && !got; // 숨은 배지는 얻기 전까지 이름·설명을 가린다
    return h('li', { class: got ? 'badge got' : 'badge' },
      h('span', { class: 'badge-icon', 'aria-hidden': 'true' }, got ? b.icon : '🔒'),
      h('span', {}, h('strong', {}, hidden ? '???' : b.name),
        h('span', { class: 'sub' }, got ? b.desc : `아직 — ${hidden ? '숨은 업적이에요. 어딘가에서 찾아보세요' : b.desc}`)));
  }));
}

function onUnlocked() {
  counts.unlocks++;
  saveCounts();
  const today = localDay();
  const visit = load('visit', {});
  if (visit?.day !== today) {
    const streak = visit?.day === addDays(today, -1) ? (Number(visit.streak) || 0) + 1 : 1;
    save('visit', { day: today, streak });
  }
  markActive();
}

// ---------------------------------------------------------------- [O] 미니 퀴즈 (점수는 화면에만)
const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

function showQuiz() {
  show('quiz');
  document.title = '도착일 퀴즈 - AI갤 보관함';
  if (!quiz || quiz.session !== session) quiz = { session, score: 0, total: 0, q: null };
  if (!quiz.q) nextQuestion();
  renderQuiz();
}

function nextQuestion() {
  const posts = session.posts;
  const months = new Set(posts.map((p) => dayOf(p).slice(0, 7)));
  const years = new Set(posts.map((p) => dayOf(p).slice(0, 4)));
  const mode = months.size >= 4 ? 'month' : 'day';
  const keyOf = (p) => (mode === 'month' ? dayOf(p).slice(0, 7) : dayOf(p));
  const values = [...new Set(posts.map(keyOf))];
  if (values.length < 4) {
    quiz.q = { unavailable: true };
    return;
  }
  const post = posts[Math.floor(Math.random() * posts.length)];
  const answer = keyOf(post);
  const options = shuffle([answer, ...shuffle(values.filter((v) => v !== answer)).slice(0, 3)]);
  const label = (v) => (mode === 'month'
    ? `${v.slice(0, 4)}년 ${Number(v.slice(5, 7))}월`
    : `${years.size > 1 ? `${v.slice(0, 4)}년 ` : ''}${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일`);
  quiz.q = { post, answer, options, label, mode, picked: null };
}

function renderQuiz() {
  const q = quiz.q;
  const box = $('quiz-box');
  if (q.unavailable) {
    fill(box, h('h2', {}, '🧠 이 편지는 언제 도착했을까?'),
      h('p', {}, '편지가 네 날 이상 쌓이면 퀴즈가 열려요. 조금만 기다려 주세요!'));
    return;
  }
  const answered = q.picked !== null;
  const right = answered && q.picked === q.answer;
  fill(box,
    h('h2', {}, '🧠 이 편지는 언제 도착했을까?'),
    h('p', { class: 'sub' }, q.mode === 'month' ? '도착한 연도·월을 골라 보세요.' : '도착한 날짜를 골라 보세요.'),
    h('blockquote', { class: 'quiz-title' }, q.post.title || '(제목 없음)'),
    h('div', { class: 'quiz-options', role: 'group', 'aria-label': '보기' }, q.options.map((v) => h('button', {
      type: 'button',
      class: `option${answered && v === q.answer ? ' right' : ''}${answered && v === q.picked && v !== q.answer ? ' wrong' : ''}`,
      disabled: answered,
      onclick: () => {
        q.picked = v;
        quiz.total++;
        if (v === q.answer) quiz.score++;
        renderQuiz();
        box.querySelector('.quiz-next')?.focus();
      },
    }, q.label(v)))),
    answered ? h('p', { class: right ? 'ok' : 'error', role: 'status' },
      right ? '정답! 도착일 감별사 납시오 🎉' : `아쉬워요. 정답은 ${q.label(q.answer)} (${timeOf(q.post)} 도착)`) : null,
    answered ? h('p', { class: 'actions' },
      h('a', { class: 'btn secondary', href: `#/p/${q.post.id}` }, '이 편지 열어 보기'), ' ',
      h('button', { type: 'button', class: 'quiz-next', onclick: () => { nextQuestion(); renderQuiz(); box.querySelector('.option')?.focus(); } }, '다음 문제 →')) : null,
    h('p', { class: 'hint' }, `점수 ${quiz.score}/${quiz.total} · 점수는 어디에도 저장하지 않아요`),
  );
}

// ---------------------------------------------------------------- [D][N] 잠금 관리·보스 키
function lockNow(reason = 'manual') {
  if (vault) vault.close();
  vault = null;
  if (session) {
    session.posts.length = 0;
    session.byId.clear();
    session.bodies.clear();
    session.texts.clear();
    session.words = null;
    session.stats = null;
  }
  session = null;
  quiz = null;
  current.post = null;
  listScroll = 0;
  postToken++;
  imagesLeft = 0;
  freshFrame(); // 잠그면 본문이 든 틀을 통째로 버린다
  for (const id of ['rows', 'today', 'pick', 'onthisday', 'calendar', 'heat-months', 'stat-cards', 'words', 'month', 'badge-list', 'quiz-box', 'frame-status']) {
    $(id).replaceChildren();
  }
  for (const id of ['search', 'from', 'to']) $(id).value = '';
  $('sort').value = 'new';
  $('footer').textContent = '';
  $('count').textContent = '';
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  document.title = 'AI갤 보관함';
  if (location.hash && location.hash !== '#/') history.replaceState(null, '', '#/');
  if (reason === 'boss') {
    showDecoy();
    return;
  }
  askPassword(reason === 'idle' ? '자리를 비운 사이에 잠가 뒀어요. 🔒' : '');
}

function showDecoy() {
  for (const id of VIEWS) $(id).hidden = true;
  $('decoy').hidden = false;
  document.title = '2027년 1분기 업무 계획 (초안) - 문서';
}
function hideDecoy() {
  $('decoy').hidden = true;
  askPassword();
}

const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove', 'scroll'];
let lastActive = Date.now();
function markActive() { lastActive = Date.now(); }
for (const type of ACTIVITY) window.addEventListener(type, markActive, { passive: true, capture: true });

setInterval(() => {
  if (session && settings.autolock > 0 && Date.now() - lastActive > settings.autolock * 60000) lockNow('idle');
}, 10000);

let hiddenAt = 0;
let hideTimer = null;
document.addEventListener('visibilitychange', () => {
  clearTimeout(hideTimer);
  if (document.hidden) {
    hiddenAt = Date.now();
    if (session && settings.hidelock > 0) {
      hideTimer = setTimeout(() => { if (document.hidden && session) lockNow('idle'); }, settings.hidelock * 60000);
    }
    return;
  }
  if (!session) return;
  if (settings.hidelock > 0 && Date.now() - hiddenAt >= settings.hidelock * 60000) lockNow('idle');
  else if (settings.autolock > 0 && Date.now() - lastActive > settings.autolock * 60000) lockNow('idle');
});

$('autolock').value = String(settings.autolock);
$('hidelock').value = String(settings.hidelock);
$('autolock').addEventListener('change', (e) => {
  settings.autolock = Number(e.target.value);
  save('autolock', settings.autolock);
  markActive();
});
$('hidelock').addEventListener('change', (e) => {
  settings.hidelock = Number(e.target.value);
  save('hidelock', settings.hidelock);
});

// ---------------------------------------------------------------- [K][P] 단축키·이스터에그
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let konamiAt = 0;
function trackKonami(key) {
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (k === KONAMI[konamiAt]) {
    konamiAt++;
    if (konamiAt === KONAMI.length) {
      konamiAt = 0;
      konami();
    }
  } else konamiAt = k === KONAMI[0] ? 1 : 0;
}

function konami() {
  counts.konami++;
  saveCounts();
  checkBadges();
  toast('↑↑↓↓←→←→BA · 무한 토큰 획득! (기분만)');
  if (reduceMotion()) return;
  const glyphs = ['AI', '🤖', '✉️', '토큰', 'GPT', '🔓', 'ㅋ', '01', '🎉'];
  const rain = h('div', { class: 'rain', 'aria-hidden': 'true' });
  for (let i = 0; i < 40; i++) {
    const drop = h('span', {}, glyphs[i % glyphs.length]);
    drop.style.left = `${Math.random() * 100}%`;
    drop.style.animationDuration = `${1.8 + Math.random() * 1.8}s`;
    drop.style.animationDelay = `${Math.random() * 0.8}s`;
    rain.append(drop);
  }
  document.body.append(rain);
  setTimeout(() => rain.remove(), 4200);
}

const isTyping = (t) => t?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t?.tagName);
let lastEsc = 0;

function moveInList(step) {
  const links = [...$('rows').querySelectorAll('a')];
  if (!links.length) return;
  const at = links.indexOf(document.activeElement);
  const next = links[at < 0 ? (step > 0 ? 0 : links.length - 1) : Math.min(links.length - 1, Math.max(0, at + step))];
  next.focus();
}

function onKey(e) {
  if (e.key === 'Escape') {
    const now = Date.now();
    if (now - lastEsc < 700) {
      lastEsc = 0;
      e.preventDefault();
      if (!$('decoy').hidden) hideDecoy();
      else lockNow('boss');
    } else lastEsc = now;
    return;
  }
  if (!$('decoy').hidden || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
  trackKonami(e.key);
  if (!session || !session.revealed || document.querySelector('dialog[open]')) return;
  // 자판에 따라 ?가 Shift+/ 로만 들어오는 경우가 있다.
  const key = e.key === '/' && e.shiftKey ? '?' : e.key;
  switch (key) {
    case '/':
      e.preventDefault();
      if (current.view !== 'home') location.hash = '#/';
      setTimeout(() => $('search').focus(), 30);
      break;
    case 'j':
    case 'k':
      if (current.view === 'view') {
        const link = $(key === 'j' ? 'newer' : 'older');
        if (link.hasAttribute('href')) location.hash = link.getAttribute('href');
        else toast(key === 'j' ? '가장 최근 편지예요' : '가장 오래된 편지예요');
      } else if (current.view === 'home') moveInList(key === 'j' ? 1 : -1);
      break;
    case 'r':
      openRandom();
      break;
    case 'l':
      lockNow();
      break;
    case '?':
      $('help').showModal();
      break;
    default:
  }
}
document.addEventListener('keydown', onKey);

// ---------------------------------------------------------------- 버튼 모음
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-action]');
  if (!target || target.disabled) return;
  const action = target.dataset.action;
  if (action === 'random') openRandom();
  else if (action === 'lock') lockNow();
  else if (action === 'retry') retryLoad();
  else if (action === 'clear-filters') clearFilters();
  else if (action === 'help') $('help').showModal();
  else if (action === 'settings') $('settings').showModal();
  else if (action === 'close-dialog') target.closest('dialog')?.close();
  else if (action === 'show-images') showAllImages();
  else if (action === 'share') sharePost();
  else if (action === 'top') {
    window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
    $('main').focus({ preventScroll: true });
  } else if (action === 'back') {
    // 목록의 날짜·정렬 조건과 스크롤 위치를 되살린다.
    e.preventDefault();
    location.hash = homeHash;
  }
});

// ---------------------------------------------------------------- 시작
function start() {
  $('boot').remove();
  purgeLegacyKeyStore();
  console.info('%cAI갤 보관함', 'font-weight:bold;font-size:14px', '— 콘솔까지 오셨군요. 여긴 인사말만 있어요. 글은 잠겨 있답니다 🔒');
  if (!globalThis.crypto?.subtle) {
    show('error');
    $('error-title').textContent = '이 주소에서는 열 수 없어요';
    $('error-text').textContent = '보안 연결(https)에서만 자물쇠를 풀 수 있어요. https 주소로 접속해 주세요.';
    $('retry').hidden = true;
    return;
  }
  askPassword();
}
start();
