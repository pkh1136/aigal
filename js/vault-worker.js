// 복호화 전용 워커. 잠그면 메인 스레드가 terminate()로 통째로 버린다.
import { createCore } from './vault-core.js';

const core = createCore((message) => postMessage(message));
onmessage = (event) => { core.handle(event.data); };
