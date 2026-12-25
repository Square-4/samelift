// Two sources with the same shape: Hevy through our server, or the sample account in this page.
import { ApiError } from './core/runner.js';
import { carefulEdit } from './core/edit.js';
import { sandbox } from './core/sandbox.js';
import { sampleAccount } from './core/samples.js';

const LOCK = 'samelift-refresh';
let refreshing = null;

async function send(path, init = {}) {
  let res;
  try { res = await fetch(path, { ...init, headers: { 'x-samelift': '1', ...(init.body ? { 'content-type': 'application/json' } : {}) } }); } catch { throw new ApiError('offline', 0); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? 'server', res.status);
  return data;
}

// Hevy's refresh tokens work once, so only one tab may renew the sign-in at a time.
function refresh(force) {
  refreshing ??= (async () => {
    const go = () => send(`/api/refresh${force ? '?force=1' : ''}`, { method: 'POST' });
    try { return await (navigator.locks ? navigator.locks.request(LOCK, go) : go()); } finally { refreshing = null; }
  })();
  return refreshing;
}

async function call(path, init) {
  if (refreshing) await refreshing;
  try { return await send(path, init); } catch (err) {
    if (err.code !== 'expired') throw err;
    await refresh(false);
  }
  try { return await send(path, init); } catch (err) {
    if (err.code !== 'expired') throw err;
    await refresh(true);
    return send(path, init);
  }
}

export const status = () => send('/api/status');

export function hevySource() {
  const list = (name) => (page) => call(`/api/${name}?page=${page}`);
  return {
    sample: false,
    prepare: () => refresh(false),
    user: () => call('/api/user'),
    workouts: list('workouts'),
    routines: list('routines'),
    exercises: list('exercises'),
    edit: (job, isPrivate) => call(`/api/${job.kind}s/${encodeURIComponent(job.id)}/relabel`, { method: 'POST', body: JSON.stringify({ expect: job.expect, changes: job.changes, isPrivate }) }),
    disconnect: () => send('/api/disconnect', { method: 'POST' }),
  };
}

export function sampleSource() {
  const box = sandbox(sampleAccount());
  const slow = (fn, ms) => async (...args) => { await new Promise((r) => setTimeout(r, ms)); return fn(...args); };
  return {
    sample: true,
    prepare: async () => {},
    user: async () => box.user(),
    workouts: slow(box.workouts, 25),
    routines: slow(box.routines, 10),
    exercises: slow(box.exercises, 10),
    edit: slow((job, isPrivate) => {
      const workout = job.kind === 'workout';
      return carefulEdit({
        kind: job.kind, expect: job.expect, changes: job.changes, isPrivate,
        read: async () => (workout ? box.getWorkout(job.id) : box.getRoutine(job.id)),
        write: async (p) => (workout ? box.putWorkout(job.id, p) : box.putRoutine(job.id, p)),
      });
    }, 45),
    disconnect: async () => {},
  };
}

/** Reads every page, a few at a time. New workouts saved while reading can shift pages, so ids are deduplicated. */
export async function readAll(fetchPage, { patiently, onProgress = () => {}, concurrency = 4 }) {
  const first = await patiently(() => fetchPage(1));
  const pages = [first.items];
  let done = 1;
  let next = 2;
  onProgress(done, first.pageCount);
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next <= first.pageCount) {
      const n = next++;
      pages[n - 1] = (await patiently(() => fetchPage(n))).items;
      onProgress(++done, first.pageCount);
    }
  }));
  const seen = new Map();
  for (const item of pages.flat()) if (item && !seen.has(item.id)) seen.set(item.id, item);
  return [...seen.values()];
}
