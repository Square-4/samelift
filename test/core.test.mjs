import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, findGroups, tokens } from '../public/js/core/match.js';
import { blockedReason, unexpectedChanges, workoutPayload, routinePayload } from '../public/js/core/relabel.js';
import { buildHistory, compareLoads, metricFor, recordOf } from '../public/js/core/stats.js';
import { planMerge, undoJob } from '../public/js/core/plan.js';
import { runJobs, patiently, ApiError } from '../public/js/core/runner.js';
import { sampleAccount, C, TEMPLATES } from '../public/js/core/samples.js';

const NOW = Date.parse('2026-12-25T12:00:00Z');
let n = 0;
const ex = (title, o = {}) => ({ id: `e${++n}`, title, type: 'weight_reps', equipment: 'other', is_custom: true, sessions: 3, ...o });
const lib = (title, o = {}) => ex(title, { is_custom: false, ...o });
const level = (a, b) => compare(a, b)?.level ?? null;

test('same lift under another name is found', () => {
  for (const [a, b, want] of [
    [lib('Bench Press (Barbell)'), ex('barbell bench press'), 'same'],
    [lib('Bench Press (Barbell)'), ex('BB Bench Press'), 'same'],
    [lib('Bench Press (Barbell)'), ex('Flat Bench Press BB'), 'same'],
    [lib('Romanian Deadlift (Barbell)', { equipment: 'barbell' }), ex('RDL', { equipment: 'barbell' }), 'likely'],
    [lib('Pull Up'), ex('Pull-ups'), 'same'],
    [lib('Triceps Pushdown'), ex('Tricep push down'), 'same'],
    [lib('Overhead Press (Barbell)'), ex('OHP (Barbell)'), 'same'],
    [lib('Overhead Press (Barbell)'), ex('Overhed Press (Barbell)'), 'likely'],
    [lib('Chest Fly (Machine)'), ex('Machine Chest Flyes'), 'same'],
    [lib('Bench Press (Barbell)'), ex('Bench Press (Barbell) 2026'), 'likely'],
    [lib('Leg Curl (Machine)'), ex('Leg Curl (Technogym)'), 'check'],
    [lib('Lat Pulldown (Cable)'), ex('Lat Pulldown - old gym'), 'likely'],
    [lib('Bench Press (Barbell)'), ex('Bench Press'), 'check'],
  ]) assert.equal(level(a, b), want, `${a.title} / ${b.title}`);
});

test('different lifts are never suggested', () => {
  for (const [a, b] of [
    ['Bench Press (Barbell)', 'Incline Bench Press (Barbell)'], ['Bench Press (Barbell)', 'Bench Press (Dumbbell)'],
    ['Bench Press (Barbell)', 'Close Grip Bench Press (Barbell)'], ['Bench Press (Barbell)', 'Bench Press (Smith Machine)'],
    ['Squat (Barbell)', 'Front Squat (Barbell)'], ['Squat (Barbell)', 'Hack Squat'], ['Deadlift (Barbell)', 'Romanian Deadlift (Barbell)'],
    ['Deadlift (Barbell)', 'Sumo Deadlift (Barbell)'], ['Deadlift (Barbell)', 'Deadlift (Trap Bar)'], ['Leg Curl', 'Leg Extension'], ['Leg Curl', 'Bicep Curl'],
    ['Seated Row (Cable)', 'Bent Over Row (Barbell)'], ['Lat Pulldown (Cable)', 'Close Grip Lat Pulldown (Cable)'], ['Leg Press', 'Calf Press on Leg Press'],
    ['Seated Leg Curl', 'Lying Leg Curl'], ['Shoulder Press (Dumbbell)', 'Arnold Press (Dumbbell)'], ['Pull Up', 'Chin Up'], ['Pull Up', 'Push Up'],
    ['Pull Up', 'Pull Up (Weighted)'], ['Row', 'Upright Row'], ['Hip Abduction (Machine)', 'Hip Adduction (Machine)'], ['Chest Press', 'Leg Press'], ['Plank', 'Side Plank'],
    ['Single Arm Row', 'Row'], ['Incline Curl', 'Decline Curl'], ['Triceps Extension', 'Leg Extension'], ['Lateral Raise', 'Front Raise'], ['Lat Pulldown', 'Lateral Raise'],
    ['Extensions rapides', 'Développé couché'], ['Yoga', 'Pilates'],
  ]) assert.equal(level(lib(a), ex(b)), null, `${a} / ${b}`);
});

test('types and Hevy’s own exercises are respected', () => {
  assert.equal(level(lib('Pull Up', { type: 'reps_only' }), ex('Pull ups', { type: 'weight_reps' })), null);
  assert.equal(level(lib('Bench Press (Barbell)'), lib('Barbell Bench Press')), null);
  assert.equal(level(lib('Bench Press', { equipment: 'barbell' }), ex('Bench Press', { equipment: 'dumbbell' })), null);
  assert.deepEqual(tokens('Développé-Couché (BB)'), ['developpe', 'couche', 'barbell']);
});

test('groups keep Hevy’s own exercise, and a copy is never also kept', () => {
  const a = lib('Bench Press (Barbell)', { sessions: 5 }); const b = ex('BB bench press', { sessions: 90 }); const c = ex('Bench press barbell old', { sessions: 9 }); const d = ex('Barbell bench press', { sessions: 0 });
  const g = findGroups([c, b, a, d]);
  assert.equal(g.length, 1);
  assert.equal(g[0].keep.id, a.id);
  assert.deepEqual(g[0].copies.map((x) => x.exercise.id).sort(), [b.id, c.id].sort());
  assert.deepEqual(findGroups([]), []);
  assert.deepEqual(findGroups([a]), []);
});

test('sample account finds exactly its four planted splits', () => {
  const s = sampleAccount({ now: NOW });
  const h = buildHistory(s.workouts, new Map(s.templates.map((t) => [t.id, t])));
  const g = findGroups(s.templates.map((t) => ({ ...t, sessions: h.get(t.id)?.sessions.length ?? 0 })));
  assert.deepEqual(g.map((x) => [x.keep.id, x.copies.map((c) => c.exercise.id)]).sort(), [['LIB-BENCH', [C.bench]], ['LIB-LATPD', [C.lat]], ['LIB-OHP', [C.ohp]], ['LIB-RDL', [C.rdl]]]);
  assert.equal(compareLoads(h.get('LIB-LATPD').sessions, h.get(C.lat).sessions).verdict, 'different');
  assert.equal(compareLoads(h.get('LIB-BENCH').sessions, h.get(C.bench).sessions).verdict, 'similar');
  const m = metricFor('weight_reps');
  assert.ok(recordOf(h.get(C.bench).sessions, m).value > recordOf(h.get('LIB-BENCH').sessions, m).value, 'the hidden record is in the copy');
});

test('load comparison is careful', () => {
  const D = 86400000; const s = (d, e) => ({ t: d * D, estimate: e });
  assert.equal(compareLoads([], []).verdict, 'unknown');
  assert.equal(compareLoads([s(0, 100)], [s(1, 100)]).verdict, 'unknown');
  assert.equal(compareLoads([s(0, 100), s(7, 102)], [s(200, 50), s(207, 50)]).verdict, 'unknown', 'too far apart in time');
  assert.equal(compareLoads([s(0, 100), s(7, 102)], [s(1, 99), s(8, 104)]).verdict, 'similar');
  assert.equal(compareLoads([s(0, 100), s(7, 100)], [s(1, 220.5), s(8, 220.5)]).verdict, 'units');
  assert.equal(compareLoads([s(0, 100), s(7, 100)], [s(1, 80), s(8, 82)]).verdict, 'roughly');
  assert.equal(compareLoads([s(0, 100), s(7, 100)], [s(1, 60), s(8, 62)]).verdict, 'different');
});

test('an edit sends back every value', () => {
  const w = sampleAccount({ now: NOW }).workouts.find((x) => x.exercises.some((e) => e.pinned_notes.length));
  const i = w.exercises.findIndex((e) => e.pinned_notes.length);
  const p = workoutPayload(w, [{ index: i, to: 'NEW' }], true).workout;
  assert.equal(p.is_private, true);
  p.exercises.forEach((e, k) => {
    assert.equal(e.exercise_template_id, k === i ? 'NEW' : w.exercises[k].exercise_template_id);
    assert.deepEqual(e.sets, w.exercises[k].sets.map(({ index, ...s }) => s));
    assert.deepEqual(e.pinned_notes.map((x) => x.content), w.exercises[k].pinned_notes.map((x) => x.content));
  });
  assert.throws(() => workoutPayload(w, [{ index: 0, to: 'X' }]), /privacy_required/);
  assert.throws(() => workoutPayload(w, [{ index: 99, to: 'X' }], true), /bad_changes/);
  assert.ok(!('notes' in routinePayload(sampleAccount({ now: NOW }).routines[0], [{ index: 0, to: 'X' }]).routine), 'never blanks routine notes it could not read');
});

test('workouts that would lose something are blocked', () => {
  const base = () => structuredClone(sampleAccount({ now: NOW }).workouts.find((w) => !w.media.length));
  assert.equal(blockedReason(base()), null);
  let w = base(); w.media = [{ type: 'image', url: 'x' }]; assert.equal(blockedReason(w), 'photos');
  for (const [k, v] of [['distance_meters', 402.336], ['reps', 8.5], ['rpe', 6.5], ['type', 'myo']]) { w = base(); w.exercises[0].sets[0][k] = v; assert.equal(blockedReason(w), 'values', k); }
  w = base(); w.title = ''; assert.equal(blockedReason(w), 'details');
});

test('any side effect of an edit is noticed', () => {
  const b = sampleAccount({ now: NOW }).workouts.find((w) => w.routine_id && w.exercises.length > 3);
  const ch = [{ index: 0, to: 'NEW' }];
  const ok = () => { const a = structuredClone(b); a.exercises[0].exercise_template_id = 'NEW'; return a; };
  assert.deepEqual(unexpectedChanges(b, ok(), ch), []);
  for (const [name, hurt] of Object.entries({
    title: (a) => { a.title = 'x'; }, 'link to its routine': (a) => { a.routine_id = null; }, 'set numbers': (a) => { a.exercises[1].sets[0].weight_kg += 1; }, supersets: (a) => { a.exercises[2].superset_id = 9; },
    'number of sets': (a) => { a.exercises[0].sets.pop(); }, 'set types': (a) => { a.exercises[0].sets[0].type = 'dropset'; }, time: (a) => { a.start_time = '2020-01-01T00:00:00Z'; },
    exercise: (a) => { a.exercises[1].exercise_template_id = 'OTHER'; }, 'number of exercises': (a) => { a.exercises.pop(); }, 'exercise notes': (a) => { a.exercises[0].pinned_notes = [{ content: 'q' }]; }, photos: (a) => { a.media = [{}]; },
  })) { const a = ok(); hurt(a); assert.deepEqual(unexpectedChanges(b, a, ch), [name]); }
  assert.deepEqual(unexpectedChanges(b, structuredClone(b), ch), ['exercise'], 'an edit that did not take is noticed');
});

test('plan and undo are exact opposites', () => {
  const s = sampleAccount({ now: NOW });
  const p = planMerge({ ...s, keepId: 'LIB-BENCH', copyIds: [C.bench, 'LIB-BENCH'] });
  const expected = s.workouts.filter((w) => w.exercises.some((e) => e.exercise_template_id === C.bench));
  assert.equal(p.jobs.length + p.skipped.length, expected.length);
  assert.deepEqual(p.copyIds, [C.bench]);
  for (const j of p.jobs) { const back = undoJob(undoJob(j)); assert.deepEqual([back.expect, back.changes], [j.expect, j.changes]); assert.ok(!undoJob(j).expect.includes(C.bench)); }
  assert.equal(planMerge({ ...s, keepId: 'LIB-OHP', copyIds: [C.ohp] }).routines.length, 1);
});

const jobs = (k) => Array.from({ length: k }, (_, i) => ({ id: `w${i}` }));
test('the first edit is checked before the rest start', async () => {
  let live = 0; let peak = 0; const order = [];
  const r = await runJobs({ jobs: jobs(8), edit: async (j) => { order.push(j.id); live++; peak = Math.max(peak, live); if (j.id === 'w0') assert.equal(live, 1); await new Promise((x) => setTimeout(x, 3)); live--; return { status: 'changed', item: {}, problems: [] }; } });
  assert.equal(r.changed.length, 8); assert.equal(peak, 3); assert.equal(order[0], 'w0'); assert.equal(r.stopped, false);
});
test('one surprise stops everything', async () => {
  let calls = 0;
  const r = await runJobs({ jobs: jobs(8), edit: async () => { calls++; return { status: 'changed', item: {}, problems: ['photos'] }; } });
  assert.equal(calls, 1); assert.equal(r.stopped, true); assert.equal(r.left.length, 7);
});
test('waits when Hevy is busy, and an uncertain edit stays on the undo list', async () => {
  let k = 0; const waits = [];
  assert.equal(await patiently(async () => { if (k++ < 2) throw new ApiError('busy', 429); return 5; }, { waitMs: 1, onWait: (w) => waits.push(w) }), 5);
  assert.deepEqual(waits, [true, false, true, false]);
  await assert.rejects(patiently(async () => { throw new ApiError('busy', 429); }, { waitMs: 1, maxWaitMs: 3 }), { code: 'busy' });
  const seen = {};
  const r = await runJobs({ jobs: jobs(2), record: (j, s) => { seen[j.id] = s; }, edit: async (j) => { throw new ApiError(j.id === 'w0' ? 'unreachable' : 'refused'); } });
  assert.deepEqual(seen, { w0: 'pending', w1: 'untouched' }); assert.equal(r.failed.length, 2);
});
test('stopping leaves the rest alone', async () => {
  const c = new AbortController();
  const r = await runJobs({ jobs: jobs(9), signal: c.signal, edit: async (j) => { if (j.id === 'w0') c.abort(); return { status: 'changed' }; } });
  assert.equal(r.changed.length, 1); assert.equal(r.left.length, 8);
});
test('every sample name exists', () => assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length));
