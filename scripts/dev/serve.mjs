// 로컬 확인용 정적 서버. /data/* 요청은 가짜 보관함 폴더로 돌려서 실제 data/ 를 쓰지 않는다.
//
//   node scripts/dev/serve.mjs [--fixture _fixture] [--port 8787] [--delay 0] [--fail index|key|posts] [--hang]
//
//   --delay ms   data 요청마다 지연 (느린 네트워크)
//   --fail       해당 data 요청을 500으로 실패시킨다
//   --hang       data 요청에 응답하지 않는다 (타임아웃 확인)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = fileURLToPath(new URL(`../../${opt('--fixture', '_fixture')}/`, import.meta.url));
const port = Number(opt('--port', 8787));
const delay = Number(opt('--delay', 0));
const fail = opt('--fail', '');
const hang = args.includes('--hang');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
};

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const isData = path.startsWith('/data/');
  const base = isData ? fixture : root;
  const rel = normalize(isData ? path.slice('/data/'.length) : path.slice(1) || 'index.html');
  const file = normalize((isData ? `${base}data${sep}` : base) + rel);
  if (rel.startsWith('..') || (!isData && file.startsWith(normalize(`${root}data`)))) {
    res.writeHead(403).end();
    return;
  }
  if (isData) {
    if (hang) return; // 응답하지 않음
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const kind = path.includes('/posts/') ? 'posts' : path.endsWith('index.json') ? 'index' : path.endsWith('key.json') ? 'key' : '';
    if (fail && fail === kind) {
      res.writeHead(500).end('fail');
      return;
    }
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${port}/  (data → ${fixture}${delay ? `, delay ${delay}ms` : ''}${fail ? `, fail ${fail}` : ''}${hang ? ', hang' : ''})`);
});
