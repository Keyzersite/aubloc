import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import * as E from '../public/engine.js'; import { flight } from '../public/demo.js'; import { encrypt, makeVapid, authHeader, b64 } from '../src/push.js'; import { lastLeg } from '../src/feeds.js';
import * as ece from 'http_ece'; import crypto from 'node:crypto';
const airports = JSON.parse(fs.readFileSync(new URL('../src/airports.json', import.meta.url)));
const ctx = { airports, dest: E.LFPB, cfg: { lead: 15, taxi: 6, stdLead: 30 } };
const T0 = Date.UTC(2026, 11, 22, 10);
function run(plan, step = 10000, { drop = () => false, v = {} } = {}) {
  const x = { id: 'a', reg: 'F-TEST', dest: 'LFPB', created: T0, services: [], st: E.newState(), ...v }, log = [];
  for (let t = plan.start; t < plan.end; t += step) { const a = drop(t) ? null : plan.at(t); const r = [...(a ? E.observe(x, a, t, ctx) : []), ...E.tick(x, t, ctx)]; r.forEach(e => log.push({ ...e, now: t })); }
  return { x, log };
}
const plan = o => flight({ from: [43.6584, 7.2159, 12], t0: T0, out: T0 + 3 * 3600000, ...o });
const k = l => l.map(e => e.k);
test('rotation complète Nice → Le Bourget → départ', () => {
  const p = plan({}), { x, log } = run(p);
  assert.deepEqual(k(log), ['origin', 'takeoff', 'soon', 'appr', 'soon2', 'landing', 'bloc', 'offblock', 'gone'].sort((a, b) => k(log).indexOf(a) - k(log).indexOf(b)));
  assert.equal(E.ev(x, 'takeoff').ap, 'LFMN'); assert.equal(E.ev(x, 'landing').ap, 'LFPB'); assert.ok(E.ev(x, 'landing').rw);
  for (const [n, want] of [['takeoff', p.T.off], ['landing', p.T.land], ['bloc', p.T.bloc], ['offblock', p.T.out], ['gone', p.T.gone]]) { const d = Math.abs(E.ev(x, n).t - want) / 1000; console.log(n, 'écart', d, 's'); assert.ok(d <= 25, n + ' ' + d); }
});
test('ETA : écart raisonnable en croisière et en approche', () => {
  const p = plan({}); const x = { reg: 'F-TEST', dest: 'LFPB', services: [], st: E.newState() };
  for (let t = p.start; t < p.T.land; t += 10000) { E.observe(x, p.at(t), t, ctx); const left = (p.T.land - t) / 60000; if (x.st.eta && [40, 20, 10, 5].some(m => Math.abs(left - m) < .09)) { const er = (x.st.eta - p.T.land) / 60000; console.log('ETA à', left.toFixed(0), 'min : écart', er.toFixed(1), 'min'); assert.ok(Math.abs(er) < 6); } }
});
test('attente au roulage : heure bloc corrigée, un seul bloc final', () => { const p = plan({ hold: 150000 }), { x } = run(p); assert.equal(x.st.events.filter(e => e.k === 'bloc').length, 1); assert.ok(Math.abs(E.ev(x, 'bloc').t - p.T.bloc) < 25000); });
test('signal perdu en finale → atterrissage estimé', () => { const p = plan({}), { x } = run(p, 10000, { drop: t => t > p.T.land - 60000 && t < p.T.out - 6e5 }); const l = E.ev(x, 'landing'); assert.ok(l.approx); assert.ok(Math.abs(l.t - p.T.land) < 60000); });
test('transpondeur coupé au parking → bloc estimé', () => { const p = plan({}), { x } = run(p, 10000, { drop: t => t > p.T.bloc + 30000 && t < p.T.out - 6e5 }); const b = E.ev(x, 'bloc'); assert.ok(b.approx && Math.abs(b.t - p.T.bloc) < 40000); });
test('avion découvert en vol', () => { const p = plan({}), { log } = run(p, 10000, { drop: t => t < p.T.off + 1.2e6 }); assert.equal(log[0].k, 'seen'); });
test('avion déjà au sol au Bourget', () => { const p = plan({}), { log } = run(p, 10000, { drop: t => t < p.T.bloc + 6e5 }); assert.deepEqual(k(log), ['onground', 'offblock', 'gone']); });
test('retard et rappel de départ', () => { const p = plan({}), { log } = run(p, 10000, { v: { sta: p.T.land - 40 * 60000, std: p.T.out + 60000, services: [{ n: 'GPU' }] } }); assert.ok(k(log).includes('delay')); assert.deepEqual(log.find(e => e.k === 'std').left, ['GPU']); });
test('société : zone, prévision, habitude, apprentissage', () => {
  const p = plan({}), sp = [{ n: 'Jet Aviation', lat: 48.9592, lon: 2.4405, r: 100 }], h = { FTEST: 'Signature' };
  const a = run(p, 10000, { drop: t => t > p.T.off + 6e5 }).x; assert.deepEqual(E.company(a, sp, h), { n: 'Signature', how: 'habituel' }); a.handler = 'Jetex'; assert.equal(E.company(a, sp, h).how, 'prevu');
  const b = run(p, 10000, { drop: t => t > p.T.bloc + 3e5 }).x; assert.deepEqual(E.company(b, sp, h), { n: 'Jet Aviation', how: 'vu' }); assert.equal(E.company(b, [], h), null);
  const l = E.learn(sp, 'Jetex', b.st.park.lat, b.st.park.lon); assert.equal(l.length, 1); assert.equal(E.company(b, l, h).n, 'Jetex');
});
test('autre aéroport : arrivée suivie à Nice, départ du Bourget ignoré comme arrivée', () => {
  const p = plan({ to: [43.6584, 7.2159] }), nce = { icao: 'LFMN', lat: 43.6584, lon: 7.2159, elev: 12 }, x = { reg: 'F-TEST', dest: 'LFMN', services: [], st: E.newState() }; let e;
  for (let t = p.T.bloc; t < p.end; t += 10000) { const a = p.at(t); if (a) E.observe(x, a, t, { ...ctx, dest: nce, runways: () => [] }); if (x.st.eta) e = x.st.eta; }
  assert.equal(x.st.events[0].k, 'origin'); assert.equal(E.ev(x, 'takeoff').ap, 'LFPB'); assert.ok(E.ev(x, 'appr')); assert.ok(e);
});
const jet = { ...ctx.cfg, lead: 30, mine: 'Jet Aviation', spots: [{ n: 'Jet Aviation', lat: 48.9592, lon: 2.4405, r: 80 }] };
function veille(p, hist, spots = jet.spots, skip = {}) { const scan = new Map(), f = []; for (let t = p.start; t < p.end && !f.length; t += 10000) { const a = p.at(t); if (a) f.push(...E.watch(scan, [a], t, { ...ctx, cfg: { ...jet, spots } }, hist, new Set(), skip).found.map(x => ({ ...x, t }))); } return { f, scan }; }
test('veille : habitué vu tôt, inconnu vu au roulage, autre société ignorée', () => {
  const p = plan({}); const h = veille(p, { FTEST: 'Jet Aviation' }).f[0]; assert.equal(h.why, 'habit'); console.log('habitué signalé', ((p.T.land - h.t) / 60000).toFixed(0), 'min avant'); assert.ok(p.T.land - h.t > 15 * 60000);
  const r = veille(p, {}).f[0]; assert.equal(r.why, 'roll'); assert.ok(r.t < p.T.bloc); console.log('inconnu signalé', Math.round((p.T.bloc - r.t) / 1000), 's avant le parking');
  assert.equal(veille(p, {}, [{ n: 'Signature', lat: 48.9592, lon: 2.4405, r: 80 }]).f.length, 0); assert.equal(veille(p, { FTEST: 'Jet Aviation' }, jet.spots, { FTEST: p.T.off }).f.length, 0);
  const { v, e } = E.adopt(r, 'x', r.t, 'Jet Aviation'); assert.ok(v.auto && e.k === 'unplanned');
});
test('veille : un habitué qui se pose ailleurs est retiré', () => { const v = { auto: true, why: 'habit', dest: 'LFPB', st: { ...E.newState(), phase: 'origin', events: [{ k: 'landing', t: 1, ap: 'LFPG' }] } }; assert.ok(E.astray(v, 2)); assert.ok(!E.astray({ ...v, ack: true }, 2)); });
test('finale du Bourget, pas celle de CDG', () => { const [la, lo] = [48.974 + .02, 2.45825 + .0745]; assert.ok(E.onFinal({ lat: la, lon: lo, alt: 1500, trk: 248 }, E.RUNWAYS)); assert.ok(!E.onFinal({ lat: 49.02, lon: 2.62, alt: 1800, trk: 265 }, E.RUNWAYS)); });
test('contrôles : type, société, départ avec services restants, pas décollé', () => {
  const p = plan({}), go = (v, spots = jet.spots, from) => { const x = { reg: 'F-TEST', dest: 'LFPB', services: [], st: E.newState(), ...v }, l = []; for (let t = p.start; t < p.end; t += 10000) { const a = p.at(t), c = { ...ctx, from, cfg: { ...jet, spots } }; l.push(...(a ? E.observe(x, a, t, c) : []), ...E.tick(x, t, c)); } return { x, l }; };
  const a = go({ tp: 'PC12', services: [{ n: 'GPU' }] }); assert.equal(a.l.filter(e => e.k === 'mismatch').length, 1); assert.deepEqual(a.l.find(e => e.k === 'leave').left, ['GPU']); assert.ok(a.l.find(e => e.k === 'tojet').t < E.ev(a.x, 'bloc').t);
  const b = run(p, 10000, { drop: t => t > p.T.bloc + 3e5 }).x; b.handler = 'Jet Aviation'; const far = [{ n: 'Jet Aviation', lat: 48.975, lon: 2.44, r: 80 }];
  assert.deepEqual(E.settle(b, { ...jet, spots: far }).away, { n: null }); assert.ok(E.settle(b, { ...jet, spots: [] }).learn); assert.equal(E.settle(b, { ...jet, spots: [{ n: 'Jetex', lat: 48.9592, lon: 2.4405, r: 80 }] }).away.n, 'Jetex'); assert.deepEqual(E.settle(b, jet), {});
  const v = { reg: 'X', sta: T0, services: [], st: E.newState(), type: 'GLF6' }, c = { ...ctx, from: { lat: 40.9, lon: 29.3 } }; assert.equal(E.tick(v, T0 - 230 * 60000, c).length, 0); assert.equal(E.tick(v, T0 - 170 * 60000, c)[0].k, 'notoff');
});
test('recherche d’aéroport : code, IATA, ville, nom, accents', () => { const f = q => E.findAirports(airports, q).map(a => a.icao); for (const [q, w] of [['LFPB', 'LFPB'], ['lbg', 'LFPB'], ['bourget', 'LFPB'], ['Nice', 'LFMN'], ['geneve', 'LSGG'], ['genève', 'LSGG'], ['orly', 'LFPO'], ['luton', 'EGGW'], ['chambery', 'LFLB']]) assert.ok(f(q).includes(w), q + ' ' + f(q)); assert.equal(f('LFPB')[0], 'LFPB'); assert.ok(f('LFM').length > 3); assert.equal(f('x').length, 0); });
test('immatriculations proches', () => { assert.ok(E.similar('LX-FLS', 'LX-FLB')); assert.ok(E.similar('F-HABC', 'F-HACB')); assert.ok(!E.similar('F-HABC', 'F-HXYC')); assert.ok(!E.similar('F-HABC', 'FHABC')); });
test('immatriculations', () => { for (const [a, b] of [['fhabc', 'F-HABC'], ['f-hABC', 'F-HABC'], ['N650GD', 'N650GD'], ['oeiab', 'OE-IAB'], ['9hvja', '9H-VJA'], ['T7ABC', 'T7-ABC'], ['m abcd', 'M-ABCD'], ['csdxa', 'CS-DXA'], ['gabcd', 'G-ABCD'], ['dcabc', 'D-CABC']]) assert.equal(E.normReg(a), b); });
test('planning collé', () => { const r = E.parsePlan('F-HABC 14:30 LFMN 4 pax GPU fuel\nEn-tête sans vol\nN650GD 15h10Z 18:00 EGGW LSGG 2pax 5pax catering'); assert.equal(r.length, 2); assert.equal(r[0].paxIn, 4); assert.deepEqual(r[0].services.map(s => s.n), ['GPU', 'Carburant']); assert.equal(r[1].sta, '15:10Z'); assert.equal(r[1].to, 'LSGG'); assert.equal(E.parsePlan('[{"reg":"oeiab","sta":"10:00"}]')[0].reg, 'OE-IAB'); });
test('trace : dernier décollage', () => { const L = lastLeg({ timestamp: 1000, trace: [[0, 1, 1, 30000, 400, 0, 0], [50, 43.6, 7.2, 'ground', 5, 0, 0], [60, 43.65, 7.21, 300, 150, 0, 0], [90, 43.7, 7.3, 4000, 200, 0, 0]] }); assert.equal(L.t, 1060000); assert.ok(L.exact); });
test('Web Push : chiffrement lisible par une implémentation tierce, JWT valide', async () => {
  const dh = crypto.createECDH('prime256v1'); dh.generateKeys(); const auth = crypto.randomBytes(16);
  const body = await encrypt({ keys: { p256dh: dh.getPublicKey('base64url'), auth: auth.toString('base64url') } }, 'Été à l’arrivée');
  assert.equal(ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: dh, authSecret: auth }).toString(), 'Été à l’arrivée');
  const v = await makeVapid(), h = await authHeader('https://push.example/x', v, 'https://a.b'), [, a, b, c] = h.match(/t=([^.]+)\.([^.]+)\.([^,]+)/);
  const key = await globalThis.crypto.subtle.importKey('raw', Buffer.from(v.pub, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await globalThis.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(c, 'base64url'), Buffer.from(a + '.' + b)));
});
