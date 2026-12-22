// Lecture d'une capture « Handlings » sur l'appareil : aucune image n'est envoyée.
import { normReg } from './engine.js';
const here = p => new URL('vendor/ocr/' + p, document.baseURI).href;
let W = null;
async function worker() {
  return W ||= (async () => {
    const m = await import(here('tesseract.esm.min.js')), T = m.default || m;
    return T.createWorker('eng', 1, { workerPath: here('worker.min.js'), corePath: here('tesseract-core-simd-lstm.wasm.js'), langPath: here('').replace(/\/$/, ''), gzip: false, workerBlobURL: false });
  })().catch(e => { W = null; throw e; });
}
const words = d => (d.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words.map(w => ({ t: w.text, c: w.confidence, x: w.bbox.x0, y: w.bbox.y0, X: w.bbox.x1, Y: w.bbox.y1 })))));

/** Découpe une case et la remet en noir sur blanc, quel que soit son fond. */
function cell(img, x, y, X, Y, k = 2) {
  x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y)); X = Math.min(img.width, Math.round(X)); Y = Math.min(img.height, Math.round(Y)); const w = X - x, h = Y - y; if (w < 8 || h < 8) return null;
  const c = document.createElement('canvas'); c.width = w * k + 40; c.height = h * k + 40; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  const a = img.getContext('2d').getImageData(x, y, w, h), d = a.data, H = new Map();
  for (let i = 0; i < d.length; i += 16) { const q = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4; H.set(q, (H.get(q) || 0) + 1); }
  const b = [...H].sort((p, q) => q[1] - p[1])[0][0], bg = [(b >> 8) * 16 + 8, (b >> 4 & 15) * 16 + 8, (b & 15) * 16 + 8], lum = (r, v, u) => .3 * r + .59 * v + .11 * u, L = lum(...bg);
  const q = new Float32Array(w * h); let mx = 40; for (let i = 0; i < q.length; i++) { q[i] = Math.max(0, L - lum(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])); if (q[i] > mx) mx = q[i]; }
  for (let i = 0; i < q.length; i++) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255 - Math.min(255, q[i] / mx * 262);
  const t = document.createElement('canvas'); t.width = w; t.height = h; t.getContext('2d').putImageData(a, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(t, 20, 20, w * k, h * k); return c;
}
/** Bandes de texte d'une case, contraste égalisé localement (le gris clair devient lisible). */
function lines(c, min) {
  if (!c) return []; const W = c.width, d = c.getContext('2d').getImageData(0, 0, W, c.height).data, out = []; let a = -1;
  for (let y = 0; y <= c.height; y++) { let n = 0; if (y < c.height) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4] < 205) n++; if (n > 1 && a < 0) a = y; if (n <= 1 && a >= 0) { if (y - a >= min) out.push([a, y]); a = -1; } }
  return out.map(([a, b]) => {
    const h = b - a, o = document.createElement('canvas'); o.width = W; o.height = h + 28; const g = o.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, o.height);
    const im = c.getContext('2d').getImageData(0, a, W, h), e = im.data, dk = new Float32Array(W), R = 16; for (let x = 0; x < W; x++) for (let y = 0; y < h; y++) dk[x] = Math.max(dk[x], 255 - e[(y * W + x) * 4]);
    for (let x = 0; x < W; x++) { let m = 0; for (let u = Math.max(0, x - R); u <= Math.min(W - 1, x + R); u++) m = Math.max(m, dk[u]); const k = m > 45 ? 255 / m : 1; for (let y = 0; y < h; y++) { const q = (y * W + x) * 4; e[q] = e[q + 1] = e[q + 2] = 255 - Math.min(255, (255 - e[q]) * k); } }
    g.putImageData(im, 0, 14); return o;
  });
}
const zoom = (o, k) => { const c = document.createElement('canvas'); c.width = Math.round(o.width * k); c.height = Math.round(o.height * k); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(o, 0, 0, c.width, c.height); return c; };
/** Lit les lignes. La première, si un motif est donné, est lue à deux tailles, puis trois en cas de désaccord. */
async function text(w, c, min, list, ok) {
  const l = []; let sure = true;
  for (const [i, o] of lines(c, min).entries()) {
    await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: i ? '' : list || '' }); const rd = async k => (await w.recognize(k === 1 ? o : zoom(o, k), {}, { text: true })).data.text.trim();
    let t = await rd(1);
    if (!i && ok) { const v = [t, await rd(.7)], good = x => ok.test(x); if (v[0] !== v[1] || !good(v[0])) { v.push(await rd(1.35), await rd(.55)); const n = {}; for (const x of v.filter(good)) n[x] = (n[x] || 0) + 1; const b = Object.entries(n).sort((p, q) => q[1] - p[1]); t = b[0]?.[0] ?? v[0]; sure = !!b[0] && b[0][1] > 1 && b[0][1] > (b[1]?.[1] || 0); } }
    if (t) l.push(t);
  }
  return { l, sure };
}

// --- Icônes : empreintes 12×12 --------------------------------------------------
/** Icônes déjà comprises. Les autres sont nommées par l'utilisateur, une seule fois. */
export const KNOWN = [{ sig: '000550044000000750055000001874476000007999999600009999999700009999999700009999999700008999999700001899998100000189981000000059950000000059950000', name: 'GPU' }, { sig: '100499302554860054028999995000089999799600299999189950199994018960688730001516910000000068960000000681285000006710018600068100002850061000000261', name: 'Vaisselle' }];
export const sameIcon = (list, sig) => { const b = list.map(q => [far(q.sig, sig), q]).sort((p, q) => p[0] - q[0])[0]; return b && b[0] < .13 ? b[1] : null; };
function sign(img, x, y, s, hue) {
  const d = img.getContext('2d').getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(s)), Math.max(1, Math.round(s))), n = d.width, o = new Float32Array(144), N = new Float32Array(144);
  for (let j = 0; j < d.height; j++) for (let i = 0; i < n; i++) { const p = (j * n + i) * 4, k = Math.floor(j * 12 / d.height) * 12 + Math.floor(i * 12 / n); N[k]++; if (hue(d.data[p], d.data[p + 1], d.data[p + 2])) o[k]++; }
  return [...o].map((v, k) => Math.min(9, Math.round(v / N[k] * 9))).join('');
}
const RED = (r, g, b) => r > 170 && g < 110 && b < 110, GRN = (r, g, b) => g > 100 && r < 130 && b < 130 && g - r > 40;
const far = (a, b) => { let s = 0; for (let i = 0; i < 144; i++) s += Math.abs(a[i] - b[i]); return s / 1296; };
function icons(img, x, y, X, Y, s, hue) {
  x = Math.round(x); y = Math.max(0, Math.round(y)); const w = Math.round(X) - x, h = Math.min(img.height, Math.round(Y)) - y; if (w < 5 || h < 5) return [];
  const d = img.getContext('2d').getImageData(x, y, w, h).data, m = new Uint8Array(w * h), R = Math.max(2, Math.round(s * .13)), out = [];
  for (let i = 0; i < w * h; i++) m[i] = hue(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) ? 1 : 0;
  const seen = new Uint8Array(w * h);                                                    // composantes, en sautant les petits vides
  for (let i = 0; i < w * h; i++) {
    if (!m[i] || seen[i]) continue; const st = [i]; seen[i] = 1; let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0;
    while (st.length) { const p = st.pop(), a = p % w, b = (p - a) / w; n++; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
      for (let v = -R; v <= R; v += 1) for (let u = -R; u <= R; u += 1) { const A = a + u, B = b + v; if (A < 0 || B < 0 || A >= w || B >= h) continue; const q = B * w + A; if (m[q] && !seen[q]) { seen[q] = 1; st.push(q); } } }
    const W = x1 - x0 + 1, H = y1 - y0 + 1; if (Math.max(W, H) < s * .75 || n < s * s * .08) continue;          // pastille de nombre
    const badge = H > s * 1.18, X0 = x + x0, Y0 = y + (badge ? y1 - s + 1 : y0), sw = badge ? Math.min(W, s) : W, sh = badge ? s : H, S = Math.max(sw, sh);
    out.push({ x: X0 - (S - sw) / 2, y: Y0 - (S - sh) / 2, s: S, sig: sign(img, X0 - (S - sw) / 2, Y0 - (S - sh) / 2, S, hue), cut: y + y1 >= img.height - 2 });
  }
  return out.sort((a, b) => a.y - b.y > s * .6 ? 1 : b.y - a.y > s * .6 ? -1 : a.x - b.x);
}

// --- Texte → valeurs --------------------------------------------------------------
const LET = { 0: 'O', 1: 'I', 5: 'S', 8: 'B', 6: 'G', 2: 'Z' }, letters = s => s.replace(/\d/g, c => LET[c] || c);
export function fixReg(s) {
  s = s.toUpperCase().replace(/[^A-Z0-9-]/g, ''); if (/^N[\dOIS]/.test(s)) return 'N' + s.slice(1).replace(/[OQ]/g, '0').replace(/I/g, '1');
  const r = normReg(s), i = r.indexOf('-'); return i > 0 && !/^(B|HL|JA|RA|EW|UP|UR|HS|XA|XB|XC|4K|PP|PR|PT|PS|LV|CC|YV|HK)-/.test(r) ? r.slice(0, i + 1) + letters(r.slice(i + 1)) : r;
}
const DAY = /(\d{1,2})\s*([A-Za-z]{3})\s*(\d{1,2})[:.;]?(\d{2})\s*([A4]?)/, MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function when(l, year) { const m = DAY.exec(l.join(' ')); if (!m) return null; const k = MON.indexOf(m[2].toLowerCase()); if (k < 0 || +m[3] > 23 || +m[4] > 59 || +m[1] > 31) return null; return { k, s: `-${String(k + 1).padStart(2, '0')}-${m[1].padStart(2, '0')} ${m[3].padStart(2, '0')}:${m[4]}`, real: !!m[5], year }; }
const dated = (w, base) => !w ? '' : (base.y + (w.k - base.m > 6 ? -1 : base.m - w.k > 6 ? 1 : 0)) + w.s;
const n0 = q => /\d\/\d/.test(q.l.join(''));
const icao = l => { const m = /^[A-Z0-9)\]|]{4}$/.exec((l[0] || '').toUpperCase().split(/\s/)[0]); return m ? letters(m[0]).replace(/[)\]|]/g, 'J') : ''; };

/** canvas → {vols, icons:[{id|null, url}], total} ; lève une erreur si le tableau n'est pas reconnu. */
export async function readTable(img, step = () => {}) {
  const w = await worker(); await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' });
  const { data } = await w.recognize(img, {}, { blocks: true }), q = words(data), hd = n => q.filter(x => x.t === n);
  const D = hd('Departure')[0], row = D && q.filter(x => Math.abs(x.y - D.y) < 20 * img.width / 2576 + 6), g = n => row?.filter(x => x.t === n), A = g('Arrival')?.[0], H = g('Handling')?.[0], P = g('Position')?.[0], F = g('From')?.[0], X = g('Pax')?.[0], N = g('Done')?.[0], to = g('To') || [], TD = to.find(x => x.x > D?.X && (!N || x.x < N.x)), TO = to.find(x => X && x.x > X.X);
  if (!A || !D || !H || !F || !X || !TO) throw Error('Tableau non reconnu. Il faut voir la ligne de titres, de « Handling » à « To ».');
  const k = (D.x - A.x) / 279, top = D.Y + 12 * k, dt = /(\d{1,2})-([A-Z][a-z]{2})-(\d{4})/.exec(q.map(x => x.t).join(' ')), td = new Date(), base = dt ? { y: +dt[3], m: MON.indexOf(dt[2].toLowerCase()) } : { y: td.getFullYear(), m: td.getMonth() };
  // Lignes : la case colorée de la colonne Handling, sinon une date isolée
  const sx = Math.round(H.x + 4 * k), sw = Math.round(A.x - 14 * k) - sx, strip = img.getContext('2d').getImageData(sx, 0, sw, img.height).data, sat = y => { let n = 0; for (let x = 0; x < sw; x += 3) { const i = (y * sw + x) * 4; if (Math.max(strip[i], strip[i + 1], strip[i + 2]) - Math.min(strip[i], strip[i + 1], strip[i + 2]) > 60) n++; } return n / (sw / 3) > .12; }, rows = []; let s = -1;
  for (let y = Math.round(top); y <= img.height; y++) { const on = y < img.height && sat(y); if (on && s < 0) s = y; if (!on && s >= 0) { const p = rows[rows.length - 1]; if (p && s - p.Y < 9 * k) { p.Y = y; p.cut = y >= img.height - 1; } else if (y - s > 8 * k) rows.push({ y: s, Y: y, cut: y >= img.height - 1 }); s = -1; } }
  for (const x of q.filter(x => /^\d\d:\d\d/.test(x.t) && x.y > top && (Math.abs(x.X - D.x - 205 * k) < 40 * k || Math.abs(x.X - A.x - 205 * k) < 40 * k))) if (!rows.some(r => x.y > r.y - 12 * k && x.Y < r.Y + 12 * k)) rows.push({ y: x.y - 45 * k, Y: x.Y + 65 * k, cut: x.Y + 40 * k > img.height });
  rows.sort((a, b) => a.y - b.y); const vols = [], seen = [], s0 = 54 * k;
  const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', D9 = '0123456789', mn = 20 * k, cuts = [];
  for (const [i, r] of rows.entries()) {
    step(i + 1, rows.length); const mid = (r.y + r.Y) / 2, y0 = Math.max(top, i ? (rows[i - 1].Y + r.y) / 2 + 3 : r.y - 6 * k), y1 = Math.min(img.height, i < rows.length - 1 ? (r.Y + rows[i + 1].y) / 2 - 3 : r.Y + 10 * k), at = (x, X) => cell(img, x, y0, X, y1);
    
    const DT = /^\d{1,2} ?[A-Z][a-z]{2} ?\d{2}:\d{2} ?A?$/, C4 = /^[A-Z]{4}$/;
    const h = await text(w, cell(img, H.x + 1, r.y + 2, A.x - 8 * k, r.Y - 2), mn, AZ + D9 + '- ', /^[A-Z0-9-]{4,8} [A-Z0-9]{3,4}$/), tok = (h.l[0] || '').toUpperCase().split(/\s+/).filter(Boolean), ty = tok.length > 1 ? tok.pop() : '', first = [tok.join(''), ty];
    const a = await text(w, at(A.x - 5 * k, D.x - 8 * k), mn, '', DT), d = await text(w, at(D.x - 5 * k, (TD?.x ?? D.x + 279 * k) - 8 * k), mn, '', DT), f = await text(w, at(F.x - 5 * k, X.x - 6 * k), mn, AZ, C4), o = await text(w, at(TO.x - 5 * k, Math.min(img.width, TO.x + 152 * k)), mn, AZ, C4), px = await text(w, at(X.x - 5 * k, X.x + 110 * k), mn, D9 + '/', /^\d{1,3}\/\d{1,3}$/), ps = P ? await text(w, at(P.x - 4 * k, F.x - 8 * k), mn) : { l: [] };
    const wa = when(a.l, base.y), wd = when(d.l, base.y), n = /(\d{1,3})\s*\/\s*(\d{1,3})/.exec(px.l.join(' ')), st = h.l.slice(1).join(' '), cs = h.l.slice(1).find(l => /\d/.test(l) && /^[A-Z0-9/ ]+$/.test(l)), ic = [], v = { reg: first[0] ? fixReg(first[0]) : '', type: (first[1] || '').replace(/[^A-Z0-9]/g, '').slice(0, 4), cs: cs || '', sta: dated(wa, base), std: dated(wd, base), arrived: !!wa?.real || /arrival completed|on ground/i.test(st), cancelled: /cancel/i.test(st), from: r.cut ? '' : icao(f.l), to: r.cut ? '' : icao(o.l), paxIn: n && !r.cut ? +n[1] : null, paxOut: n && !r.cut ? +n[2] : null, stand: (ps.l[0] || '').replace(/[^A-Z0-9/ -]/gi, '').replace(/[\s/]+$/, '').slice(0, 12), services: [], ic, doubt: [] };
    if (r.cut && !(wa && wd && a.sure && d.sure)) { if (v.reg) cuts.push(v.reg); continue; }   // ligne coupée en bas : à reprendre
    for (const [n, q, val] of [['reg', h, first[1]], ['sta', a, wa], ['std', d, wd], ['from', f, v.from], ['to', o, v.to], ['pax', px, n0(px)]]) if (q.l.length && (!q.sure || !val)) v.doubt.push(n);
    for (const [x, X, hue, done] of [[(TD?.x ?? D.x + 279 * k) - 4 * k, (N?.x ?? D.x + 632 * k) - 10 * k, RED, false], [(N?.x ?? D.x + 632 * k) - 4 * k, (P?.x ?? F.x) - 6 * k, GRN, true]]) for (const z of icons(img, x, y0, X, y1, s0, hue)) {
      if (z.cut) continue; const o = sameIcon(seen, z.sig); ic.push({ done, sig: o?.sig || z.sig });
      if (!o) { const c = document.createElement('canvas'); c.width = c.height = 48; c.getContext('2d').drawImage(img, z.x, z.y, z.s, z.s, 2, 2, 44, 44); seen.push({ sig: z.sig, url: c.toDataURL() }); }
    }
    vols.push(v);
  }
  if (!vols.length) throw Error(cuts.length ? 'La seule ligne visible est coupée. Refais la capture plus bas.' : 'Aucun avion lu sur cette capture.');
  const m = /(\d+)\s+handlings/i.exec(q.map(x => x.t).join(' ')); return { vols, cuts, icons: seen, total: m ? +m[1] : null };
}
/** Dessine un fichier image dans un canvas lisible. */
export async function toCanvas(file) { const b = await createImageBitmap(file), k = b.width < 1500 ? 2 : b.width > 3200 ? 3200 / b.width : 1, c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height); return c; }
