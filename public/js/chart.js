import { h, s, day, month } from './dom.js';

const niceStep = (span, count) => { const raw = span / count; const p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw) ?? raw; };

/**
 * series: [{ id, name, slot, points: [{ t, v, label }] }], slot 1 to 4 (4 is grey).
 * joined draws all points as one line in the first series' colour.
 */
export function lineChart({ series, joined = false, joinedName = '', yLabel, format, height = 260, quiet = false }) {
  const box = h('div', { class: 'chart' });
  const live = series.filter((x) => x.points.length);
  const drawn = joined ? [{ id: 'joined', name: joinedName, slot: 1, points: live.flatMap((x) => x.points).sort((a, b) => a.t - b.t) }] : live;
  const all = drawn.flatMap((x) => x.points.map((p) => ({ ...p, name: x.name, slot: x.slot }))).sort((a, b) => a.t - b.t);
  if (!all.length) { box.append(h('p', { class: 'muted' }, 'No sets with numbers to draw yet.')); return box; }
  const tip = h('div', { class: 'tip', hidden: true });

  function draw(width) {
    const M = { l: 46, r: 14, t: 14, b: 26 };
    let lo = Math.min(...all.map((p) => p.v)); let hi = Math.max(...all.map((p) => p.v));
    if (hi === lo) { hi += 1; lo = Math.max(0, lo - 1); }
    const step = niceStep(hi - lo, 4);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    let t0 = all[0].t; let t1 = all.at(-1).t;
    if (t0 === t1) { t0 -= 86400000; t1 += 86400000; }
    const x = (t) => M.l + ((t - t0) / (t1 - t0)) * (width - M.l - M.r);
    const y = (v) => M.t + (1 - (v - lo) / (hi - lo)) * (height - M.t - M.b);
    const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': `${yLabel} over time. ${drawn.map((d) => `${d.name}: ${d.points.length} sessions`).join('. ')}.` });
    for (let v = lo; v <= hi + step / 1000; v += step) {
      svg.append(s('line', { class: 'grid', x1: M.l, x2: width - M.r, y1: y(v), y2: y(v) }), s('text', { class: 'tick', x: M.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, String(Number(v.toFixed(2)))));
    }
    const ticks = width < 480 ? 3 : 5;
    for (let i = 0; i < ticks; i++) {
      const t = t0 + ((t1 - t0) * i) / (ticks - 1);
      svg.append(s('text', { class: 'tick', x: x(t), y: height - 6, 'text-anchor': i === 0 ? 'start' : i === ticks - 1 ? 'end' : 'middle' }, month(t)));
    }
    for (const d of drawn) {
      svg.append(s('path', { class: `line s${d.slot}`, d: d.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('') }));
      const e = d.points.at(-1);
      svg.append(s('circle', { class: `dot s${d.slot}`, cx: x(e.t), cy: y(e.v), r: 4.5 }));
    }
    if (!quiet) {
      const hair = s('line', { class: 'hair', y1: M.t, y2: height - M.b, visibility: 'hidden' });
      const mark = s('circle', { class: 'dot', r: 5, visibility: 'hidden' });
      svg.append(hair, mark);
      svg.setAttribute('tabindex', '0');
      let at = -1;
      const show = (i) => {
        at = i; const p = all[i];
        hair.setAttribute('x1', x(p.t)); hair.setAttribute('x2', x(p.t)); hair.setAttribute('visibility', 'visible');
        mark.setAttribute('cx', x(p.t)); mark.setAttribute('cy', y(p.v)); mark.setAttribute('class', `dot s${p.slot}`); mark.setAttribute('visibility', 'visible');
        tip.replaceChildren(h('strong', {}, p.label ?? format(p.v)), h('span', {}, h('i', { class: `key s${p.slot}` }), p.name), h('span', {}, day(p.t)));
        tip.hidden = false;
        const w = tip.offsetWidth;
        tip.style.left = `${Math.max(0, Math.min(width - w, x(p.t) - w / 2))}px`;
        tip.style.top = `${y(p.v) > height / 2 ? 0 : height - tip.offsetHeight - 30}px`;
      };
      const hide = () => { at = -1; tip.hidden = true; hair.setAttribute('visibility', 'hidden'); mark.setAttribute('visibility', 'hidden'); };
      svg.addEventListener('pointermove', (e) => {
        const px = e.clientX - svg.getBoundingClientRect().left;
        let best = 0; all.forEach((p, i) => { if (Math.abs(x(p.t) - px) < Math.abs(x(all[best].t) - px)) best = i; });
        show(best);
      });
      svg.addEventListener('pointerleave', hide);
      svg.addEventListener('blur', hide);
      svg.addEventListener('focus', () => { if (at < 0 && svg.matches(':focus-visible')) show(all.length - 1); });
      svg.addEventListener('keydown', (e) => {
        const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (d) { e.preventDefault(); show(Math.max(0, Math.min(all.length - 1, (at < 0 ? all.length : at) + d))); }
      });
    }
    return svg;
  }

  const legend = drawn.length > 1 ? h('ul', { class: 'legend' }, drawn.map((d) => h('li', {}, h('i', { class: `key s${d.slot}` }), d.name))) : null;
  const holder = h('div', { class: 'plot' });
  box.append(h('p', { class: 'axis-name' }, yLabel), ...(legend ? [legend] : []), holder);
  let last = 0;
  new ResizeObserver(([entry]) => {
    const w = Math.round(entry.contentRect.width);
    if (w && w !== last) { last = w; tip.hidden = true; holder.replaceChildren(draw(w), tip); }
  }).observe(holder);
  return box;
}
