// 새 글 1편을 암호화해 data/ 에 추가한다. (Node 18 이상)
//   node scripts/add-post.mjs --html mail.html --title-file title.txt [--date 2026-11-30T07:00:00+09:00]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const { encryptPost, findGallery, kst, mergeIndex, postId } = await import('../lib/crypto.js');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
if (!args.html || !args['title-file']) {
  console.error('usage: node scripts/add-post.mjs --html <file> --title-file <file> [--date <ISO>]');
  process.exit(1);
}

const root = new URL('../', import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'));

const html = await readFile(args.html, 'utf8');
const title = (await readFile(args['title-file'], 'utf8')).trim().replace(/^\[AI갤\]\s*/, '');
const when = args.date ? new Date(args.date) : new Date();
if (!html.trim() || !title || Number.isNaN(when.getTime())) {
  console.error('빈 본문/제목이거나 날짜 형식이 잘못됨');
  process.exit(1);
}

const date = kst(when);
const id = postId(date);
const keyFile = await readJson('data/key.json');
const { entry, file } = await encryptPost(keyFile, id, { title, date, gallery: findGallery(html) }, { html });
const index = mergeIndex(await readJson('data/index.json'), entry);

await mkdir(new URL('data/posts/', root), { recursive: true });
await writeFile(new URL(`data/posts/${id}.json`, root), JSON.stringify(file) + '\n');
await writeFile(new URL('data/index.json', root), JSON.stringify(index, null, 1) + '\n');
console.log(`added data/posts/${id}.json (총 ${index.posts.length}편)`);
