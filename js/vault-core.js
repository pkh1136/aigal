// 잠금 해제와 복호화를 맡는 부분. 가능하면 Web Worker 안에서 돌고(vault-worker.js),
// 안 되면 메인 스레드에서 같은 코드로 돈다(vault.js).
// 개인키와 글별 AES 키는 이 안에만 있고 밖으로 내보내지 않는다. 잠그면 워커째로 버린다.
import { openBody, openEntry, unlock } from '../lib/crypto.js';

const TIMEOUT = 15000;
const ID = /^[\w-]+$/;
const BATCH = 4;

async function getJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  let response;
  try {
    response = await fetch(url, { cache: 'no-cache', signal: controller.signal });
  } catch {
    throw new Error('NETWORK');
  } finally {
    clearTimeout(timer);
  }
  // 없는 파일(404)은 데이터 문제로, 서버 오류·타임아웃은 연결 문제로 본다.
  if (!response.ok) throw new Error(response.status === 404 ? 'DATA' : 'NETWORK');
  try {
    return await response.json();
  } catch {
    throw new Error('DATA');
  }
}

export function createCore(emit) {
  let privateKey = null;
  let base = null;
  let loading = 0;
  const keys = new Map();

  async function handle(msg) {
    if (msg.type === 'unlock') {
      base = msg.base;
      let keyFile;
      try {
        keyFile = await getJson(new URL('data/key.json', base));
      } catch (error) {
        if (error.message === 'NETWORK') return emit({ type: 'unlock-result', req: msg.req, ok: false, reason: 'network' });
        return emit({ type: 'unlock-result', req: msg.req, ok: false, reason: 'locked' });
      }
      try {
        privateKey = await unlock(keyFile, msg.password);
      } catch {
        return emit({ type: 'unlock-result', req: msg.req, ok: false, reason: 'locked' });
      }
      return emit({ type: 'unlock-result', req: msg.req, ok: true });
    }

    if (msg.type === 'load') {
      if (!privateKey) return emit({ type: 'load-failed' });
      const run = ++loading;
      keys.clear();
      let index;
      try {
        index = await getJson(new URL('data/index.json', base));
      } catch {
        return emit({ type: 'load-failed' });
      }
      const entries = Array.isArray(index?.posts) ? index.posts : [];
      emit({ type: 'total', total: entries.length });
      // index.json은 최신 글이 앞에 있다. 최신 글부터 작은 묶음으로 풀어서 바로바로 보낸다.
      for (let i = 0; i < entries.length; i += BATCH) {
        const batch = entries.slice(i, i + BATCH);
        const results = await Promise.allSettled(batch.map((entry) => {
          if (!ID.test(entry?.id ?? '')) return Promise.reject(new Error('ID'));
          return openEntry(privateKey, entry);
        }));
        if (run !== loading) return;
        const metas = [];
        let failed = 0;
        for (const result of results) {
          if (result.status !== 'fulfilled') { failed++; continue; }
          const { id, aes, title, date, gallery } = result.value;
          keys.set(id, aes);
          metas.push({ id, title: String(title ?? ''), date: String(date ?? ''), gallery: String(gallery ?? '') });
        }
        emit({ type: 'metas', metas, failed });
      }
      return emit({ type: 'loaded' });
    }

    if (msg.type === 'body') {
      const aes = keys.get(msg.id);
      try {
        if (!aes || !ID.test(msg.id)) throw new Error('DATA');
        const file = await getJson(new URL(`data/posts/${msg.id}.json`, base));
        const body = await openBody(aes, msg.id, file);
        return emit({ type: 'body', req: msg.req, ok: true, html: String(body?.html ?? '') });
      } catch (error) {
        return emit({ type: 'body', req: msg.req, ok: false, network: error?.message === 'NETWORK' });
      }
    }
    return undefined;
  }

  function wipe() {
    privateKey = null;
    base = null;
    loading++;
    keys.clear();
  }

  return { handle, wipe };
}
