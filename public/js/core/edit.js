// One careful edit: read it fresh, check it is what the person saw, change it, read it back.
// The server uses this with Hevy. The sample mode uses it with made-up workouts.
import { blockedReason, routineBlockedReason, routinePayload, templateIds, unexpectedChanges, workoutPayload } from './relabel.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const refused = () => Object.assign(new Error('refused'), { code: 'refused', status: 422 });

/** read() returns the item; write(payload) replaces it. Both throw errors with a .code */
export async function carefulEdit({ kind, expect, changes, isPrivate, read, write }) {
  const isWorkout = kind === 'workout';
  let before;
  try { before = await read(); } catch (err) {
    if (err.code === 'not_found') return { status: 'skipped', reason: 'deleted' };
    throw err;
  }
  const target = [...expect];
  for (const { index, to } of changes) target[index] = to;
  const current = templateIds(before);
  if (same(current, target)) return { status: 'already', item: before, problems: [] };
  if (!same(current, expect)) return { status: 'skipped', reason: 'edited' };
  const blocked = isWorkout ? blockedReason(before) : routineBlockedReason(before);
  if (blocked) return { status: 'skipped', reason: blocked };

  let failure = null;
  try { await write(isWorkout ? workoutPayload(before, changes, isPrivate) : routinePayload(before, changes)); } catch (err) {
    if (err.code !== 'unreachable') throw err;
    failure = err; // it may or may not have gone through: look before saying anything
  }
  let after;
  try { after = await read(); } catch {
    if (failure) throw failure;
    return { status: 'changed', item: null, problems: ['not checked'] };
  }
  if (failure && same(templateIds(after), expect)) throw refused();
  return { status: 'changed', item: after, problems: unexpectedChanges(before, after, changes) };
}
