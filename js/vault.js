// 메인 스레드 쪽 금고 손잡이. 잠금 해제할 때마다 새로 만들고, 잠그면 close()로 버린다.
import { createCore } from './vault-core.js';

export function openVault(onEvent) {
  let worker = null;
  let core = null;
  let answered = false;
  let closed = false;
  let queue = [];
  let seq = 0;
  const pending = new Map();

  function dispatch(message) {
    if (closed) return;
    answered = true;
    queue = null;
    if (message.req && pending.has(message.req)) {
      const { resolve } = pending.get(message.req);
      pending.delete(message.req);
      resolve(message);
      return;
    }
    onEvent(message);
  }

  // 모듈 워커를 못 쓰는 브라우저면 같은 코드를 메인 스레드에서 돌린다.
  function fallback() {
    const waiting = queue ?? [];
    queue = null;
    worker?.terminate();
    worker = null;
    core = createCore((message) => setTimeout(() => dispatch(message)));
    for (const message of waiting) core.handle(message);
  }

  try {
    worker = new Worker(new URL('./vault-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (event) => dispatch(event.data);
    worker.onerror = (event) => {
      event.preventDefault();
      if (!answered && !closed) fallback();
    };
  } catch {
    fallback();
  }

  function send(message) {
    if (closed) return;
    if (core) {
      core.handle(message);
      return;
    }
    queue?.push(message);
    worker.postMessage(message);
  }

  function call(message) {
    return new Promise((resolve, reject) => {
      if (closed) {
        reject(new Error('LOCKED'));
        return;
      }
      const req = ++seq;
      pending.set(req, { resolve, reject });
      send({ ...message, req });
    });
  }

  return {
    unlock: (password, base) => call({ type: 'unlock', password, base }),
    load: () => send({ type: 'load' }),
    body: (id) => call({ type: 'body', id }),
    close() {
      closed = true;
      queue = null;
      worker?.terminate();
      worker = null;
      core?.wipe();
      core = null;
      for (const { reject } of pending.values()) reject(new Error('LOCKED'));
      pending.clear();
    },
  };
}
