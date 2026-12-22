import * as E from './engine.js';
import { makeApi } from './api.js';
import * as V from './charte.js';
import { demoApi } from './demo-api.js';
const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), MIN = 60000;
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem('aubloc.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('aubloc.' + k, JSON.stringify(v)); } catch {} } };
let api = makeApi(ls);
let S = null, off = 0, tab = 'vols', sel = null, prev = [], pending = null, known = null, dir = 'all', dk = null, editing = false, view = ls.get('view', 'LFPB');
const now = () => api.now ? api.now() : Date.now() + off;
const F = (t, o) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', ...o }), hm = t => F(t), hms = t => F(t, { second: '2-digit' });
const city = c => S?.names[c]?.[0] || c, place = c => c ? (S?.names[c] ? `${S.names[c][0]} (${c})` : c) : '';
const dur = ms => { const m = Math.max(0, Math.round(ms / MIN)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
function toast(t, warn) { const d = document.createElement('div'); d.textContent = t; for (const x of [...$('toast').children]) if (x.textContent === t) x.remove(); $('toast').append(d); while ($('toast').children.length > 3) $('toast').firstChild.remove(); setTimeout(() => d.remove(), warn ? 7000 : 4500); }
async function call(m, p, b) { const r = await api.call(m, p, b); if (r.status === 401) { login(); throw Error('401'); } if (r.data.error && r.data.error !== 'nokey') { toast(r.data.error, 1); throw Error(r.data.error); } return r.data; }
const act = async (m, p, b) => { const r = await call(m, p, b); await refresh(); return r; };

// --- Bulles d'aide : survol à la souris, appui au doigt, focus au clavier ----------
const HELP = {
  search: ['Chercher un avion ou un aéroport', '<b>Un avion</b> : tape son immatriculation, par exemple F-HABC. Il s’ajoute à ta journée et il est suivi.<br><b>Un aéroport</b> : tape son code (LFPB) ou son nom (Nice). Tu vois les avions sur place et tu ajoutes ceux que tu veux.<br>Choisis ensuite dans les propositions.'],
  fq: ['Chercher dans ma liste', 'Garde seulement les avions de ta journée qui contiennent ce texte : immatriculation, type, ville, numéro de vol ou poste.'],
  fco: ['Garé ou prévu chez', 'Le FBO est la société qui s’occupe de l’avion au sol : Jet Aviation, Signature… Au parking, l’appli le sait grâce à la position. Avant, elle utilise le planning ou la dernière visite.'],
  fap: ['Aéroport', 'Garde les avions qui viennent de cet aéroport, qui y vont ou qui y sont suivis. Tape un code OACI (4 lettres) ou un nom de ville.'],
  fsvc: ['Service pas encore fait', 'Garde les avions pour lesquels ce service reste à cocher, par exemple tous ceux qui attendent le GPU.'],
  veille: ['Veille des imprévus', 'L’appli regarde les avions qui arrivent, même fermée. Ceux qui vont dans ta zone sans être au planning passent en rouge et tu reçois une alerte.'],
  zones: ['Emplacements des sociétés', 'Une zone est un cercle sur le parking. Un avion arrêté dedans est « garé chez » cette société. Sans ta zone, les imprévus ne peuvent pas être reconnus.'],
  delais: ['Délais', 'Combien de minutes avant l’atterrissage ou le départ tu veux être prévenu. Le roulage est le temps entre la piste et le parking : il sert à estimer l’heure d’arrivée au poste.'],
  base: ['Aéroport par défaut', 'L’aéroport où tu travailles. Les avions que tu ajoutes y sont suivis, et la veille le surveille.'],
  radar: ['Société inconnue', 'Ces avions arrivent à ton aéroport, mais rien ne dit encore chez qui ils vont. Ajoute ceux qui t’intéressent.'],
};
const info = k => `<button type="button" class="i" data-h="${k}" aria-label="Aide : ${HELP[k][0]}">i</button>`;
let tipFor = null, tipT, tipStick = false;
function showTip(b, stick) {
  const h = HELP[b.dataset.h], t = $('tip'); if (!h) return; clearTimeout(tipT); tipFor = b; tipStick = stick; t.innerHTML = `<b>${h[0]}</b><p>${h[1]}</p>`; t.hidden = false; b.setAttribute('aria-expanded', 'true');
  const r = b.getBoundingClientRect(), w = Math.min(330, innerWidth - 20); t.style.width = w + 'px'; t.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.left + r.width / 2 - w / 2)) + 'px'; const H = t.offsetHeight; t.style.top = (r.bottom + 6 + H < innerHeight ? r.bottom + 6 : Math.max(10, r.top - H - 6)) + 'px';
}
function hideTip() { clearTimeout(tipT); $('tip').hidden = true; tipFor?.setAttribute('aria-expanded', 'false'); tipFor = null; tipStick = false; }
document.addEventListener('click', e => { const b = e.target.closest?.('.i'); if (b) { e.preventDefault(); e.stopPropagation(); return tipFor === b && tipStick ? hideTip() : showTip(b, true); } if (tipFor) hideTip(); }, true);
document.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; const b = e.target.closest?.('.i'); if (b && tipFor !== b) { clearTimeout(tipT); tipT = setTimeout(() => showTip(b, false), 180); } else if (tipFor && !tipStick && !b && !e.target.closest?.('#tip')) { clearTimeout(tipT); tipT = setTimeout(hideTip, 200); } else if (!b) clearTimeout(tipT); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); }); addEventListener('scroll', () => tipFor && hideTip(), true);

// --- Champ avec propositions ------------------------------------------------------
const airportsOf = async q => { q = q.trim(); if (q.length < 2) return []; const r = await api.call('GET', 'airports?q=' + encodeURIComponent(q)); return r.data.list || []; };
const apOpt = (a, sub) => ({ k: 'ap', v: a.icao, a, main: `${a.icao} · ${a.city}`, sub: sub || [a.name && a.name !== a.city ? a.name : '', a.iata].filter(Boolean).join(' · ') });
/** options(texte) → propositions ; pick(option) est appelé au choix. */
function combo(input, options, pick) {
  if (input.combo) return input.combo; const box = document.createElement('div'), id = 'cb' + Math.random().toString(36).slice(2, 7); box.className = 'opts'; box.id = id; box.setAttribute('role', 'listbox'); box.hidden = true; input.after(box); if (getComputedStyle(input.parentNode).position === 'static') input.parentNode.style.position = 'relative';
  Object.entries({ role: 'combobox', 'aria-controls': id, 'aria-expanded': 'false', 'aria-autocomplete': 'list' }).forEach(([k, v]) => input.setAttribute(k, v)); let list = [], at = -1, n = 0, t;
  const close = () => { n++; clearTimeout(t); box.hidden = true; at = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const mark = i => { at = i; [...box.children].forEach((c, j) => c.setAttribute('aria-selected', j === i)); if (i >= 0) { input.setAttribute('aria-activedescendant', id + i); box.children[i].scrollIntoView({ block: 'nearest' }); } };
  const load = async () => { const my = ++n, q = input.value; let l = []; try { l = await options(q); } catch {} if (my !== n) return list; list = l; box.innerHTML = l.map((o, i) => `<div role="option" id="${id}${i}" data-o="${i}" aria-selected="false" class="o-${o.k}"><b>${esc(o.main)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</div>`).join('') || (q.trim().length > 1 ? '<p>Aucun résultat. Essaie un code OACI (LFMN) ou une ville.</p>' : ''); at = -1; box.hidden = !box.innerHTML; input.setAttribute('aria-expanded', String(!box.hidden)); return l; };
  const choose = o => { close(); pick(o); };
  input.addEventListener('input', () => { clearTimeout(t); n++; t = setTimeout(load, 130); }); input.addEventListener('focus', () => { if (input.value.trim().length > 1) load(); }); input.addEventListener('blur', () => setTimeout(close, 180));
  input.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (box.hidden || !list.length) return; e.preventDefault(); mark((at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length); } else if (e.key === 'Enter' && at >= 0 && !box.hidden) { e.preventDefault(); choose(list[at]); } else if (e.key === 'Escape') close(); });
  box.addEventListener('pointerdown', e => e.preventDefault()); box.addEventListener('click', e => { const o = e.target.closest('[data-o]'); if (o) choose(list[o.dataset.o]); });
  return input.combo = { load, close, choose };
}
const apField = i => combo(i, async q => (await airportsOf(q)).map(a => apOpt(a)), o => { i.value = o.v; i.dispatchEvent(new Event('change', { bubbles: true })); });

// --- Heures saisies : « 14:30 » heure locale, « 14:30Z » en UTC, au plus près de maintenant
const MO = { jan: 0, janv: 0, feb: 1, fev: 1, fevr: 1, mar: 2, mars: 2, apr: 3, avr: 3, avri: 3, may: 4, mai: 4, jun: 5, juin: 5, jul: 6, juil: 6, aug: 7, aou: 7, aout: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
function when(s) {
  const x = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(), m = /(\d{1,2})[:hH](\d{2})\s*([zZ]?)[aA]?$/.exec(x); if (!m || +m[1] > 23 || +m[2] > 59) return null;
  const pre = x.slice(0, m.index).trim(), d = new Date(now()); let q, dated = true;
  if (!pre) dated = false; else if (q = /^(\d{4})-(\d{2})-(\d{2})T?$/.exec(pre)) d.setFullYear(+q[1], q[2] - 1, +q[3]); else if (q = /^(\d{1,2})\/(\d{1,2})$/.exec(pre)) d.setMonth(q[2] - 1, +q[1]); else if ((q = /^(\d{1,2})\s+([a-z]+)\.?$/i.exec(pre)) && MO[q[2].toLowerCase()] != null) d.setMonth(MO[q[2].toLowerCase()], +q[1]); else return null;
  m[3] ? d.setUTCHours(+m[1], +m[2], 0, 0) : d.setHours(+m[1], +m[2], 0, 0);
  if (dated && !/^\d{4}/.test(pre)) { if (+d < now() - 180 * 864e5) d.setFullYear(d.getFullYear() + 1); else if (+d > now() + 180 * 864e5) d.setFullYear(d.getFullYear() - 1); }
  let t = +d; if (!dated && t < now() - 10 * 36e5) t += 864e5; return t;
}
/** Texte à remettre dans un champ : heure seule si c'est aujourd'hui, sinon avec la date. */
const inp = t => !t ? '' : new Date(t).toDateString() === new Date(now()).toDateString() ? hm(t) : new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' + hm(t);
function sched(x) { const sta = when(x.sta); let std = when(x.std); if (sta && std && std < sta) std += 864e5; return { ...x, sta, std, arrived: !!x.arrived }; }

// --- Liste ---------------------------------------------------------------------
const base = () => S.cfg.base, ap = c => { const a = S.names[c]; return a && { icao: c, city: a[0], lat: a[1], lon: a[2] }; };
const co = v => E.company(v, S.cfg.spots, S.hist), HOW = { vu: '', prevu: ' (prévu)', habituel: ' (d’habitude)' };
const coText = v => { const c = co(v); return c ? (c.how === 'vu' ? 'Garé chez ' : '') + c.n + HOW[c.how] : E.isParked(v) ? 'Société à confirmer' : ''; };
const companies = () => [...new Set([S.cfg.mine, ...E.COMPANIES, ...S.cfg.spots.map(z => z.n), ...S.visits.map(v => v.handler).filter(Boolean)])];
let fap = null;                                                                        // aéroport filtré : {icao, city}
const T = v => E.times(v, S.cfg), late = v => { const t = T(v).land; return v.sta && t && !t.plan ? Math.round((t.t - v.sta) / MIN) : null; };
const todo = v => v.services.filter(s => !s.done).length;
const inKey = v => T(v).bloc?.t ?? v.std ?? 9e15;
const away = t => { const m = Math.round((t - now()) / MIN); return m < 0 ? '' : m < 1 ? 'maintenant' : m < 600 ? 'dans ' + dur(m * MIN) : ''; };
const phase = v => ({ wait: 'Pas encore décollé', origin: 'Encore au sol au départ', fly: 'En vol', appr: 'En approche', taxiin: 'Atterri, roule vers le parking', bloc: 'Au parking', taxiout: 'Roule pour décoller', gone: 'Reparti' })[v.st.phase];
/** Chaque avion donne une arrivée et/ou un départ : {v, dir, t, plan, done, st, bad}. */
/** Alertes à montrer sur la ligne, la plus grave d'abord. */
function warns(v) {
  const o = [], p = v.st.phase, e = k => E.ev(v, k), before = ['wait', 'origin'].includes(p);
  if (v.swap) o.push(`Le vol ${v.cs.split('/')[0]} est fait par ${v.swap.reg}`);
  if (e('mismatch')) o.push(`Type différent : prévu ${e('mismatch').was}, vu ${e('mismatch').is}`);
  if (e('elsewhere') && p === 'bloc') { const c = co(v); if (!(c?.how === 'vu' && c.n === S.cfg.mine)) o.push(c?.how === 'vu' ? `Garé chez ${c.n}` : `Garé loin de ${S.cfg.mine}`); }
  if (e('leave') && p === 'taxiout') o.push(`Il bouge, reste : ${e('leave').left.join(', ')}`);
  if (e('notoff') && before) o.push(e('notoff').ground ? 'Encore au sol, il devrait voler' : 'Pas vu en vol, il devrait');
  const t = v.sta || v.std || now(), tw = S.visits.find(x => x !== v && !x.fin && E.similar(x.reg, v.reg) && Math.abs((x.sta || x.std || now()) - t) < 432e5); if (tw) o.push(`Ne pas confondre avec ${tw.reg}`);
  return o;
}
const crew = () => S.team.length > 1, mineV = v => v.who?.id === S.me.id;
const lonely = m => crew() && !m.v.who && !m.done && m.t && m.t - now() < 20 * MIN && m.t - now() > -60 * MIN && (m.dir === 'in' || E.isParked(m.v));
const fresh = v => v.auto && !v.ack && !v.fin && !['taxiout', 'gone'].includes(v.st.phase);
function moves(v) {
  const o = [], t = T(v), p = v.st.phase, here = ['bloc', 'taxiout', 'gone'].includes(p), l = late(v);
  if (t.bloc || !v.std) {
    const real = here, lt = !here && l != null && Math.abs(l) >= 5 ? (l > 0 ? `retard ${dur(l * MIN)}` : `avance ${dur(-l * MIN)}`) : '';
    const st = here ? 'Arrivé' : p === 'wait' ? (v.sta && v.sta < now() - 10 * MIN ? 'Heure prévue passée, avion pas vu' : 'Prévu') : phase(v) + (lt ? `, ${lt}` : v.sta && ['fly', 'appr'].includes(p) ? ', à l’heure' : '');
    o.push({ v, dir: 'in', t: t.bloc?.t ?? null, live: !here && t.bloc && !t.bloc.plan, done: real, st, bad: !here && l >= 10 });
  }
  if (t.out || p === 'gone') {
    const n = todo(v), done = p === 'gone', over = !done && p === 'bloc' && v.std && v.std < now();
    o.push({ v, dir: 'out', t: t.out?.t ?? null, done, st: done ? 'Reparti' : p === 'taxiout' ? 'Roule pour décoller' : over ? `Départ dépassé de ${dur(now() - v.std)}` : here ? (n ? `${n} service${n > 1 ? 's' : ''} à faire` : v.services.length ? 'Prêt, services terminés' : 'Au parking') : 'Avion pas encore arrivé', bad: over });
  }
  return o;
}
function shown() {
  const q = $('f-q').value.trim().toLowerCase(), sv = $('f-svc').value, fc = $('f-co').value, fa = fap;
  return S.visits.filter(v => {
    if (q && ![v.reg, E.bare(v.reg), v.type, E.typeName(v.type), v.stand, v.notes, v.cs, v.from, v.to, v.dest, city(v.from), city(v.to), city(v.dest), co(v)?.n].join(' ').toLowerCase().includes(q)) return false;
    if (fa && ![v.dest, v.from, v.to].includes(fa.icao)) return false; if (fc && (fc === '?' ? co(v) : co(v)?.n !== fc)) return false;
    return !(sv && !v.services.some(s => s.n === sv && !s.done));
  });
}
const dayName = t => { const d = new Date(t), n = new Date(now()), k = Math.round((new Date(d).setHours(12, 0, 0, 0) - new Date(n).setHours(12, 0, 0, 0)) / 864e5), x = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); return (k === 0 ? 'Aujourd’hui, ' : k === 1 ? 'Demain, ' : k === -1 ? 'Hier, ' : '') + x; };
const de = c => (/^[aeiouyéèh]/i.test(c) ? 'd’' : 'de ') + esc(c);
function row(m) {
  const v = m.v, w = warns(v), hot = fresh(v), a = m.dir === 'in', far = a ? v.from : v.to, pax = a ? v.paxIn : v.paxOut, c = co(v), other = c && c.n !== S.cfg.mine && c.how !== 'habituel';
  return `<button class="mv ${hot ? 'hot' : m.dir} ${m.done ? 'ok' : ''} ${v.id === sel ? 'sel' : ''}" data-id="${esc(v.id)}"><span class="when"><small>${hot ? (v.why === 'habit' ? 'Imprévu ?' : 'Imprévu') : a ? 'Arrivée' : 'Départ'}</small><b>${m.t ? hm(m.t) : '--:--'}</b></span>
  <span class="who"><b class="rg2">${esc(v.reg)}</b><span>${esc(v.type || '')}${v.vip ? ' · prioritaire' : ''}${v.auto && !hot ? ' · ajouté en cours' : ''}</span><span class="rt">${far ? `${a ? de(city(far)) : 'vers ' + esc(city(far))}` : ''}</span>${hot ? `<span class="rt">${{ habit: `Habitué, semble venir chez ${esc(S.cfg.mine)}`, roll: `Roule vers ${esc(S.cfg.mine)}`, park: `Garé chez ${esc(S.cfg.mine)}` }[v.why]}</span>` : ''}<span class="stt ${m.bad ? 'late' : ''}">${esc(m.st)}${m.done || !m.t || !away(m.t) ? '' : `<i> · ${away(m.t)}</i>`}</span>${w.length && !m.done ? `<span class="al">${esc(w[0])}</span>` : ''}${v.who ? `<span class="wh ${mineV(v) ? 'me' : ''}">${mineV(v) ? 'Moi' : esc(v.who.name)}</span>` : lonely(m) ? '<span class="al">Personne dessus</span>' : ''}${other && !w.length ? `<span class="late">chez ${esc(c.n)}</span>` : ''}${v.dest !== base() ? `<span>à ${esc(city(v.dest))}</span>` : ''}</span>
  <span class="side">${v.stand ? `<span><small>Poste</small><b>${esc(v.stand)}</b></span>` : ''}${pax != null ? `<span><small>Pax</small><b>${pax}</b></span>` : ''}</span></button>`;
}
function fill(id, o) { const e = $(id), k = JSON.stringify(o); if (e.k === k || document.activeElement === e) return; const v = e.value; e.k = k; e.innerHTML = o.map(([a, b]) => `<option value="${esc(a)}">${esc(b)}</option>`).join(''); e.value = o.some(x => x[0] === v) ? v : ''; }
/** Arrivées sans société connue : visibles, sans alerte. */
function radar() {
  if (S.watching && !S.cfg.spots.some(z => z.n === S.cfg.mine)) return `<p class="al">Place la zone ${esc(S.cfg.mine)} dans Réglages pour repérer les imprévus.</p>`;
  const r = S.radar || []; if (!r.length) return S.watching ? `<p class="wn">Veille active : les imprévus pour ${esc(S.cfg.mine)} s’affichent en rouge en haut.</p>` : S.cfg.watch.on ? `<p class="wn">Veille des imprévus en pause. Elle reprend à ${S.cfg.watch.from} h.</p>` : '<p class="wn">Veille des imprévus coupée dans Réglages.</p>';
  return `<details id="rad" ${$('rad')?.open ? 'open' : ''}><summary>${r.length} autre${r.length > 1 ? 's' : ''} arrivée${r.length > 1 ? 's' : ''}, société inconnue ${info('radar')}</summary>${r.map(q => `<div class="ar"><span class="plate">${esc(q.reg)}</span><button class="pri" data-take="${esc(q.reg)}">Ajouter</button><span class="meta"><span>${esc(E.typeName(q.type) || 'Type inconnu')}</span><span>${q.phase === 'bloc' ? 'garé' : q.phase === 'taxiin' ? 'atterri, roule' : q.eta ? `atterrissage vers ${hm(q.eta)}` : 'en finale'}</span></span></div>`).join('')}</details>`;
}
function drawList() {
  const names = [...new Set(S.visits.flatMap(v => v.services.map(s => s.n)))].sort();
  fill('f-co', [['', 'Toutes'], ...companies().map(c => [c, c]), ['?', 'Pas encore connue']]); fill('f-svc', [['', 'Tous'], ...names.map(n => [n, n])]);
  const act1 = [$('f-q').value.trim() && `« ${$('f-q').value.trim()} »`, $('f-co').value && ($('f-co').value === '?' ? 'FBO inconnu' : 'chez ' + $('f-co').value), fap && `${fap.icao} ${fap.city}`, $('f-svc').value && $('f-svc').value + ' à faire'].filter(Boolean);
  $('fsum').textContent = act1.length ? 'Filtré : ' + act1.join(', ') : 'Filtrer ma liste'; $('fclr').hidden = !act1.length; $('more').hidden = !S.visits.length && !act1.length;
  const hot = shown().filter(fresh), all = shown().filter(v => !fresh(v)).flatMap(moves), k = m => m.t ?? 9e15, cur = all.filter(m => !m.done && !m.v.fin).sort((a, b) => k(a) - k(b) || (a.dir === 'out' ? -1 : 1)), old = all.filter(m => m.done || m.v.fin).sort((a, b) => k(b) - k(a));
  if (dir === 'me' && !crew()) dir = 'all'; $('dme').hidden = !crew(); const ok = (m, d) => d === 'all' || (d === 'me' ? mineV(m.v) : m.dir === d);
  for (const b of $('dirs').children) { const d = b.dataset.d; b.setAttribute('aria-pressed', d === dir); b.textContent = { all: 'Tout', in: 'Arrivées', out: 'Départs', me: 'À moi' }[d] + ' ' + cur.filter(m => ok(m, d)).length; }
  const f = m => ok(m, dir); let day = '', h = '';
  for (const m of cur.filter(f)) { const d = m.t ? dayName(m.t) : 'Sans heure'; if (d !== day) h += `<h2 class="day">${esc(day = d)}</h2>`; h += row(m); }
  const o = old.filter(f), open = $('old')?.open;
  $('list').innerHTML = !S.visits.length ? '<div class="empty"><h2>Aucun avion</h2><p>Tape une immatriculation en haut, ou va dans Ajouter et mets une capture de ton planning.</p></div>' + radar() : (hot.length ? `<h2 class="day">Pas au planning</h2>${hot.map(v => row(moves(v)[0])).join('')}` : '') + (h || (act1.length ? `<p class="empty">Aucun avion de ta liste ne correspond.${fap ? `<br><button class="pri" data-goap="${esc(fap.icao)}" style="margin-top:12px">Voir les avions à ${esc(fap.city)}</button>` : ''}</p>` : '<p class="empty">Rien à venir ici.</p>')) + radar() + (o.length ? `<details id="old" ${open ? 'open' : ''}><summary>Déjà fait (${o.length})</summary>${o.map(row).join('')}</details>` : '');
}

// --- Détail --------------------------------------------------------------------
function drawDetail() {
  if (!S) return;
  const v = S.visits.find(x => x.id === sel), D = $('detail'); D.hidden = !v; if (!v) { sel = null; return; }
  if (editing || D.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const t = T(v), s = v.st, l = s.last, y = D.scrollTop, dim = E.TYPES[v.type], tk = E.ev(v, 'takeoff'), tot = tk && S.names[tk.ap] && ap(v.dest) ? E.dist(S.names[tk.ap][1], S.names[tk.ap][2], ap(v.dest).lat, ap(v.dest).lon) / E.NM : 0;
  const line = [...s.events].sort((a, b) => a.t - b.t).map(e => { const d = E.describe(e, v, place, hm, S.cfg.mine); return `<li><span class="num">${e.plan ? hm(e.t) : hms(e.t)}</span><span><b>${esc(d.title)}</b>${d.body ? `<br><small>${esc(d.body)}</small>` : ''}${e.er != null ? `<br><small>à ${Math.max(1, e.er)} s près</small>` : ''}</span></li>`; }).join('');
  const next = { wait: ['landing', 'Il a atterri'], origin: ['takeoff', 'Il a décollé'], fly: ['landing', 'Il a atterri'], appr: ['landing', 'Il a atterri'], taxiin: ['bloc', 'Il est au parking'], bloc: ['offblock', 'Il quitte le parking'], taxiout: ['gone', 'Il a décollé'] }[s.phase];
  const all = [...new Set([...v.services.map(x => x.n), ...E.SERVICES])], has = n => v.services.find(x => x.n === n), c = co(v), ms = moves(v);
  const box = m => { const a = m.dir === 'in', far = a ? v.from : v.to, pax = a ? v.paxIn : v.paxOut; return `<div class="bx ${m.dir}"><span>${a ? 'Arrivée' : 'Départ'}${m.t && new Date(m.t).toDateString() !== new Date(now()).toDateString() ? ' ' + new Date(m.t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : ''}</span><b>${m.t ? hm(m.t) : '--:--'}</b><span>${far ? (a ? de(city(far)) : 'vers ' + esc(city(far))) : ''}</span><span>${pax != null ? pax + ' pax' : ''}</span><span class="stt">${esc(m.st)}${m.live && v.sta ? `, planning ${hm(v.sta)}` : ''}</span></div>`; };
  const od = [...D.querySelectorAll('details')].map(d => d.open);
  D.innerHTML = `<div class="hd"><span class="plate">${esc(v.reg)}</span><button data-a="close">Retour</button></div>
  <p class="sub"><b>${esc(E.typeName(v.type) || 'Type inconnu')}</b>${v.stand ? ` · poste <b>${esc(v.stand)}</b>` : ''}${c && c.n !== S.cfg.mine ? ` · ${esc(coText(v))}` : ''}${v.cs ? ` · vol ${esc(v.cs)}` : ''}</p>
  ${fresh(v) ? `<div class="ask"><b>${v.why === 'habit' ? `Il semble venir chez ${esc(S.cfg.mine)}, mais il n’est pas au planning.` : v.why === 'roll' ? `Il roule vers le parking ${esc(S.cfg.mine)}, mais il n’est pas au planning.` : `Il est garé chez ${esc(S.cfg.mine)}, mais il n’est pas au planning.`}</b><div class="row"><button data-a="ack">On le prend</button><button data-a="del" data-ok="1">Pas pour nous</button></div></div>` : ''}${warns(v).map(w => `<p class="al">${esc(w)}</p>`).join('')}${v.swap ? `<button class="wideb" data-a="swap">Remplacer ${esc(v.reg)} par ${esc(v.swap.reg)}</button>` : ''}
  <div class="boxes">${ms.map(box).join('')}</div>${tot > 20 && ['fly', 'appr'].includes(s.phase) && s.nm ? `<div class="prog"><i style="width:${Math.max(3, Math.min(100, 100 - s.nm / tot * 100))}%"></i></div><p>Encore ${Math.round(s.nm * 1.852)} km</p>` : ''}
  ${crew() ? `<div class="tk"><span>${v.who ? `Pris par <b>${mineV(v) ? 'toi' : esc(v.who.name)}</b>` : 'Personne ne s’en occupe'}</span><button data-a="take" class="${v.who ? '' : 'pri'}">${mineV(v) ? 'Laisser' : v.who ? 'Prendre à sa place' : 'Je m’en occupe'}</button></div>` : ''}
  ${next ? `<button class="pri wideb" data-a="mark" data-k="${next[0]}">${next[1]} maintenant</button>` : ''}
  <h2>Services</h2><div class="svc">${[...v.services].sort((a, b) => a.done - b.done).map(({ n, done, by, at }) => `<button data-a="svc" data-n="${esc(n)}" class="${done ? 'd' : ''}" aria-pressed="${done}"><i></i><span>${esc(n)}<small>${done ? 'fait' + (by && crew() ? ` par ${esc(by)}` : '') + (at ? ` à ${hm(at)}` : '') : 'à faire'}</small></span></button>`).join('') || '<p>Aucun service noté.</p>'}</div>
  <details><summary>Ajouter ou retirer un service</summary><div class="svc">${all.map(n => `<button data-a="tog" data-n="${esc(n)}">${has(n) ? 'Retirer' : 'Ajouter'} ${esc(n)}</button>`).join('')}</div></details>
  ${v.notes ? `<h2>Notes</h2><p style="white-space:pre-wrap">${esc(v.notes)}</p>` : ''}
  <h2>Plus</h2><details id="ed"><summary>Modifier le vol</summary><form class="f" id="edit">${field('sta', 'Arrivée prévue', inp(v.sta), '14:30')}${field('std', 'Départ prévu', inp(v.std), '14:30')}${field('from', 'Vient de (OACI)', v.from)}${field('to', 'Va à (OACI)', v.to)}${field('paxIn', 'Pax arrivée', v.paxIn, '', 'numeric')}${field('paxOut', 'Pax départ', v.paxOut, '', 'numeric')}${field('stand', 'Poste', v.stand)}${field('type', 'Type d’avion', v.type)}${field('dest', 'Aéroport suivi (OACI)', v.dest)}<label class="wide">Notes<textarea name="notes" rows="3">${esc(v.notes)}</textarea></label><label class="ck wide"><input type="checkbox" name="vip" ${v.vip ? 'checked' : ''}>Vol prioritaire</label><button class="pri wide">Enregistrer</button></form></details>
  <details ${s.park && !E.spotAt(S.cfg.spots, s.park.lat, s.park.lon) ? 'open' : ''}><summary>Société : ${esc(coText(v) || 'pas encore connue')}</summary><p><small>Avion garé : choisis chez qui il est, l’appli retient l’endroit.</small></p><div class="pick">${companies().map(n => `<button data-a="park" data-n="${esc(n)}" class="${c?.n === n && c.how !== 'habituel' ? 'pri' : ''}">${esc(n)}</button>`).join('')}</div></details>
  <details><summary>Heures relevées (${s.events.length})</summary><ul class="tl">${line || '<li>Rien pour l’instant.</li>'}</ul></details>
  <details><summary>Infos de l’avion</summary><dl class="facts">${[['Envergure', dim && `${dim[1]} m environ`], ['Longueur', dim && `${dim[2]} m environ`], ['Altitude', l && (l.ground ? 'au sol' : l.alt != null ? `${l.alt.toLocaleString('fr-FR')} ft` : '')], ['Vitesse', l?.gs != null && `${Math.round(l.gs)} kt`], ['Dernier signal', l ? (now() - l.t < 90000 ? `il y a ${Math.max(0, Math.round((now() - l.t) / 1000))} s` : `à ${hm(l.t)}`) : 'aucun']].filter(x => x[1]).map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>${s.hex && !api.demo ? `<p><a href="https://globe.adsb.fi/?icao=${esc(s.hex)}" target="_blank" rel="noopener">Trajectoire complète</a></p>` : ''}</details>
  <div class="row">${l ? '<button data-a="see">Voir sur la carte</button>' : ''}<button data-a="del" class="warn">Retirer</button></div>`;
  D.scrollTop = y; $('ed').ontoggle = e => { editing = e.target.open; }; [...D.querySelectorAll('details')].forEach((d, i) => { if (od[i] && dk === v.id && d.id !== 'ed') d.open = true; }); dk = v.id;
}
const field = (n, t, v, ph = '', im = '') => `<label>${t}<input name="${n}" value="${esc(v || v === 0 ? v : '')}" placeholder="${ph}" ${im ? `inputmode="${im}"` : ''} autocomplete="off"></label>`;
$('detail').addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return; const v = S.visits.find(x => x.id === sel), P = 'visits/' + sel, n = b.dataset.n;
  switch (b.dataset.a) {
    case 'close': return open(null);
    case 'mark': return act('POST', P + '/mark', { k: b.dataset.k, t: now() });
    case 'take': { const on = !mineV(v), r = await act('POST', P + '/take', { on, force: !!v.who }); if (r.taken) toast(`Déjà pris par ${r.taken}`, 1); return; }
    case 'ack': await act('PATCH', P, { ack: true }); return toast('Ajouté à ta journée');
    case 'swap': await act('PATCH', P, { reg: v.swap.reg }); return toast('Avion remplacé');
    case 'park': await act('POST', P + '/park', { n }); return toast(E.isParked(v) ? `Emplacement retenu : ${n}` : `Prévu chez ${n}`);
    case 'svc': return act('POST', P + '/svc', { n, do: 'done', done: !v.services.find(s => s.n === n).done });
    case 'tog': return act('POST', P + '/svc', { n, do: v.services.some(s => s.n === n) ? 'remove' : 'add' });
    case 'see': { go('map'); const l = v.st.last; l ? map.setView([l.lat, l.lon], l.ground ? 16 : 9) : toast('Pas encore de position pour cet avion.'); return; }
    case 'done': return act('PATCH', P, { done: !v.done });
    case 'del': if (b.dataset.ok) { await act('DELETE', P); return open(null); } b.dataset.ok = 1; b.textContent = 'Confirmer le retrait';
  }
});
$('detail').addEventListener('submit', async e => {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)), v = S.visits.find(x => x.id === sel), body = { ...f, vip: !!f.vip };
  for (const k of ['sta', 'std']) { if (!f[k]) body[k] = null; else if (v[k] && f[k] === inp(v[k])) delete body[k]; else if (!(body[k] = when(f[k]))) return toast('Écris l’heure comme 14:30, ou 23/12 14:30 pour un autre jour.', 1); }
  editing = false; document.activeElement?.blur(); await act('PATCH', 'visits/' + sel, body); toast('Fiche enregistrée');
});
function open(id) { editing = false; sel = id; if (id && tab !== 'vols') { go('vols'); } document.activeElement?.blur(); draw(); if (id && !api.demo) refresh().catch(() => {}); if (id) { $('detail').scrollTop = 0; const l = S.visits.find(v => v.id === id)?.st.last; if (l && innerWidth >= 900) map.setView([l.lat, l.lon], l.ground ? 15 : Math.min(9, map.getZoom())); } }

// --- Carte ---------------------------------------------------------------------
let map, tiles, marks = new Map(), trail, zone, rwy;
const BASE0 = () => { const b = ls.get('fond', 'plan'); return ['plan', 'sat', 'ign', 'vac'].includes(b) ? b : 'plan'; };
function initMap() {
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView([E.LFPB.lat, E.LFPB.lon], innerWidth < 900 ? 12 : 13);
  L.control.zoom({ position: 'bottomright' }).addTo(map); setBase(BASE0());
  rwy = L.layerGroup().addTo(map); zone = L.layerGroup().addTo(map);
  if (api.demo) [5, 10, 20, 40].forEach(n => L.circle([E.LFPB.lat, E.LFPB.lon], { radius: n * E.NM, color: '#7b8380', weight: 1, fill: false, interactive: false }).addTo(map));
  map.on('click', e => {
    if (refs) { refs.g.push([e.latlng.lat, e.latlng.lng]); if (refs.g.length < 2) return toast('Et maintenant le deuxième repère.'); const r = refs; refs = null; return putVac(r.src, r.p, r.g, r.name); }
    if (!pending) return; const n = pending; pending = null; act('PATCH', 'cfg', { spots: [...S.cfg.spots, { n, lat: e.latlng.lat, lon: e.latlng.lng, r: 120 }] }).then(() => toast(`Zone ajoutée : ${n}`)); });
  map.on('zoomend', drawMap);
}
const GEO = (l, f) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${l}&STYLE=normal&FORMAT=image/${f}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
const BASES = { plan: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', 'plan', '© OpenStreetMap'], sat: [GEO('ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg'), '', 'Photo © IGN'], ign: [GEO('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'png'), 'plan', 'Plan IGN © IGN'] };
let bg = '', vac = null, refs = null, turn = 0;
async function setBase(b, keep) {
  const my = ++turn; bg = b; if (keep) ls.set('fond', b); tiles?.remove(); tiles = null; vac?.remove(); vac = null;
  for (const x of $('base').children) x.setAttribute('aria-pressed', x.dataset.b === b); $('vacbar').hidden = b !== 'vac';
  if (!api.demo) { const [u, c, a] = BASES[b === 'vac' ? 'ign' : b]; tiles = L.tileLayer(u, { maxNativeZoom: 19, maxZoom: 20, className: c, attribution: a }).addTo(map); tiles.bringToBack(); }
  if (b !== 'vac') return; const k = S ? base() : 'LFPB', v = await V.load(k); if (my !== turn) return;
  $('vacinfo').textContent = v ? `${v.name}, ajoutée le ${new Date(v.at).toLocaleDateString('fr-FR')}` : `Choisis la carte de ${S ? city(k) : k} (PDF ou image). Télécharge-la sur le site du SIA.`; $('vacpick').textContent = v ? 'Remplacer' : 'Choisir le fichier';
  if (v) vac = L.imageOverlay(URL.createObjectURL(v.blob), v.bounds, { opacity: .92, attribution: 'Carte importée, non officielle ici' }).addTo(map);
}
async function putVac(src, p, g, name) {
  const f = V.fit(p, g); if (!f) return toast('Repères trop proches. Recommence avec deux points éloignés.', 1);
  const r = V.bake(src, f), blob = await new Promise(o => r.canvas.toBlob(o, 'image/png')), ok = await V.save(base(), { blob, bounds: r.bounds, name, at: Date.now() });
  await setBase('vac', true); map.fitBounds(r.bounds); toast(ok ? 'Carte placée. Vérifie que les pistes se superposent.' : 'Carte placée, mais elle ne sera pas gardée sur cet appareil.');
}
$('vacfile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const c = await V.calibrate(await V.read(file, api.demo), E.toRw(S.rw[base()]), $('vac')); if (!c) return; const name = file.name.replace(/\.\w+$/, '').slice(0, 40);
    if (c.g) return putVac(c.src, c.p, c.g, name);
    refs = { ...c, name, g: [] }; await setBase('sat'); toast('Touche maintenant le même premier repère sur la photo.');
  } catch (x) { toast(/aperçu/.test(x.message) ? x.message : 'Fichier illisible. Essaie une image ou un autre PDF.', 1); }
};
const icon = (a, mine, on) => { const z = (mine ? 34 : a.ground ? 18 : 24) + (on ? 8 : 0); return L.divIcon({ className: 'pl', iconSize: [z, z], html: `<svg viewBox="-12 -12 24 24" width="${z}" height="${z}" style="transform:rotate(${Math.round(a.trk ?? 0)}deg)"><path d="M0-11C1.2-11 1.6-8 1.6-6V-2.5L11 3.5V5.5L1.6 2.8V7L4.5 9.2V10.6L0 9.6-4.5 10.6V9.2L-1.6 7V2.8L-11 5.5V3.5L-1.6-2.5V-6C-1.6-8-1.2-11 0-11Z" fill="${mine ? '#ffd51a' : a.ground ? '#7b8380' : '#fff'}" stroke="#0f0f0f" stroke-width="${mine ? 1.6 : 1.2}"/></svg>` }); };
function drawMap() {
  if (!map || !S) return;
  const mine = new Map(S.visits.filter(v => !v.fin && v.st.last).map(v => [E.bare(v.reg), v])), L1 = new Map(), alt = +$('m-alt').value;
  $('m-out').textContent = alt >= 45000 ? 'sans limite' : alt.toLocaleString('fr-FR') + ' ft';
  const all = tab === 'ap' || $('m-all').checked; if (all) for (const a of S.local) if (!mine.has(E.bare(a.reg))) L1.set(a.hex, { a });
  for (const [, v] of mine) L1.set(v.st.hex || v.id, { a: { ...v.st.last, reg: v.reg, type: v.type, cs: v.st.cs }, v });
  const keep = new Set();
  for (const [k, { a, v }] of L1) {
    if (!v && (tab === 'ap' ? $('a-biz').checked : $('m-biz').checked) && !E.TYPES[a.type]) continue;
    if (v?.id !== sel || !v) { if (a.ground && !$('m-gnd').checked || !a.ground && !$('m-air').checked || !a.ground && a.alt > alt) continue; }
    keep.add(k); let m = marks.get(k); const h = `${Math.round(a.trk)}${a.ground}${!!v}${v?.id === sel}`;
    if (!m) { m = L.marker([a.lat, a.lon]).addTo(map); m.on('click', () => m.v ? open(m.v) : m.bindPopup(pop(m.a)).openPopup()); marks.set(k, m); }
    m.v = v?.id; m.a = a; m.setLatLng([a.lat, a.lon]); if (m.h !== h) { m.setIcon(icon(a, v, v?.id === sel)); m.setZIndexOffset(v ? 1000 : 0); m.h = h; }
    const tip = v ? v.reg : map.getZoom() >= 14 ? a.reg || a.cs : ''; if (m.tip !== tip) { m.unbindTooltip(); if (tip) m.bindTooltip(esc(tip), { permanent: true, direction: 'right', offset: [14, 0], className: 'rg' }); m.tip = tip; }
  }
  for (const [k, m] of marks) if (!keep.has(k)) { m.remove(); marks.delete(k); }
  trail?.remove(); trail = null; const v = S.visits.find(x => x.id === sel); if (v?.st.trail.length > 1) trail = L.polyline(v.st.trail.map(p => [p[0], p[1]]), { color: '#0b4fd6', weight: 3.5, interactive: false }).addTo(map);
  const zk = JSON.stringify([S.cfg.spots, S.rw]); if (zone.k === zk) return; zone.k = zk; zone.clearLayers(); rwy.clearLayers();
  for (const z of S.cfg.spots) L.circle([z.lat, z.lon], { radius: z.r, color: '#0f0f0f', weight: 1.5, dashArray: '6 5', fillColor: z.n === S.cfg.mine ? '#ffd51a' : '#7b8380', fillOpacity: .2 }).bindTooltip(esc(z.n)).addTo(zone);
  for (const r of Object.values(S.rw).flatMap(E.toRw)) { L.polyline([[r.la, r.lo], [r.lb, r.lob]], { color: '#444', weight: 6, opacity: .75, interactive: false }).addTo(rwy); if (api.demo) for (const [t, a, b, d] of [[r.a, r.la, r.lo, 'left'], [r.b, r.lb, r.lob, 'right']]) L.marker([a, b], { interactive: false, opacity: 0 }).bindTooltip(t, { permanent: true, direction: d, className: 'rg' }).addTo(rwy); }
}
const pop = a => { const d = document.createElement('div'); d.innerHTML = `<b>${esc(a.reg || a.cs || a.hex)}</b><br>${esc([E.typeName(a.type), a.cs, a.ground ? 'au sol' : a.alt != null ? a.alt + ' ft' : '', a.gs != null ? Math.round(a.gs) + ' kt' : ''].filter(Boolean).join(', '))}`; if (E.validReg(a.reg)) { const b = document.createElement('button'); b.textContent = 'Ajouter à ma liste'; b.onclick = () => { map.closePopup(); addOne(a.reg, view); }; d.append(document.createElement('br'), b); } return d; };

// --- Aéroport : choisir des avions et les ajouter à la liste --------------------
const arriving = (a, w) => !a.ground && a.d < 80 * E.NM && a.alt < 24000 && (a.vs ?? 0) < 300 && E.angle(a.trk ?? 0, E.bearing(a.lat, a.lon, w.lat, w.lon)) < 70 && (a.alt < 12000 || (a.vs ?? 0) < -400) ? E.eta(a, w, now(), a.type) : null;
function drawAp() {
  if (!S || tab !== 'ap') return; const w = ap(view), ready = w && S.view?.icao === view; fill('a-co', [['', 'Toutes'], ...companies().map(c => [c, c]), ['?', 'Emplacement inconnu']]);
  $('ap-hd').innerHTML = `<h2>Choisir parmi les avions : ${esc(place(view))}</h2><p>${api.plan ? 'Dans la vraie appli, les avions présents en direct s’affichent ici, avec un bouton Ajouter.' : 'Avions vus en direct. Pour un autre aéroport, tape son code ou son nom dans la recherche en haut.'}</p>${view !== base() ? `<div class="row"><button data-base="${esc(view)}">Toujours utiliser ${esc(view)}</button></div>` : ''}`;
  $('ap-f').hidden = !!api.plan; if (api.plan) { $('ap-list').innerHTML = ''; return; }
  if (!ready) { $('ap-list').innerHTML = '<p class="empty">Recherche des avions…</p>'; return; }
  const q = E.bare($('a-q').value), ph = $('a-ph').value, fc = $('a-co').value, G = { in: [], gnd: [], air: [] }, mine = new Set(S.visits.filter(v => !v.fin).map(v => E.bare(v.reg)));
  for (const a of S.local) {
    if (!E.validReg(a.reg) || ($('a-biz').checked && !E.TYPES[a.type]) || (a.ground && a.d > 6000)) continue;
    if (q && !E.bare(a.reg + a.type + a.cs + E.typeName(a.type)).includes(q)) continue;
    const c = a.ground ? E.spotAt(S.cfg.spots, a.lat, a.lon) : null; if (fc && (!a.ground || (fc === '?' ? c : c !== fc))) continue;
    const e = arriving(a, w); G[a.ground ? 'gnd' : e ? 'in' : 'air'].push({ a, c, e });
  }
  G.in.sort((x, y) => x.e.t - y.e.t); const N = { in: 'Semblent arriver ici', gnd: 'Au sol', air: 'Autres en vol autour' };
  const row = ({ a, c, e }) => `<div class="ar"><span><span class="plate ${a.ground ? 'on' : ''}">${esc(a.reg)}</span></span>${mine.has(E.bare(a.reg)) ? '<button class="in" disabled>Dans ma liste</button>' : `<button class="pri" data-add="${esc(a.reg)}">Ajouter</button>`}<span class="meta"><span>${esc(E.typeName(a.type) || 'Type inconnu')}</span><span>${a.ground ? esc(c ? `chez ${c}` : a.gs > 3 ? 'roule' : 'emplacement inconnu') : e ? `atterrissage vers ${hm(e.t)}` : `${Math.round(a.d / 1000)} km, ${(a.alt ?? 0).toLocaleString('fr-FR')} ft`}</span></span></div>`;
  $('ap-list').innerHTML = Object.keys(G).filter(k => G[k].length && (!ph || ph === k)).map(k => `<h2>${N[k]} (${G[k].length})</h2>${G[k].slice(0, 60).map(row).join('')}`).join('') || `<p class="empty">${S.localAt ? 'Aucun avion ne correspond ici en ce moment.' : 'Recherche des avions…'}</p>`;
}
async function showAp(code) {
  const r = await api.call('GET', 'airport/' + code); if (r.data.error) return toast(`${code} : code d’aéroport inconnu.`, 1);
  view = r.data.icao; ls.set('view', view); go('ap'); map.setView([r.data.lat, r.data.lon], 12); await refresh();
}
async function addOne(reg, dest) { const d = await act('POST', 'visits', { visits: [{ reg, dest }] }); toast(d.made.length ? `${E.normReg(reg)} ajouté à ta liste` : 'Immatriculation refusée'); return d.made[0]; }
$('ap-list').onclick = e => { const g = e.target.dataset.add; if (g) { e.target.disabled = true; addOne(g, view); } };
$('ap-hd').onclick = async e => { const b = e.target.dataset.base; if (b) { await act('PATCH', 'cfg', { base: b }); toast(`Aéroport par défaut : ${place(b)}`); } };
for (const i of ['a-ph', 'a-co', 'a-q', 'a-biz']) $(i).addEventListener('input', () => { drawAp(); drawMap(); });

// --- Import --------------------------------------------------------------------
let shot = null;                                                                          // dernière lecture : {rows, cuts, icons, total}
function drawImport() {
  $('v-import').innerHTML = `<h2>Mettre à jour avec une capture</h2><label class="drop" for="shot">${api.demo ? 'Lecture indisponible dans l’aperçu<br><small>Elle marche dans l’appli en ligne.</small>' : 'Choisir une ou plusieurs captures<br><small>Tu peux aussi les glisser ici, ou les coller avec Ctrl+V.</small>'}<input class="sr" type="file" id="shot" accept="image/*" multiple ${api.demo ? 'disabled' : ''}></label>
  <p id="sp" role="status" hidden></p><div id="sv"></div><p><small>L’image est lue sur ton appareil et n’est pas envoyée. Remets une capture aussi souvent que tu veux : les vols connus sont mis à jour, sans doublon.</small></p>
  <details id="pl"><summary>Coller une liste écrite</summary><label for="paste">Une ligne par avion</label><textarea id="paste" rows="5" placeholder="F-HABC 14:30 16:00 LFMN LSGG 4 pax GPU carburant"></textarea><p><small>Seule l’immatriculation est obligatoire. Ajoute Z pour une heure UTC. Pas de nom de passager.</small></p><button class="pri" id="read">Lire la liste</button><div id="pv"></div></details>`;
  $('read').onclick = () => { try { prev = E.parsePlan($('paste').value).map(x => ({ ...x, handler: x.handler || S.cfg.mine })); prev.length ? drawPv() : toast('Aucune immatriculation reconnue.', 1); } catch { toast('Texte illisible. Vérifie qu’il est collé en entier.', 1); } };
  $('shot').onchange = e => { shots([...e.target.files]); e.target.value = ''; }; const d = document.querySelector('.drop'); d.ondragover = e => e.preventDefault(); d.ondrop = e => { e.preventDefault(); shots([...e.dataTransfer.files]); };
  drawPv(); drawShot();
}
document.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/')); if (!f.length || !S || api.demo || !$('login').hidden) return; e.preventDefault(); if (tab !== 'ap') go('ap'); shots(f); });
let reading = false;
async function shots(files) {
  files = files.filter(f => f.type.startsWith('image/')).slice(0, 15); if (!files.length || api.demo) return; if (reading) return toast('Une lecture est déjà en cours.'); reading = true;
  const say = t => { const p = $('sp'); if (p) { p.hidden = !t; p.textContent = t; } }; shot ||= { rows: [], cuts: [], icons: [], total: null }; const errs = [];
  try {
    const C = await import('./capture.js'); say('Préparation de la lecture, plus longue la première fois…');
    for (const [i, f] of files.entries()) {
      try {
        const r = await C.readTable(await C.toCanvas(f), (a, b) => say(`Capture ${i + 1}/${files.length} : avion ${a} sur ${b}`)); shot.total = r.total ?? shot.total;
        for (const q of r.icons) if (!C.sameIcon(shot.icons, q.sig)) shot.icons.push(q);
        for (const v of r.vols) { for (const k of ['from', 'to']) if (v[k] && !S.names[v[k]]) { const a = await api.call('GET', 'airport/' + v[k]); if (a.data.error) v.doubt.push(k); } if (!E.validReg(v.reg)) v.doubt.push('reg'); shot.rows = [...shot.rows.filter(o => !(o.reg === v.reg && o.sta === v.sta && o.std === v.std)), v]; }
        shot.cuts.push(...r.cuts);
      } catch (e) { errs.push(e.message || 'illisible'); }
    }
    shot.cuts = [...new Set(shot.cuts)].filter(c => !shot.rows.some(v => v.reg === c)); shot.C = C;
  } catch { errs.push('Le lecteur n’a pas pu se charger. Vérifie ta connexion.'); }
  reading = false; say(''); if (errs.length) toast([...new Set(errs)].join(' '), 1); if (!shot.rows.length) shot = null; drawShot(); $('sv')?.scrollIntoView({ block: 'start' });
}
const svcOf = v => { const l = [...(S.cfg.icons || []), ...shot.C.KNOWN], o = []; for (const i of v.ic) { const n = shot.C.sameIcon(l, i.sig)?.name; if (!n) continue; const q = o.find(x => x.n === n); q ? q.done &&= i.done : o.push({ n, done: i.done }); } return o; };
/** Compare une ligne lue au planning en cours. */
function diff(v) {
  const sta = when(v.sta), std = when(v.std), gap = o => Math.min(sta && o.sta ? Math.abs(o.sta - sta) : 9e15, std && o.std ? Math.abs(o.std - std) : 9e15, o.auto || (!o.sta && !o.std) ? 0 : 9e15), o = S.visits.filter(o => !o.fin && E.bare(o.reg) === E.bare(v.reg)).sort((a, b) => gap(a) - gap(b))[0];
  if (v.cancelled) return { k: 'x', t: 'Annulé dans FBO One' }; if (!o || gap(o) > 432e5) return { k: 'n', t: 'Nouveau' }; const c = [];
  if (sta && o.sta !== sta) c.push(`arrivée ${o.sta ? inp(o.sta) + ' → ' : ''}${inp(sta)}`); if (std && o.std !== std) c.push(`départ ${o.std ? inp(o.std) + ' → ' : ''}${inp(std)}`);
  for (const [k, n] of [['stand', 'poste'], ['paxIn', 'pax arrivée'], ['paxOut', 'pax départ'], ['from', 'provenance'], ['to', 'destination']]) if (v[k] != null && v[k] !== '' && String(o[k] ?? '') !== String(v[k])) c.push(`${n} ${o[k] != null && o[k] !== '' ? o[k] + ' → ' : ''}${v[k]}`);
  for (const s of svcOf(v)) { const q = o.services.find(x => x.n === s.n); if (!q) c.push(`${s.n} ajouté`); else if (s.done && !q.done) c.push(`${s.n} fait`); } if (o.auto) c.push('n’est plus un imprévu');
  return c.length ? { k: 'm', t: 'Modifié : ' + c.join(', ') } : { k: 's', t: 'Inchangé' };
}
const DN = { reg: 'immatriculation', sta: 'arrivée', std: 'départ', from: 'provenance', to: 'destination', pax: 'pax' };
function drawShot() {
  const b = $('sv'); if (!b) return; if (!shot) { b.innerHTML = ''; return; } const ds = shot.rows.map(diff), n = k => ds.filter(d => d.k === k).length, ask = shot.icons.filter(q => !shot.C.sameIcon([...(S.cfg.icons || []), ...shot.C.KNOWN], q.sig)), pl = (x, t) => `${x} ${t}${x > 1 ? 's' : ''}`;
  b.innerHTML = `<h2>${pl(shot.rows.length, 'avion')} lu${shot.rows.length > 1 ? 's' : ''}${shot.total ? ` sur ${shot.total} dans FBO One` : ''}</h2>
  ${shot.cuts.length ? `<p class="late">Ligne coupée : ${esc(shot.cuts.join(', '))}. Fais une autre capture un peu plus bas pour l’ajouter.</p>` : ''}
  ${ask.length ? `<div class="cc"><b>Que veulent dire ces icônes ?</b><p><small>Demandé une seule fois pour toute l’équipe. Laisse vide si tu ne sais pas encore.</small></p>${ask.map((q, i) => `<label class="ico"><img src="${q.url}" alt="Icône ${i + 1}" width="40" height="40"><input data-ic="${i}" maxlength="40" list="svl" placeholder="Nom du service"></label>`).join('')}<datalist id="svl">${E.SERVICES.map(s => `<option>${esc(s)}`).join('')}</datalist><button id="icok">Enregistrer ces noms</button></div>` : ''}
  <button class="pri wideb" id="ssave">${n('n') + n('m') + n('x') ? `Mettre à jour : ${[n('n') && pl(n('n'), 'nouveau').replace('nouveaus', 'nouveaux'), n('m') && pl(n('m'), 'modifié'), n('x') && pl(n('x'), 'annulé')].filter(Boolean).join(', ')}` : 'Rien de nouveau, fermer'}</button>
  ${shot.rows.map((v, i) => `<details class="sr2 ${v.doubt.length ? 'bad' : ''}" ${v.doubt.length ? 'open' : ''}><summary><span><b>${esc(v.reg || '?')}</b> ${esc(v.type)} <span class="k${ds[i].k}">${esc(ds[i].t)}</span>${v.doubt.length ? `<br><span class="late">À vérifier : ${esc([...new Set(v.doubt)].map(d => DN[d] || d).join(', '))}</span>` : ''}</span></summary><div class="f" data-r="${i}">${field('reg', 'Immatriculation', v.reg)}${field('type', 'Type', v.type)}${field('sta', 'Arrivée', v.sta && inp(when(v.sta)))}${field('std', 'Départ', v.std && inp(when(v.std)))}${field('from', 'Vient de', v.from)}${field('to', 'Va à', v.to)}${field('paxIn', 'Pax arrivée', v.paxIn, '', 'numeric')}${field('paxOut', 'Pax départ', v.paxOut, '', 'numeric')}${field('stand', 'Poste', v.stand)}<button data-rx="${i}" class="warn">Ne pas importer</button></div></details>`).join('')}
  <div class="row"><button id="sdrop">Annuler</button></div>`;
  b.onchange = e => { const r = e.target.closest('[data-r]'); if (!r) return; const v = shot.rows[r.dataset.r], k = e.target.name; v[k] = /^pax/.test(k) ? (e.target.value === '' ? null : +e.target.value) : k === 'sta' || k === 'std' ? e.target.value : e.target.value.toUpperCase(); v.doubt = v.doubt.filter(d => d !== (/^pax/.test(k) ? 'pax' : k)); };
  b.onclick = e => { const x = e.target.dataset.rx; if (x != null) { shot.rows.splice(x, 1); if (!shot.rows.length) shot = null; drawShot(); } };
  if ($('icok')) $('icok').onclick = async () => { const l = [...b.querySelectorAll('[data-ic]')].map(i => ({ sig: ask[i.dataset.ic].sig, name: i.value.trim() })).filter(q => q.name); if (!l.length) return toast('Écris au moins un nom.', 1); await act('POST', 'icons', { icons: l }); drawShot(); toast('Icônes enregistrées'); };
  $('sdrop').onclick = () => { shot = null; drawShot(); };
  $('ssave').onclick = async () => {
    const bad = shot.rows.find(v => !E.validReg(E.normReg(v.reg)) || (v.sta && !when(v.sta)) || (v.std && !when(v.std)) || (!v.sta && !v.std)); if (bad) return toast(`Vérifie ${bad.reg || 'la ligne sans immatriculation'} : immatriculation ou heure manquante.`, 1);
    const go1 = shot.rows.filter(v => diff(v).k !== 's'); if (go1.length) { const l = go1.map(v => ({ ...sched({ ...v, services: svcOf(v) }), ic: undefined, sync: true, cancelled: v.cancelled, handler: S.cfg.mine })); for (let i = 0; i < l.length; i += 40) await call('POST', 'visits', { visits: l.slice(i, i + 40) }); toast(`Planning à jour : ${go1.length} vol${go1.length > 1 ? 's' : ''}`); }
    shot = null; drawShot(); await refresh(); go('vols'); draw();
  };
}
function drawPv() {
  if (!$('pv')) return; $('pv').innerHTML = !prev.length ? '' : `<h2>${prev.length} vol${prev.length > 1 ? 's' : ''} à vérifier</h2>` + prev.map((p, i) => `<div class="pv f" data-i="${i}">${field('reg', 'Immatriculation', p.reg)}${field('sta', 'Arrivée', p.sta, 'HH:MM')}${field('std', 'Départ', p.std, 'HH:MM')}${field('from', 'Provenance', p.from)}${field('to', 'Destination', p.to)}${field('paxIn', 'Pax arrivée', p.paxIn, '', 'numeric')}${field('paxOut', 'Pax départ', p.paxOut, '', 'numeric')}${field('stand', 'Poste', p.stand)}${field('dest', 'Aéroport (OACI)', p.dest || base())}${field('handler', 'Société', p.handler)}<p class="wide">${p.services.length ? esc(p.services.map(s => s.n).join(', ')) : 'Aucun service'}${p.notes ? '<br>' + esc(p.notes) : ''}</p><button data-x="${i}">Retirer</button></div>`).join('') + `<div class="row"><button class="pri" id="addall">Suivre ces ${prev.length} vols</button></div>`;
  if (!prev.length) return; if (prev.length === 1) $('addall').textContent = 'Suivre ce vol';
  $('pv').oninput = e => { const d = e.target.closest('[data-i]'); if (d) prev[d.dataset.i][e.target.name] = e.target.value; };
  $('pv').onclick = e => { const x = e.target.dataset.x; if (x != null) { prev.splice(x, 1); drawPv(); } };
  $('addall').onclick = async () => { const bad = prev.find(p => !E.validReg(E.normReg(p.reg)) || (p.sta && !when(p.sta)) || (p.std && !when(p.std))); if (bad) return toast(`Vérifie ${bad.reg || 'la ligne sans immatriculation'} : immatriculation ou heure incorrecte.`, 1); const r = await act('POST', 'visits', { visits: prev.map(sched) }); prev = []; toast(`${r.made.length} vol${r.made.length > 1 ? 's' : ''} suivi${r.made.length > 1 ? 's' : ''}`); drawImport(); go('vols'); draw(); };
}

// --- Réglages ------------------------------------------------------------------
const NT = [['unplanned', 'Avion imprévu pour ma société'], ['tojet', 'Sors maintenant : il roule vers le parking'], ['soon2', 'Arrive tout de suite'], ['swap', 'Vol fait par un autre avion'], ['mismatch', 'Type d’avion différent du planning'], ['notoff', 'Avion qui devrait déjà voler'], ['elsewhere', 'Garé ailleurs que prévu'], ['leave', 'Bouge avec des services non cochés'], ['takeoff', 'Décollage de la provenance'], ['seen', 'Avion repéré'], ['soon', 'Arrive bientôt'], ['appr', 'En approche'], ['landing', 'Atterrissage'], ['bloc', 'Au parking'], ['delay', 'Changement d’horaire de 15 min ou plus'], ['goaround', 'Remise de gaz'], ['std', 'Départ proche et services restants'], ['offblock', 'Quitte le parking'], ['gone', 'Redécollage'], ['squawk', 'Code d’urgence 7700']];
function codeCard({ name, code }) {
  const url = location.origin + location.pathname + '#' + code.replace(/-/g, ''), txt = `AuBloc, code de ${name} : ${code}\n${url}`;
  $('icode').innerHTML = `<div class="cc"><p>Code de <b>${esc(name)}</b>, à lui envoyer maintenant. Il ne sera plus affiché.</p><b class="cd">${esc(code)}</b><button class="pri" id="ccp">Copier le message</button><p><small>Le code sert sur ses différents appareils. Ne le mets pas dans un groupe : chacun a le sien.</small></p></div>`;
  $('ccp').onclick = async () => { try { await navigator.clipboard.writeText(api.demo ? `AuBloc, code de ${name} : ${code}` : txt); toast('Copié'); } catch { toast('Copie refusée, note le code à la main', 1); } }; $('icode').scrollIntoView({ block: 'center' });
}
async function drawCfg() {
  const c = S.cfg, on = await api.subscribed?.();
  $('v-cfg').innerHTML = `<h2>Notifications</h2>${api.demo ? '<p>Dans la démo, les alertes s’affichent seulement à l’écran.</p>' : `<p>${on ? 'Actives sur cet appareil.' : 'Pas encore actives sur cet appareil. Sur iPhone, ajoute d’abord AuBloc à l’écran d’accueil et ouvre-la depuis son icône.'}</p><div class="row"><button class="${on ? '' : 'pri'}" id="pb">${on ? 'Désactiver ici' : 'Activer les notifications'}</button>${on ? '<button id="pt">Envoyer un essai</button>' : ''}</div>`}
  ${NT.map(([k, t]) => `<label class="sw">${t}<input type="checkbox" data-n="${k}" ${c.notify[k] ? 'checked' : ''}></label>`).join('')}
  ${crew() ? `<label class="sw"><b>Seulement mes avions et ceux que personne n’a pris</b><input type="checkbox" id="only" ${S.only ? 'checked' : ''}></label>` : ''}
  <h2>Équipe</h2><p>${S.me.admin ? 'Tout le monde partage le même planning. Chaque personne a son code, que tu peux retirer.' : `Tu es connecté comme ${esc(S.me.name)}. Seul le responsable change les accès et les réglages communs.`}</p>${S.team.map(x => `<div class="sw"><span>${esc(x.name)}${x.id === S.me.id ? ' (toi)' : ''}<br><small>${x.admin ? 'responsable' : x.on ? 'connecté' : 'code pas encore utilisé'}</small></span>${S.me.admin && !x.admin ? `<span class="row" style="margin:0"><button data-tc="${esc(x.id)}">Nouveau code</button><button data-tx="${esc(x.id)}" class="warn">Retirer</button></span>` : ''}</div>`).join('')}
  ${S.me.admin ? '<form id="inv" class="row"><input id="iname" placeholder="Prénom à inviter" maxlength="24" style="flex:1 1 160px;width:auto"><button class="pri">Inviter</button></form><div id="icode"></div>' : ''}
  <details><summary>Dernières actions</summary><ul class="tl">${S.log.map(x => `<li><span class="num">${hm(x.t)}</span><span>${esc(x.who)} ${esc(x.text)}</span></li>`).join('') || '<li>Rien pour l’instant.</li>'}</ul>${S.bin.map(b => `<button data-rb="${esc(b.id)}">Remettre ${esc(b.reg)}</button>`).join(' ')}</details>
  ${api.demo ? '' : '<div class="row"><button id="out">Se déconnecter</button></div>'}
  <div class="adm" ${S.me.admin ? '' : 'hidden'}>
  <h2>Veille des imprévus ${info('veille')}</h2><p>Surveille ${esc(city(c.base))} même appli fermée et signale les avions qui viennent chez ${esc(c.mine)} sans être au planning. ${c.spots.some(z => z.n === c.mine) ? '' : '<b class="late">Place d’abord ta zone, plus bas : sans elle, seuls les habitués en vol sont reconnus.</b>'}</p>
  <label class="sw">Veille active<input type="checkbox" data-w="on" ${c.watch.on ? 'checked' : ''}></label><label class="sw">De (heure)<input type="number" data-w="from" min="0" max="23" value="${c.watch.from}"></label><label class="sw">À (heure)<input type="number" data-w="to" min="1" max="24" value="${c.watch.to}"></label><label class="sw">Prévenir aussi quand la société est inconnue (beaucoup d’alertes)<input type="checkbox" data-w="unk" ${c.watch.unk ? 'checked' : ''}></label>
  <p><small>${Object.values(S.hist).filter(n => n === c.mine).length} habitués connus. Chaque planning importé en ajoute.</small></p>
  <h2>Délais ${info('delais')}</h2><label class="sw">Première alerte avant l’atterrissage (min)<input type="number" data-c="lead" min="2" max="90" value="${c.lead}"></label><label class="sw">Dernière alerte (min)<input type="number" data-c="lead2" min="1" max="60" value="${c.lead2}"></label><label class="sw">Rappel avant le départ (min)<input type="number" data-c="stdLead" min="5" max="180" value="${c.stdLead}"></label>
  <label class="sw">Roulage piste → parking (min)<input type="number" data-c="taxi" min="1" max="30" value="${c.taxi}" ${c.taxiAuto ? 'disabled' : ''}></label><p><small>${c.taxiAuto ? 'Calculé sur les derniers roulages observés.' : 'Se règle tout seul après 5 arrivées observées.'}</small></p>
  <h2>Aéroport et société</h2><label class="sw"><span>Aéroport par défaut ${info('base')}<br><small>${esc(place(c.base))}</small></span><input id="cb" style="width:130px" maxlength="40" placeholder="LFPB" autocomplete="off" value="${esc(c.base)}"></label><label class="sw">Ma société<input id="cm" style="width:180px" maxlength="40" value="${esc(c.mine)}"></label>
  <h2>Emplacements des sociétés ${info('zones')}</h2><p>L’appli reconnaît chez qui un avion est garé grâce à ces zones. Elles s’apprennent en choisissant la société sur la fiche d’un avion garé, ou en les plaçant ici sur la carte.</p>${api.demo ? '<p><small>Dans la démo, ces emplacements sont inventés.</small></p>' : ''}
  <div class="row"><select id="zn" style="flex:1 1 180px">${companies().map(n => `<option>${esc(n)}</option>`).join('')}</select><button class="pri" id="zs">Placer sur la carte</button></div>
  ${c.spots.map((z, i) => `<div class="sw"><span>${esc(z.n)}<br><small>rayon ${Math.round(z.r)} m</small></span><span class="row" style="margin:0"><button data-zr="${i}" data-d="-20" aria-label="Réduire">−</button><button data-zr="${i}" data-d="20" aria-label="Agrandir">+</button><button data-zv="${i}">Voir</button><button data-zx="${i}" class="warn">Retirer</button></span></div>`).join('') || '<p><small>Aucun emplacement enregistré.</small></p>'}
  ${api.demo ? '' : `<h2>Antenne</h2><p>${S.rx.at && now() - S.rx.at < 60000 ? `Connectée, ${S.rx.n} avions captés.` : S.rx.at ? `Muette depuis ${hm(S.rx.at)}.` : S.rx.key ? 'Clé créée, aucune donnée reçue pour l’instant.' : 'Facultative : une antenne près de l’aéroport donne des heures plus précises. Voir le dossier antenne.'}</p><div class="row"><button id="rk">${S.rx.key ? 'Changer la clé' : 'Créer une clé d’antenne'}</button></div><p id="rkv" style="overflow-wrap:anywhere"></p>`}
  <h2>Ma liste</h2><div class="row"><button id="clear" class="warn">Vider ma liste</button></div>
  </div>
  <h2>Affichage</h2><div class="seg" id="th">${[['', 'Auto'], ['light', 'Jour'], ['dark', 'Nuit']].map(([k, t]) => `<button data-th="${k}" aria-pressed="${ls.get('theme', '') === k}">${t}</button>`).join('')}</div>
  <h2>Bilan du jour</h2><p>Copie les heures relevées pour ton compte rendu.</p><div class="row"><button id="rep">Copier le bilan</button></div>
  ${api.plan ? '<h2>Aperçu</h2><p>Cette page montre ton planning, sans suivi en direct.</p><div class="row"><button id="ex">Voir un exemple d’imprévu</button></div>' : ''}
  <h2>Sources</h2><ul class="feeds">${S.feeds.map(f => `<li><b>${esc(f.id)}</b> ${f.err ? `<span class="warn">en pause (${esc(f.err)})</span>` : f.ok ? `répond, ${hm(f.ok)}` : 'en réserve'}</li>`).join('')}</ul>
  <p><small>Positions : <a href="https://adsb.fi">adsb.fi</a>, <a href="https://airplanes.live">airplanes.live</a>, <a href="https://adsb.lol">adsb.lol</a> (ODbL). Météo : aviationweather.gov. Aéroports : OurAirports. Heures données à titre indicatif, sans valeur opérationnelle officielle. Appli faite maison, sans lien avec un exploitant.</small></p>`;
  const Q = s => $('v-cfg').querySelector(s);
  $('v-cfg').onchange = async e => { const d = e.target.dataset; if (d.n) await act('PATCH', 'me', { notify: { [d.n]: e.target.checked } }); else if (e.target.id === 'only') await act('PATCH', 'me', { only: e.target.checked }); else if (d.w) { await act('PATCH', 'cfg', { watch: { [d.w]: e.target.type === 'checkbox' ? e.target.checked : e.target.value } }); } else if (d.c) await act('PATCH', 'cfg', { [d.c]: e.target.value }); else if (e.target.id === 'cb') { await act('PATCH', 'cfg', { base: e.target.value.trim().toUpperCase().slice(0, 4) }); toast(`Aéroport par défaut : ${place(base())}`); drawCfg(); if (bg === 'vac') setBase('vac'); } else if (e.target.id === 'cm') { await act('PATCH', 'cfg', { mine: e.target.value }); drawCfg(); } };
  if (Q('#pb')) Q('#pb').onclick = async () => { try { await api.push(!on, S.key); toast(on ? 'Notifications coupées ici' : 'Notifications activées'); } catch (e) { toast(e.message, 1); } drawCfg(); };
  if (Q('#rk')) Q('#rk').onclick = async () => { const r = await call('POST', 'rxkey'); Q('#rkv').innerHTML = `Clé, à copier maintenant :<br><b>${esc(r.key)}</b>`; };
  if (Q('#pt')) Q('#pt').onclick = async () => { const r = await call('POST', 'push/test'); toast(r.sent ? 'Essai envoyé' : 'Aucun appareil n’a accepté l’envoi', !r.sent); };
  if (Q('#clear')) Q('#clear').onclick = wipe;
  if (Q('#ex')) Q('#ex').onclick = swap;
  Q('#zs').onclick = () => { pending = Q('#zn').value; const n = pending; go('map'); pending = n; const a = ap(base()); map.setView([a.lat, a.lon], 15); setBase('sat'); toast(`Touche la carte au milieu du parking ${n}.`); };
  if (Q('#inv')) Q('#inv').onsubmit = async e => { e.preventDefault(); const r = await act('POST', 'team', { name: Q('#iname').value }); await drawCfg(); codeCard(r); };
  if (Q('#out')) Q('#out').onclick = () => { ls.set('token', ''); S = null; known = null; login(); };
  $('v-cfg').onclick = async e => { const d = e.target.dataset, sp = S.cfg.spots;
    if (d.tc) { const r = await act('POST', 'team', { id: d.tc }); await drawCfg(); return codeCard(r); }
    if (d.tx) { if (!d.ok) { e.target.dataset.ok = 1; e.target.textContent = 'Confirmer'; return; } await act('DELETE', 'team/' + d.tx); toast('Accès retiré'); return drawCfg(); }
    if (d.rb) { await act('POST', 'restore/' + d.rb); toast('Vol remis dans la liste'); return drawCfg(); }
 if (d.zv) { go('map'); map.setView([sp[d.zv].lat, sp[d.zv].lon], 17); } else if (d.zr) { await act('PATCH', 'cfg', { spots: sp.map((z, i) => i === +d.zr ? { ...z, r: z.r + +d.d } : z) }); drawCfg(); } else if (d.zx) { await act('PATCH', 'cfg', { spots: sp.filter((_, i) => i !== +d.zx) }); drawCfg(); } };
  Q('#th').onclick = e => { const k = e.target.dataset.th; if (k == null) return; ls.set('theme', k); theme(); drawCfg(); };
  Q('#rep').onclick = async () => { const o = [...S.visits].sort((a, b) => inKey(a) - inKey(b)).map(v => { const g = (k, n) => { const e = E.ev(v, k); return e ? `${n} ${hms(e.t)}${e.approx ? ' (est.)' : e.manual ? ' (pointé)' : ''}` : ''; }; return [v.reg, E.typeName(v.type), co(v) ? co(v).n + HOW[co(v).how] : '', g('landing', 'atterri'), g('bloc', 'parking'), g('offblock', 'départ parking'), g('gone', 'décollé'), v.services.length ? `services ${v.services.length - todo(v)}/${v.services.length}` : ''].filter(Boolean).join(', '); }).join('\n'); try { await navigator.clipboard.writeText(o || 'Aucun vol'); toast('Bilan copié'); } catch { toast('Copie refusée par le navigateur', 1); } };
}

// --- Ensemble ------------------------------------------------------------------
function theme() { const t = ls.get('theme', ''); if (!api.demo || t) t ? document.documentElement.dataset.theme = t : delete document.documentElement.dataset.theme; document.body.classList.toggle('dark', getComputedStyle(document.documentElement).colorScheme === 'dark' || (!t && !document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme:dark)').matches)); }
function go(t) {
  tab = t; for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.t === t);
  for (const k of ['vols', 'ap', 'cfg']) $('v-' + k).hidden = k !== t && !(t === 'map' && k === 'vols' && innerWidth >= 900);
  if (t !== 'vols') { $('detail').hidden = true; } $('v-map').hidden = t !== 'map' && innerWidth < 900; $('mf').hidden = t === 'ap';
  if (t !== 'map') { pending = null; refs = null; }  if (t === 'ap') { drawAp(); if (!$('read')) drawImport(); } if (t === 'cfg') drawCfg(); if (t === 'vols') drawDetail(); setTimeout(() => map.invalidateSize(), 0);
}
function windRw(m) { const b = E.toRw(S.rw[m.id]).flatMap(q => { const h = E.bearing(q.la, q.lo, q.lb, q.lob), l = E.dist(q.la, q.lo, q.lb, q.lob); return [[q.a, h, l], [q.b, (h + 180) % 360, l]]; }).filter(x => E.angle(x[1], m.wdir) < 80).sort((x, y) => y[2] - x[2])[0]; return b ? `, vent face à la piste ${b[0]}` : ''; }
function wx() {
  $('sim').hidden = !globalThis.AUBLOC_PLAN || api.plan;
  const m = S.metar, last = Math.max(...S.feeds.map(f => f.ok)), dead = !api.demo && S.feeds.every(f => f.err), w = $('wx');
  w.textContent = api.plan ? '' : api.demo ? 'Exemple, avions inventés' : dead ? 'Suivi en direct indisponible, nouvel essai automatique' : last && now() - last > 120000 ? `Suivi en direct arrêté depuis ${hm(last)}` : ''; w.hidden = !w.textContent;
  $('meteo').textContent = m ? `Vent ${m.wdir === 'VRB' ? 'variable' : String(m.wdir).padStart(3, '0') + '°'} ${m.wspd} kt${m.wgst ? `, rafales ${m.wgst}` : ''}, ${Math.round(m.temp)} °C${m.wdir !== 'VRB' && m.wspd >= 3 ? windRw(m) : ''}` : ''; $('meteo').hidden = !m;
}
function draw() { if (!S) return; $('g-lbg').textContent = city(base()); drawList(); if (tab === 'vols') drawDetail(); drawAp(); drawMap(); wx(); }
async function refresh() {
  const d = await call('GET', 'state?sel=' + (sel || '') + (tab === 'ap' || $('m-all').checked ? '&ap=' + (tab === 'ap' ? view : S?.cfg.base || view) : '')); off = d.now - Date.now(); S = d;
  const ids = new Set(d.visits.flatMap(v => v.st.events.map(e => v.id + e.k + e.t)));
  if (known) for (const v of d.visits) for (const e of v.st.events) if (!known.has(v.id + e.k + e.t) && !e.manual && d.cfg.notify[e.k] !== false && known.size) { const x = E.describe(e, v, place, hm, S.cfg.mine); toast(`${v.reg} : ${x.title}${x.body ? ', ' + x.body : ''}`); }
  known = ids; draw();
}
/** Propositions du bandeau : mes avions, un avion à ajouter, des aéroports. */
async function suggest(q) {
  const b = E.bare(q), reg = E.normReg(q), o = []; if (b.length < 2) return [];
  for (const v of S.visits.filter(v => !v.fin && E.bare(v.reg).startsWith(b)).slice(0, 4)) o.push({ k: 'open', v: v.id, main: v.reg, sub: 'Déjà dans ma journée, ouvrir la fiche' });
  const aps = (await airportsOf(q)).map(a => apOpt(a, [a.name && a.name !== a.city ? a.name : '', 'aéroport, voir les avions'].filter(Boolean).join(' · '))), plane = b.length >= 4 && b.length <= 8 && /-|\d/.test(reg) && E.validReg(reg) && !o.some(x => x.main === reg) ? [{ k: 'add', v: reg, main: reg, sub: `Avion, ajouter à ma journée (${city(base())})` }] : [];
  return [...o, ...(aps.length && !/[-\d]/.test(q) ? [...aps, ...plane] : [...plane, ...aps])];
}
const run = async o => { const i = $('reg'); i.value = ''; i.blur(); if (o.k === 'open') return open(o.v); if (o.k === 'ap') return showAp(o.v); const id = await addOne(o.v, base()); if (id) open(id); };
combo($('reg'), suggest, run);
$('quick').onsubmit = async e => { e.preventDefault(); const q = $('reg').value; if (!q.trim()) return $('reg').focus(); const l = await suggest(q); if (!l.length) return toast(`Rien trouvé pour « ${q.trim()} ». Tape une immatriculation (F-HABC) ou un aéroport (LFPB, Nice).`, 1); $('reg').combo.close(); run(l[0]); };
combo($('f-ap'), async q => (await airportsOf(q)).map(a => apOpt(a)), o => { fap = { icao: o.v, city: o.a.city }; $('f-ap').value = o.main; $('f-ap').blur(); drawList(); });
$('f-ap').addEventListener('input', () => { if (fap) { fap = null; drawList(); } }); $('f-ap').addEventListener('blur', () => setTimeout(() => { if (!fap) $('f-ap').value = ''; }, 200));
$('fclr').onclick = () => { fap = null; for (const i of ['f-q', 'f-co', 'f-ap', 'f-svc']) $(i).value = ''; drawList(); };
const hint = () => { $('reg').placeholder = innerWidth < 600 ? 'F-HABC ou LFPB' : 'Avion (F-HABC) ou aéroport (LFPB, Nice)'; }; hint(); addEventListener('resize', hint);
document.addEventListener('focusin', e => { const i = e.target; if (i.matches?.('#edit [name=from], #edit [name=to], #edit [name=dest], #cb')) apField(i); });
const wipe = async e => { const b = e.target; if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = 'Confirmer : tout retirer'; setTimeout(() => { delete b.dataset.ok; b.textContent = 'Vider ma liste'; }, 5000); return; } if (!S.me.admin) return toast('Réservé au responsable de l’équipe.', 1); for (const v of S.visits) await call('DELETE', 'visits/' + v.id); await refresh(); toast('Liste vidée'); };
$('list').onclick = e => { if (e.target.dataset.goap) return showAp(e.target.dataset.goap); const g = e.target.dataset.take; if (g) { e.target.disabled = true; addOne(g, base()); return; } const b = e.target.closest('[data-id]'); if (b) open(b.dataset.id); };
$('dirs').onclick = e => { const d = e.target.dataset.d; if (d) { dir = d; drawList(); } };
$('tabs').onclick = e => { const t = e.target.dataset.t; if (t) { if (t === 'vols') sel = null; go(t); draw(); } };
$('base').onclick = e => { const b = e.target.dataset.b; if (!b) return; refs = null; setBase(b, true); if (api.demo && b !== 'vac') toast('Ce fond s’affiche dans l’appli en ligne, pas dans l’aperçu.'); };
$('g-lbg').onclick = () => { const a = ap(base()); map.setView([a.lat, a.lon], 14); };
$('g-all').onclick = () => { const p = S.visits.filter(v => !v.fin && v.st.last).map(v => [v.st.last.lat, v.st.last.lon]); p.length ? map.fitBounds(p, { padding: [50, 50], maxZoom: 14 }) : toast('Aucun de tes avions n’a encore de position.'); };
for (const i of ['f-q', 'f-svc', 'f-co']) $(i).addEventListener('input', drawList);
for (const i of ['m-all', 'm-biz', 'm-gnd', 'm-air', 'm-alt']) $(i).addEventListener('input', drawMap);
addEventListener('resize', () => go(tab)); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', theme);
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.id) { refresh().then(() => open(e.data.id)); } });
setInterval(() => { $('clock').textContent = hm(now()); $('utc').textContent = F(now(), { timeZone: 'UTC' }) + ' UTC'; }, 500);

const swap = () => { api = demoApi(api.plan ? null : globalThis.AUBLOC_PLAN); S = null; known = null; sel = null; for (const m of marks.values()) m.remove(); marks.clear(); zone.k = ''; go('vols'); loop(); };
$('sim').onclick = swap;
let timer;
async function loop() { clearTimeout(timer); if (!document.hidden) await refresh().catch(() => { if (S) { $('wx').hidden = false; $('wx').textContent = 'Connexion perdue, nouvel essai automatique'; }; }); if ($('login').hidden) timer = setTimeout(loop, api.demo ? 1000 : 7000); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && S) loop(); });
async function start() { $('login').hidden = true; $('app').hidden = false; if (!map) initMap(); theme(); go('vols'); await loop(); if (bg === 'vac') setBase('vac'); if (S && !api.demo) { const a = ap(base()); map.setView([a.lat, a.lon], innerWidth < 900 ? 12 : 13); } const id = new URLSearchParams(location.search).get('vol'); if (id && S) open(id); if (api.demo && S) { map.setView([E.LFPB.lat, E.LFPB.lon], innerWidth < 900 ? 12 : 13); } }
async function login() {
  clearTimeout(timer); $('app').hidden = true; $('login').hidden = false; const h = await api.call('GET', 'hello').catch(() => null);
  $('lname').hidden = !h || h.data.ready; const hc = location.hash.slice(1); if (/^[A-Z0-9]{12}$/.test(hc)) $('code').value = hc;
  $('l-txt').textContent = !h ? 'Serveur injoignable. Recharge la page dans un instant.' : h.data.ready ? 'Entre ton code personnel.' : 'Première ouverture : tu deviens le responsable de l’équipe. Choisis ton prénom et un code d’au moins 6 caractères.';
}
$('login').onsubmit = async e => { e.preventDefault(); const r = await api.call('POST', 'login', { code: $('code').value, name: $('name').value }); if (!r.data.token) { $('l-err').textContent = r.data.error; return; } ls.set('token', r.data.token); history.replaceState(null, '', location.pathname); $('code').value = ''; $('l-err').textContent = ''; start(); };
api.demo || (ls.get('token') && !/^#[A-Z0-9]{12}$/.test(location.hash)) ? start() : login(); theme();
if (!api.demo) navigator.serviceWorker?.register('sw.js').catch(() => {});
