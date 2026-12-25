// The undo list. It lives only in this browser (and in a file, if the person saves one).
const key = (userId) => `samelift:changes:${userId}`;
const memory = new Map(); // used when the browser refuses storage, and always for sample mode

export function receipts(userId, sample) {
  const k = key(userId);
  const load = () => {
    if (sample || memory.has(k)) return memory.get(k) ?? [];
    try { return JSON.parse(localStorage.getItem(k) ?? '[]'); } catch { return []; }
  };
  let list = load();
  let durable = !sample;
  const save = () => {
    if (sample) { memory.set(k, list); return; }
    try { localStorage.setItem(k, JSON.stringify(list)); durable = true; } catch { durable = false; memory.set(k, list); }
  };
  return {
    all: () => list,
    isDurable: () => durable,
    add(r) { list = [r, ...list]; save(); },
    save,
    clear() { list = []; memory.delete(k); try { localStorage.removeItem(k); } catch { /* nothing was stored */ } },
  };
}

const ID = /^[A-Za-z0-9-]{1,64}$/;
/** Reads an undo file. Returns null unless every part of it has the expected shape. */
export function parseUndoFile(text) {
  try {
    const r = JSON.parse(text).samelift_undo;
    const list = (a, ok) => Array.isArray(a) && a.length > 0 && a.every(ok);
    const change = (c) => Number.isInteger(c.index) && c.index >= 0 && ID.test(c.to);
    if (typeof r.userId !== 'string' || typeof r.keepTitle !== 'string' || typeof r.isPrivate !== 'boolean' || !list(r.copyTitles, (x) => typeof x === 'string')) return null;
    if (!list(r.jobs, (j) => ['workout', 'routine'].includes(j.kind) && ID.test(j.id) && list(j.expect, (x) => ID.test(x)) && list(j.changes, change) && list(j.undo, change))) return null;
    return r;
  } catch { return null; }
}

export function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
