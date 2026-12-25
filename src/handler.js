import { hevyClient, HevyError } from './hevy.js';
import { seal, open, randomToken, readCookie, cookie } from './session.js';
import { carefulEdit } from '../public/js/core/edit.js';

const ID = /^[A-Za-z0-9-]{1,64}$/;
const DAYS = 86400;
const REFRESH_EARLY = 300;

const LISTS = {
  '/api/workouts': { path: '/v1/workouts', size: 10, key: 'workouts' },
  '/api/routines': { path: '/v1/routines', size: 10, key: 'routines' },
  '/api/exercises': { path: '/v1/exercise_templates', size: 100, key: 'exercise_templates' },
};

export const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...headers } });
const go = (location, cookies = []) => {
  const h = new Headers({ location, 'cache-control': 'no-store', ...SECURITY_HEADERS });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
};

/** Handles /auth/* and /api/*. Returns null for anything else, so the host can serve the page. */
export async function handle(request, env, fetchFn = fetch) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/auth/')) return null;
  const origin = env.APP_URL.replace(/\/$/, '');
  const secure = origin.startsWith('https:');
  const names = secure ? { session: '__Host-samelift', state: '__Host-samelift-state' } : { session: 'samelift', state: 'samelift-state' };
  const ready = Boolean(env.HEVY_CLIENT_ID && env.HEVY_CLIENT_SECRET && env.SESSION_KEY);
  const hevy = hevyClient(env, fetchFn);
  const setSession = async (s) => cookie(names.session, await seal(s, env.SESSION_KEY, 'session'), 30 * DAYS, secure);
  const dropSession = cookie(names.session, '', 0, secure);
  const now = () => Math.floor(Date.now() / 1000);

  try {
    if (url.pathname === '/auth/login') {
      if (!ready) return go('/?problem=not_ready');
      const state = randomToken();
      return go(hevy.authorizeUrl(`${origin}/auth/callback`, state), [cookie(names.state, await seal({ state }, env.SESSION_KEY, 'state'), 600, secure)]);
    }

    if (url.pathname === '/auth/callback') {
      if (!ready) return go('/?problem=not_ready');
      const clear = cookie(names.state, '', 0, secure);
      const saved = await open(readCookie(request, names.state) ?? '', env.SESSION_KEY, 'state');
      if (!saved || saved.state !== url.searchParams.get('state')) return go('/?problem=try_again', [clear]);
      if (url.searchParams.get('error') === 'access_denied') return go('/?problem=declined', [clear]);
      const code = url.searchParams.get('code');
      if (!code) return go('/?problem=try_again', [clear]);
      try {
        const t = await hevy.exchange(code);
        return go('/?connected=1', [clear, await setSession({ at: t.access_token, rt: t.refresh_token, exp: now() + (t.expires_in ?? 3600), uid: t.user_id, name: t.username })]);
      } catch (err) {
        return go(`/?problem=${err.code === 'busy' ? 'busy' : 'try_again'}`, [clear]);
      }
    }

    if (request.method !== 'GET') {
      // Only our own page may ask for changes.
      if (request.method !== 'POST') return json({ error: 'not_allowed' }, 405);
      if (request.headers.get('origin') !== origin || request.headers.get('x-samelift') !== '1') return json({ error: 'not_allowed' }, 403);
    }

    if (url.pathname === '/api/status') {
      const s = ready ? await open(readCookie(request, names.session) ?? '', env.SESSION_KEY, 'session') : null;
      return json({ ready, connected: Boolean(s), userId: s?.uid ?? null, username: s?.name ?? null });
    }
    if (url.pathname === '/api/disconnect' && request.method === 'POST') return json({ ok: true }, 200, { 'set-cookie': dropSession });

    if (!ready) return json({ error: 'not_ready' }, 503);
    const session = await open(readCookie(request, names.session) ?? '', env.SESSION_KEY, 'session');
    if (!session) return json({ error: 'reconnect' }, 401);

    if (url.pathname === '/api/refresh' && request.method === 'POST') {
      // A refresh token works once, so the page only ever calls this from one place at a time.
      if (url.searchParams.get('force') !== '1' && session.exp - now() > REFRESH_EARLY) return json({ ok: true });
      try {
        const t = await hevy.refresh(session.rt);
        return json({ ok: true }, 200, { 'set-cookie': await setSession({ ...session, at: t.access_token, rt: t.refresh_token, exp: now() + (t.expires_in ?? 3600) }) });
      } catch (err) {
        if (err.code !== 'reconnect') throw err;
        return json({ error: 'reconnect' }, 401, { 'set-cookie': dropSession });
      }
    }
    if (session.exp <= now()) return json({ error: 'expired' }, 401);

    if (request.method === 'GET') {
      if (url.pathname === '/api/user') return json((await hevy.call(session.at, 'GET', '/v1/user/info'))?.data ?? {});
      const list = LISTS[url.pathname];
      if (list) {
        const page = Number(url.searchParams.get('page') ?? '1');
        if (!Number.isInteger(page) || page < 1 || page > 100000) return json({ error: 'bad_request' }, 400);
        try {
          const data = await hevy.call(session.at, 'GET', `${list.path}?page=${page}&pageSize=${list.size}`);
          return json({ page, pageCount: data?.page_count ?? 0, items: data?.[list.key] ?? [] });
        } catch (err) {
          if (err.code === 'not_found') return json({ page, pageCount: page - 1, items: [] }); // an empty account, or past the last page
          throw err;
        }
      }
    }

    const edit = url.pathname.match(/^\/api\/(workouts|routines)\/([^/]+)\/relabel$/);
    if (edit && request.method === 'POST') return await relabel(edit[1], edit[2]);
    return json({ error: 'not_found' }, 404);
  } catch (err) {
    if (err instanceof HevyError) return json({ error: err.code }, err.status);
    if (err?.code === 'refused') return json({ error: 'refused' }, 422);
    console.error('unexpected', err?.name); // never the message: it could hold someone's data
    return json({ error: 'server' }, 500);
  }

  async function relabel(kind, id) {
    const body = await request.json().catch(() => null);
    const isWorkout = kind === 'workouts';
    const okIds = (list) => Array.isArray(list) && list.length > 0 && list.length <= 200 && list.every((x) => typeof x === 'string' && ID.test(x));
    const session = await open(readCookie(request, names.session) ?? '', env.SESSION_KEY, 'session');
    if (!ID.test(id) || !okIds(body?.expect) || !Array.isArray(body?.changes) || !body.changes.length
      || !body.changes.every((c) => Number.isInteger(c?.index) && c.index >= 0 && c.index < body.expect.length && typeof c.to === 'string' && ID.test(c.to))
      || new Set(body.changes.map((c) => c.index)).size !== body.changes.length
      || (isWorkout && typeof body.isPrivate !== 'boolean')) return json({ error: 'bad_request' }, 400);
    const path = `/v1/${kind}/${id}`;
    return json(await carefulEdit({
      kind: isWorkout ? 'workout' : 'routine',
      expect: body.expect,
      changes: body.changes.map(({ index, to }) => ({ index, to })),
      isPrivate: body.isPrivate,
      read: async () => { const d = await hevy.call(session.at, 'GET', path); return isWorkout ? d?.workout ?? d : d?.routine ?? d; },
      write: (payload) => hevy.call(session.at, 'PUT', path, payload),
    }));
  }
}
