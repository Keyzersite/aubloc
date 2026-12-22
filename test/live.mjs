// Essai bout en bout contre « wrangler dev » : faux réseau ADS-B, faux service push, temps réel (~6 min).
import http from 'node:http'; import crypto from 'node:crypto'; import * as ece from 'http_ece'; import { flight } from '../public/demo.js';
const p0 = flight({ from: [43.6584, 7.2159, 12], t0: 0, reg: 'F-TEST', hex: 'abc123' }), shift = Date.now() + 75000 - p0.T.land, at = t => p0.at(t - shift), real = t => t + shift;
const p1 = flight({ from: [46.2381, 6.109, 1411], t0: 0, reg: 'F-NOUV', hex: 'abc999', type: 'E55P', stand: [48.9594, 2.4408] }), sh1 = Date.now() + 110000 - p1.T.land, at1 = t => { const a = p1.at(t - sh1); return a; };
const dh = crypto.createECDH('prime256v1'); dh.generateKeys(); const auth = crypto.randomBytes(16), got = [], hits = {};
const raw = a => a && { hex: a.hex, r: a.reg, t: a.type, flight: 'TEST1 ', lat: a.lat, lon: a.lon, alt_baro: a.ground ? 'ground' : a.alt, gs: a.gs, track: a.trk, baro_rate: a.vs, seen: .2, seen_pos: .5 };
http.createServer((q, r) => {
  const src = q.url.split('/')[1]; hits[src] = (hits[src] || 0) + 1; const J = (o, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (src === 'push') { const b = []; q.on('data', c => b.push(c)); q.on('end', () => { const m = JSON.parse(ece.decrypt(Buffer.concat(b), { version: 'aes128gcm', privateKey: dh, authSecret: auth })); got.push(m); console.log('  NOTIF', m.title, '|', m.body); r.writeHead(201); r.end(); }); return; }
  if (src === 'fi') return J({}, 403);
  if (q.url.includes('metar')) return J([{ rawOb: 'METAR LFPB', wdir: 250, wspd: 8, temp: 7, visib: '6+', obsTime: Date.now() / 1000 }]);
  if (q.url.includes('/1/trace')) { const b = real(p0.T.off) / 1000 - 60; return J({ timestamp: b, trace: [0, 30, 61, 120, 600].map(d => { const a = at((b + d) * 1000); return [d, a.lat, a.lon, a.ground ? 'ground' : a.alt, a.gs, 0, 0]; }) }); }
  J({ ac: [raw(at(Date.now())), raw(at1(Date.now()))].filter(Boolean) });
}).listen(9911);
const U = 'http://localhost:8787/api/', call = async (m, p, b, t) => { const r = await fetch(U + p, { method: m, headers: { 'x-token': t || '', 'content-type': 'application/json' }, body: b && JSON.stringify(b) }); return [r.status, await r.json()]; };
const chk = (n, c) => { console.log(c ? 'ok' : 'ÉCHEC', n); if (!c) process.exitCode = 1; };
chk('accès refusé sans code', (await call('GET', 'state'))[0] === 401);
chk('code trop court refusé', (await call('POST', 'login', { code: 'abc' }))[0] === 400);
const tok = (await call('POST', 'login', { code: 'secret-1', name: 'Adam' }))[1].token; chk('premier code accepté', !!tok); chk('mauvais code refusé', (await call('POST', 'login', { code: 'autre-code' }))[0] === 403);
await call('POST', 'push', { sub: { endpoint: 'https://localhost/x', keys: { p256dh: 'x', auth: 'y' } }, off: true }, tok);
globalThis.x = 1; const sub = { endpoint: process.env.PUSH || 'http://localhost:9911/push/x', keys: { p256dh: dh.getPublicKey('base64url'), auth: auth.toString('base64url') } };
chk('abonnement', (await call('POST', 'push', { sub }, tok))[0] === 200);
await call('PATCH', 'cfg', { watch: { from: 0, to: 24 }, spots: [{ n: 'Jet Aviation', lat: 48.9593, lon: 2.4406, r: 90 }] }, tok);
const c = (await call('POST', 'visits', { visits: [{ reg: 'ftest', type: 'PC12', handler: 'Jet Aviation', paxIn: 4, stand: 'A4', services: ['GPU'] }, { reg: '??' }] }, tok))[1]; chk('création et refus', c.made.length === 1 && c.refus.length === 1);
chk('aéroport inconnu refusé', (await call('GET', 'airport/ZZZZ', null, tok))[0] === 404); chk('aéroport Nice', (await call('GET', 'airport/NCE', null, tok))[1].icao === 'LFMN');
chk('doublon fusionné', (await call('POST', 'visits', { visits: [{ reg: 'F-TEST', sta: real(p0.T.land) }] }, tok))[1].made[0] === c.made[0]);
let v; while (Date.now() < real(p0.T.bloc) + 170000) { await new Promise(r => setTimeout(r, 8000)); v = (await call('GET', 'state', null, tok))[1]; if (v.visits.length > 1 && v.visits.every(x => x.st.phase === 'bloc')) break; }
const s = v.visits.find(x => x.reg === 'F-TEST').st, e = k => s.events.find(x => x.k === k); console.log(s.phase, s.events.map(x => x.k).join(' '), hits);
chk('décollage retrouvé par la trace', e('takeoff')?.ap === 'LFMN' && Math.abs(e('takeoff').t - real(p0.T.off)) < 60000);
chk('atterrissage à 15 s près', Math.abs(e('landing')?.t - real(p0.T.land)) < 15000); chk('parking à 15 s près', Math.abs(e('bloc')?.t - real(p0.T.bloc)) < 15000);
chk('notifications reçues', ['Atterrissage', 'Au parking'].every(t => got.some(g => g.title.includes(t)))); chk('source de secours utilisée', !!v.feeds[0].err && v.feeds[1].ok > 0); await call('POST', 'visits/' + c.made[0] + '/park', { n: 'Jet Aviation' }, tok); await new Promise(r => setTimeout(r, 12000)); const w = (await call('GET', 'state?ap=LFPB', null, tok))[1]; await new Promise(r => setTimeout(r, 6000)); const w2 = (await call('GET', 'state?ap=LFPB', null, tok))[1];
chk('emplacement appris', w.cfg.spots.length === 1 && w.cfg.spots[0].n === 'Jet Aviation' && w.hist.FTEST === 'Jet Aviation'); chk('trafic de l’aéroport affiché', w2.view?.icao === 'LFPB' && w2.local.some(a => a.reg === 'F-TEST')); chk('société dans l’alerte', got.some(g => g.body.includes('chez Jet Aviation')));
const n = v.visits.find(x => x.reg === 'F-NOUV'); console.log(n?.why, n?.st.events.map(x => x.k).join(' '), 'précision', e('landing').er, e('bloc').er);
chk('imprévu ajouté tout seul', n?.auto && n.why === 'roll'); chk('alerte imprévu', got.some(g => g.title.startsWith('IMPRÉVU · F-NOUV') && g.hot)); chk('alerte sors maintenant', got.some(g => g.title.includes('F-TEST · Sors maintenant'))); chk('alerte mauvais type', got.some(g => g.body.includes('prévu PC12, vu GLF6')));
const an = async k => { const { execFileSync } = await import('node:child_process'), fs = await import('node:fs'); fs.writeFileSync('/tmp/ac.json', JSON.stringify({ now: Date.now() / 1000, aircraft: [{ hex: 'aaa111', r: 'F-ANTE', t: 'PC12', lat: 49, lon: 2.6, alt_baro: 9000, gs: 200, track: 90, seen_pos: .3 }, { hex: 'bbb222' }] })); return execFileSync('python3', ['antenne/aubloc_antenne.py', '--essai'], { env: { ...process.env, no_proxy: '*', AUBLOC_URL: 'http://localhost:8787', AUBLOC_CLE: k, AUBLOC_SOURCE: '/tmp/ac.json' } }).toString(); };
const kk = (await call('POST', 'rxkey', {}, tok))[1].key; chk('antenne : mauvaise clé refusée', (await an('faux')).includes('401')); chk('antenne : données reçues', (await an(kk)).includes('OK, 1') && (await call('GET', 'state', null, tok))[1].rx.n === 1);
await call('DELETE', 'visits/' + n.id, null, tok); await new Promise(r => setTimeout(r, 17000)); chk('« pas pour nous » respecté', !(await call('GET', 'state', null, tok))[1].visits.some(x => x.reg === 'F-NOUV'));
chk('météo', v.metar?.wdir === 250);
process.exit();
