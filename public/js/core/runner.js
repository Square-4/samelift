// Runs edits one workout first, checks it, then does the rest. Stops as soon as
// anything other than the exercise name has changed.

export class ApiError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

export const sleep = (ms, signal) => new Promise((res) => {
  if (signal?.aborted) return res();
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); signal?.removeEventListener('abort', done); res(); }
  signal?.addEventListener('abort', done);
});

/** Waits and tries again when Hevy says there were too many requests. Its limit resets within 5 minutes. */
export async function patiently(fn, { signal, onWait = () => {}, waitMs = 20000, maxWaitMs = 330000 } = {}) {
  let waited = 0;
  for (;;) {
    try { return await fn(); } catch (err) {
      if (err.code !== 'busy' || waited >= maxWaitMs || signal?.aborted) throw err;
      onWait(true);
      await sleep(waitMs, signal);
      waited += waitMs;
      onWait(false);
      if (signal?.aborted) throw err;
    }
  }
}

/**
 * edit(job) -> { status: 'changed' | 'already' | 'skipped', reason?, item?, problems?: string[] }
 * record(job, state) is called with 'pending' before each edit and with the result after it,
 * so an undo list exists even if the page closes half way.
 */
export async function runJobs({ jobs, edit, record = () => {}, onProgress = () => {}, onWait, signal, concurrency = 3, waitMs, maxWaitMs }) {
  const result = { changed: [], skipped: [], failed: [], problems: [], stopped: false };
  let next = 0;
  let halt = false;

  async function one(job) {
    record(job, 'pending');
    try {
      const r = await patiently(() => edit(job), { signal, onWait, waitMs, maxWaitMs });
      if (r.status === 'skipped') {
        record(job, 'untouched');
        result.skipped.push({ job, reason: r.reason });
      } else {
        record(job, 'changed');
        result.changed.push({ job, item: r.item });
        if (r.problems?.length) { result.problems.push({ job, problems: r.problems }); halt = true; }
      }
    } catch (err) {
      // 'refused' means Hevy rejected the edit, so nothing changed. Anything else is uncertain and stays pending.
      if (err.code === 'refused' || err.code === 'busy') record(job, 'untouched');
      result.failed.push({ job, code: err.code ?? 'unknown' });
      if (err.code === 'reconnect' || err.code === 'busy' || result.failed.length >= 3) halt = true;
    }
    onProgress({ done: result.changed.length + result.skipped.length + result.failed.length, total: jobs.length, job });
  }

  // Keep going one at a time until a first edit has gone through and been checked.
  while (next < jobs.length && !halt && !signal?.aborted && !result.changed.length) await one(jobs[next++]);
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < jobs.length && !halt && !signal?.aborted) await one(jobs[next++]);
  }));
  result.stopped = next < jobs.length;
  result.left = jobs.slice(next);
  return result;
}
