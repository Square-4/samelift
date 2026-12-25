// Made-up training history for the sample mode and the tests. Nobody's real data.
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const T = (id, title, primary, equipment, is_custom = false, type = 'weight_reps') =>
  ({ id, title, type, primary_muscle_group: primary, secondary_muscle_groups: [], equipment, is_custom, thumbnail_url: null });

export const TEMPLATES = [
  T('LIB-BENCH', 'Bench Press (Barbell)', 'chest', 'barbell'),
  T('LIB-INCDB', 'Incline Bench Press (Dumbbell)', 'chest', 'dumbbell'),
  T('LIB-SQUAT', 'Squat (Barbell)', 'quadriceps', 'barbell'),
  T('LIB-FSQUAT', 'Front Squat (Barbell)', 'quadriceps', 'barbell'),
  T('LIB-RDL', 'Romanian Deadlift (Barbell)', 'hamstrings', 'barbell'),
  T('LIB-LATPD', 'Lat Pulldown (Cable)', 'lats', 'machine'),
  T('LIB-ROW', 'Bent Over Row (Barbell)', 'upper_back', 'barbell'),
  T('LIB-OHP', 'Overhead Press (Barbell)', 'shoulders', 'barbell'),
  T('LIB-PULLUP', 'Pull Up', 'lats', 'none', false, 'reps_only'),
  T('LIB-CURL', 'Bicep Curl (Dumbbell)', 'biceps', 'dumbbell'),
  T('LIB-LEGPRESS', 'Leg Press (Machine)', 'quadriceps', 'machine'),
  T('LIB-PLANK', 'Plank', 'abdominals', 'none', false, 'duration'),
  T('c0a1f3d2-0001-4a00-9000-000000000001', 'Flat Bench Press BB', 'chest', 'barbell', true),
  T('c0a1f3d2-0002-4a00-9000-000000000002', 'RDL', 'hamstrings', 'barbell', true),
  T('c0a1f3d2-0003-4a00-9000-000000000003', 'Lat Pulldown - old gym', 'lats', 'machine', true),
  T('c0a1f3d2-0004-4a00-9000-000000000004', 'Overhed Press (Barbell)', 'shoulders', 'barbell', true),
];
export const C = { bench: TEMPLATES[12].id, rdl: TEMPLATES[13].id, lat: TEMPLATES[14].id, ohp: TEMPLATES[15].id };

export function sampleAccount({ now = Date.now(), seed = 7 } = {}) {
  const rand = rng(seed);
  const DAY = 86400000;
  const title = new Map(TEMPLATES.map((t) => [t.id, t.title]));
  const plates = (kg, step = 2.5) => Math.round(kg / step) * step;
  const iso = (t) => new Date(t).toISOString().replace('.000Z', '+00:00');
  const start = now - 420 * DAY;
  const moved = now - 236 * DAY; // the day this lifter moved to Hevy with an import
  const workouts = [];
  let n = 0;
  const sets = (kg, reps, count, warm) => {
    const out = [];
    const add = (type, w, r, rpe = null) => out.push({ index: out.length, type, weight_kg: w, reps: r, distance_meters: null, duration_seconds: null, rpe, custom_metric: null });
    if (warm) { add('warmup', plates(kg * 0.5), 8); add('warmup', plates(kg * 0.75), 4); }
    for (let i = 0; i < count; i++) add(i === count - 1 && rand() < 0.15 ? 'failure' : 'normal', kg, Math.max(1, reps - (i > 1 && rand() < 0.5 ? 1 : 0)), rand() < 0.3 ? [7, 8, 8.5, 9][Math.floor(rand() * 4)] : null);
    return out;
  };
  const ex = (id, s, note = null) => ({ title: title.get(id), exercise_template_id: id, superset_id: null, notes: note, pinned_notes: note ? [{ id: `n${n}-${id}`, content: note, created_at: iso(now) }] : [], sets: s });
  // Strength rises, then dips for a while around the move, then climbs back.
  const level = (t, from, to) => {
    const p = (t - start) / (now - start);
    const dip = t > moved ? 0.09 * Math.exp(-(t - moved) / (95 * DAY)) : 0;
    return (from + (to - from) * p) * (1 - dip) * (0.985 + rand() * 0.03);
  };
  const days = ['push', 'pull', 'legs'];
  let k = 0;
  for (let t = start; t < now - DAY; t += (k % 3 === 0 ? 3 : 2) * DAY) {
    k++;
    if (rand() < 0.07) continue;
    const old = t < moved;
    const day = days[k % 3];
    const at = t - (t % DAY) + (17 + Math.floor(rand() * 3)) * 3600000 + Math.floor(rand() * 59) * 60000;
    n++;
    let list;
    if (day === 'push') {
      list = [
        ex(old ? C.bench : 'LIB-BENCH', sets(plates(level(t, 100, 97)), 5, 3, true), n % 17 === 0 ? 'Pause on the chest' : null),
        ex(old || (n % 5 === 0 && t < moved + 80 * DAY) ? C.ohp : 'LIB-OHP', sets(plates(level(t, 48, 60)), 6, 3)),
        ex('LIB-INCDB', sets(plates(level(t, 26, 34), 2), 10, 3)),
      ];
    } else if (day === 'pull') {
      list = [
        ex('LIB-ROW', sets(plates(level(t, 66, 82)), 8, 3, true)),
        ex(old ? C.lat : 'LIB-LATPD', sets(plates(level(t, old ? 82 : 55, old ? 96 : 68), 5), 10, 3)),
        ex('LIB-PULLUP', Array.from({ length: 3 }, (_, i) => ({ index: i, type: 'normal', weight_kg: null, reps: 7 + Math.floor(rand() * 4), distance_meters: null, duration_seconds: null, rpe: null, custom_metric: null }))),
        ex('LIB-CURL', sets(plates(level(t, 14, 18), 2), 11, 3)),
      ];
      list[1].superset_id = 0; list[2].superset_id = 0;
    } else {
      list = [
        ex(n % 9 === 0 ? 'LIB-FSQUAT' : 'LIB-SQUAT', sets(plates(level(t, 108, 138) * (n % 9 === 0 ? 0.8 : 1)), 5, 3, true)),
        ex(old || (t < moved + 60 * DAY && n % 2 === 0) ? C.rdl : 'LIB-RDL', sets(plates(level(t, 92, 122)), 8, 3)),
        ex('LIB-LEGPRESS', sets(plates(level(t, 170, 230), 10), 12, 3)),
        ex('LIB-PLANK', [{ index: 0, type: 'normal', weight_kg: null, reps: null, distance_meters: null, duration_seconds: 60 + Math.floor(rand() * 40), rpe: null, custom_metric: null }]),
      ];
    }
    list.forEach((e, i) => { e.index = i; });
    const id = `5a3b1e00-0000-4000-8000-${String(n).padStart(12, '0')}`;
    workouts.push({
      id, title: { push: 'Push day', pull: 'Pull day', legs: 'Leg day' }[day], routine_id: old ? null : `7e000000-0000-4000-8000-00000000000${days.indexOf(day)}`,
      description: n % 23 === 0 ? 'Felt strong today' : '', start_time: iso(at), end_time: iso(at + (55 + Math.floor(rand() * 25)) * 60000), updated_at: iso(at + 5400000), created_at: iso(at + 5400000),
      media: n === 40 || n === 71 ? [{ type: 'image', url: 'https://example.com/sample.jpg' }] : [], exercises: list,
    });
  }
  const r = (i, name, ids) => ({
    id: `7e000000-0000-4000-8000-00000000000${i}`, title: name, folder_id: null, updated_at: iso(now), created_at: iso(now),
    exercises: ids.map((id, index) => ({ index, title: title.get(id), rest_seconds: 120, notes: null, pinned_notes: [], exercise_template_id: id, superset_id: null, sets: [0, 1, 2].map((j) => ({ index: j, type: 'normal', weight_kg: null, reps: null, rep_range: { start: 6, end: 10 }, distance_meters: null, duration_seconds: null, custom_metric: null })) })),
  });
  return {
    user: { id: 'sample', username: 'sample_lifter', name: 'Sample lifter', weight_unit: 'kg', distance_unit: 'kilometers', is_pro: false },
    templates: structuredClone(TEMPLATES),
    workouts: workouts.reverse(),
    routines: [r(0, 'Push day', ['LIB-BENCH', C.ohp, 'LIB-INCDB']), r(1, 'Pull day', ['LIB-ROW', 'LIB-LATPD', 'LIB-PULLUP', 'LIB-CURL']), r(2, 'Leg day', ['LIB-SQUAT', C.rdl, 'LIB-LEGPRESS'])],
  };
}
