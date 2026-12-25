import { LB } from './core/stats.js';
const trim = (n, d = 1) => Number(n.toFixed(d)).toLocaleString('en', { maximumFractionDigits: d });

export function formatter(user) {
  const lb = user?.weight_unit === 'lbs';
  const mi = user?.distance_unit === 'miles';
  const scale = { weight: lb ? 1 / LB : 1, distance: mi ? 1 / 1609.344 : 1 / 1000, reps: 1, time: 1 };
  const unit = { weight: lb ? 'lb' : 'kg', distance: mi ? 'mi' : 'km', reps: 'reps', time: '' };
  const text = (v, kind) => {
    if (v === null || v === undefined) return 'none';
    if (kind === 'time') { const sec = Math.round(v); return sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} min` : `${sec} s`; }
    return `${trim(v * scale[kind], kind === 'distance' ? 2 : 1)} ${unit[kind]}`;
  };
  return { scale: (kind) => scale[kind] ?? 1, unit: (kind) => unit[kind] ?? '', text, set: (row, metric) => text(row.value, metric.kind) + (metric.kind === 'weight' && row.reps ? ` × ${row.reps}` : '') };
}
