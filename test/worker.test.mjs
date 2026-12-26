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

test('Cloudflare needs no address setting: a first deploy with no settings works', async () => {
  const get = (u, env) => worker.fetch(new Request(u), env);
  assert.equal((await (await get('https://a.test/api/status', {})).json()).ready, false);
  assert.equal((await get('https://a.test/auth/login', {})).headers.get('location'), '/?problem=not_ready');
  assert.equal((await get('http://a.test/auth/login', {})).headers.get('location'), 'https://a.test/auth/login');
  const keys = { HEVY_CLIENT_ID: 'id', HEVY_CLIENT_SECRET: 'secret-value', SESSION_KEY: 'k'.repeat(40) };
  const r = await get('https://a.test/auth/login', keys);
  const to = new URL(r.headers.get('location'));
  assert.equal(to.searchParams.get('redirect_uri'), 'https://a.test/auth/callback');
  assert.doesNotMatch(to.href, /secret-value/);
  assert.match(r.headers.get('set-cookie'), /^__Host-.*Secure/);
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
