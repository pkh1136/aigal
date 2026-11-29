// 브라우저(웹페이지)와 Node(매일 도는 루틴)가 함께 쓰는 암호화 코드.
// 글은 공개키로만 잠글 수 있고, 여는 데 필요한 개인키는 비밀번호로 잠겨 있다.
// 따라서 글을 추가하는 쪽에는 비밀번호가 필요 없다.

const subtle = globalThis.crypto.subtle;
const utf8 = new TextEncoder();
const text = new TextDecoder();
const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' };
const ITERATIONS = 600000;

export function toB64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromB64(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

async function passwordKey(password, salt, iterations) {
  const base = await subtle.importKey('raw', utf8.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function seal(key, label, value) {
  const iv = random(12);
  const data = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8.encode(label) },
    key,
    utf8.encode(JSON.stringify(value)),
  );
  return { iv: toB64(iv), data: toB64(data) };
}

async function open(key, label, box) {
  const plain = await subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(box.iv), additionalData: utf8.encode(label) },
    key,
    fromB64(box.data),
  );
  return JSON.parse(text.decode(plain));
}

export async function createKeyFile(password) {
  const pair = await subtle.generateKey(
    { ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['wrapKey', 'unwrapKey'],
  );
  const salt = random(16);
  const iv = random(12);
  const pkcs8 = await subtle.exportKey('pkcs8', pair.privateKey);
  const locked = await subtle.encrypt({ name: 'AES-GCM', iv }, await passwordKey(password, salt, ITERATIONS), pkcs8);
  return {
    v: 1,
    publicKey: toB64(await subtle.exportKey('spki', pair.publicKey)),
    salt: toB64(salt),
    iterations: ITERATIONS,
    iv: toB64(iv),
    privateKey: toB64(locked),
  };
}

// 비밀번호가 틀리면 예외가 난다.
export async function unlock(keyFile, password) {
  const key = await passwordKey(password, fromB64(keyFile.salt), keyFile.iterations);
  const pkcs8 = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(keyFile.iv) }, key, fromB64(keyFile.privateKey));
  return subtle.importKey('pkcs8', pkcs8, RSA, false, ['unwrapKey']);
}

export async function encryptPost(keyFile, id, meta, body) {
  const publicKey = await subtle.importKey('spki', fromB64(keyFile.publicKey), RSA, false, ['wrapKey']);
  const aes = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const wrapped = await subtle.wrapKey('raw', aes, publicKey, { name: 'RSA-OAEP' });
  return {
    entry: { id, key: toB64(wrapped), meta: await seal(aes, `${id}:meta`, meta) },
    file: await seal(aes, `${id}:body`, body),
  };
}

export async function openEntry(privateKey, entry) {
  const aes = await subtle.unwrapKey(
    'raw', fromB64(entry.key), privateKey, { name: 'RSA-OAEP' }, { name: 'AES-GCM' }, false, ['decrypt'],
  );
  return { id: entry.id, aes, ...(await open(aes, `${entry.id}:meta`, entry.meta)) };
}

export function openBody(aes, id, file) {
  return open(aes, `${id}:body`, file);
}

// 게시글 HTML에서 갤러리 이름을 찾는다. 못 찾으면 빈 문자열.
export function findGallery(html) {
  const found = html.match(/[>|]\s*([^<>|]{0,40}마이너\s*갤러리[^<>|]{0,12}?)\s*</);
  return found ? found[1].trim() : '';
}

// 보낸 시각을 한국 시간 'YYYY-MM-DD HH:mm'으로 바꾼다.
export function kst(date) {
  return new Date(date.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

export const postId = (kstDate) => kstDate.replace(/[-: ]/g, '').replace(/^(\d{8})/, '$1-');

// 같은 id는 덮어쓰고 최신 글이 앞에 오게 정렬한다.
export function mergeIndex(index, entry) {
  const posts = [entry, ...index.posts.filter((p) => p.id !== entry.id)];
  posts.sort((a, b) => b.id.localeCompare(a.id));
  return { v: 1, posts };
}
