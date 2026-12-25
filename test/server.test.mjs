import test from 'node:test';
import assert from 'node:assert/strict';
import { startFakeHevy } from './fake-hevy.mjs';
import { startServer } from '../server.js';
import { sampleAccount, C } from '../public/js/core/samples.js';
import { planMerge, undoJob } from '../public/js/core/plan.js';

const account = () => sampleAccount({ now: Date.parse('2026-12-25T12:00:00Z') });
async function setup(t, acc = account(), opts = {}) {
  const hevy = await startFakeHevy(acc, opts);
  const env = { HEVY_CLIENT_ID: 'test-client', HEVY_CLIENT_SECRET: 'test-secret', SESSION_KEY: 'k'.repeat(40), HEVY_API_BASE: hevy.url, HEVY_SITE_BASE: hevy.url };
  const server = await startServer(env);
  env.APP_URL = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await hevy.close(); });
  const jar = new Map();
  const req = async (path, init = {}) => {
    const url = path.startsWith('http') ? path : env.APP_URL + path;
    const r = await fetch(url, { redirect: 'manual', ...init, headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...init.headers } });
    for (const c of r.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); if (/Max-Age=0/.test(c)) jar.delete(pair.slice(0, i)); else jar.set(pair.slice(0, i), pair.slice(i + 1)); }
    return r;
  };
  const post = (path, body, headers = {}) => req(path, { method: 'POST', body: body && JSON.stringify(body), headers: { origin: env.APP_URL, 'x-samelift': '1', 'content-type': 'application/json', ...headers } });
  const login = async () => { const a = await req('/auth/login'); const b = await fetch(a.headers.get('location'), { redirect: 'manual' }); return req(b.headers.get('location')); };
  return { hevy: hevy.st, env, jar, req, post, login };
}
const json = async (r) => [r.status, await r.json()];

test('sign-in works, and tokens never reach the page', async (t) => {
  const s = await setup(t);
  assert.deepEqual(await json(await s.req('/api/status')), [200, { ready: true, connected: false, userId: null, username: null }]);
  assert.deepEqual(await json(await s.req('/api/workouts?page=1')), [401, { error: 'reconnect' }]);
  const back = await s.login();
  assert.equal(back.headers.get('location'), '/?connected=1');
  assert.match(back.headers.getSetCookie().join(), /HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(decodeURIComponent([...s.jar.values()].join()), /at-|rt-/);
  const [, st] = await json(await s.req('/api/status'));
  assert.equal(st.username, 'sample_lifter');
  const [code, user] = await json(await s.req('/api/user'));
  assert.equal(code, 200); assert.equal(user.weight_unit, 'kg');
});

test('declining, a forged return and a reused code all end safely', async (t) => {
  const s = await setup(t);
  s.hevy.decline = true;
  assert.equal((await s.login()).headers.get('location'), '/?problem=declined');
  assert.equal((await s.req('/auth/callback?code=x&state=forged')).headers.get('location'), '/?problem=try_again');
  s.hevy.decline = false;
  const a = await s.req('/auth/login');
  const state = new URL(a.headers.get('location')).searchParams.get('state');
  assert.equal((await s.req(`/auth/callback?code=used&state=${state}`)).headers.get('location'), '/?problem=try_again');
  assert.equal((await json(await s.req('/api/status')))[1].connected, false);
});

test('all pages are read, and an empty account is not an error', async (t) => {
  const s = await setup(t); await s.login();
  const [, first] = await json(await s.req('/api/workouts?page=1'));
  let all = [];
  for (let p = 1; p <= first.pageCount; p++) all = all.concat((await json(await s.req(`/api/workouts?page=${p}`)))[1].items);
  assert.equal(all.length, account().workouts.length);
  assert.deepEqual(await json(await s.req(`/api/workouts?page=${first.pageCount + 1}`)), [200, { page: first.pageCount + 1, pageCount: first.pageCount, items: [] }]);
  for (const bad of ['0', '-1', 'x', '1.5', '1%26pageSize=99']) assert.equal((await s.req(`/api/workouts?page=${bad}`)).status, 400);
  const e = await setup(t, { ...account(), workouts: [], routines: [], templates: [] }); await e.login();
  assert.deepEqual(await json(await e.req('/api/workouts?page=1')), [200, { page: 1, pageCount: 0, items: [] }]);
});

test('an expired sign-in is renewed, and a dead one asks to reconnect', async (t) => {
  const s = await setup(t, account(), { expiresIn: 1 }); await s.login();
  await new Promise((r) => setTimeout(r, 1100));
  assert.deepEqual(await json(await s.req('/api/user')), [401, { error: 'expired' }]);
  s.hevy.expiresIn = 3600;
  const old = new Map(s.jar);
  assert.equal((await s.post('/api/refresh')).status, 200);
  assert.equal((await s.req('/api/user')).status, 200);
  assert.equal((await s.post('/api/refresh')).status, 200, 'not due yet, so Hevy is not asked');
  assert.equal(s.hevy.log.filter((l) => l === 'POST /api/token').length, 2);
  s.jar.clear(); for (const [k, v] of old) s.jar.set(k, v);
  assert.deepEqual(await json(await s.post('/api/refresh')), [401, { error: 'reconnect' }]);
  assert.equal(s.jar.size, 0);
});

test('other sites cannot make changes', async (t) => {
  const s = await setup(t); await s.login();
  assert.equal((await s.post('/api/disconnect', null, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.post('/api/disconnect', null, { 'x-samelift': '' })).status, 403);
  assert.equal((await s.req('/api/disconnect')).status, 404);
  assert.equal((await s.post('/api/disconnect')).status, 200);
  assert.equal(s.jar.size, 0);
  assert.match((await s.req('/api/status')).headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal((await s.req('/..%2fsrc%2fhandler.js')).status, 404);
  assert.equal((await s.req('/../server.js')).status, 404);
});

test('join then undo puts every workout back exactly', async (t) => {
  const s = await setup(t); await s.login();
  const before = structuredClone(s.hevy.box.db.workouts);
  const plan = planMerge({ ...account(), keepId: 'LIB-BENCH', copyIds: [C.bench] });
  assert.ok(plan.jobs.length > 15); assert.ok(plan.skipped.length >= 1);
  const send = (j) => s.post(`/api/workouts/${j.id}/relabel`, { expect: j.expect, changes: j.changes, isPrivate: true });
  const batches = async (list) => { const out = []; for (let i = 0; i < list.length; i += 8) out.push(...await Promise.all(list.slice(i, i + 8).map(async (j) => (await json(await send(j)))[1]))); return out; };
  for (const r of await batches(plan.jobs)) { assert.equal(r.status, 'changed'); assert.deepEqual(r.problems, []); }
  const left = s.hevy.box.db.workouts.filter((w) => w.exercises.some((e) => e.exercise_template_id === C.bench));
  assert.deepEqual(left.map((w) => w.id).sort(), plan.skipped.map((j) => j.id).sort(), 'only workouts with photos are left');
  assert.ok(left.every((w) => w.media.length), 'and their photos are still there');
  assert.equal((await json(await send(plan.jobs[0])))[1].status, 'already');
  for (const r of await batches(plan.jobs.map(undoJob))) assert.equal(r.status, 'changed');
  const clean = (ws) => ws.map(({ updated_at, hiddenPrivate, ...w }) => ({ ...w, exercises: w.exercises.map((e) => ({ ...e, pinned_notes: e.pinned_notes.map((x) => x.content) })) }));
  assert.deepEqual(clean(s.hevy.box.db.workouts), clean(before));
});

test('changed, deleted, photo and routine cases', async (t) => {
  const s = await setup(t); await s.login();
  const plan = planMerge({ ...account(), keepId: 'LIB-OHP', copyIds: [C.ohp] });
  const [a, b, c] = plan.jobs;
  const send = async (j, extra = {}) => json(await s.post(`/api/workouts/${j.id}/relabel`, { expect: j.expect, changes: j.changes, isPrivate: false, ...extra }));
  s.hevy.box.db.workouts.find((w) => w.id === a.id).exercises.pop();
  assert.deepEqual(await send(a), [200, { status: 'skipped', reason: 'edited' }]);
  s.hevy.box.db.workouts.splice(s.hevy.box.db.workouts.findIndex((w) => w.id === b.id), 1);
  assert.deepEqual(await send(b), [200, { status: 'skipped', reason: 'deleted' }]);
  s.hevy.box.db.workouts.find((w) => w.id === c.id).media.push({ type: 'image', url: 'x' });
  assert.deepEqual(await send(c), [200, { status: 'skipped', reason: 'photos' }]);
  const r = plan.routines[0];
  const [, out] = await json(await s.post(`/api/routines/${r.id}/relabel`, { expect: r.expect, changes: r.changes }));
  assert.equal(out.status, 'changed'); assert.deepEqual(out.problems, []);
  for (const bad of [{ isPrivate: undefined }, { changes: [] }, { changes: [{ index: 99, to: 'X' }] }, { changes: [{ index: 0, to: '../x' }] }, { changes: [{ index: 0, to: 'X' }, { index: 0, to: 'Y' }] }, { expect: 'x' }]) assert.equal((await send(plan.jobs[4], bad))[0], 400);
  assert.equal((await send({ ...plan.jobs[4], id: 'a%2Fb' }))[0], 400);
});

test('faults: busy, a lost reply, and an edit that was refused', async (t) => {
  const s = await setup(t); await s.login();
  const [a, b, c] = planMerge({ ...account(), keepId: 'LIB-RDL', copyIds: [C.rdl] }).jobs;
  const send = async (j) => json(await s.post(`/api/workouts/${j.id}/relabel`, { expect: j.expect, changes: j.changes, isPrivate: true }));
  const put = (m) => m === 'PUT';
  s.hevy.faults.push({ match: put, status: 429, times: 1 });
  assert.deepEqual(await send(a), [429, { error: 'busy' }]);
  s.hevy.faults.push({ match: put, status: 500, times: 1, afterApplying: true });
  const [, lost] = await send(a);
  assert.equal(lost.status, 'changed'); assert.deepEqual(lost.problems, []);
  s.hevy.faults.push({ match: put, status: 500, times: 1 });
  assert.deepEqual(await send(b), [422, { error: 'refused' }]);
  s.hevy.faults.push({ match: put, status: 400, times: 1 });
  assert.deepEqual(await send(c), [422, { error: 'refused' }]);
});

test('without Hevy keys the site still opens for sample mode', async (t) => {
  const server = await startServer({ APP_URL: 'http://127.0.0.1' });
  t.after(() => new Promise((r) => { server.closeAllConnections(); server.close(r); }));
  const u = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await (await fetch(`${u}/api/status`)).json()).ready, false);
  assert.equal((await fetch(`${u}/auth/login`, { redirect: 'manual' })).headers.get('location'), '/?problem=not_ready');
});
