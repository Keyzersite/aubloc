// Démo : vols et immatriculations inventés, même moteur que le serveur.
import * as E from './engine.js';
import { flight } from './demo.js';
const A = [['LFPB', 'LBG', 48.9623, 2.4365, 218, 'Le Bourget', 'FR'], ['LFMN', 'NCE', 43.6584, 7.2159, 12, 'Nice', 'FR'], ['LSGG', 'GVA', 46.2381, 6.109, 1411, 'Genève', 'CH'], ['EGGW', 'LTN', 51.8747, -.3683, 526, 'Luton', 'GB'], ['LEMD', 'MAD', 40.4719, -3.5626, 1998, 'Madrid', 'ES'], ['LIML', 'LIN', 45.4451, 9.2767, 353, 'Milan', 'IT'], ['LFMD', 'CEQ', 43.542, 6.9535, 13, 'Cannes', 'FR'], ['EDDM', 'MUC', 48.3538, 11.7861, 1487, 'Munich', 'DE'], ['EBBR', 'BRU', 50.9014, 4.4844, 184, 'Bruxelles', 'BE']];
const M = 60000;
export function demoApi(plan) {
  const X = plan ? 1 : 12, d0 = new Date(); if (!plan) d0.setHours(14, 6, 0, 0); const start = +d0, real = Date.now(), now = () => start + (Date.now() - real) * X, at = m => start + m * M;
  const ap = c => { const a = A.find(x => x[0] === c); return [a[2], a[3], a[4]]; };
  const cfg = { lead: 30, lead2: 10, stdLead: 30, watch: { on: true, from: 6, to: 23, unk: false }, taxi: 5, taxiAuto: false, base: 'LFPB', mine: 'Jet Aviation', spots: [{ n: 'Jet Aviation', lat: 48.9592, lon: 2.4405, r: 170 }, { n: 'Signature', lat: 48.9678, lon: 2.4337, r: 240 }], notify: { unplanned: true, tojet: true, soon2: true, mismatch: true, swap: true, notoff: true, elsewhere: true, leave: true, takeoff: true, seen: true, appr: false, soon: true, landing: true, bloc: true, delay: true, goaround: true, std: true, offblock: true, gone: true, squawk: true } };
  const V = [], fl = new Map(), hist = { DCZDM: 'Jet Aviation', FDEMA: 'Jet Aviation' }, scan = new Map(), skip = {}; let n = 0; const names = Object.fromEntries(A.map(a => [a[0], [a[5], a[2], a[3]]])), D = c => { const a = A.find(x => x[0] === c); return a && { icao: a[0], lat: a[2], lon: a[3], elev: a[4] }; };
  const mk = (x, f) => { const v = { id: 'd' + ++n, dest: 'LFPB', created: start - 5 * 36e5, stand: '', notes: '', paxIn: null, paxOut: null, from: '', to: '', type: '', vip: false, sta: null, std: null, ...x, services: (x.services || []).map(s => typeof s === 'string' ? { n: s.replace('*', ''), done: s.includes('*') } : s), st: E.newState() }; if (f) fl.set(v.reg, flight({ hex: 'de' + n, reg: v.reg, type: v.type, from: ap(v.from), to: v.to ? ap(v.to) : undefined, ...f })); V.push(v); return v; };
  mk({ reg: 'F-ZDMA', type: 'FA7X', from: 'LFMN', to: 'LSGG', paxIn: 4, paxOut: 6, stand: 'A4', sta: at(-83), std: at(34), services: ['GPU*', 'Carburant*', 'Catering', 'Bagages'], notes: 'Catering à livrer 20 min avant le départ.' }, { t0: at(-160), out: at(33), stand: [48.9589, 2.4398] });
  mk({ reg: 'OE-ZDM', type: 'C68A', from: 'EDDM', to: 'EBBR', paxIn: 2, paxOut: 3, stand: 'B2', sta: at(-20), std: at(75), services: ['GPU', 'Bagages', 'Transport pax'], vip: true }, { t0: at(-92), out: at(76), stand: [48.9596, 2.4412] });
  mk({ reg: 'N900ZD', type: 'GLF6', from: 'LEMD', to: 'LIML', paxIn: 8, paxOut: 5, stand: 'A1', sta: at(4), std: at(120), services: ['GPU', 'Carburant', 'Toilettes', 'Catering', 'Bagages'] }, { t0: at(-85), out: at(122), stand: [48.9586, 2.4409] });
  mk({ reg: 'D-CZDM', type: 'E55P', from: 'LSGG', paxIn: 3, stand: 'B5', sta: at(37), services: ['Bagages', 'Hangar'] }, { t0: at(-14), stand: [48.9599, 2.4402] });
  mk({ reg: 'G-ZDMO', type: 'GL7T', from: 'EGGW', to: 'LFMD', paxIn: 6, paxOut: 6, sta: at(78), std: at(170), services: ['GPU', 'Carburant', 'Eau'] }, { t0: at(-1), out: at(172), stand: [48.9592, 2.4391] });
  mk({ reg: 'HB-ZDM', type: 'PC24', from: 'LSGG', to: 'LIML', paxIn: 1, paxOut: 4, stand: 'C1', sta: at(-147), std: at(-22), services: ['Carburant*', 'Bagages*'] }, { t0: at(-200), out: at(-21), stand: [48.9584, 2.4401] });
  if (plan) { V.length = 0; fl.clear(); cfg.spots = []; for (const x of plan) { const c = E.clean(x), t = q => q ? +new Date(q.replace(' ', 'T')) : null, v = mk({ ...c, dest: 'LFPB', sta: t(x.sta), std: t(x.std) }); if (c.arrived) E.mark(v, 'bloc', v.sta, true); } for (const [c, n, a, b] of [['ELLX', 'Luxembourg', 49.6266, 6.2115], ['LFLB', 'Chambéry', 45.6381, 5.8803], ['EYVI', 'Vilnius', 54.6341, 25.2858], ['LTFJ', 'Istanbul', 40.8986, 29.3092], ['LFLP', 'Annecy', 45.9294, 6.0992], ['LFBA', 'Agen', 44.1747, .5906]]) names[c] = [n, a, b]; }
  const amb = plan ? [] : ['LFMN', 'EGGW', 'LIML', 'EDDM', 'EBBR', 'LEMD'].map((c, i) => flight({ hex: 'ab' + i, reg: 'F-DEM' + 'ABCDEF'[i], type: ['C56X', 'CL35', 'PC12', 'F2TH', 'A320', 'BE20'][i], from: ap(c), to: ap('EBBR'), t0: at([-70, -45, 10, -120, 5, -20][i]), out: at([90, 40, 200, 20, 260, 130][i]), stand: [48.9655 + i * .0009, 2.4322 + i * .0006] }));
  const me = { id: 'admin', name: 'Toi', admin: true }, team = [{ ...me }, { id: 'c1', name: 'Collègue 1', on: true }, { id: 'c2', name: 'Collègue 2', on: false }], log = [], bin = []; let only = false; V[1].who = { id: 'c1', name: 'Collègue 1' };
  let sim = start - 210 * M; const ctx = () => ({ airports: A, dest: E.LFPB, cfg });
  const cx = v => ({ ...ctx(), dest: D(v.dest) || E.LFPB });
  const run = to => { for (; sim < to; sim += 10000) for (const v of V) { const f = fl.get(v.reg), a = f?.at(sim); if (a) E.observe(v, a, sim, cx(v)); E.tick(v, sim, cx(v)); } };
  const look = () => { if (plan) return; const l = local(now(), E.LFPB), known = new Set(V.map(v => E.bare(v.reg))); for (const f of E.watch(scan, l, now(), ctx(), hist, known, skip).found) { const { v } = E.adopt(f, 'd' + ++n, now(), cfg.mine); fl.set(v.reg, amb.find(a => a.reg === v.reg)); V.push(v); } };
  run(start);
  if (!plan) for (const g of ['G-ZDMO', 'HB-ZDM', 'OE-ZDM']) { const i = V.findIndex(v => v.reg === g); amb.push(fl.get(g)); if (g !== 'OE-ZDM') V.splice(i, 1); }
  const local = (t, w) => [...fl.values(), ...amb].map(f => f.at(t)).filter((a, i, l) => a && l.findIndex(b => b?.reg === a.reg) === i).map(a => ({ ...a, d: E.dist(a.lat, a.lon, w.lat, w.lon) })).filter(a => a.d < 148000).sort((a, b) => a.d - b.d);
  return {
    demo: true, plan: !!plan, now,
    async call(m, p, b) {
      run(now()); if (p.startsWith('state')) look(); const v = V.find(x => p.startsWith('visits/' + x.id)), ok = data => ({ status: 200, data: structuredClone(data) });
      if (p.startsWith('airport/')) { const a = A.find(x => x[0] === p.slice(8) || x[1] === p.slice(8)); return ok(a ? { icao: a[0], lat: a[2], lon: a[3] } : { error: 'Hors démo' }); }
      if (p.startsWith('airports?')) return ok({ list: E.findAirports(A.map(a => [...a.slice(0, 7), '']), decodeURIComponent(p.split('q=')[1])) });
      const w = D(p.split('ap=')[1]);
      if (p.startsWith('state')) return ok({ me, team, only, log, bin, now: now(), visits: V.map(v => ({ ...v, fin: E.finished(v, now()) })), local: w ? local(now(), w) : [], localAt: now(), view: w || null, hist, watching: !plan, radar: E.unsure(scan, hist, cfg.mine), rx: {}, rw: { LFPB: E.RUNWAYS.map(r => [r.a, r.b, r.la, r.lo, r.lb, r.lob]) }, cfg, feeds: [{ id: 'simulateur', ok: now(), err: '' }], metar: null, names });
      if (p === 'visits') { const made = []; for (const x of b.visits) { const c = E.clean(x), old = V.find(q => q.reg === c.reg); if (old) { made.push(old.id); continue; } const live = amb.find(a => a.reg === c.reg) || fl.get(c.reg);
        if (plan) { const v = mk({ ...c, dest: c.dest || cfg.base, sta: x.sta || null, std: x.std || null, created: now() }); if (c.arrived && v.sta) E.mark(v, 'bloc', v.sta, true); made.push(v.id); continue; } if (live) fl.set(c.reg, live); made.push(mk({ ...c, sta: x.sta || null, std: x.std || null, created: now(), dest: c.dest || cfg.base, from: c.from || (live ? '' : 'LFMN') }, live ? null : { t0: now() - 55 * M, out: now() + 120 * M, type: c.type || 'C56X' }).id); } return ok({ made, refus: [] }); }
      if (p === 'team') { let x = team.find(q => q.id === b.id); if (!x) { if (!b.name.trim()) return ok({ error: 'Écris un prénom.' }); team.push(x = { id: 'c' + team.length + Date.now(), name: b.name.trim() }); } return ok({ name: x.name, code: 'DEMO-DEMO-DEMO' }); }
      if (p.startsWith('team/')) { team.splice(team.findIndex(x => x.id === p.slice(5)), 1); return ok({ ok: 1 }); }
      if (p === 'me') { if ('only' in b) only = b.only; Object.assign(cfg.notify, b.notify); return ok({ ok: 1 }); }
      if (v && p.endsWith('/take')) { v.who = b.on ? { id: me.id, name: me.name } : null; if (v.auto) v.ack = true; return ok({ ok: 1 }); }
      if (v && p.endsWith('/svc')) { const o = v.services.find(x => x.n === b.n); if (b.do === 'remove') v.services = v.services.filter(x => x !== o); else if (!o) v.services.push({ n: b.n, done: false }); else Object.assign(o, { done: b.done, by: b.done ? me.name : '', at: b.done ? now() : null }); return ok({ ok: 1 }); }
      if (p === 'cfg') { Object.assign(cfg, b, { watch: { ...cfg.watch, ...b.watch }, notify: { ...cfg.notify, ...b.notify } }); return ok({ cfg }); }
      if (v && m === 'DELETE') { skip[E.bare(v.reg)] = now(); V.splice(V.indexOf(v), 1); } else if (v && p.endsWith('/park')) { v.handler = b.n; if (v.st.park) cfg.spots = E.learn(cfg.spots, b.n, v.st.park.lat, v.st.park.lon); } else if (v && p.endsWith('/mark')) E.mark(v, b.k, b.t); else if (v) Object.assign(v, b, 'paxIn' in b ? { paxIn: E.clean(b).paxIn, paxOut: E.clean(b).paxOut } : {});
      return ok({ ok: 1 });
    },
  };
}
