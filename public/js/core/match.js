// Finds exercises that look like the same lift saved under different names.
// Pure functions: no network, no page access. Every suggestion carries its reasons.

const PHRASES = [
  [/\bpush\s*[- ]?\s*ups?\b/g, 'pushup'],
  [/\bpress\s*[- ]?\s*ups?\b/g, 'pushup'],
  [/\bpull\s*[- ]?\s*ups?\b/g, 'pullup'],
  [/\bchin\s*[- ]?\s*ups?\b/g, 'chinup'],
  [/\bsit\s*[- ]?\s*ups?\b/g, 'situp'],
  [/\bstep\s*[- ]?\s*ups?\b/g, 'stepup'],
  [/\bpull\s*[- ]?\s*downs?\b/g, 'pulldown'],
  [/\bpush\s*[- ]?\s*downs?\b/g, 'pushdown'],
  [/\bdead\s*[- ]?\s*lifts?\b/g, 'deadlift'],
  [/\b(?:fly|flye|flies|flys)\b/g, 'flyes'],
  [/\bohp\b/g, 'overhead press'],
  [/\bmilitary press\b/g, 'overhead press'],
  [/\brdls?\b/g, 'romanian deadlift'],
  [/\bsldl\b/g, 'stiff leg deadlift'],
  [/\bcgbp\b/g, 'close grip bench press'],
  [/\bbtn\b/g, 'behind the neck'],
  [/\b(?:one|1)[- ]arm(?:ed)?\b/g, 'single arm'],
  [/\b(?:one|1)[- ]leg(?:ged)?\b/g, 'single leg'],
  [/\bez[- ]?bar\b/g, 'ezbar'],
  [/\bsmith(?: machine)?\b/g, 'smith'],
  [/\btrap[- ]bar\b/g, 'trapbar'],
  [/\bhex[- ]bar\b/g, 'trapbar'],
  [/\bbody[- ]?weight\b/g, 'bodyweight'],
];

const WORDS = {
  bb: 'barbell', db: 'dumbbell', dbs: 'dumbbell', dumbell: 'dumbbell', dumbells: 'dumbbell', dumbbells: 'dumbbell',
  kb: 'kettlebell', kettlebells: 'kettlebell', bw: 'bodyweight', cables: 'cable', machines: 'machine',
  tricep: 'triceps', bicep: 'biceps', lats: 'lat', legs: 'leg', arms: 'arm', calves: 'calf', glutes: 'glute',
  shoulders: 'shoulder', hamstrings: 'hamstring', curls: 'curl', rows: 'row', squats: 'squat', presses: 'press',
  raises: 'raise', extensions: 'extension', extention: 'extension', dips: 'dip', lunges: 'lunge', shrugs: 'shrug',
  crunches: 'crunch', planks: 'plank', kickbacks: 'kickback', thrusts: 'thrust', pushups: 'pushup',
  laterals: 'lateral', legged: 'leg', armed: 'arm', inclined: 'incline', declined: 'decline', benchpress: 'bench press',
  alternate: 'alternating', stiffleg: 'stiff leg', abs: 'ab', flat: '', the: '', with: '', on: '', a: '', and: '', for: '',
};

const EQUIPMENT = new Set(['barbell', 'dumbbell', 'cable', 'machine', 'kettlebell', 'band', 'smith', 'ezbar', 'trapbar', 'plate', 'bodyweight', 'suspension', 'landmine']);

// Words that make it a different exercise. If only one side has one, never suggest a match.
const VARIANT = new Set([
  'incline', 'decline', 'close', 'wide', 'narrow', 'reverse', 'neutral', 'underhand', 'overhand', 'supinated', 'pronated',
  'seated', 'standing', 'lying', 'kneeling', 'bent', 'chest', 'supported', 'single', 'alternating', 'front', 'back', 'rear',
  'side', 'lateral', 'hack', 'romanian', 'sumo', 'stiff', 'straight', 'deficit', 'rack', 'block', 'pause', 'paused', 'tempo',
  'box', 'goblet', 'bulgarian', 'split', 'zercher', 'overhead', 'behind', 'neck', 'upright', 'high', 'low', 'hammer',
  'preacher', 'concentration', 'spider', 'drag', 'cross', 'face', 'weighted', 'assisted', 'jump', 'walking', 'hanging',
  'banded', 'floor', 'pin', 'board', 'spoto', 'larsen', 'arnold', 'push', 'landmine', 'pendlay', 'inner', 'outer', 'hip',
  'leg', 'arm', 'calf', 'glute', 'biceps', 'triceps', 'shoulder', 'lat', 'hamstring', 'grip', 'rope', 'bar', 'v', 'partial',
  'negative', 'eccentric', 'isometric', 'half', 'full', 'trapbar', 'smith', 'ezbar', 'vertical', 'horizontal', 'nordic',
]);

// Words that name a movement. Two names that share none of these are never matched.
const MOVEMENT = new Set([
  'press', 'squat', 'deadlift', 'row', 'curl', 'raise', 'extension', 'pulldown', 'pushdown', 'pullup', 'chinup', 'pushup', 'dip',
  'flyes', 'lunge', 'shrug', 'thrust', 'bridge', 'crunch', 'situp', 'plank', 'kickback', 'abduction', 'adduction', 'pullover',
  'stepup', 'clean', 'snatch', 'jerk', 'swing', 'carry', 'walk', 'run', 'running', 'cycling', 'rowing', 'bench', 'pull', 'hang',
  'hold', 'rotation', 'crossover', 'twist', 'rollout', 'skullcrusher', 'jack', 'burpee', 'thruster', 'elliptical', 'treadmill', 'hyperextension',
]);

// Words that say "this is another copy", not "this is another movement".
const LABEL = new Set(['new', 'old', 'copy', 'custom', 'my', 'reset', 'fresh', 'gym', 'home', 'imported', 'strong', 'duplicate', 'v2', 'mine', 'test', 'again', 'restart']);

export function tokens(title) {
  let s = String(title ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/[’']/g, '');
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  const raw = s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return raw.flatMap((w) => (Object.hasOwn(WORDS, w) ? WORDS[w] : w).split(' ')).filter(Boolean);
}

export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

const known = (w) => VARIANT.has(w) || EQUIPMENT.has(w) || MOVEMENT.has(w) || LABEL.has(w);
const isTypo = (a, b) => a.length >= 5 && b.length >= 5 && !(known(a) && known(b)) && editDistance(a, b, 1) === 1 && !/\d/.test(a + b);

const EQUIPMENT_FIELD = { barbell: 'barbell', dumbbell: 'dumbbell', kettlebell: 'kettlebell', machine: 'machine', plate: 'plate', resistance_band: 'band', suspension: 'suspension' };
const FREE_WEIGHT = new Set(['barbell', 'dumbbell', 'kettlebell', 'ezbar', 'trapbar', 'plate']);

function equipmentOf(ex, words) {
  const named = words.filter((w) => EQUIPMENT.has(w));
  if (named.length) return new Set(named);
  const field = EQUIPMENT_FIELD[ex.equipment];
  return new Set(field ? [field] : []);
}

function equipmentClash(a, b) {
  if (!a.size || !b.size) return false;
  for (const x of a) if (b.has(x)) return false;
  // Hevy files cable stations under "machine", so those two are not a contradiction.
  const soft = new Set(['cable', 'machine']);
  if ([...a].every((x) => soft.has(x)) && [...b].every((x) => soft.has(x))) return false;
  return true;
}

/**
 * Compare two exercises. Returns null when they should not be suggested, or
 * { level: 'same' | 'likely' | 'check', reasons: string[], labels: string[] }.
 */
export function compare(a, b) {
  if (a.id === b.id) return null;
  if (a.type && b.type && a.type !== b.type) return null;
  if (!a.is_custom && !b.is_custom) return null; // Hevy's own exercises are distinct on purpose
  const ta = tokens(a.title);
  const tb = tokens(b.title);
  if (!ta.length || !tb.length) return null;
  const ea = equipmentOf(a, ta);
  const eb = equipmentOf(b, tb);
  if (equipmentClash(ea, eb)) return null;

  const na = [...new Set(ta.filter((w) => !EQUIPMENT.has(w)))];
  const nb = [...new Set(tb.filter((w) => !EQUIPMENT.has(w)))];
  const onlyA = na.filter((w) => !nb.includes(w));
  let onlyB = nb.filter((w) => !na.includes(w));
  const typos = [];
  const leftA = [];
  for (const w of onlyA) {
    const hit = onlyB.find((x) => isTypo(w, x));
    if (hit) { typos.push([w, hit]); onlyB = onlyB.filter((x) => x !== hit); } else leftA.push(w);
  }
  const extra = [...leftA, ...onlyB];
  const shared = na.filter((w) => nb.includes(w)).concat(typos.map(([w]) => w));
  if (!shared.length) return null;
  const moves = (w) => MOVEMENT.has(w) || typos.some((t) => t.includes(w) && t.some((x) => MOVEMENT.has(x)));
  if (!shared.some(moves) && extra.length) return null;
  if (extra.some((w) => VARIANT.has(w) || MOVEMENT.has(w))) return null;
  // Smith, trap bar and similar change the lift itself, so both names must say so.
  for (const w of ['smith', 'ezbar', 'trapbar', 'landmine']) if (ea.has(w) !== eb.has(w)) return null;
  if (extra.length > 3) return null;

  const reasons = [];
  const strip = (t) => t.join(' ');
  const identical = strip([...ta].sort()) === strip([...tb].sort());
  if (typos.length) reasons.push(`Spelling differs: “${typos[0][0]}” and “${typos[0][1]}”`);
  if (identical) reasons.push('Same name once short forms and word order are ignored');
  const oneSided = ea.size !== 0 && eb.size !== 0 ? [] : [...ea, ...eb];
  if (!identical && !extra.length) {
    if (oneSided.length) reasons.push(`Only one name says “${oneSided[0]}”`);
    else if (!typos.length) reasons.push('Same movement, worded differently');
  }
  if (extra.length) reasons.push(`Extra words: ${extra.map((w) => `“${w}”`).join(', ')}`);
  if (a.primary_muscle_group && b.primary_muscle_group) {
    if (a.primary_muscle_group === b.primary_muscle_group) reasons.push(`Both train ${a.primary_muscle_group.replaceAll('_', ' ')}`);
    else reasons.push(`Muscle group differs: ${a.primary_muscle_group.replaceAll('_', ' ')} and ${b.primary_muscle_group.replaceAll('_', ' ')}`);
  }
  let level = 'likely';
  if (identical) level = 'same';
  const onlyLabels = extra.length > 0 && extra.every((w) => LABEL.has(w) || /^(19|20)\d\d$/.test(w));
  if (extra.length && !onlyLabels) level = 'check';
  if (!extra.length && oneSided.some((w) => FREE_WEIGHT.has(w)) && !identical) level = 'check';
  if (a.primary_muscle_group && b.primary_muscle_group && a.primary_muscle_group !== b.primary_muscle_group && level !== 'same') level = 'check';
  return { level, reasons, labels: extra };
}

const RANK = { same: 0, likely: 1, check: 2 };

/**
 * exercises: [{ id, title, type, equipment, is_custom, primary_muscle_group, sessions }]
 * Each group has one exercise to keep and one or more copies compared with it.
 */
export function findGroups(exercises) {
  const used = exercises.filter((e) => e.sessions > 0);
  // Hevy's own exercises first, then the most used: these become the ones to keep.
  const order = [...used].sort((x, y) => Number(x.is_custom) - Number(y.is_custom) || y.sessions - x.sessions || x.title.localeCompare(y.title));
  const taken = new Set();
  const best = new Map(); // copy id -> { keep, match }
  for (const copy of order) {
    if (!copy.is_custom) continue;
    for (const keep of order) {
      if (keep === copy) break; // only earlier entries can be the keeper
      const match = compare(keep, copy);
      if (!match) continue;
      const cur = best.get(copy.id);
      if (!cur || RANK[match.level] < RANK[cur.match.level]) best.set(copy.id, { keep, match });
    }
  }
  const groups = new Map();
  for (const copy of order) {
    const b = best.get(copy.id);
    if (!b || taken.has(b.keep.id)) continue; // a copy is never also a keeper
    taken.add(copy.id);
    if (!groups.has(b.keep.id)) groups.set(b.keep.id, { keep: b.keep, copies: [] });
    groups.get(b.keep.id).copies.push({ exercise: copy, ...b.match });
  }
  return [...groups.values()].sort((x, y) =>
    Math.min(...x.copies.map((c) => RANK[c.level])) - Math.min(...y.copies.map((c) => RANK[c.level]))
    || y.copies.reduce((n, c) => n + c.exercise.sessions, 0) - x.copies.reduce((n, c) => n + c.exercise.sessions, 0));
}
