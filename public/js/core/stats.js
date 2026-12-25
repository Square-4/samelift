// Numbers shown to the user. Plain facts where possible; estimates are only used to
// spot copies that do not look like the same machine.

export const LB = 0.45359237;

const METRICS = {
  weight_reps: { key: 'weight_kg', kind: 'weight', name: 'Heaviest set', better: 'high' },
  bodyweight_reps: { key: 'weight_kg', kind: 'weight', name: 'Heaviest added weight', better: 'high' },
  bodyweight_assisted_reps: { key: 'weight_kg', kind: 'weight', name: 'Least assistance', better: 'low' },
  reps_only: { key: 'reps', kind: 'reps', name: 'Most reps', better: 'high' },
  duration: { key: 'duration_seconds', kind: 'time', name: 'Longest set', better: 'high' },
  weight_duration: { key: 'weight_kg', kind: 'weight', name: 'Heaviest set', better: 'high' },
  distance_duration: { key: 'distance_meters', kind: 'distance', name: 'Longest distance', better: 'high' },
  short_distance_weight: { key: 'weight_kg', kind: 'weight', name: 'Heaviest set', better: 'high' },
};
export const metricFor = (type) => METRICS[type] ?? { key: 'reps', kind: 'reps', name: 'Most reps', better: 'high' };

const e1rm = (s) => (s.weight_kg > 0 && s.reps >= 1 && s.reps <= 12 ? (s.reps === 1 ? s.weight_kg : s.weight_kg * (1 + s.reps / 30)) : null);

/** Map of exercise id -> { sessions: [{ t, workoutId, value, reps, estimate, sets }], sets } sorted by date. */
export function buildHistory(workouts, templatesById) {
  const map = new Map();
  for (const w of workouts) {
    const t = Date.parse(w.start_time);
    const perWorkout = new Map();
    for (const ex of w.exercises ?? []) {
      const id = ex.exercise_template_id;
      const metric = metricFor(templatesById.get(id)?.type ?? guessType(ex));
      let row = perWorkout.get(id);
      if (!row) perWorkout.set(id, (row = { t, workoutId: w.id, value: null, reps: null, estimate: null, sets: 0, title: ex.title }));
      for (const s of ex.sets ?? []) {
        if (s.type === 'warmup') continue;
        row.sets++;
        const v = s[metric.key];
        if (v !== null && v !== undefined && (row.value === null || (metric.better === 'low' ? v < row.value : v > row.value) || (v === row.value && (s.reps ?? 0) > (row.reps ?? 0)))) {
          row.value = v;
          row.reps = s.reps ?? null;
        }
        const e = e1rm(s);
        if (e !== null && (row.estimate === null || e > row.estimate)) row.estimate = e;
      }
    }
    for (const [id, row] of perWorkout) {
      if (!map.has(id)) map.set(id, { id, title: row.title, sessions: [], sets: 0 });
      const h = map.get(id);
      h.sessions.push(row);
      h.sets += row.sets;
    }
  }
  for (const h of map.values()) h.sessions.sort((a, b) => a.t - b.t);
  return map;
}

export function guessType(ex) {
  const s = (ex.sets ?? []).find((x) => x.weight_kg || x.reps || x.duration_seconds || x.distance_meters) ?? {};
  if (s.distance_meters) return 'distance_duration';
  if (s.weight_kg && !s.reps && s.duration_seconds) return 'weight_duration';
  if (s.weight_kg) return 'weight_reps';
  if (s.duration_seconds && !s.reps) return 'duration';
  return s.reps ? 'reps_only' : 'weight_reps';
}

export function recordOf(sessions, metric) {
  let best = null;
  for (const s of sessions) {
    if (s.value === null) continue;
    if (!best || (metric.better === 'low' ? s.value < best.value : s.value > best.value)) best = s;
  }
  return best;
}

const median = (xs) => { const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const DAY = 86400000;

/**
 * Do the two histories look like the same weights? Pairs each session of the copy with the
 * closest session of the kept exercise, up to 60 days apart.
 */
export function compareLoads(keepSessions, copySessions) {
  const keep = keepSessions.filter((s) => s.estimate !== null);
  const copy = copySessions.filter((s) => s.estimate !== null);
  const pairs = [];
  for (const c of copy) {
    let near = null;
    for (const k of keep) if (!near || Math.abs(k.t - c.t) < Math.abs(near.t - c.t)) near = k;
    if (near && Math.abs(near.t - c.t) <= 60 * DAY) pairs.push({ gap: Math.abs(near.t - c.t), ratio: c.estimate / near.estimate });
  }
  pairs.sort((a, b) => a.gap - b.gap);
  const used = pairs.slice(0, 7);
  if (used.length < 2) return { verdict: 'unknown', pairs: used.length };
  const ratio = median(used.map((p) => p.ratio));
  if (Math.abs(ratio - 1 / LB) < 0.12 || Math.abs(ratio - LB) < 0.03) return { verdict: 'units', ratio, pairs: used.length };
  if (ratio > 1.3 || ratio < 1 / 1.3) return { verdict: 'different', ratio, pairs: used.length };
  if (Math.abs(1 - ratio) > 0.12) return { verdict: 'roughly', ratio, pairs: used.length };
  return { verdict: 'similar', ratio, pairs: used.length };
}
