// A tiny stand-in for Hevy that behaves like its documented API, including the awkward parts.
const fail = (code, status) => Object.assign(new Error(code), { code, status });

export function sandbox(account, { dropsMedia = true, unlinksRoutine = false, titleOf } = {}) {
  const db = structuredClone(account);
  const names = new Map(db.templates.map((t) => [t.id, t.title]));
  const page = (list, n, size) => {
    const pageCount = Math.ceil(list.length / size);
    if (n > pageCount) throw fail('not_found', 404);
    return { page: n, pageCount, items: structuredClone(list.slice((n - 1) * size, n * size)) };
  };
  const find = (list, id) => { const x = list.find((i) => i.id === id); if (!x) throw fail('not_found', 404); return x; };
  const checkSets = (sets, isWorkout) => {
    for (const s of sets) {
      if (!['warmup', 'normal', 'failure', 'dropset'].includes(s.type)) throw fail('refused', 400);
      for (const k of ['reps', 'distance_meters', 'duration_seconds']) if (s[k] !== null && s[k] !== undefined && !Number.isInteger(s[k])) throw fail('refused', 400);
      if (isWorkout && s.rpe !== null && s.rpe !== undefined && ![6, 7, 7.5, 8, 8.5, 9, 9.5, 10].includes(s.rpe)) throw fail('refused', 400);
    }
  };
  let noteId = 0;
  const entries = (list, isWorkout) => list.map((e, index) => {
    if (!names.has(e.exercise_template_id)) throw fail('refused', 400);
    checkSets(e.sets, isWorkout);
    const pinned = (e.pinned_notes ?? (e.notes ? [{ content: e.notes }] : [])).map((n) => ({ id: `new-${++noteId}`, content: n.content, created_at: new Date().toISOString() }));
    return {
      index, title: (titleOf ?? ((id) => names.get(id)))(e.exercise_template_id), exercise_template_id: e.exercise_template_id, superset_id: e.superset_id ?? null,
      ...(isWorkout ? {} : { rest_seconds: e.rest_seconds ?? null }), pinned_notes: pinned, notes: pinned.map((n) => n.content).join('\n') || null,
      sets: e.sets.map((s, i) => ({ index: i, ...s })),
    };
  });
  return {
    db,
    user: () => structuredClone(db.user),
    workouts: (n) => page(db.workouts, n, 10),
    routines: (n) => page(db.routines, n, 10),
    exercises: (n) => page(db.templates, n, 100),
    getWorkout: (id) => structuredClone(find(db.workouts, id)),
    getRoutine: (id) => structuredClone(find(db.routines, id)),
    putWorkout(id, body) {
      const w = find(db.workouts, id);
      const p = body?.workout;
      if (typeof p?.is_private !== 'boolean') throw fail('unreachable', 500); // what the real API does today
      if (!p.title || !p.start_time || !p.end_time) throw fail('refused', 400);
      const exercises = entries(p.exercises, true);
      Object.assign(w, { title: p.title, description: p.description ?? '', start_time: p.start_time, end_time: p.end_time, exercises, updated_at: new Date().toISOString() }, dropsMedia ? { media: [] } : {}, unlinksRoutine ? { routine_id: null } : {});
      w.hiddenPrivate = p.is_private;
      return structuredClone(w);
    },
    putRoutine(id, body) {
      const r = find(db.routines, id);
      Object.assign(r, { title: body.routine.title, folder_id: body.routine.folder_id ?? null, exercises: entries(body.routine.exercises, false), updated_at: new Date().toISOString() });
      return structuredClone(r);
    },
  };
}
