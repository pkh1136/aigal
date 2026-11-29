// Gmail에서 읽은 [AI갤] 메일 중 아직 없는 글을 암호화해 data/ 에 추가한다. (Node 18 이상)
//
//   node scripts/sync.mjs check <메일 date> ...   아직 없는 글의 date만 출력
//   node scripts/sync.mjs add [기록 폴더]         Claude Code 세션 기록에 남은 get_thread 결과에서 글 추가
//
// 메일 본문을 모델이 다시 옮겨 쓰지 않도록, 도구 결과가 저장된 파일에서 그대로 꺼낸다.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const { encryptPost, findGallery, kst, mergeIndex, postId } = await import('../lib/crypto.js');

const PREFIX = '[AI갤]';
const root = new URL('../', import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'));

const idOf = (date) => {
  const when = new Date(date);
  if (Number.isNaN(when.getTime())) throw new Error(`날짜 형식이 잘못됨: ${date}`);
  return postId(kst(when));
};

// 문자열 속 JSON까지 따라 들어가며, 내가 보낸 [AI갤] 메일을 모은다.
function collect(value, found) {
  if (typeof value === 'string') {
    if (!value.includes('htmlBody')) return;
    const start = value.search(/[[{]/);
    if (start < 0) return;
    try {
      collect(JSON.parse(value.slice(start)), found);
    } catch {
      // JSON이 아닌 문자열은 건너뛴다.
    }
  } else if (value && typeof value === 'object') {
    const { subject, date, htmlBody, labelIds } = value;
    if (typeof subject === 'string' && subject.startsWith(PREFIX) && typeof htmlBody === 'string'
      && htmlBody.trim() && date && labelIds?.includes('SENT')) {
      found.set(idOf(date), { title: subject.slice(PREFIX.length).trim(), date: kst(new Date(date)), html: htmlBody });
    }
    for (const child of Object.values(value)) collect(child, found);
  }
}

async function scan(directory, found) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory()) await scan(path, found);
    else if (/\.(jsonl|json|txt)$/.test(item.name)) {
      const content = await readFile(path, 'utf8');
      if (!content.includes('htmlBody')) continue;
      for (const part of item.name.endsWith('.jsonl') ? content.split('\n') : [content]) {
        try {
          collect(JSON.parse(part), found);
        } catch {
          // 쓰는 중이라 덜 끝난 줄은 건너뛴다.
        }
      }
    }
  }
}

const [command, ...args] = process.argv.slice(2);
let index = await readJson('data/index.json');
const has = (id) => index.posts.some((post) => post.id === id);

if (command === 'check') {
  const missing = args.filter((date) => !has(idOf(date)));
  console.log(missing.length ? missing.join('\n') : '없음');
} else if (command === 'add') {
  const found = new Map();
  await scan(args[0] ?? join(homedir(), '.claude', 'projects'), found);
  const keyFile = await readJson('data/key.json');
  const fresh = [...found].filter(([id]) => !has(id)).sort(([a], [b]) => a.localeCompare(b));
  await mkdir(new URL('data/posts/', root), { recursive: true });
  for (const [id, { title, date, html }] of fresh) {
    const { entry, file } = await encryptPost(keyFile, id, { title, date, gallery: findGallery(html) }, { html });
    await writeFile(new URL(`data/posts/${id}.json`, root), JSON.stringify(file) + '\n');
    index = mergeIndex(index, entry);
    console.log(`추가 ${id} (본문 ${html.length}자)`);
  }
  if (fresh.length) await writeFile(new URL('data/index.json', root), JSON.stringify(index, null, 1) + '\n');
  console.log(`기록에서 찾은 메일 ${found.size}통, 새로 추가 ${fresh.length}편, 전체 ${index.posts.length}편`);
} else {
  console.error('usage: node scripts/sync.mjs check <date>... | add [dir]');
  process.exit(1);
}
