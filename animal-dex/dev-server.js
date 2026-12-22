// 로컬 확인용 서버. `npm run dev`는 Notion 대신 메모리 속 가짜 데이터를 쓴다.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakeNotion } from './test/fake-notion.js';

installFakeNotion();
const root = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const { headers } = JSON.parse(await readFile(new URL('./vercel.json', import.meta.url))).headers[0];

createServer(async (req, res) => {
  for (const { key, value } of headers) res.setHeader(key, value);
  const { pathname } = new URL(req.url, 'http://localhost');
  const api = /^\/api\/([a-z]+)$/.exec(pathname);
  try {
    if (api) {
      const handler = (await import(`./api/${api[1]}.js`))[req.method];
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const out = await handler(new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers, body }));
      res.writeHead(out.status, Object.fromEntries(out.headers));
      res.end(Buffer.from(await out.arrayBuffer()));
    } else {
      const file = normalize(pathname === '/' ? '/index.html' : pathname);
      const data = await readFile(join(root, file));
      res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
      res.end(data);
    }
  } catch {
    res.writeHead(404).end();
  }
}).listen(3000, '127.0.0.1', () => console.log('http://localhost:3000 (비밀번호: test)'));
