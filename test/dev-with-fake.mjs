// Runs the real server against the fake Hevy, so the whole sign-in and join can be tried locally.
import { startFakeHevy } from './fake-hevy.mjs';
import { startServer } from '../server.js';
import { sampleAccount, C } from '../public/js/core/samples.js';

const [, , kind = 'full', portText = '8790'] = process.argv;
const port = Number(portText);
const acc = sampleAccount();
acc.user.id = 'fake-user-1';
if (kind === 'lbs') acc.user.weight_unit = 'lbs';
if (kind === 'empty') { acc.workouts = []; acc.routines = []; }
if (kind === 'one') acc.workouts = acc.workouts.slice(0, 1);
if (kind === 'big') acc.workouts = Array.from({ length: 12 }, (_, k) => acc.workouts.map((w) => ({ ...structuredClone(w), id: w.id.replace(/^5a3b1e00/, `5a3b1e${String(k).padStart(2, '0')}`), start_time: new Date(Date.parse(w.start_time) - k * 420 * 86400000).toISOString() }))).flat();
if (kind === 'names') { const t = acc.templates.find((x) => x.id === C.bench); t.title = '<img src=x onerror=alert(1)> Bench Press Barbell '; acc.workouts.forEach((w) => w.exercises.forEach((e) => { if (e.exercise_template_id === C.bench) e.title = t.title; })); }
if (kind === 'surprise') acc.workouts.forEach((w) => { w.routine_id ??= acc.routines[0].id; });
const hevy = await startFakeHevy(acc, { port: port + 1, delayMs: 15, unlinksRoutine: kind === 'surprise', expiresIn: kind === 'expiry' ? 3 : 3600 });
const env = { HEVY_CLIENT_ID: 'test-client', HEVY_CLIENT_SECRET: 'test-secret', SESSION_KEY: 'local-test-only-'.repeat(3), HEVY_API_BASE: hevy.url, HEVY_SITE_BASE: hevy.url, APP_URL: `http://localhost:${port}` };
await startServer(env, { port, host: 'localhost' });
console.log(`SameLift with a fake Hevy (${kind}) at ${env.APP_URL}`);
