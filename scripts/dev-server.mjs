// Yerel geliştirme sunucusu: public/ klasörünü ve /api/widget fonksiyonunu birlikte sunar.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POST } from '../api/widget.js';

const root = fileURLToPath(new URL('../public', import.meta.url));
const port = Number(process.env.PORT ?? 5173);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/api/widget' && req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const out = await POST(new Request(`http://${req.headers.host}${path}`, {
      method: 'POST', headers: req.headers, body: Buffer.concat(chunks),
    }));
    res.writeHead(out.status, { 'content-type': 'application/json' });
    return res.end(await out.text());
  }
  const file = normalize(join(root, path === '/' ? 'index.html' : path));
  try {
    if (!file.startsWith(root + sep)) throw new Error('dışarıda');
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-store' });
    res.end(data);
  } catch {
    res.writeHead(404).end('404');
  }
}).listen(port, () => {
  console.log(`http://localhost:${port}  (Gemini anahtarı: ${process.env.GEMINI_API_KEY ? 'var' : 'YOK, .env dosyasına ekle'})`);
});
