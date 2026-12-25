// Changing which exercise a logged entry belongs to, without losing anything else.
// Hevy replaces the whole workout on every edit, so the rule here is: send back every
// value exactly as it was read, or do not touch the workout at all.

const SET_TYPES = new Set(['warmup', 'normal', 'failure', 'dropset']);
const RPES = new Set([6, 7, 7.5, 8, 8.5, 9, 9.5, 10]);
const isNil = (v) => v === null || v === undefined;

/** Why a workout can't be edited safely, or null when it can. */
export function blockedReason(workout) {
  if (workout.media?.length) return 'photos';
  if (!workout.title || !workout.start_time || !workout.end_time) return 'details';
  for (const ex of workout.exercises ?? []) {
    if (!ex.exercise_template_id) return 'details';
    for (const s of ex.sets ?? []) {
      if (!SET_TYPES.has(s.type)) return 'values';
      if (!isNil(s.rpe) && !RPES.has(s.rpe)) return 'values';
      for (const k of ['reps', 'distance_meters', 'duration_seconds']) if (!isNil(s[k]) && !Number.isInteger(s[k])) return 'values';
    }
  }
  return null;
}

export function routineBlockedReason(routine) {
  for (const ex of routine.exercises ?? []) {
    if (!ex.exercise_template_id) return 'details';
    for (const s of ex.sets ?? []) {
      if (!SET_TYPES.has(s.type)) return 'values';
      for (const k of ['reps', 'distance_meters', 'duration_seconds']) if (!isNil(s[k]) && !Number.isInteger(s[k])) return 'values';
    }
  }
  return null;
}

export const templateIds = (item) => (item.exercises ?? []).map((e) => e.exercise_template_id);

/** changes: [{ index, to }]. Positions in the exercise list. Throws when they don't fit. */
function relabelled(item, changes) {
  const ids = templateIds(item);
  const map = new Map();
  for (const { index, to } of changes) {
    if (!Number.isInteger(index) || index < 0 || index >= ids.length || map.has(index)) throw new Error('bad_changes');
    map.set(index, to);
  }
  return item.exercises.map((ex, i) => [ex, map.get(i) ?? ex.exercise_template_id]);
}

function notesOf(ex) {
  if (Array.isArray(ex.pinned_notes)) return { pinned_notes: ex.pinned_notes.map((n) => ({ content: n.content })) };
  return ex.notes ? { notes: ex.notes } : {};
}

export function workoutPayload(workout, changes, isPrivate) {
  if (typeof isPrivate !== 'boolean') throw new Error('privacy_required');
  return {
    workout: {
      title: workout.title,
      description: workout.description ?? null,
      start_time: workout.start_time,
      end_time: workout.end_time,
      is_private: isPrivate,
      exercises: relabelled(workout, changes).map(([ex, id]) => ({
        exercise_template_id: id,
        superset_id: ex.superset_id ?? null,
        ...notesOf(ex),
        sets: ex.sets.map((s) => ({
          type: s.type,
          weight_kg: s.weight_kg ?? null,
          reps: s.reps ?? null,
          distance_meters: s.distance_meters ?? null,
          duration_seconds: s.duration_seconds ?? null,
          custom_metric: s.custom_metric ?? null,
          rpe: s.rpe ?? null,
        })),
      })),
    },
  };
}

export function routinePayload(routine, changes) {
  return {
    routine: {
      title: routine.title,
      folder_id: routine.folder_id ?? null,
      ...('notes' in routine ? { notes: routine.notes } : {}),
      exercises: relabelled(routine, changes).map(([ex, id]) => ({
        exercise_template_id: id,
        superset_id: ex.superset_id ?? null,
        rest_seconds: ex.rest_seconds ?? null,
        ...notesOf(ex),
        sets: ex.sets.map((s) => ({
          type: s.type,
          weight_kg: s.weight_kg ?? null,
          reps: s.reps ?? null,
          distance_meters: s.distance_meters ?? null,
          duration_seconds: s.duration_seconds ?? null,
          custom_metric: s.custom_metric ?? null,
          ...(s.rep_range ? { rep_range: { start: s.rep_range.start ?? null, end: s.rep_range.end ?? null } } : {}),
        })),
      })),
    },
  };
}

const sameNumber = (a, b) => (isNil(a) && isNil(b)) || (!isNil(a) && !isNil(b) && Math.abs(a - b) < 0.005);
const sameText = (a, b) => (a ?? '') === (b ?? '');
const noteText = (ex) => (Array.isArray(ex.pinned_notes) ? ex.pinned_notes.map((n) => n.content).join('\n') : ex.notes ?? '');

/** Lists everything that differs apart from the exercise changes that were asked for. */
export function unexpectedChanges(before, after, changes) {
  const out = [];
  const say = (what) => { if (!out.includes(what)) out.push(what); };
  if (!sameText(before.title, after.title)) say('title');
  if (!sameText(before.description, after.description)) say('description');
  if (!sameText(before.notes, after.notes)) say('routine notes');
  for (const k of ['start_time', 'end_time']) if (before[k] && Date.parse(before[k]) !== Date.parse(after[k])) say('time');
  if (!sameText(before.routine_id, after.routine_id)) say('link to its routine');
  if ((before.folder_id ?? null) !== (after.folder_id ?? null)) say('folder');
  if ((before.media?.length ?? 0) !== (after.media?.length ?? 0)) say('photos');
  const want = new Map(changes.map((c) => [c.index, c.to]));
  if (before.exercises.length !== after.exercises?.length) { say('number of exercises'); return out; }
  before.exercises.forEach((b, i) => {
    const a = after.exercises[i];
    if (a.exercise_template_id !== (want.get(i) ?? b.exercise_template_id)) say('exercise');
    if ((a.superset_id ?? null) !== (b.superset_id ?? null)) say('supersets');
    if ('rest_seconds' in b && (a.rest_seconds ?? null) !== (b.rest_seconds ?? null)) say('rest times');
    if (noteText(a) !== noteText(b)) say('exercise notes');
    if (a.sets.length !== b.sets.length) { say('number of sets'); return; }
    b.sets.forEach((s, j) => {
      const t = a.sets[j];
      if (s.type !== t.type) say('set types');
      for (const k of ['weight_kg', 'reps', 'distance_meters', 'duration_seconds', 'rpe', 'custom_metric']) if (!sameNumber(s[k], t[k])) say('set numbers');
      if (!sameNumber(s.rep_range?.start, t.rep_range?.start) || !sameNumber(s.rep_range?.end, t.rep_range?.end)) say('rep ranges');
    });
  });
  return out;
}
