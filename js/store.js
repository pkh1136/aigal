// localStorage에는 설정값, 글 ID, 횟수만 둔다. 제목·본문·검색어·비밀번호는 절대 넣지 않는다.
// 저장소를 못 쓰는 환경(사생활 보호 모드 등)에서도 그냥 동작해야 한다.
const PREFIX = 'aigal-';

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // 저장할 수 없으면 이번 방문 동안만 기억한다.
  }
}

// 예전 "이 기기에서 기억하기"가 IndexedDB에 남긴 키 객체를 지운다.
export function purgeLegacyKeyStore() {
  try {
    indexedDB.deleteDatabase('aigal');
  } catch {
    // IndexedDB가 없으면 지울 것도 없다.
  }
}

const ID = /^[\w-]+$/;
export const loadIds = (key) => {
  const value = load(key, []);
  return Array.isArray(value) ? value.filter((id) => typeof id === 'string' && ID.test(id)) : [];
};
