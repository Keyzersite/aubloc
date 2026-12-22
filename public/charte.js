// Carte VAC ou de stationnement : fichier choisi par l'utilisateur, calé sur deux repères, gardé sur l'appareil.
const P = L.CRS.EPSG3857;
/** Transformation (échelle, rotation, translation) à partir de deux couples pixel → position. */
export function fit(p, g) {
  const [w1, w2] = g.map(q => P.project(L.latLng(q[0], q[1]))), zx = p[1][0] - p[0][0], zy = -(p[1][1] - p[0][1]), n = zx * zx + zy * zy;
  if (n < 400) return null;
  const dx = w2.x - w1.x, dy = w2.y - w1.y, ar = (dx * zx + dy * zy) / n, ai = (dy * zx - dx * zy) / n;
  return { ar, ai, bx: w1.x - ar * p[0][0] - ai * p[0][1], by: w1.y - ai * p[0][0] + ar * p[0][1] };
}
export const place = (f, x, y) => P.unproject(L.point(f.ar * x + f.ai * y + f.bx, f.ai * x - f.ar * y + f.by));
/** Redresse l'image nord en haut : {canvas, bounds}. */
export function bake(src, f) {
  const c = [[0, 0], [src.width, 0], [0, src.height], [src.width, src.height]].map(([x, y]) => [f.ar * x + f.ai * y + f.bx, f.ai * x - f.ar * y + f.by]);
  const x0 = Math.min(...c.map(q => q[0])), x1 = Math.max(...c.map(q => q[0])), y0 = Math.min(...c.map(q => q[1])), y1 = Math.max(...c.map(q => q[1]));
  const res = Math.max(Math.hypot(f.ar, f.ai), (x1 - x0) / 3000, (y1 - y0) / 3000), k = document.createElement('canvas'); k.width = Math.ceil((x1 - x0) / res); k.height = Math.ceil((y1 - y0) / res);
  const g = k.getContext('2d'); g.setTransform(f.ar / res, -f.ai / res, f.ai / res, f.ar / res, (f.bx - x0) / res, (y1 - f.by) / res); g.drawImage(src, 0, 0);
  const a = P.unproject(L.point(x0, y0)), b = P.unproject(L.point(x1, y1)); return { canvas: k, bounds: [[a.lat, a.lng], [b.lat, b.lng]] };
}
const mem = {};
const db = () => new Promise((ok, no) => { const r = indexedDB.open('aubloc', 1); r.onupgradeneeded = () => r.result.createObjectStore('vac'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (m, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('vac', m), r = f(t.objectStore('vac')); t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); }); };
export async function load(k) { if (mem[k]) return mem[k]; try { return mem[k] = await tx('readonly', s => s.get(k)) || null; } catch { return null; } }
export async function save(k, v) { mem[k] = v; try { await tx('readwrite', s => s.put(v, k)); return true; } catch { return false; } }

const shrink = (s, w, h) => { const k = Math.min(1, 3000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(s, 0, 0, c.width, c.height); return c; };
/** Ouvre une image ou un PDF : {pages, page(n) → canvas}. */
export async function read(file, demo) {
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) { const b = await createImageBitmap(file); return { pages: 1, page: async () => shrink(b, b.width, b.height) }; }
  if (demo) throw Error('Dans l’aperçu, choisis une image. Le PDF marche dans l’appli en ligne.');
  const pdf = await import(new URL('vendor/pdf/pdf.min.mjs', document.baseURI).href); pdf.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf/pdf.worker.min.mjs', document.baseURI).href;
  const d = await pdf.getDocument({ data: await file.arrayBuffer() }).promise;
  return { pages: d.numPages, page: async n => { const p = await d.getPage(n), v = p.getViewport({ scale: 1 }), w = p.getViewport({ scale: 2800 / Math.max(v.width, v.height) }), c = document.createElement('canvas'); c.width = w.width; c.height = w.height; await p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: w }).promise; return c; } };
}
/**
 * Fenêtre de calage. runways : [{a,b,la,lo,lb,lob}]. Renvoie {src, p, g|null} (g absent : repères à toucher sur la photo) ou null.
 */
export function calibrate(doc, runways, el) {
  return new Promise(async done => {
    let n = 1, src, m, over, pts = [], dots = []; el.hidden = false;
    el.innerHTML = `<div class="vh"><b id="vt"></b><button id="vx">Annuler</button></div><div class="vb">${doc.pages > 1 ? '<button id="vp">Page précédente</button><button id="vn">Page suivante</button>' : ''}<label>Repères<select id="vr">${runways.map((r, i) => `<option value="${i}">Seuils ${r.a} et ${r.b}</option>`).join('')}<option value="x">Deux autres points</option></select></label></div><div id="vm"></div>`;
    const $ = i => el.querySelector('#' + i), rw = () => runways[$('vr').value], names = () => rw() ? [`le début de la piste ${rw().a}`, `le début de la piste ${rw().b}`] : ['un premier repère facile à retrouver', 'un deuxième repère, loin du premier'];
    const text = () => { $('vt').textContent = `${doc.pages > 1 ? `Page ${n}/${doc.pages}. ` : ''}Touche ${names()[pts.length]}`; };
    const reset = () => { pts = []; dots.forEach(d => d.remove()); dots = []; text(); };
    const end = v => { m?.remove(); el.hidden = true; el.innerHTML = ''; done(v); };
    const show = async () => { src = await doc.page(n); m ||= L.map($('vm'), { crs: L.CRS.Simple, minZoom: -4, maxZoom: 3, attributionControl: false, zoomSnap: .25 }); over?.remove(); const b = [[-src.height, 0], [0, src.width]]; over = L.imageOverlay(src.toDataURL('image/jpeg', .85), b).addTo(m); m.invalidateSize(); m.fitBounds(b); reset(); };
    try { await show(); } catch (e) { return end(null); }
    m.on('click', e => { pts.push([e.latlng.lng, -e.latlng.lat]); dots.push(L.circleMarker(e.latlng, { radius: 8, color: '#b80d1c', weight: 3 }).addTo(m)); if (pts.length < 2) return text(); const r = rw(); setTimeout(() => end({ src, p: pts, g: r ? [[r.la, r.lo], [r.lb, r.lob]] : null }), 250); });
    $('vr').onchange = reset; $('vx').onclick = () => end(null); if (doc.pages > 1) { $('vp').onclick = () => { if (n > 1) { n--; show(); } }; $('vn').onclick = () => { if (n < doc.pages) { n++; show(); } }; }
  });
}
