// Moteur de suivi : fonctions pures, partagées par le serveur (Worker) et la démo.
export const LFPB = { icao: 'LFPB', lat: 48.962276, lon: 2.436539, elev: 218 };
export const RUNWAYS = [
  { a: '03', b: '21', la: 48.9487, lo: 2.42686, lb: 48.968264, lob: 2.440606 },
  { a: '07', b: '25', la: 48.963799, lo: 2.42029, lb: 48.973999, lob: 2.45825 },
  { a: '09', b: '27', la: 48.963699, lo: 2.4204, lb: 48.965099, lob: 2.44563 },
];
const R = 6371000, D = Math.PI / 180, MIN = 60000;
export const NM = 1852;
export function dist(la1, lo1, la2, lo2) {
  const a = Math.sin((la2 - la1) * D / 2) ** 2 + Math.cos(la1 * D) * Math.cos(la2 * D) * Math.sin((lo2 - lo1) * D / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
export function bearing(la1, lo1, la2, lo2) {
  const y = Math.sin((lo2 - lo1) * D) * Math.cos(la2 * D);
  const x = Math.cos(la1 * D) * Math.sin(la2 * D) - Math.sin(la1 * D) * Math.cos(la2 * D) * Math.cos((lo2 - lo1) * D);
  return (Math.atan2(y, x) / D + 360) % 360;
}
export const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// Distance (m) au segment de piste, avec prolongement éventuel de l'axe.
function toRunway(r, lat, lon, ext = 0) {
  const kx = Math.cos(lat * D) * 111320, ky = 110574;
  const ax = r.lo * kx, ay = r.la * ky, dx = r.lob * kx - ax, dy = r.lb * ky - ay, L = Math.hypot(dx, dy);
  const px = lon * kx - ax, py = lat * ky - ay, s = (px * dx + py * dy) / L;
  return s < -ext || s > L + ext ? Infinity : Math.abs(px * dy - py * dx) / L;
}
/** Format compact [a,b,la,lo,lb,lob] → objet piste. */
export const toRw = l => (l || []).map(q => ({ a: q[0], b: q[1], la: q[2], lo: q[3], lb: q[4], lob: q[5] }));
export const onRunway = (lat, lon, rws = RUNWAYS) => rws.some(r => toRunway(r, lat, lon) < 75);
export function runwayAt(lat, lon, trk, rws = RUNWAYS) {
  if (trk == null) return null;
  let best = null, bd = 160;
  for (const r of rws) {
    const d = toRunway(r, lat, lon, 2500), h = bearing(r.la, r.lo, r.lb, r.lob);
    if (d >= bd) continue;
    if (angle(trk, h) < 12) { best = r.a; bd = d; } else if (angle(trk, h + 180) < 12) { best = r.b; bd = d; }
  }
  return best;
}

// --- Immatriculations -------------------------------------------------------
const P1 = ['F', 'G', 'D', 'I', 'M', 'B', 'C', '2'];
const P2 = 'OE HB LX CS EC EI EJ OO PH OY SE LN OH SP OK OM HA YR LZ SX 9H TC UR 4X A6 A7 HZ VP VQ T7 9A S5 YU ES YL LY ER EW RA CN 7T TS SU OD JY A4 9K VT P4 ZS 5N 5B EK 4K 4L UP EY EX TF CC LV PP PR PT PS XA XB XC HK YV HP 9V 9M HS RP ZK VH 5Y ST AP 3A 3B S7 Z3 4O E7 ZA PK PZ TR TU TT TN TZ 6V 9G D2 V5 A2 9J 8P'.split(' ');
export const bare = r => String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function normReg(input) {
  const raw = String(input || '').toUpperCase().trim().replace(/[\s_.]+/g, '');
  if (raw.includes('-')) return raw;
  const s = bare(raw);
  if (!s || /^N\d/.test(s) || /^(HL|JA)\d/.test(s)) return s;
  if (P2.includes(s.slice(0, 2)) && s.length >= 5) return s.slice(0, 2) + '-' + s.slice(2);
  if (P1.includes(s[0]) && s.length === 5) return s[0] + '-' + s.slice(1);
  return s;
}
export const validReg = r => /^[A-Z0-9][A-Z0-9-]{2,9}$/.test(r);

// --- Types : [nom, envergure m, longueur m] (valeurs indicatives) -----------
export const TYPES = {
  GLF4: ['Gulfstream G450 / IV', 23.7, 27.2], GLF5: ['Gulfstream G550 / V', 28.5, 29.4], GLF6: ['Gulfstream G650', 30.4, 30.4], GA5C: ['Gulfstream G500', 26.3, 27.8], GA6C: ['Gulfstream G600', 28.9, 29.3], GA7C: ['Gulfstream G700', 31.4, 33.5], GA8C: ['Gulfstream G800', 31.4, 30.4], G280: ['Gulfstream G280', 19.2, 20.3], GALX: ['Gulfstream G200', 17.7, 19],
  GL5T: ['Bombardier Global 5000', 28.7, 29.5], GLEX: ['Bombardier Global Express / 6000', 28.7, 30.3], GL7T: ['Bombardier Global 7500', 31.7, 33.8], CL30: ['Challenger 300', 19.5, 20.9], CL35: ['Challenger 350', 21, 20.9], CL60: ['Challenger 600 / 650', 19.6, 20.9], LJ35: ['Learjet 35', 12, 14.8], LJ45: ['Learjet 45', 14.6, 17.7], LJ60: ['Learjet 60', 13.4, 17.9], LJ75: ['Learjet 75', 15.5, 17.7],
  FA7X: ['Dassault Falcon 7X', 26.2, 23.4], FA8X: ['Dassault Falcon 8X', 26.3, 24.5], FA6X: ['Dassault Falcon 6X', 25.9, 25.7], F900: ['Dassault Falcon 900', 21.4, 20.2], F2TH: ['Dassault Falcon 2000', 21.4, 20.2], FA50: ['Dassault Falcon 50', 18.9, 18.5], FA20: ['Dassault Falcon 20', 16.3, 17.2], FA10: ['Dassault Falcon 10', 13.1, 13.9],
  C510: ['Citation Mustang', 13.2, 12.4], C525: ['Citation CJ1 / M2', 14.4, 13], C25A: ['Citation CJ2', 15.2, 14.5], C25B: ['Citation CJ3', 16.3, 15.6], C25C: ['Citation CJ4', 15.5, 16.3], C550: ['Citation II / Bravo', 15.9, 14.4], C560: ['Citation V / Ultra', 15.9, 14.9], C56X: ['Citation Excel / XLS', 17.2, 16], C680: ['Citation Sovereign', 19.3, 19.4], C68A: ['Citation Latitude', 22, 19], C700: ['Citation Longitude', 21, 22.3], C750: ['Citation X', 19.4, 22],
  E50P: ['Embraer Phenom 100', 12.3, 12.8], E55P: ['Embraer Phenom 300', 15.9, 15.6], E545: ['Embraer Praetor 500', 21.5, 19.7], E550: ['Embraer Praetor 600', 21.5, 20.7], E35L: ['Embraer Legacy 600 / 650', 21.2, 26.3], E135: ['Embraer ERJ-135', 20, 26.3],
  H25B: ['Hawker 800', 15.7, 15.6], HDJT: ['HondaJet', 12.1, 13], EA50: ['Eclipse 500', 11.4, 10.1], SF50: ['Cirrus Vision Jet', 11.8, 9.4], PRM1: ['Premier I', 13.6, 14], PC24: ['Pilatus PC-24', 17, 16.8], PC12: ['Pilatus PC-12', 16.3, 14.4], BE20: ['King Air 200', 16.6, 13.4], B350: ['King Air 350', 17.7, 14.2], BE9L: ['King Air 90', 15.3, 10.8], P180: ['Piaggio Avanti', 14, 14.4], TBM7: ['TBM 700', 12.7, 10.6], TBM8: ['TBM 850', 12.7, 10.6], TBM9: ['TBM 900', 12.8, 10.7],
};
export const typeName = t => TYPES[t]?.[0] || t || '';
const PROP = new Set(['PC12', 'BE20', 'B350', 'BE9L', 'P180', 'TBM7', 'TBM8', 'TBM9']);

// --- Normalisation d'une réponse ADS-B (format commun aux trois sources) -----
export function normAc(a, now) {
  const age = (a.seen_pos ?? a.seen ?? 0) * 1000, ground = a.alt_baro === 'ground';
  const alt = ground ? 0 : (typeof a.alt_baro === 'number' ? a.alt_baro : a.alt_geom ?? null);
  return {
    hex: a.hex, reg: a.r || '', type: a.t || '', cs: (a.flight || '').trim(), lat: a.lat, lon: a.lon, alt, ground,
    gs: a.gs ?? null, trk: a.track ?? a.true_heading ?? null, vs: a.baro_rate ?? a.geom_rate ?? null, sq: a.squawk || '', t: now - age, src: a.type || '',
  };
}

// --- Aéroports : liste de [icao, iata, lat, lon, altitude, ville, pays] ------
export function nearest(airports, lat, lon, max = 9000) {
  let b = null, bd = max;
  for (const a of airports) {
    if (Math.abs(a[2] - lat) > 0.12 || Math.abs(a[3] - lon) > 0.25) continue;
    const d = dist(lat, lon, a[2], a[3]);
    if (d < bd) { bd = d; b = a; }
  }
  return b;
}
export const airport = (airports, code) => { const c = String(code || '').toUpperCase(); return airports.find(a => a[0] === c || (a[1] && a[1] === c)) || null; };

const flat = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Cherche par code OACI, code IATA, ville ou nom. */
export function findAirports(airports, query, max = 7) {
  const q = flat(query), C = q.toUpperCase(); if (q.length < 2) return [];
  const o = []; for (const a of airports) {
    let s = a[0] === C ? 0 : a[1] === C ? (C.startsWith('LF') ? 4 : 1) : 9; if (s === 9 && !q.includes(' ') && a[0].startsWith(C)) s = 3;
    if (s === 9) { a.f ||= [flat(a[5]), flat((a[7] || '') + ' ' + (a[8] || ''))]; const [c, n] = a.f; s = c === q ? 2 : c.startsWith(q) || n.startsWith(q) ? 4 : (' ' + c + ' ' + n).includes(' ' + q) ? 5 : 9; }
    if (s < 9) o.push([s * 4 + (a[1] ? 0 : 2) + (a[6] === 'FR' ? 0 : 1), a]);
  }
  return o.sort((x, y) => x[0] - y[0] || x[1][0].localeCompare(y[1][0])).slice(0, max).map(([, a]) => ({ icao: a[0], iata: a[1], city: a[5].split(',')[0], name: a[7] || '', country: a[6] }));
}

// --- Heures estimées ---------------------------------------------------------
export function eta(ac, dest, now, type) {
  const d = dist(ac.lat, ac.lon, dest.lat, dest.lon) / NM;
  if (ac.trk != null && d > 60 && angle(ac.trk, bearing(ac.lat, ac.lon, dest.lat, dest.lon)) > 95) return null; // il va ailleurs
  if (!ac.gs || ac.gs < 60) return null;
  const jet = !PROP.has(type), climbing = (ac.vs || 0) > 500 && d > 120;
  const cruise = climbing ? Math.max(ac.gs, jet ? 430 : 250) : ac.gs;
  const path = d + (d > 40 ? 11 : d > 8 ? 11 * (d - 8) / 32 : 0);       // détour moyen des arrivées
  const last = Math.min(path, 12), mid = Math.min(Math.max(path - 12, 0), 30), far = Math.max(path - 42, 0);
  const h = last / Math.min(cruise, 145) + mid / Math.min(cruise, 255) + far / cruise;
  const t = ac.t + h * 3600000, left = Math.max(0, t - now) / MIN;
  return { t: Math.max(t, now), pm: Math.max(1, Math.round(left * 0.07 + 0.6)), nm: d };
}

// --- Suivi -------------------------------------------------------------------
export const PHASES = {
  wait: 'Attendu', origin: 'Au sol au départ', fly: 'En vol', appr: 'En approche', taxiin: 'Roule vers le parking',
  bloc: 'Au parking', taxiout: 'Roule au départ', gone: 'Reparti',
};
export const newState = () => ({ phase: 'wait', events: [], trail: [], last: null });
export const ev = (v, k) => v.st.events.filter(e => e.k === k).pop() || null;
const add = (v, out, e) => { v.st.events.push(e); out.push(e); return e; };
const atBase = (v, icao) => icao === (v.dest || 'LFPB');
const arrived = v => ['taxiin', 'bloc', 'taxiout', 'gone'].includes(v.st.phase);

/** Intègre une position reçue. ctx = {airports, dest:{lat,lon,elev,icao}|null, cfg}. Renvoie les évènements nouveaux. */
export function observe(v, ac, now, ctx) {
  const s = v.st, out = [], p = s.last;
  s.hex = ac.hex;
  if (ac.type) {
    if (v.tp && /^[A-Z0-9]{3,4}$/.test(v.tp) && ac.type !== v.tp && !ev(v, 'mismatch')) add(v, out, { k: 'mismatch', t: now, was: v.tp, is: ac.type });
    v.type = ac.type;
  }
  if (ac.cs) s.cs = ac.cs;
  if (ac.sq === '7700' && !ev(v, 'squawk')) add(v, out, { k: 'squawk', t: now });
  if (ac.lat == null || ac.lon == null || now - ac.t > 90000 || (p && ac.t <= p.t)) return out;
  let ground = ac.ground;
  const ap = (ground || (ac.alt ?? 1e5) < 14000) ? nearest(ctx.airports, ac.lat, ac.lon) : null;
  if (!ground && ap && ac.gs != null && ac.gs < 40 && (ac.alt ?? 1e5) < ap[4] + 500) ground = true;
  if (!ground && s.ground && (ac.gs == null || ac.gs < 60)) ground = true;             // saut d'altitude au sol
  const rws = c => ctx.runways ? ctx.runways(c) : c === 'LFPB' ? RUNWAYS : [];
  const gap = p ? ac.t - p.t : 0, was = s.ground, dest = ctx.dest;
  s.last = { lat: ac.lat, lon: ac.lon, alt: ground ? 0 : ac.alt, gs: ac.gs, trk: ac.trk ?? p?.trk ?? null, vs: ac.vs, t: ac.t, ground, src: ac.src };
  s.ground = ground;
  const tl = s.trail[s.trail.length - 1];
  if (!tl || dist(tl[0], tl[1], ac.lat, ac.lon) > (ground ? 25 : ac.alt < 6000 ? 400 : 3000)) {
    s.trail.push([+ac.lat.toFixed(5), +ac.lon.toFixed(5), ground ? 0 : ac.alt]);
    if (s.trail.length > 500) s.trail = s.trail.filter((_, i) => i % 2 || i > 400);
  }

  if (!ground) {
    const home = p && was ? nearest(ctx.airports, p.lat, p.lon) : null;
    if (was) {                                                                          // DÉCOLLAGE
      const far = home ? dist(home[2], home[3], ac.lat, ac.lon) : 0;
      const t = gap > 40000 ? Math.max(p.t, ac.t - far / Math.max(80, (ac.gs || 200) * 0.5144 * 0.75) * 1000) : (p.t + ac.t) / 2, er = gap > 40000 ? null : Math.ceil(gap / 2000);
      const back = home && atBase(v, home[0]) && (arrived(v) || !dest);
      s.phase = arrived(v) && back ? 'gone' : 'fly';
      add(v, out, { k: s.phase === 'gone' ? 'gone' : 'takeoff', t, ap: home?.[0] || null, rw: home ? runwayAt(p.lat, p.lon, ac.trk, rws(home[0])) : null, approx: gap > 40000, er });
      s.low = s.minD = null; s.appr = false;
    } else if (was === undefined) {
      if (!ev(v, 'takeoff')) add(v, out, { k: 'seen', t: ac.t });
      s.phase = 'fly';
    }
    if (dest && s.phase !== 'gone') {
      const d = dist(ac.lat, ac.lon, dest.lat, dest.lon) / NM, agl = (ac.alt ?? 1e5) - dest.elev;
      const e = eta(ac, dest, now, v.type);
      s.nm = d; s.eta = e?.t ?? null; s.pm = e?.pm ?? null;
      if (!s.appr && e && d < 30 && agl < 10500 && (ac.vs ?? 0) < 400) { s.appr = true; s.phase = 'appr'; add(v, out, { k: 'appr', t: ac.t }); }
      if (e && !s.s2 && e.t - now <= (ctx.cfg?.lead2 ?? 10) * MIN) { s.s1 = s.s2 = true; add(v, out, { k: 'soon2', t: now, eta: e.t }); }
      else if (e && !s.s1 && e.t - now <= (ctx.cfg?.lead ?? 30) * MIN) { s.s1 = true; add(v, out, { k: 'soon', t: now, eta: e.t }); }
      if (e && v.sta && !['taxiin', 'bloc'].includes(s.phase)) {
        const late = Math.round((e.t - v.sta) / MIN), prev = s.late ?? 0;
        if (Math.abs(late - prev) >= 15) { s.late = late; add(v, out, { k: 'delay', t: now, min: late, eta: e.t }); }
      }
      if (s.appr) {
        if (d < 5) s.low = Math.min(s.low ?? 1e5, agl);
        if (s.low != null && s.low < 1500 && agl > s.low + 700 && (ac.vs ?? 0) > 300) { add(v, out, { k: 'goaround', t: ac.t }); s.low = null; }
      }
    }
    s.stop = null;
    return out;
  }

  // --- Au sol
  const here = ap?.[0] || null;
  if (was === false || (was && s.at && here && here !== s.at)) {                        // ATTERRISSAGE
    const base = here && atBase(v, here);
    s.phase = base || !dest ? 'taxiin' : 'origin';
    add(v, out, { k: 'landing', t: gap > 45000 ? ac.t : (p.t + ac.t) / 2, er: gap > 45000 ? null : Math.ceil(gap / 2000), ap: here, rw: here ? runwayAt(ac.lat, ac.lon, ac.trk, rws(here)) : null, approx: gap > 45000 });
    s.eta = null; s.stop = null; s.far = null; s.etb = base ? ac.t + (ctx.cfg?.taxi ?? 6) * MIN : null;
  } else if (was === undefined) {
    if (here && atBase(v, here)) { s.phase = 'bloc'; s.park = { lat: ac.lat, lon: ac.lon }; add(v, out, { k: 'onground', t: ac.t, ap: here }); }
    else { s.phase = 'origin'; add(v, out, { k: 'origin', t: ac.t, ap: here }); }
  }
  s.at = here || s.at;
  const gs = ac.gs ?? (p ? dist(p.lat, p.lon, ac.lat, ac.lon) / Math.max(1, gap / 1000) * 1.94 : 0);
  if (!s.stop || dist(s.stop.lat, s.stop.lon, ac.lat, ac.lon) > 35 || gs > 5) {
    const moving = gs > 3 || (s.stop && dist(s.stop.lat, s.stop.lon, ac.lat, ac.lon) > 60);
    if (s.phase === 'bloc' && moving && s.stop) {
      const b = ev(v, 'bloc');
      if (b && !b.manual && !b.fix && ac.t - b.t < 7 * MIN && !ev(v, 'offblock')) {      // simple attente au roulage
        s.events = s.events.filter(e => e !== b); s.phase = 'taxiin'; s.again = true;
      } else {
        s.phase = 'taxiout'; add(v, out, { k: 'offblock', t: s.stop.seen ? (s.stop.seen + ac.t) / 2 : ac.t });
        const left = (v.services || []).filter(x => !x.done).map(x => x.n); if (left.length) add(v, out, { k: 'leave', t: ac.t, left });
      }
    }
    s.stop = { lat: ac.lat, lon: ac.lon, t: ac.t, er: Math.ceil(gap / 1000) };
  } else if (!onRunway(ac.lat, ac.lon, rws(s.at))) {
    const still = ac.t - s.stop.t, z = ctx.cfg?.spots; s.stop.seen = ac.t;
    if (s.phase === 'taxiin' && still >= (z && spotAt(z, ac.lat, ac.lon) ? 40000 : 120000)) block(v, out, s.stop.t, ctx, false);
    else if (s.phase === 'taxiout' && still >= 12 * MIN) { s.phase = 'bloc'; s.park = { lat: ac.lat, lon: ac.lon }; add(v, out, { k: 'moved', t: s.stop.t }); }
  }
  if (s.phase === 'taxiin' && !ev(v, 'tojet') && ctx.cfg?.spots?.length) {                // se dirige vers notre parking
    const near = f => Math.min(Infinity, ...ctx.cfg.spots.filter(f).map(q => Math.max(0, dist(q.lat, q.lon, ac.lat, ac.lon) - q.r)));
    const m = near(q => q.n === ctx.cfg.mine), o = near(q => q.n !== ctx.cfg.mine); s.far = Math.max(s.far ?? m, m);
    if (m < 600 && m < o && s.far - m > 60 && gs > 3 && !onRunway(ac.lat, ac.lon, rws(s.at))) add(v, out, { k: 'tojet', t: ac.t, m: Math.round(m) });
  }
  return out;
}
function block(v, out, t, ctx, approx) {
  const s = v.st;
  s.phase = 'bloc'; s.etb = null; if (s.stop || s.last) { const q = s.stop || s.last; s.park = { lat: q.lat, lon: q.lon }; }
  add(v, out, { k: 'bloc', t, approx, er: approx ? null : s.stop?.er ?? null, again: !!s.again });
  s.again = false;
}

/** À appeler régulièrement : signaux perdus et rappels. */
export function tick(v, now, ctx) {
  const s = v.st, out = [], l = s.last, silent = l ? now - l.t : 0;
  if (l && ctx.dest && s.phase === 'appr' && !l.ground && silent > 120000 && silent < 40 * MIN) {
    const d = dist(l.lat, l.lon, ctx.dest.lat, ctx.dest.lon), agl = (l.alt ?? 1e5) - ctx.dest.elev;
    if (d < 13000 && agl < 2200) {                                                      // perdu en courte finale
      s.phase = 'taxiin'; s.ground = true; s.at = ctx.dest.icao; s.eta = null;
      const t = l.t + d / Math.max(50, (l.gs || 130) * 0.5144) * 1000;
      s.etb = t + (ctx.cfg?.taxi ?? 6) * MIN;
      add(v, out, { k: 'landing', t, ap: ctx.dest.icao, approx: true });
    }
  }
  if (l && l.ground && s.phase === 'taxiin' && silent > 180000 && (l.gs ?? 0) < 30 && !onRunway(l.lat, l.lon, ctx.runways ? ctx.runways(s.at) : RUNWAYS))
    block(v, out, s.stop && dist(s.stop.lat, s.stop.lon, l.lat, l.lon) < 35 ? s.stop.t : l.t, ctx, true); // transpondeur coupé
  if (v.sta && ctx.from && ctx.dest && ['wait', 'origin'].includes(s.phase) && !ev(v, 'notoff')) {   // aurait déjà dû décoller
    const need = (dist(ctx.from.lat, ctx.from.lon, ctx.dest.lat, ctx.dest.lon) / NM / (PROP.has(v.type) ? 250 : 400) * 60 + 20) * MIN;
    if (now > v.sta - need + 12 * MIN && now < v.sta + 120 * MIN) add(v, out, { k: 'notoff', t: now, ground: s.phase === 'origin' });
  }
  if (v.std && !s.stdr && s.phase === 'bloc' && v.std > now && v.std - now <= (ctx.cfg?.stdLead ?? 30) * MIN) {
    s.stdr = true; add(v, out, { k: 'std', t: now, left: (v.services || []).filter(x => !x.done).map(x => x.n) });
  }
  return out;
}
/** Pointage manuel : prioritaire sur la détection. */
export function mark(v, k, t, plan) {
  const s = v.st, e = { k, t, manual: true, ...(plan ? { plan: true } : {}) };
  s.events = s.events.filter(x => x.k !== k); s.events.push(e); s.events.sort((a, b) => a.t - b.t);
  const ph = { takeoff: 'fly', landing: 'taxiin', bloc: 'bloc', offblock: 'taxiout', gone: 'gone' }[k];
  if (ph) s.phase = ph;
  if (k === 'landing') s.eta = null;
  if (k === 'bloc') { s.etb = null; s.stop = s.last ? { lat: s.last.lat, lon: s.last.lon, t } : null; }
  return e;
}
export const finished = (v, now) => {
  const g = ev(v, 'gone');
  return !!v.done || (g && now - g.t > 10 * MIN) || now - Math.max(v.sta || 0, v.std || 0, v.created || 0, ...v.st.events.map(e => e.t)) > 30 * 60 * MIN;
};
/** Meilleure heure connue d'arrivée au parking / de départ. */
export function times(v, cfg) {
  const s = v.st, land = ev(v, 'landing'), base = land && (!v.dest || land.ap === v.dest || land.manual), taxi = (cfg?.taxi ?? 6) * MIN;
  const inn = ev(v, 'bloc') || ev(v, 'onground');
  return {
    land: arrived(v) && base ? { t: land.t, real: true, approx: land.approx } : s.eta ? { t: s.eta, pm: s.pm } : arrived(v) ? null : v.sta ? { t: v.sta, plan: true } : null,
    bloc: inn && arrived(v) ? { t: inn.t, real: inn.k === 'bloc', approx: inn.approx || inn.k !== 'bloc' } : s.etb ? { t: s.etb, pm: 2 } : s.eta ? { t: s.eta + taxi, pm: (s.pm || 1) + 1 } : v.sta ? { t: v.sta, plan: true } : null,
    out: ev(v, 'gone') || ev(v, 'offblock') ? { t: (ev(v, 'offblock') || ev(v, 'gone')).t, real: true } : v.std ? { t: v.std, plan: true } : null,
  };
}

// --- Sociétés d'assistance (FBO) ------------------------------------------------
export const COMPANIES = ['Jet Aviation', 'Signature', 'Dassault Falcon Service', 'Jetex', 'Universal Aviation', 'ExecuJet', 'Advanced Air Support'];
/** Société dont une zone connue contient ce point (la plus proche). */
export function spotAt(spots, lat, lon) {
  let b = null, bd = Infinity;
  for (const z of spots || []) { const d = dist(lat, lon, z.lat, z.lon); if (d <= z.r && d < bd) { b = z.n; bd = d; } }
  return b;
}
export const isParked = v => ['bloc'].includes(v.st.phase);
/** {n, how} : 'vu' = position au parking, 'prevu' = planning, 'habituel' = dernière visite. */
export function company(v, spots, hist) {
  const p = v.st.park || (isParked(v) && (v.st.stop || v.st.last)), seen = p && spotAt(spots, p.lat, p.lon);
  if (seen) return { n: seen, how: 'vu' };
  if (v.handler) return { n: v.handler, how: 'prevu' };
  const h = hist?.[bare(v.reg)]; return h && !p ? { n: h, how: 'habituel' } : null;
}
/** Apprend un emplacement : même endroit = correction, sinon nouveau point. */
export function learn(spots, n, lat, lon, r = 80) {
  const o = (spots || []).filter(z => dist(z.lat, z.lon, lat, lon) > 35);
  return [...o, { n, lat: +lat.toFixed(6), lon: +lon.toFixed(6), r }].slice(-200);
}

/** Après l'arrêt : garé ailleurs, ou nouvel emplacement à retenir pour nous. */
export function settle(v, cfg) {
  const p = v.st.park; if (!p || !(v.handler === cfg.mine || v.auto)) return {};
  const n = spotAt(cfg.spots, p.lat, p.lon); if (n) return n === cfg.mine ? {} : { away: { n } };
  const mine = cfg.spots.filter(z => z.n === cfg.mine), d = Math.min(Infinity, ...mine.map(z => dist(z.lat, z.lon, p.lat, p.lon)));
  return mine.length && d > 600 ? { away: { n: null } } : v.handler === cfg.mine ? { learn: true } : {};
}
/** Immatriculations faciles à confondre : un caractère d'écart, ou deux voisins inversés. */
export function similar(a, b) {
  a = bare(a); b = bare(b); if (a === b || a.length !== b.length) return false;
  const d = [...a].map((c, i) => c === b[i] ? -1 : i).filter(i => i >= 0);
  return d.length === 1 || (d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]);
}

// --- Veille : avions qui arrivent sans être au planning ------------------------
/** En finale d'une des pistes : axe et cap alignés, moins de 7 NM. */
export function onFinal(ac, rws) {
  if (ac.ground || ac.trk == null || (ac.alt ?? 1e5) > 4500) return false;
  return rws.some(r => { const h = bearing(r.la, r.lo, r.lb, r.lob); return toRunway(r, ac.lat, ac.lon, 13000) < 350 && ((angle(ac.trk, h) < 9 && dist(ac.lat, ac.lon, r.la, r.lo) < dist(ac.lat, ac.lon, r.lb, r.lob)) || (angle(ac.trk, h + 180) < 9 && dist(ac.lat, ac.lon, r.lb, r.lob) < dist(ac.lat, ac.lon, r.la, r.lo))); });
}
/**
 * Un tour de veille. scan : Map hex → fiche provisoire. list : positions reçues. known : Set d'immats déjà au planning.
 * Renvoie {found:[{v,why}], parked:[[reg,société]]}. why : 'habit' (habitué qui vient), 'roll' (roule vers nous), 'park' (garé chez nous).
 */
export function watch(scan, list, now, ctx, hist, known, skip) {
  const found = [], parked = [], { cfg, dest } = ctx, rws = ctx.runways ? ctx.runways(dest.icao) : RUNWAYS;
  for (const a of list) {
    const k = bare(a.reg); if (!a.hex || !validReg(a.reg) || a.lat == null || known.has(k) || (skip?.[k] && now - skip[k] < 12 * 60 * MIN)) { scan.delete(a.hex); continue; }
    const d = dist(a.lat, a.lon, dest.lat, dest.lon), habit = hist[k] === cfg.mine;
    if (!habit && !TYPES[a.type] && !(d < 14000 && (a.ground || (a.alt ?? 1e5) < 4500))) continue;
    if (!habit && d > 150000) continue;
    let q = scan.get(a.hex); if (!q) scan.set(a.hex, q = { reg: a.reg, type: a.type, dest: dest.icao, services: [], created: now, st: newState(), ok: 0 });
    observe(q, a, now, ctx); const s = q.st; q.final = onFinal(a, rws); if (q.final) q.lined = true;
    const off = angle(a.trk ?? 0, bearing(a.lat, a.lon, dest.lat, dest.lon));
    // Un habitué compte s'il descend tout près, ou s'il garde le cap sur nous à deux relevés espacés.
    if (habit && s.eta && ['fly', 'appr'].includes(s.phase)) {
      if (s.nm < 80 ? ((a.vs ?? 0) < -300 || a.alt < 12000) && off < 70 : off < 12 && s.nm < 600 && s.eta - now < 90 * MIN) { q.t0 ??= now; if (s.nm < 40 || now - q.t0 > 100000) found.push({ v: q, why: 'habit' }); } else q.t0 = undefined;
    }
    if (s.phase === 'taxiin' && ev(q, 'tojet')) found.push({ v: q, why: 'roll' });
    if (s.phase === 'bloc' && s.park) { const n = spotAt(cfg.spots, s.park.lat, s.park.lon); if (n && !q.noted) { q.noted = true; parked.push([a.reg, n]); } if (n === cfg.mine) found.push({ v: q, why: 'park', quiet: !!ev(q, 'onground') }); }
  }
  for (const [h, q] of scan) if (now - (q.st.last?.t ?? q.created) > 30 * MIN || q.st.phase === 'gone') scan.delete(h);
  const out = new Map(); for (const f of found) out.set(f.v.reg, f);
  for (const f of out.values()) scan.delete(f.v.st.hex);
  return { found: [...out.values()], parked };
}
/** Fiche complète à partir d'une découverte. */
export function adopt(f, id, now, mine) {
  const q = f.v, tk = ev(q, 'takeoff'), v = { id, reg: q.reg, type: q.type, dest: q.dest, created: now, auto: true, ack: false, why: f.why, from: tk?.ap && tk.ap !== q.dest ? tk.ap : '', to: '', stand: '', notes: '', handler: '', cs: '', paxIn: null, paxOut: null, sta: null, std: null, vip: false, services: [], st: q.st };
  const e = { k: 'unplanned', t: now, why: f.why, eta: q.st.eta || null, quiet: !!f.quiet }; v.st.events.push(e); return { v, e };
}
/** Un imprévu « possible » qui finalement va ailleurs. */
export function astray(v, now) {
  if (!v.auto || v.ack || v.why !== 'habit') return false; const l = ev(v, 'landing'), s = v.st;
  if (l && l.ap && l.ap !== v.dest) return true;
  if (['fly', 'appr'].includes(s.phase)) { if (s.eta) s.lostEta = null; else { s.lostEta ??= now; if (now - s.lostEta > 6 * MIN) return true; } if (s.last && now - s.last.t > 45 * MIN) return true; }
  return false;
}
/** Arrivées au Bourget (ou à la base) qu'on ne sait attribuer à personne. */
export const unsure = (scan, hist, mine) => [...scan.values()].filter(q => (q.final || (q.lined && q.st.phase === 'appr') || q.st.phase === 'taxiin' || (q.st.phase === 'bloc' && !q.noted && ev(q, 'bloc'))) && (!hist[bare(q.reg)] || hist[bare(q.reg)] === mine))
  .map(q => ({ reg: q.reg, type: q.type, phase: q.st.phase, eta: q.st.eta || null, t: ev(q, 'landing')?.t || null }));

// --- Textes ------------------------------------------------------------------
export function describe(e, v, name = x => x, hm = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }), mine = 'Jet Aviation') {
  const at = e.ap ? ` ${name(e.ap)}` : '', q = e.approx ? ' (heure estimée)' : '';
  const m = {
    seen: ['Repéré en vol', ''], origin: ['Avion localisé au sol', at.trim()], onground: ['Déjà au sol', at.trim()],
    takeoff: ['Décollage', at.trim() + (e.rw ? ` · piste ${e.rw}` : '') + q], appr: ['En approche', ''],
    soon2: ['Arrive tout de suite', e.eta ? `atterrissage vers ${hm(e.eta)}` : ''], tojet: ['Sors maintenant', `il roule vers le parking ${mine}`],
    unplanned: [e.why === 'habit' ? 'Imprévu possible' : 'Imprévu', { habit: `habitué de ${mine}, semble venir${e.eta ? `, atterrissage vers ${hm(e.eta)}` : ''}`, roll: `roule vers le parking ${mine}`, park: `garé chez ${mine} sans être au planning` }[e.why] || ''],
    mismatch: ['Type d’avion différent', `prévu ${e.was}, vu ${e.is}`], swap: ['Avion remplacé ?', `le vol ${e.cs} est fait par ${e.reg}`], notoff: ['Pas encore parti', e.ground ? 'encore au sol alors qu’il devrait voler' : 'pas vu en vol alors qu’il devrait'],
    elsewhere: ['Garé ailleurs', e.n ? `chez ${e.n}` : `loin de ${mine}`], leave: ['Bouge avec des services non cochés', (e.left || []).join(', ')],
    soon: ['Arrive bientôt', e.eta ? `atterrissage vers ${hm(e.eta)}` : ''], delay: [e.min > 0 ? `Retard ${e.min} min` : e.min < 0 ? `Avance ${-e.min} min` : 'Retour à l’horaire', e.eta ? `atterrissage vers ${hm(e.eta)}` : ''],
    goaround: ['Remise de gaz', 'nouvelle présentation en cours'], landing: ['Atterrissage', at.trim() + (e.rw ? ` · piste ${e.rw}` : '') + q],
    bloc: ['Au parking', (e.again ? 'heure corrigée' : '') + q],
    offblock: ['Quitte le parking', ''], moved: ['Déplacé et stationné', ''], gone: ['Redécollage', (e.rw ? `piste ${e.rw}` : '') + q],
    squawk: ['Code 7700 affiché', 'urgence déclarée au transpondeur'], std: ['Départ proche', e.left?.length ? `reste : ${e.left.join(', ')}` : 'services terminés'],
  }[e.k] || [e.k, ''];
  return { title: m[0] + (e.plan ? ' (planning)' : e.manual ? ' (pointé)' : ''), body: m[1].replace(/^ · /, '').trim() };
}

// --- Import de planning ------------------------------------------------------
export const SERVICES = ['GPU', 'Carburant', 'Catering', 'Bagages', 'Toilettes', 'Eau', 'Nettoyage', 'Vaisselle', 'Tractage', 'Dégivrage', 'Transport pax', 'Hangar'];
const SK = [[/\bgpu\b/i, 'GPU'], [/fuel|carbur|avitail/i, 'Carburant'], [/cater/i, 'Catering'], [/bagg?age/i, 'Bagages'], [/toilet|lavat|\blav\b/i, 'Toilettes'], [/\beau\b|water/i, 'Eau'], [/nettoy|clean/i, 'Nettoyage'], [/vaiss|dish/i, 'Vaisselle'], [/tract|tow|push/i, 'Tractage'], [/d[ée]giv|de-?ic/i, 'Dégivrage'], [/\bvtc\b|limo|transport|crew ?car/i, 'Transport pax'], [/hangar/i, 'Hangar']];
export function parsePlan(text) {
  const t = String(text || '').trim().replace(/^```\w*|```$/g, '').trim();
  if (/^[[{]/.test(t)) { const j = JSON.parse(t); return (Array.isArray(j) ? j : j.vols || [j]).map(clean).filter(x => x.reg); }
  return t.split('\n').map(l => {
    const tok = l.trim().split(/[\s;,|]+/); if (!tok[0]) return null;
    const i = tok.findIndex(x => validReg(normReg(x)) && (/^[A-Z0-9]{1,3}-[A-Z0-9]{2,5}$/i.test(x) || /^N\d{1,5}[A-Z]{0,2}$/i.test(x) || (/^[A-Z0-9]{5,6}$/i.test(x) && normReg(x).includes('-'))));
    if (i < 0) return null;
    const rest = tok.filter((_, k) => k !== i).join(' ');
    const h = [...rest.matchAll(/\b([01]?\d|2[0-3])[:hH]([0-5]\d)(z?)\b/gi)].map(m => m[1].padStart(2, '0') + ':' + m[2] + (m[3] ? 'Z' : ''));
    const a = [...rest.matchAll(/\b[A-Z]{4}\b/g)].map(m => m[0]).filter(x => !['LFPB', 'FUEL', 'VERS'].includes(x));
    const px = [...rest.matchAll(/(\d{1,3})\s*pax/gi)].map(m => +m[1]);
    return clean({ reg: tok[i], sta: h[0], std: h[1], from: a[0], to: a[1], paxIn: px[0], paxOut: px[1], services: SK.filter(([r]) => r.test(rest)).map(x => x[1]) });
  }).filter(Boolean);
}
export function clean(x) {
  const n = k => { const q = parseInt(x[k], 10); return Number.isFinite(q) && q >= 0 && q < 1000 ? q : null; }, s = (k, m = 80) => x[k] == null ? '' : String(x[k]).slice(0, m).trim();
  return {
    reg: normReg(s('reg', 12)), type: s('type', 6).toUpperCase(), from: s('from', 4).toUpperCase(), to: s('to', 4).toUpperCase(), sta: s('sta', 20), std: s('std', 20), cs: s('cs', 30), cancelled: !!x.cancelled, arrived: !!x.arrived || /\dA$/.test(s('sta', 20)),
    paxIn: n('paxIn'), paxOut: n('paxOut'), stand: s('stand', 20), handler: s('handler', 40), dest: s('dest', 4).toUpperCase(), notes: s('notes', 600), vip: !!x.vip,
    services: (Array.isArray(x.services) ? x.services : []).map(y => ({ n: String(y?.n ?? y).slice(0, 40), done: !!y?.done })).filter(y => y.n).slice(0, 25),
  };
}
