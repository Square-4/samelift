import { blockedReason, routineBlockedReason, templateIds } from './relabel.js';

function jobFor(kind, item, copyIds, keepId, blocked) {
  const expect = templateIds(item);
  const changes = [];
  expect.forEach((id, index) => { if (copyIds.has(id)) changes.push({ index, to: keepId }); });
  if (!changes.length) return null;
  return {
    kind,
    id: item.id,
    title: item.title,
    date: item.start_time ?? null,
    expect,
    changes,
    undo: changes.map(({ index }) => ({ index, to: expect[index] })),
    both: expect.includes(keepId),
    blocked: blocked(item),
  };
}

export function planMerge({ workouts, routines = [], keepId, copyIds }) {
  const copies = new Set(copyIds);
  copies.delete(keepId);
  const all = workouts.map((w) => jobFor('workout', w, copies, keepId, blockedReason)).filter(Boolean)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const allRoutines = routines.map((r) => jobFor('routine', r, copies, keepId, routineBlockedReason)).filter(Boolean);
  return {
    keepId,
    copyIds: [...copies],
    jobs: all.filter((j) => !j.blocked),
    skipped: all.filter((j) => j.blocked),
    routines: allRoutines.filter((j) => !j.blocked),
    skippedRoutines: allRoutines.filter((j) => j.blocked),
    bothInOne: all.filter((j) => j.both).length,
  };
}

/** The same job backwards. Only the entries we changed go back to the name they had. */
export function undoJob(job) {
  const expect = [...job.expect];
  for (const { index, to } of job.changes) expect[index] = to;
  return { ...job, expect, changes: job.undo, undo: job.changes };
}
