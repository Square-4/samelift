import { h, plural, day } from './dom.js';
import { lineChart } from './chart.js';
import { formatter } from './units.js';
import { hevySource, sampleSource, readAll, status } from './api.js';
import { receipts, parseUndoFile, download } from './receipts.js';
import { findGroups, compare } from './core/match.js';
import { buildHistory, compareLoads, guessType, metricFor, recordOf } from './core/stats.js';
import { planMerge, undoJob } from './core/plan.js';
import { patiently, runJobs } from './core/runner.js';
import { sampleAccount, C } from './core/samples.js';

const main = document.getElementById('main');
const bar = document.getElementById('account');
const state = { source: null, user: null, fmt: null, workouts: [], routines: [], templates: new Map(), history: new Map(), groups: [], custom: [], log: null, privacy: null, busy: false };

const PROBLEMS = {
  declined: 'You chose not to connect, so nothing was read. You can still try the sample workouts.',
  try_again: 'Hevy could not finish signing you in. Please try connecting again.',
  busy: 'Hevy is getting a lot of requests right now. Wait a few minutes, then connect again.',
  no_server: 'SameLift’s server didn’t answer, so connecting won’t work right now. Reload in a minute. The sample workouts still work.',
  not_ready: 'Connecting to Hevy is not switched on for this copy of SameLift. The sample workouts work.',
};
const ERRORS = {
  reconnect: 'Your Hevy sign-in has ended. Connect again to carry on. Your undo list is still saved in this browser.',
  offline: 'You seem to be offline. Check your connection and try again.',
  busy: 'Hevy asked for a longer pause than usual. Wait five minutes, then try again.',
  no_permission: 'Hevy did not allow this. Disconnect, then connect again and accept the permissions.',
  unreachable: 'Hevy did not answer. Wait a minute, then try again.',
};
const errorText = (code) => ERRORS[code] ?? 'Something went wrong on our side. Try again.';
const SKIPPED = {
  photos: 'has a photo or video, which an edit could remove', values: 'has a number Hevy won’t accept back unchanged', details: 'is missing its title or time',
  edited: 'was changed in Hevy since this page read it', deleted: 'was deleted in Hevy',
};

function show(...nodes) {
  main.replaceChildren(...nodes.flat().filter(Boolean));
  window.scrollTo(0, 0);
  const title = main.querySelector('h1');
  if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
}
const notice = (text, kind = 'info', ...more) => h('div', { class: `notice ${kind}`, role: kind === 'bad' ? 'alert' : 'status' }, h('p', {}, text), ...more);

// ---------- Start page ----------

function heroChart() {
  const acc = sampleAccount();
  const hist = buildHistory(acc.workouts, new Map(acc.templates.map((t) => [t.id, t])));
  const pts = (id) => hist.get(id).sessions.map((x) => ({ t: x.t, v: x.value }));
  const series = [{ id: 'a', name: 'Bench Press (Barbell)', slot: 1, points: pts('LIB-BENCH') }, { id: 'b', name: 'Flat Bench Press BB', slot: 2, points: pts(C.bench) }];
  const slot = h('div', {});
  const caption = h('p', { class: 'caption' });
  let joined = false;
  const draw = () => {
    slot.replaceChildren(lineChart({ series, joined, joinedName: 'Bench Press (Barbell)', yLabel: 'Heaviest set, kg', format: (v) => `${v} kg`, height: 230, quiet: true }));
    caption.textContent = joined ? 'After: one name, one line, every record counted.' : 'Before: one lift under two names. The newer name knows nothing about the older one.';
    btn.textContent = joined ? 'Show before' : 'Join them';
  };
  const btn = h('button', { class: 'btn small', type: 'button', onclick: () => { joined = !joined; draw(); } });
  draw();
  return h('figure', { class: 'hero-figure' }, slot, h('figcaption', {}, caption, btn), h('p', { class: 'fine' }, 'Made-up workouts'));
}

function startPage(message, ready = true) {
  bar.replaceChildren();
  show(
    message && notice(message, 'warn'),
    h('section', { class: 'hero' },
      h('div', {},
        h('h1', {}, 'One lift. Two names. Half your history.'),
        h('p', { class: 'lead' }, 'Hevy keeps a separate chart, records and previous weights for every exercise name. SameLift finds lifts you’ve logged under more than one name and joins them inside Hevy.'),
        h('div', { class: 'actions' },
          ready ? h('a', { class: 'btn primary', href: '/auth/login' }, 'Connect Hevy') : null,
          h('button', { class: ready ? 'btn' : 'btn primary', type: 'button', onclick: () => begin(sampleSource()) }, 'Try with sample workouts')),
        h('p', { class: 'fine' }, ready ? 'Nothing changes in Hevy until you press Join.' : 'Connecting to Hevy isn’t switched on here yet.')),
      heroChart()),
    h('section', { class: 'facts' },
      h('div', {}, h('h2', {}, 'How a lift gets split'),
        h('ul', {},
          h('li', {}, 'You imported from Strong. Any name that didn’t match Hevy’s exactly became a new exercise.'),
          h('li', {}, 'You made your own exercise, then found Hevy already had it.'),
          h('li', {}, 'You duplicated an exercise to change something. The copy started from zero.'))),
      h('div', {}, h('h2', {}, 'How your log stays safe'),
        h('ul', {},
          h('li', {}, 'You see every workout that will change before it does.'),
          h('li', {}, 'One workout goes first. SameLift reads it back and stops if anything but the exercise name changed.'),
          h('li', {}, 'Undo puts the old names back. Workouts with photos are left alone.'))),
      h('div', {}, h('h2', {}, 'What it can access'),
        h('ul', {},
          h('li', {}, 'Your workouts and routines, to read them and change the exercise name.'),
          h('li', {}, 'Your exercise list and your kg or lb setting.'),
          h('li', {}, 'No body measurements. No AI. No database: your log is read into this page and forgotten when you close it.')))),
  );
}

// ---------- Reading the account ----------

async function begin(source) {
  state.source = source;
  const label = h('p', { role: 'status', class: 'lead' }, 'Reading your workouts');
  const meter = h('progress', { max: 1, value: 0, 'aria-label': 'Reading progress' });
  show(h('section', { class: 'narrow' }, h('h1', {}, source.sample ? 'Opening the sample account' : 'Reading your Hevy log'), label, meter));
  const pat = (fn) => patiently(fn, { onWait: (w) => { label.textContent = w ? 'Hevy asked us to slow down. Carrying on in 20 seconds.' : 'Reading your workouts'; } });
  try {
    await source.prepare();
    const exercises = readAll(source.exercises, { patiently: pat });
    const routines = readAll(source.routines, { patiently: pat });
    const user = pat(source.user);
    const workouts = readAll(source.workouts, { patiently: pat, onProgress: (d, n) => { meter.max = Math.max(1, n); meter.value = d; if (n > 1) label.textContent = `Reading your workouts: page ${d} of ${n}`; } });
    const [e, r, u, w] = await Promise.all([exercises, routines, user, workouts]);
    Object.assign(state, { templates: new Map(e.map((t) => [t.id, t])), routines: r, user: u, workouts: w, fmt: formatter(u), log: receipts(u.id ?? 'me', source.sample), privacy: null, custom: [] });
    recount();
    accountBar();
    listPage();
  } catch (err) {
    if (err.code === 'reconnect') { startPage(errorText('reconnect')); return; }
    show(h('section', { class: 'narrow' }, h('h1', {}, 'Couldn’t read your log'), notice(errorText(err.code), 'bad'), h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => begin(source) }, 'Try again'))));
  }
}

function recount() {
  state.history = buildHistory(state.workouts, state.templates);
  // An exercise can be in the log but missing from the list, for example if it was deleted.
  for (const [id, x] of state.history) {
    if (state.templates.has(id)) continue;
    const entry = state.workouts.flatMap((w) => w.exercises).find((e) => e.exercise_template_id === id);
    state.templates.set(id, { id, title: x.title || 'Unnamed exercise', type: guessType(entry), equipment: null, is_custom: true, gone: true });
  }
  state.groups = findGroups([...state.templates.values()].map((t) => ({ ...t, sessions: sessions(t.id).length })));
}
const sessions = (id) => state.history.get(id)?.sessions ?? [];
const titleOf = (id) => state.templates.get(id)?.title ?? 'Unnamed exercise';

function accountBar() {
  bar.replaceChildren(
    h('span', { class: 'who' }, state.source.sample ? 'Sample account' : state.user.username ?? 'Connected'),
    state.source.sample
      ? h('button', { class: 'link', type: 'button', onclick: () => leave() }, 'Leave sample')
      : h('button', { class: 'link', type: 'button', onclick: disconnect }, 'Disconnect'));
}

async function leave() {
  if (state.busy) return;
  state.log?.clear();
  history.replaceState(null, '', '/');
  const s = await status().catch(() => ({ ready: true }));
  startPage(null, s.ready);
}

async function disconnect() {
  if (state.busy) return;
  const open = state.log.all().some((r) => r.jobs.some((j) => ['changed', 'pending'].includes(j.state)));
  const go = async () => {
    try { await state.source.disconnect(); } catch { dialog.close(); show(h('section', { class: 'narrow' }, h('h1', {}, 'Still connected'), notice(errorText('offline'), 'bad'), h('button', { class: 'btn', type: 'button', onclick: listPage }, 'Back'))); return; }
    state.log.clear();
    Object.assign(state, { workouts: [], routines: [], history: new Map(), templates: new Map(), groups: [] });
    dialog.close();
    startPage('Disconnected. Everything SameLift kept in this browser is deleted. To remove its access as well, open Hevy, go to your profile settings and choose “Apps and AI plugins”.');
  };
  const dialog = h('dialog', { onclose: () => dialog.remove() },
    h('h2', {}, 'Disconnect from Hevy?'),
    h('p', {}, open ? 'This deletes your undo list from this browser. Save undo files first if you may want the old names back.' : 'This deletes what SameLift kept in this browser. Your Hevy log is not touched.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn danger', type: 'button', onclick: go }, 'Disconnect'), h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, 'Stay connected')));
  document.body.append(dialog);
  dialog.showModal();
}

// ---------- List of split lifts ----------

const LEVEL = { same: 'Same name', likely: 'Very likely', check: 'Check this one' };

function groupFacts(keepId, copyIds) {
  const metric = metricFor(state.templates.get(keepId)?.type);
  const kept = recordOf(sessions(keepId), metric);
  let hidden = null;
  for (const id of copyIds) {
    const r = recordOf(sessions(id), metric);
    if (r && (!kept || (metric.better === 'low' ? r.value < kept.value : r.value > kept.value)) && (!hidden || (metric.better === 'low' ? r.value < hidden.row.value : r.value > hidden.row.value))) hidden = { row: r, id };
  }
  return { metric, kept, hidden, moving: copyIds.reduce((n, id) => n + sessions(id).length, 0) };
}

function listPage() {
  // Lifts where only skipped workouts are left can't be joined here, so they don't count as split.
  const byHand = [];
  const groups = state.groups.filter((g) => {
    const plan = planMerge({ workouts: state.workouts, routines: state.routines, keepId: g.keep.id, copyIds: g.copies.map((c) => c.exercise.id) });
    if (!plan.jobs.length && plan.skipped.length) byHand.push({ g, plan });
    return plan.jobs.length;
  });
  const wrong = groups.reduce((n, g) => n + groupFacts(g.keep.id, g.copies.map((c) => c.exercise.id)).moving, 0);
  const empty = !state.workouts.length;
  show(
    state.source.sample && notice('This is a made-up account. Join, stop and undo as much as you like: nothing here touches Hevy.'),
    h('section', {},
      h('h1', {}, empty ? 'No workouts here yet' : groups.length ? `${plural(groups.length, 'lift')} ${groups.length === 1 ? 'looks' : 'look'} split` : byHand.length ? 'Nothing left to join' : 'No split lifts found'),
      h('p', { class: 'lead' }, empty
        ? 'SameLift needs at least one saved workout. Log a session in Hevy, then come back.'
        : groups.length
          ? `${plural(wrong, 'logged session')} may be sitting under a second name. SameLift read ${plural(state.workouts.length, 'workout')}.`
          : `SameLift read ${plural(state.workouts.length, 'workout')} and ${plural(state.history.size, 'exercise')}. If you know two that belong together, pick them below.`),
      groups.length ? h('ul', { class: 'cards' }, groups.map(card)) : null,
      byHand.length ? h('details', {}, h('summary', {}, `${plural(byHand.reduce((n, x) => n + x.plan.skipped.length, 0), 'workout')} to change by hand in Hevy`),
        h('ul', { class: 'jobs' }, byHand.flatMap(({ g, plan }) => plan.skipped.map((j) => h('li', {}, `${day(j.date)}, ${j.title}: swap in “${g.keep.title}”. SameLift skipped it because it ${SKIPPED[j.blocked]}.`))))) : null),
    !empty && state.history.size > 1 && manualPicker(),
    undoSection());
}

function card(g) {
  const ids = g.copies.map((c) => c.exercise.id);
  const f = groupFacts(g.keep.id, ids);
  const doubt = ids.some((id) => ['different', 'units'].includes(compareLoads(sessions(g.keep.id), sessions(id)).verdict));
  const worst = doubt ? 'check' : g.copies.map((c) => c.level).sort((a, b) => ['check', 'likely', 'same'].indexOf(a) - ['check', 'likely', 'same'].indexOf(b))[0];
  return h('li', {}, h('button', { class: 'card', type: 'button', onclick: () => detailPage(g.keep.id, ids) },
    h('span', { class: 'card-top' }, h('strong', {}, g.keep.title), h('span', { class: `level ${worst}` }, LEVEL[worst])),
    h('span', { class: 'muted' }, `Also logged as ${g.copies.map((c) => `“${c.exercise.title}”`).join(' and ')}`),
    h('span', { class: 'card-fact' }, doubt ? 'The names match, but the weights don’t' : f.hidden ? `Best under the other name: ${state.fmt.set(f.hidden.row, f.metric)}` : `${plural(f.moving, 'session')} under the other name`)));
}

function manualPicker() {
  const used = [...state.templates.values()].filter((t) => sessions(t.id).length).sort((a, b) => a.title.localeCompare(b.title));
  const opt = (t) => h('option', { value: t.id }, `${t.title} (${plural(sessions(t.id).length, 'session')})`);
  const a = h('select', { id: 'pick-keep' }, h('option', { value: '' }, 'Choose one'), used.map(opt));
  const b = h('select', { id: 'pick-copy', disabled: true }, h('option', { value: '' }, 'Choose the first one first'));
  const go = h('button', { class: 'btn', type: 'button', disabled: true, onclick: () => detailPage(a.value, [b.value]) }, 'Compare them');
  a.addEventListener('change', () => {
    const type = state.templates.get(a.value)?.type;
    const fits = used.filter((t) => t.id !== a.value && t.type === type);
    b.replaceChildren(h('option', { value: '' }, fits.length ? 'Choose one' : 'Nothing else is measured the same way'), ...fits.map(opt));
    b.disabled = !a.value || !fits.length; go.disabled = true;
  });
  b.addEventListener('change', () => { go.disabled = !b.value; });
  return h('section', { class: 'panel' }, h('h2', {}, 'Pick two yourself'),
    h('p', { class: 'muted' }, 'Only exercises measured the same way can be joined, such as weight and reps with weight and reps.'),
    h('div', { class: 'fields' },
      h('label', { htmlFor: 'pick-keep' }, 'Name to keep', a),
      h('label', { htmlFor: 'pick-copy' }, 'Name to replace', b), go));
}

// ---------- One lift ----------

function detailPage(keepId, copyIds) {
  const all = [keepId, ...copyIds];
  const pick = { keep: keepId, on: new Set(copyIds), out: new Set(), joined: false, routines: false };
  const body = h('div', {});
  const slotOf = (id) => Math.min(4, all.indexOf(id) + 1);

  function draw() {
    const on = all.filter((id) => id !== pick.keep && pick.on.has(id));
    const f = groupFacts(pick.keep, on);
    const { metric } = f;
    const plan = planMerge({ workouts: state.workouts, routines: state.routines, keepId: pick.keep, copyIds: on });
    const series = [pick.keep, ...on].map((id) => ({ id, name: titleOf(id), slot: slotOf(id), points: sessions(id).filter((x) => x.value !== null).map((x) => ({ t: x.t, v: x.value * state.fmt.scale(metric.kind), label: state.fmt.set(x, metric) })) }));
    const unit = state.fmt.unit(metric.kind);

    body.replaceChildren(...[
      f.hidden ? h('div', { class: 'reveal' },
        h('div', {}, h('span', { class: 'muted' }, `Best in Hevy as “${titleOf(pick.keep)}”`), h('b', {}, f.kept ? state.fmt.set(f.kept, metric) : 'none yet')),
        h('div', {}, h('span', { class: 'muted' }, `Best as “${titleOf(f.hidden.id)}”, ${day(f.hidden.row.t)}`), h('b', {}, state.fmt.set(f.hidden.row, metric)))) : null,
      h('div', { class: 'split' },
        h('section', { class: 'panel' },
          h('div', { class: 'seg', role: 'group', 'aria-label': 'Chart view' },
            [['Now', false], ['Joined', true]].map(([t, v]) => h('button', { type: 'button', 'aria-pressed': String(pick.joined === v), onclick: () => { pick.joined = v; draw(); } }, t))),
          lineChart({ series, joined: pick.joined, joinedName: titleOf(pick.keep), yLabel: metric.name + (unit ? `, ${unit}` : metric.kind === 'time' ? ', seconds' : ''), format: String }),
          h('details', {}, h('summary', {}, 'Show as a table'), table(series, metric))),
        h('section', { class: 'panel' }, h('h2', {}, 'Which name stays?'), h('div', { class: 'names' }, all.map((id) => nameRow(id))),
          on.map((id) => verdict(id)))),
      actionPanel(plan, on)].filter(Boolean));
  }

  function nameRow(id) {
    const t = state.templates.get(id);
    const list = sessions(id);
    const keep = pick.keep === id;
    const m = keep ? null : compare(state.templates.get(pick.keep), t);
    return h('div', { class: 'name' },
      h('i', { class: `key s${slotOf(id)}` }),
      h('div', {}, h('strong', {}, t.title),
        h('span', { class: 'muted' }, `${t.gone ? 'No longer in your exercise list' : t.is_custom ? 'Your own exercise' : 'Hevy’s exercise'}. ${plural(list.length, 'session')}, ${day(list[0].t)} to ${day(list.at(-1).t)}`),
        m ? h('span', { class: 'muted' }, `${m.reasons.join('. ')}.`) : null,
        h('div', { class: 'choices' },
          h('label', {}, h('input', { type: 'radio', name: 'keep', checked: keep, disabled: Boolean(t.gone), onchange: () => { if (!keep) { pick.on.add(pick.keep); pick.on.delete(id); pick.keep = id; draw(); } } }), ' Keep this name'),
          !keep && all.length > 2 ? h('label', {}, h('input', { type: 'checkbox', checked: pick.on.has(id), onchange: (e) => { if (e.target.checked) pick.on.add(id); else pick.on.delete(id); draw(); } }), ' Join this one') : null)));
  }

  function verdict(id) {
    const r = compareLoads(sessions(pick.keep), sessions(id));
    const pct = r.ratio ? Math.round(Math.abs(1 - r.ratio) * 100) : 0;
    const dir = r.ratio > 1 ? 'heavier' : 'lighter';
    if (r.verdict === 'similar') return notice(`The weights line up. On nearby dates, “${titleOf(id)}” is within ${Math.max(1, pct)}% of the name you’re keeping.`, 'good');
    if (r.verdict === 'roughly') return h('p', { class: 'muted' }, `On nearby dates, “${titleOf(id)}” was about ${pct}% ${dir}. A break or a change in training can do that, and so can another machine.`);
    if (r.verdict === 'different') return notice(`Check first: on nearby dates, “${titleOf(id)}” was about ${pct}% ${dir}. That can be another machine, or weight counted per arm. If so, keep them apart.`, 'warn');
    if (r.verdict === 'units') return notice(`Check first: “${titleOf(id)}” is about 2.2 times ${r.ratio > 1 ? 'heavier' : 'lighter'}. That looks like pounds saved as kilograms. Joining won’t fix the numbers.`, 'warn');
    return h('p', { class: 'muted' }, `“${titleOf(id)}” has too few sessions near the other name to compare weights.`);
  }

  function actionPanel(plan, on) {
    const start = h('button', { class: 'btn primary', type: 'button', onclick: () => join(plan, chosen(), pick, on) });
    const chosen = () => plan.jobs.filter((j) => !pick.out.has(j.id));
    const count = h('p', {});
    const hint = h('p', { class: 'muted' }, 'Choose who can see them, then you can join.');
    const update = () => {
      const n = chosen().length;
      start.disabled = !n || state.privacy === null;
      hint.hidden = !n || state.privacy !== null;
      start.textContent = n ? `Join ${plural(n, 'workout')}` : 'Nothing to join';
      count.textContent = `${plural(n, 'workout')} will change. Only the exercise name changes: sets, weights, notes and dates are sent back as they were.`;
    };
    update();
    const privacy = (v, title, text) => h('label', { class: 'option' }, h('input', { type: 'radio', name: 'privacy', checked: state.privacy === v, onchange: () => { state.privacy = v; update(); } }), h('span', {}, h('strong', {}, title), h('span', { class: 'muted' }, text)));
    if (!on.length) return h('section', { class: 'panel' }, h('p', {}, 'Tick at least one name to join.'));
    return h('section', { class: 'panel action' },
      h('h2', {}, `Join into “${titleOf(pick.keep)}”`),
      count,
      plan.bothInOne ? h('p', { class: 'muted' }, `${plural(plan.bothInOne, 'workout has', 'workouts have')} both names. They’ll show the same exercise twice, with every set kept.`) : null,
      plan.skipped.length ? h('p', { class: 'muted' }, `${plural(plan.skipped.length, 'workout')} will be left alone: ${[...new Set(plan.skipped.map((j) => SKIPPED[j.blocked]))].map((x) => `it ${x}`).join('; ')}. You can change ${plan.skipped.length === 1 ? 'it' : 'them'} by hand in Hevy.`) : null,
      h('details', {}, h('summary', {}, 'See every workout'),
        h('ul', { class: 'jobs' }, plan.jobs.map((j) => h('li', {}, h('label', {}, h('input', { type: 'checkbox', checked: !pick.out.has(j.id), onchange: (e) => { if (e.target.checked) pick.out.delete(j.id); else pick.out.add(j.id); update(); } }), ` ${day(j.date)}, ${j.title}`))),
          plan.skipped.map((j) => h('li', { class: 'muted' }, `Left alone: ${day(j.date)}, ${j.title}`)))),
      plan.routines.length ? h('label', { class: 'option' }, h('input', { type: 'checkbox', checked: pick.routines, onchange: (e) => { pick.routines = e.target.checked; } }),
        h('span', {}, h('strong', {}, `Also update ${plan.routines.map((r) => `“${r.title}”`).join(' and ')}`), h('span', { class: 'muted' }, 'Otherwise your next session from this routine uses the old name again. Hevy doesn’t show apps the note at the top of a routine, so if you have one, copy it first or swap the exercise yourself in Hevy.'))) : null,
      h('fieldset', {}, h('legend', {}, 'Who can see these workouts in Hevy?'),
        h('p', { class: 'muted' }, 'Hevy needs this with every edit but doesn’t tell apps your current setting. Your answer is applied to each workout that changes.'),
        privacy(true, 'Only me', 'Choose this if any of them are private.'),
        privacy(false, 'Not private', 'Your normal Hevy profile settings apply. Choose this if you’ve never hidden these workouts.')),
      hint, h('div', { class: 'actions' }, start, h('button', { class: 'btn', type: 'button', onclick: () => download(`hevy-backup-${new Date().toISOString().slice(0, 10)}.json`, { note: 'A copy of the workouts SameLift was about to edit, as Hevy returned them.', workouts: state.workouts.filter((w) => chosen().some((j) => j.id === w.id)) }) }, 'Save a backup copy')));

  }

  function table(series, metric) {
    const rows = series.flatMap((x) => x.points.map((p) => ({ ...p, name: x.name }))).sort((a, b) => b.t - a.t);
    return h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', metric.name, 'Logged as'].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, day(r.t)), h('td', {}, r.label), h('td', {}, r.name))))));
  }

  draw();
  show(h('button', { class: 'link back', type: 'button', onclick: listPage }, 'All lifts'), h('h1', {}, titleOf(keepId)), h('p', { class: 'lead' }, `Also logged as ${copyIds.map((id) => `“${titleOf(id)}”`).join(' and ')}.`), body);
}

// ---------- Joining and undoing ----------

function progressPage(title, onStop) {
  const label = h('p', { class: 'lead', role: 'status' }, 'Changing one workout first, then checking it.');
  const meter = h('progress', { max: 1, value: 0, 'aria-label': 'Progress' });
  show(h('section', { class: 'narrow' }, h('h1', {}, title), label, meter, h('p', { class: 'muted' }, 'Keep this page open. If it closes, come back and you can undo or carry on.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: (e) => { e.target.disabled = true; e.target.textContent = 'Stopping'; onStop(); } }, 'Stop'))));
  return { step: ({ done, total }) => { meter.max = total; meter.value = done; label.textContent = `${done} of ${total} done`; }, wait: (w) => { if (w) label.textContent = 'Hevy asked us to slow down. Carrying on in 20 seconds.'; } };
}

const warnOnLeave = (e) => { e.preventDefault(); };

async function run(jobs, isPrivate, onRecord, title) {
  const stop = new AbortController();
  const ui = progressPage(title, () => stop.abort());
  state.busy = true;
  window.addEventListener('beforeunload', warnOnLeave);
  try {
    return await runJobs({ jobs, edit: (j) => state.source.edit(j, isPrivate), record: onRecord, onProgress: ui.step, onWait: ui.wait, signal: stop.signal, concurrency: 3 });
  } finally {
    state.busy = false;
    window.removeEventListener('beforeunload', warnOnLeave);
  }
}

function remember(result) {
  for (const { job, item } of result.changed) {
    const list = job.kind === 'workout' ? state.workouts : state.routines;
    const i = list.findIndex((x) => x.id === job.id);
    if (i < 0) continue;
    if (item?.exercises) list[i] = item;
    else for (const { index, to } of job.changes) Object.assign(list[i].exercises[index], { exercise_template_id: to, title: titleOf(to) });
  }
  recount();
}

async function join(plan, jobs, pick, on) {
  const every = [...jobs, ...(pick.routines ? plan.routines : [])];
  const receipt = { id: crypto.randomUUID(), at: Date.now(), userId: state.user.id ?? 'me', keepId: plan.keepId, copyIds: on, keepTitle: titleOf(plan.keepId), copyTitles: on.map(titleOf), isPrivate: state.privacy, jobs: every.map((j) => ({ ...j, state: 'waiting' })) };
  state.log.add(receipt);
  const byId = new Map(receipt.jobs.map((j) => [`${j.kind}:${j.id}`, j]));
  const result = await run(every, state.privacy, (job, s) => { byId.get(`${job.kind}:${job.id}`).state = s; state.log.save(); }, `Joining into “${receipt.keepTitle}”`);
  remember(result);
  donePage(receipt, result);
}

function donePage(receipt, result) {
  const n = result.changed.filter((c) => c.job.kind === 'workout').length;
  const routines = result.changed.length - n;
  const failed = result.failed.length;
  const odd = [...new Set(result.problems.flatMap((p) => p.problems))];
  const copies = receipt.copyIds.map((id) => ({ id, left: sessions(id).length }));
  const inRoutines = (id) => state.routines.filter((r) => r.exercises.some((e) => e.exercise_template_id === id));
  const f = groupFacts(receipt.keepId, []);
  const total = sessions(receipt.keepId).length;
  const series = [{ id: 'k', name: receipt.keepTitle, slot: 1, points: sessions(receipt.keepId).filter((x) => x.value !== null).map((x) => ({ t: x.t, v: x.value * state.fmt.scale(f.metric.kind), label: state.fmt.set(x, f.metric) })) }];
  const unit = state.fmt.unit(f.metric.kind);
  const clean = !odd.length && !failed && !result.stopped;
  show(
    h('h1', {}, clean && copies.every((c) => !c.left) ? `“${receipt.keepTitle}” is one lift again` : clean && n ? `${plural(n, 'workout')} joined into “${receipt.keepTitle}”` : odd.length ? 'Stopped: something else changed' : n ? 'Partly joined' : 'Nothing was joined'),
    odd.length ? notice(odd.includes('not checked')
      ? 'SameLift couldn’t read a workout back after editing it, so it stopped. Open that workout in Hevy to check it, or undo.'
      : `Hevy also changed this: ${odd.join(', ')}. SameLift stopped straight away. Undo puts the exercise name back, but check ${result.problems.length === 1 ? 'this' : 'these'} in Hevy: ${result.problems.map((p) => `${p.job.title}${p.job.date ? `, ${day(p.job.date)}` : ''}`).join('; ')}.`, 'bad') : null,
    failed ? notice(result.failed.some((x) => x.code === 'reconnect') ? errorText('reconnect') : `${plural(failed, 'edit')} didn’t go through. ${errorText(result.failed[0].code === 'refused' ? 'unreachable' : result.failed[0].code)}`, 'bad') : null,
    h('p', { class: 'lead' }, `${plural(n, 'workout')} changed${routines ? ` and ${plural(routines, 'routine')} updated` : ''}.${result.left.length ? ` ${plural(result.left.length, 'edit')} not started.` : ''}${total ? ` This name now has ${plural(total, 'session')}${f.kept ? `, best ${state.fmt.set(f.kept, f.metric)}` : ''}.` : ''}`),
    result.skipped.length ? h('p', { class: 'muted' }, `${plural(result.skipped.length, 'workout')} left alone: ${[...new Set(result.skipped.map((x) => `it ${SKIPPED[x.reason] ?? 'could not be changed safely'}`))].join('; ')}.`) : null,
    n ? h('section', { class: 'panel' }, lineChart({ series, yLabel: f.metric.name + (unit ? `, ${unit}` : ''), format: String })) : null,
    n && !odd.length ? h('section', { class: 'panel' }, h('h2', {}, 'Finish in the Hevy app'), copies.map(({ id, left }) => {
      const r = inRoutines(id);
      if (left || r.length) return h('p', {}, `Don’t delete “${titleOf(id)}” yet. ${[left ? `${plural(left, 'workout')} still ${left === 1 ? 'uses' : 'use'} it` : '', r.length ? `your ${r.map((x) => `“${x.title}”`).join(' and ')} routine still uses it` : ''].filter(Boolean).join(', and ')}. Swap the exercise there first.`);
      return h('p', {}, `“${titleOf(id)}” is empty now. To remove it: Profile, Exercises, “${titleOf(id)}”, the three dots, then delete. Apps can’t delete exercises for you. If you delete it, undo may not work.`);
    })) : null,
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', type: 'button', onclick: listPage }, 'All lifts'),
      result.changed.length || receipt.jobs.some((j) => j.state === 'pending') ? h('button', { class: 'btn', type: 'button', onclick: () => undo(receipt) }, 'Undo') : null,
      result.changed.length ? h('button', { class: 'btn', type: 'button', onclick: () => saveUndo(receipt) }, 'Save undo file') : null),
    !state.log.isDurable() && !state.source.sample ? notice('This browser won’t keep your undo list after you close the page. Save the undo file now.', 'warn') : null);
}

const undoable = (r) => r.jobs.filter((j) => ['changed', 'pending'].includes(j.state));
const saveUndo = (r) => download(`samelift-undo-${r.keepTitle.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.json`, { note: 'Open this file in SameLift to put the old exercise names back.', samelift_undo: { ...r, jobs: undoable(r) } });

async function undo(receipt) {
  const back = undoable(receipt);
  const byId = new Map(back.map((j) => [`${j.kind}:${j.id}`, j]));
  const result = await run(back.map(undoJob), receipt.isPrivate, (job, s) => { if (s === 'changed') { byId.get(`${job.kind}:${job.id}`).state = 'undone'; state.log.save(); } }, 'Putting the old names back');
  // A workout that no longer exists has nothing left to undo.
  for (const x of result.skipped) if (x.reason === 'deleted') byId.get(`${x.job.kind}:${x.job.id}`).state = 'gone';
  state.log.save();
  remember(result);
  const left = undoable(receipt).length;
  show(h('section', { class: 'narrow' }, h('h1', {}, left ? 'Partly undone' : 'Undone'),
    h('p', { class: 'lead' }, `${plural(result.changed.length, 'item')} back under ${result.changed.length === 1 ? 'its' : 'their'} old name.${left ? ` ${plural(left, 'item')} still to go.` : ''}`),
    result.skipped.length ? notice(`${plural(result.skipped.length, 'item')} couldn’t be undone because ${[...new Set(result.skipped.map((x) => `it ${SKIPPED[x.reason] ?? 'changed'}`))].join('; ')}: ${result.skipped.map((x) => x.job.title).join(', ')}.`, 'warn') : null,
    result.failed.length ? notice(`${plural(result.failed.length, 'edit')} didn’t go through. If you deleted the old exercise in Hevy, its name can’t come back. Otherwise try again in a minute.`, 'bad') : null,
    result.problems.length ? notice(`Something else changed too: ${[...new Set(result.problems.flatMap((p) => p.problems))].join(', ')}. Check ${result.problems.map((p) => p.job.title).join(', ')} in Hevy.`, 'bad') : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: listPage }, 'All lifts'), left ? h('button', { class: 'btn', type: 'button', onclick: () => undo(receipt) }, 'Try the rest again') : null)));
}

function undoSection() {
  const list = state.log.all().filter((r) => undoable(r).length);
  const message = h('div', {});
  const file = h('input', { type: 'file', accept: 'application/json,.json', id: 'undo-file', class: 'sr', onchange: async () => {
    const f = file.files[0];
    if (!f) return;
    const r = f.size < 5e6 ? parseUndoFile(await f.text()) : null;
    file.value = '';
    if (!r) { message.replaceChildren(notice('That isn’t a SameLift undo file, or it’s damaged.', 'bad')); return; }
    if (r.userId !== (state.user.id ?? 'me')) { message.replaceChildren(notice('That undo file belongs to a different Hevy account.', 'bad')); return; }
    r.jobs.forEach((j) => { j.state = 'changed'; });
    undo(r);
  } });
  return h('section', { class: 'panel quiet' }, h('h2', {}, 'Undo'),
    list.length ? h('ul', { class: 'log' }, list.map((r) => h('li', {}, h('span', {}, h('strong', {}, r.keepTitle), h('span', { class: 'muted' }, `Joined ${r.copyTitles.map((t) => `“${t}”`).join(' and ')}, ${plural(undoable(r).length, 'item')}, ${day(r.at)}`)),
      h('span', { class: 'actions' }, h('button', { class: 'btn small', type: 'button', onclick: () => undo(r) }, 'Undo'), h('button', { class: 'btn small', type: 'button', onclick: () => saveUndo(r) }, 'Save undo file')))))
      : h('p', { class: 'muted' }, 'Lifts you join will be listed here, so you can put the old names back.'),
    h('label', { class: 'link', htmlFor: 'undo-file' }, 'Open an undo file'), file, message);
}

// ---------- Go ----------

const query = new URLSearchParams(location.search);
if (query.has('sample')) begin(sampleSource());
else {
  const s = await status().catch(() => ({ ready: false, connected: false, problem: 'no_server' }));
  if (query.size) history.replaceState(null, '', '/');
  if (s.connected && !query.get('problem')) begin(hevySource());
  else startPage(PROBLEMS[query.get('problem') ?? s.problem], s.ready);
}
