// A local HTTP stand-in for hevy.com and api.hevyapp.com, for tests only.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { sandbox } from '../public/js/core/sandbox.js';

export async function startFakeHevy(account, options = {}) {
  const box = sandbox(account, options);
  const st = { box, codes: new Map(), access: new Map(), refresh: new Set(), log: [], decline: false, faults: [], expiresIn: options.expiresIn ?? 3600, autoApprove: true, delayMs: options.delayMs ?? 0 };
  const issue = () => {
    const at = `at-${randomUUID()}`; const rt = `rt-${randomUUID()}`;
    st.access.set(at, Date.now() + st.expiresIn * 1000); st.refresh.add(rt);
    return { access_token: at, token_type: 'Bearer', expires_in: st.expiresIn, refresh_token: rt };
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://fake');
    let raw = ''; for await (const c of req) raw += c;
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }).end(body === undefined ? '' : JSON.stringify(body)); };
    st.log.push(`${req.method} ${url.pathname}`);
    if (st.delayMs) await new Promise((r) => setTimeout(r, st.delayMs));
    const i = st.faults.findIndex((f) => f.match(req.method, url.pathname));
    let after = null;
    if (i >= 0) { const f = st.faults[i]; if (--f.times <= 0) st.faults.splice(i, 1); if (!f.afterApplying) return send(f.status); after = f.status; }
    if (url.pathname === '/oauth/authorize') {
      const back = new URL(url.searchParams.get('redirect_uri'));
      back.searchParams.set('state', url.searchParams.get('state'));
      if (url.searchParams.get('client_id') !== 'test-client') return send(400, { error: 'bad client' });
      if (st.decline) back.searchParams.set('error', 'access_denied');
      else { const code = randomUUID(); st.codes.set(code, true); back.searchParams.set('code', code); }
      return res.writeHead(302, { location: back.href }).end();
    }
    if (url.pathname === '/api/token') {
      const p = new URLSearchParams(raw);
      if (p.get('client_secret') !== 'test-secret') return send(401, { error: 'invalid_client' });
      if (p.get('grant_type') === 'authorization_code') {
        if (!st.codes.delete(p.get('code'))) return send(400, { error: 'invalid_grant' });
        return send(200, { ...issue(), user_id: box.db.user.id, username: box.db.user.username, profile_pic: null });
      }
      if (!st.refresh.delete(p.get('refresh_token'))) return send(400, { error: 'invalid_grant' });
      return send(200, issue());
    }
    const token = (req.headers.authorization ?? '').replace('Bearer ', '');
    if (!(st.access.get(token) > Date.now())) return send(401);
    try {
      const page = Number(url.searchParams.get('page') ?? 1);
      const list = (r, key) => send(200, { page: r.page, page_count: r.pageCount, [key]: r.items });
      const one = url.pathname.match(/^\/v1\/(workouts|routines)\/([^/]+)$/);
      if (one) {
        const isW = one[1] === 'workouts';
        if (req.method === 'PUT') { const out = isW ? box.putWorkout(one[2], JSON.parse(raw)) : box.putRoutine(one[2], JSON.parse(raw)); return after ? send(after) : send(200, isW ? out : { routine: out }); }
        const { hiddenPrivate, ...item } = isW ? box.getWorkout(one[2]) : box.getRoutine(one[2]);
        return send(200, isW ? item : { routine: item });
      }
      if (url.pathname === '/v1/user/info') return send(200, { data: box.user() });
      if (url.pathname === '/v1/workouts') return list(box.workouts(page), 'workouts');
      if (url.pathname === '/v1/routines') return list(box.routines(page), 'routines');
      if (url.pathname === '/v1/exercise_templates') return list(box.exercises(page), 'exercise_templates');
      return send(404);
    } catch (err) { return send(err.status ?? 500); }
  });
  await new Promise((r) => server.listen(options.port ?? 0, '127.0.0.1', r));
  return { ...st, st, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}
