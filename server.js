// Plain Node host: serves the page and the small API. Cloudflare uses worker.js instead.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle, SECURITY_HEADERS } from './src/handler.js';

const ROOT = fileURLToPath(new URL('./public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };

export function startServer(env, { port = 0, host = '127.0.0.1', fetchFn } = {}) {
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      let size = 0;
      for await (const c of req) { size += c.length; if (size > 100_000) { res.writeHead(413).end(); return; } chunks.push(c); }
      const request = new Request(new URL(req.url, 'http://local'), { method: req.method, headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string'), body: chunks.length ? Buffer.concat(chunks) : undefined });
      const response = await handle(request, env, fetchFn);
      if (response) {
        const cookies = response.headers.getSetCookie();
        const headers = Object.fromEntries([...response.headers].filter(([k]) => k !== 'set-cookie'));
        if (cookies.length) headers['set-cookie'] = cookies;
        res.writeHead(response.status, headers).end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      let path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
      if (path.endsWith('/')) path += 'index.html';
      else if (!extname(path)) path += '.html';
      const file = normalize(join(ROOT, path));
      if (!file.startsWith(ROOT + sep)) { res.writeHead(404).end(); return; }
      const data = await readFile(file).catch(() => null);
      if (!data) { res.writeHead(404, { 'content-type': 'text/plain', ...SECURITY_HEADERS }).end('Not found'); return; }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', ...SECURITY_HEADERS }).end(data);
    } catch (err) {
      console.error('server', err?.name);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { process.loadEnvFile('.env'); } catch { /* no .env file: the sample workouts still work */ }
  const port = Number(process.env.PORT ?? 8787);
  const env = { APP_URL: `http://localhost:${port}`, ...process.env };
  await startServer(env, { port, host: process.env.HOST ?? '127.0.0.1' });
  console.log(`SameLift is running at ${env.APP_URL}`);
}
