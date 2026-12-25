// The only place that talks to Hevy.
export class HevyError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

export function hevyClient(env, fetchFn = fetch) {
  const api = env.HEVY_API_BASE ?? 'https://api.hevyapp.com';
  const site = env.HEVY_SITE_BASE ?? 'https://hevy.com';

  async function send(url, init) {
    try { return await fetchFn(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(20000) }); } catch { throw new HevyError('unreachable', 502); }
  }

  async function token(params) {
    const res = await send(`${site}/api/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...params, client_id: env.HEVY_CLIENT_ID, client_secret: env.HEVY_CLIENT_SECRET }),
    });
    if (res.status === 429) throw new HevyError('busy', 429);
    if (res.status >= 500) throw new HevyError('unreachable', 502);
    if (!res.ok) throw new HevyError('reconnect', 401);
    const t = await res.json().catch(() => null);
    if (!t?.access_token || !t.refresh_token) throw new HevyError('unreachable', 502);
    return t;
  }

  async function call(accessToken, method, path, body) {
    const res = await send(api + path, {
      method,
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.json().catch(() => null);
    await res.body?.cancel();
    if (res.status === 401) throw new HevyError('expired', 401);
    if (res.status === 403) throw new HevyError('no_permission', 403);
    if (res.status === 404) throw new HevyError('not_found', 404);
    if (res.status === 429) throw new HevyError('busy', 429);
    if (res.status >= 400 && res.status < 500) throw new HevyError('refused', 422);
    throw new HevyError('unreachable', 502);
  }

  return {
    authorizeUrl: (redirectUri, state) =>
      `${site}/oauth/authorize?${new URLSearchParams({ client_id: env.HEVY_CLIENT_ID, redirect_uri: redirectUri, state })}`,
    exchange: (code) => token({ grant_type: 'authorization_code', code }),
    refresh: (refreshToken) => token({ grant_type: 'refresh_token', refresh_token: refreshToken }),
    call,
  };
}
