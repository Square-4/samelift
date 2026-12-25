import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../worker.js';
import { SECURITY_HEADERS } from '../src/handler.js';

test('the Cloudflare entry file answers the API and leaves pages to the static host', async () => {
  const env = { APP_URL: 'https://samelift.test', ASSETS: { fetch: async (r) => new Response(`page ${new URL(r.url).pathname}`) } };
  const get = (p) => worker.fetch(new Request(`https://samelift.test${p}`), env);
  assert.deepEqual(await (await get('/api/status')).json(), { ready: false, connected: false, userId: null, username: null });
  assert.equal((await get('/auth/login')).headers.get('location'), '/?problem=not_ready');
  assert.equal(await (await get('/privacy')).text(), 'page /privacy');
});

test('static pages on Cloudflare get the same security headers as the server', async () => {
  const text = (await readFile(new URL('../public/_headers', import.meta.url), 'utf8')).toLowerCase();
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.ok(text.includes(`${k}: ${v}`.toLowerCase()), k);
});

test('no page has a placeholder, inline script or inline style', async () => {
  for (const f of ['index', 'privacy', 'terms']) {
    const html = await readFile(new URL(`../public/${f}.html`, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /CONTACT_EMAIL|HOST_NAME|TODO| style=| on[a-z]+=|<script(?![^>]*src=)/);
  }
});
