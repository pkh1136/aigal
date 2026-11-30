import { openBody, openEntry, unlock } from './lib/crypto.js';

const $ = (id) => document.getElementById(id);
let privateKey = null;
let posts = [];

// 기억하기: 비밀번호가 아니라 꺼낼 수 없는 키 객체만 이 브라우저(IndexedDB)에 둔다.
function store(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('aigal', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('keys', mode);
      const request = action(tx.objectStore('keys'));
      tx.oncomplete = () => { open.result.close(); resolve(request.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}
const loadKey = () => store('readonly', (s) => s.get('private')).catch(() => null);
const saveKey = (key) => store('readwrite', (s) => s.put(key, 'private')).catch(() => {});
const forgetKey = () => store('readwrite', (s) => s.delete('private')).catch(() => {});

async function getJson(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path} (${response.status})`);
  return response.json();
}

function show(section) {
  for (const id of ['gate', 'list', 'view']) $(id).hidden = id !== section;
  $('lock').hidden = !privateKey;
}

async function loadPosts() {
  $('status').textContent = '글을 여는 중…';
  const index = await getJson('data/index.json');
  const results = await Promise.allSettled(index.posts.map((entry) => openEntry(privateKey, entry)));
  posts = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (index.posts.length && !posts.length) throw new Error('KEY_MISMATCH');
  const failed = results.length - posts.length;
  $('status').textContent = failed ? `${failed}편은 열지 못했어요.` : '';
}

function renderList() {
  const query = $('search').value.trim().toLowerCase();
  const matched = posts.filter((p) => `${p.title} ${p.gallery}`.toLowerCase().includes(query));
  $('count').textContent = matched.length;
  $('empty').hidden = matched.length > 0;
  $('rows').replaceChildren(...matched.map((post) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#/p/${post.id}`;
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = post.title;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = [post.date.replaceAll('-', '.'), post.gallery].filter(Boolean).join(' · ');
    a.append(title, meta);
    li.append(a);
    return li;
  }));
}

function fitFrame() {
  const frame = $('frame');
  const body = frame.contentDocument?.body;
  if (!body || $('view').hidden) return;
  frame.style.height = '0';
  frame.style.height = `${body.scrollHeight + 2}px`;
}

// 메일 원본은 그대로 두고, 화면에 보일 때만 안내문을 빼고 추천/비추 버튼을 살린다.
function enhanceFrame() {
  const doc = $('frame').contentDocument;
  if (!doc || !currentPost) return;
  for (const row of doc.querySelectorAll('tr')) {
    if (!row.querySelector('tr') && row.textContent.includes('개인용 패러디 게시글입니다')) row.remove();
  }
  const key = `aigal-vote-${currentPost.id}`;
  let mine = null;
  try { mine = localStorage.getItem(key); } catch { /* 저장 불가 */ }
  const buttons = {};
  for (const label of doc.querySelectorAll('div')) {
    const kind = label.children.length === 0 && (label.textContent.includes('개념 추천') ? 'up'
      : label.textContent.includes('비추') ? 'down' : null);
    const circle = kind && label.previousElementSibling?.querySelector('td[bgcolor]');
    if (circle) buttons[kind] = { circle, box: label.closest('table'), n: Number(circle.textContent.trim()) || 0 };
  }
  const paint = () => {
    for (const [kind, b] of Object.entries(buttons)) {
      b.circle.textContent = b.n + (mine === kind ? 1 : 0);
      b.box.style.cursor = 'pointer';
      b.box.style.background = mine === kind ? '#e8ebfa' : '';
    }
  };
  for (const [kind, b] of Object.entries(buttons)) {
    b.box.addEventListener('click', () => {
      mine = mine === kind ? null : kind;
      try { mine ? localStorage.setItem(key, mine) : localStorage.removeItem(key); } catch { /* 저장 불가 */ }
      paint();
    });
  }
  paint();
}

let currentPost = null;

async function showPost(post) {
  show('view');
  $('status').textContent = '불러오는 중…';
  const body = await openBody(post.aes, post.id, await getJson(`data/posts/${post.id}.json`));
  if (location.hash !== `#/p/${post.id}`) return;
  const i = posts.indexOf(post);
  for (const [id, other] of [['older', posts[i + 1]], ['newer', posts[i - 1]]]) {
    if (other) $(id).href = `#/p/${other.id}`;
    else $(id).removeAttribute('href');
  }
  currentPost = post;
  // 스크립트 실행이 막힌 iframe 안에서 메일 원본 모양 그대로 보여준다.
  $('frame').srcdoc = '<!doctype html><html lang="ko"><head><meta charset="utf-8">'
    + '<style>body{margin:0;overflow-x:auto;overflow-wrap:anywhere}</style></head><body>'
    + body.html + '</body></html>';
  document.title = `${post.title} - AI갤 보관함`;
  $('status').textContent = '';
}

async function route() {
  if (!privateKey) return;
  const id = location.hash.match(/^#\/p\/([\w-]+)$/)?.[1];
  const post = posts.find((p) => p.id === id);
  try {
    if (post) {
      await showPost(post);
      window.scrollTo(0, 0);
    } else {
      document.title = 'AI갤 보관함';
      $('status').textContent = '';
      show('list');
      renderList();
    }
  } catch (error) {
    $('status').textContent = `글을 불러오지 못했어요: ${error.message}`;
  }
}

function askPassword(message = '') {
  privateKey = null;
  posts = [];
  $('rows').replaceChildren();
  $('frame').removeAttribute('srcdoc');
  document.title = 'AI갤 보관함';
  $('status').textContent = '';
  $('gate-error').textContent = message;
  show('gate');
  $('password').focus();
}

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter ?? $('form').querySelector('button');
  button.disabled = true;
  $('gate-error').textContent = '';
  try {
    const keyFile = await getJson('data/key.json');
    try {
      privateKey = await unlock(keyFile, $('password').value.trim());
    } catch {
      $('gate-error').textContent = '비밀번호가 맞지 않아요.';
      return;
    }
    if ($('remember').checked) await saveKey(privateKey);
    else await forgetKey();
    $('password').value = '';
    $('gate').hidden = true;
    await loadPosts();
    await route();
  } catch (error) {
    askPassword(`불러오지 못했어요: ${error.message}`);
  } finally {
    button.disabled = false;
  }
});

$('lock').addEventListener('click', async () => {
  await forgetKey();
  history.replaceState(null, '', '#/');
  askPassword();
});
$('search').addEventListener('input', renderList);
$('frame').addEventListener('load', () => { enhanceFrame(); fitFrame(); });
window.addEventListener('resize', fitFrame);
window.addEventListener('hashchange', route);

async function start() {
  if (!globalThis.crypto?.subtle) {
    $('status').textContent = '이 주소에서는 열 수 없어요. https 주소로 접속해 주세요.';
    return;
  }
  privateKey = await loadKey();
  if (!privateKey) return askPassword();
  try {
    await loadPosts();
    await route();
  } catch (error) {
    if (error.message === 'KEY_MISMATCH') {
      await forgetKey();
      askPassword('비밀번호가 바뀌었어요. 다시 입력해 주세요.');
    } else {
      $('status').textContent = `불러오지 못했어요: ${error.message}`;
    }
  }
}
start();
