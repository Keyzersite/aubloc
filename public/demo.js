// Trafic fictif pour la démo et les tests. Aucune donnée réelle.
import * as E from './engine.js';
const M = 60000, lerp = (a, b, k) => a + (b - a) * k;
/** Fabrique un vol : roulage, croisière, finale 25, roulage, parking, puis départ. */
export function flight({ from, t0, out, hold = 0, stand = [48.9592, 2.4405], hex = 'demo01', reg = 'F-TEST', type = 'GLF6', cruise = 430, cs = '', to = [46.2381, 6.109], level = 36000 }) {
  const P = [], r = E.RUNWAYS[1], push = (t, la, lo, alt, gs, g) => P.push([t, la, lo, alt, gs, g]);
  let t = t0; const go = (la, lo, alt, gs, g) => { const p = P[P.length - 1]; const d = E.dist(p[1], p[2], la, lo); t += d / ((p[4] + gs) / 2 * .5144) * 1000; push(t, la, lo, alt, gs, g); };
  push(t, from[0], from[1], from[2], 0, true); t += 8 * M; push(t, from[0], from[1], from[2], 0, true); t += 15000; push(t, from[0] + .001, from[1], from[2], 12, true);
  go(from[0] + .004, from[1], from[2], 60, true); go(from[0] + .012, from[1], from[2], 135, true); const T = { off: t };
  push(t += 1000, from[0] + .0125, from[1], from[2] + 90, 140, false);
  const br = E.bearing(r.la, r.lo, r.lb, r.lob) * Math.PI / 180, fin = nm => [r.lb + Math.cos(br) * nm / 60, r.lob + Math.sin(br) * nm / 60 / Math.cos(r.lb * Math.PI / 180)];
  const a = fin(14), D = E.dist(from[0], from[1], ...a) / E.NM, mid = k => [lerp(from[0] + .0125, a[0], k), lerp(from[1], a[1], k)];
  const up = Math.min(.35, 90 / D), dn = Math.max(.6, 1 - 95 / D), top = Math.min(level, D * 180);
  go(...mid(up * .15), top * .25, 290); go(...mid(up), top, cruise); go(...mid(dn), top, cruise); go(...mid(lerp(dn, 1, .55)), Math.min(11000, top * .5), 300); go(...a, 4200, 210); go(...fin(6), 2200, 160); go(...fin(1), 540, 135);
  go(lerp(r.lb, r.la, .1), lerp(r.lob, r.lo, .1), 218, 128, true); P[P.length - 1][5] = true; T.land = t;
  go(lerp(r.lb, r.la, .55), lerp(r.lob, r.lo, .55), 218, 30, true); go(48.9676, 2.4367, 218, 14, true);
  if (hold) { push(t += 4000, 48.9674, 2.4368, 218, 0, true); push(t += hold, 48.9674, 2.4368, 218, 0, true); push(t += 5000, 48.9672, 2.4369, 218, 12, true); }
  go(48.9628, 2.4388, 218, 14, true); go(stand[0], stand[1], 218, 6, true); push(t += 1500, stand[0], stand[1], 218, 0, true); T.bloc = t;
  if (out) {
    T.out = t = Math.max(out, t + 20 * M); push(t, ...stand, 218, 0, true); push(t += 8000, stand[0] + .0002, stand[1], 218, 10, true); go(48.9628, 2.4388, 218, 14, true); go(48.9732, 2.4578, 218, 12, true); push(t += 40000, 48.9732, 2.4578, 218, 0, true); push(t += 5000, r.lb, r.lob, 218, 25, true);
    go(lerp(r.lb, r.la, .5), lerp(r.lob, r.lo, .5), 218, 140, true); T.gone = t; push(t += 1000, lerp(r.lb, r.la, .52), lerp(r.lob, r.lo, .52), 330, 145, false); go(48.95, 2.33, 4000, 230); go(48.8, 2.3, 9000, 300); go(lerp(48.8, to[0], .5), lerp(2.3, to[1], .5), 33000, cruise); go(...to, 9000, 300);
  }
  const end = t + (out ? 0 : 6 * 3600000);
  return {
    T, start: t0, end, hex, reg,
    at(n) {
      if (n < t0 || (out && n > t)) return null;
      let i = P.findIndex(p => p[0] > n); const q = i < 0 ? P[P.length - 1] : P[i], p = i < 0 ? q : P[i - 1] || q, k = q === p ? 1 : (n - p[0]) / (q[0] - p[0]);
      const g = p[5] && (q[5] || k < .5) || (q === p && p[5]) || (q[5] && p[5] !== true && false), alt = lerp(p[3], q[3], k);
      return { hex, reg, type, cs, sq: '1000', lat: lerp(p[1], q[1], k), lon: lerp(p[2], q[2], k), alt: g ? 0 : Math.round(alt / 25) * 25, ground: !!g, gs: Math.round(lerp(p[4], q[4], k)), trk: q === p ? 250 : E.dist(p[1], p[2], q[1], q[2]) < 3 ? 250 : E.bearing(p[1], p[2], q[1], q[2]), vs: g ? 0 : Math.round((q[3] - p[3]) / Math.max(.02, (q[0] - p[0]) / M)), t: n, src: 'demo' };
    },
  };
}
