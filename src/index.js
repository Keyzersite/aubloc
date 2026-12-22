import { DurableObject } from 'cloudflare:workers';
import AIRPORTS from './airports.json';
import RUNWAYS from './runways.json';
import * as E from '../public/engine.js';
import { Feeds, lastLeg } from './feeds.js';
import { makeVapid, sendPush, b64, unb64 } from './push.js';
import { readShot } from './vision.js';

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const CFG = { lead: 30, lead2: 10, stdLead: 30, watch: { on: true, from: 6, to: 23, unk: false }, taxi: 6, base: 'LFPB', mine: 'Jet Aviation', spots: [], icons: [], notify: { unplanned: true, tojet: true, soon2: true, mismatch: true, swap: true, notoff: true, elsewhere: true, leave: true, takeoff: true, seen: true, appr: false, soon: true, landing: true, bloc: true, delay: true, goaround: true, std: true, offblock: false, gone: true, squawk: true } };
const MAXV = 200, rwCache = {};
const runways = c => rwCache[c] ||= E.toRw(RUNWAYS[c]);
const apt = c => { const a = E.airport(AIRPORTS, c); return a && { icao: a[0], iata: a[1], lat: a[2], lon: a[3], elev: a[4], city: a[5].split(',')[0], name: a[7] || '' }; };

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (!u.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    return env.TRACKER.get(env.TRACKER.idFromName('main')).fetch(req);
  },
};

export class Tracker extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.feeds = new Feeds(env); this.local = []; this.localAt = 0; this.metar = null; this.metarAt = 0; this.saved = {}; this.seen = 0; this.rot = 0; this.bad = {}; this.scan = new Map(); this.farAt = 0; this.rxAt = 0; this.rxN = 0;
    ctx.blockConcurrencyWhile(async () => {
      const m = await ctx.storage.list();
      this.cfg = { ...CFG, ...(m.get('cfg') || {}) }; this.cfg.notify = { ...CFG.notify, ...this.cfg.notify };
      if (this.cfg.zone) { this.cfg.spots = [{ n: this.cfg.mine, ...this.cfg.zone }]; delete this.cfg.zone; }
      this.hist = m.get('hist') || {}; this.hx = m.get('hx') || {}; this.skip = m.get('skip') || {}; this.rxKey = m.get('rxKey') || null; this.cfg.watch = { ...CFG.watch, ...this.cfg.watch };
      this.auth = m.get('auth') || null; this.team = m.get('team') || []; this.prefs = m.get('prefs') || {}; this.log = m.get('log') || []; this.bin = m.get('bin') || []; this.q = []; this.polled = 0; this.subs = m.get('subs') || []; this.vapid = m.get('vapid'); this.origin = m.get('origin') || 'https://example.com'; this.taxis = m.get('taxis') || [];
      this.visits = new Map([...m].filter(([k]) => k.startsWith('v:')).map(([, v]) => [v.id, v]));
      if (!this.vapid) { this.vapid = await makeVapid(); await ctx.storage.put('vapid', this.vapid); }
    });
  }
  // --- accès -----------------------------------------------------------------
  async hash(code, salt) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
    return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: 50000 }, k, 256));
  }
  async sha(x) { return b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x))); }
  newCode() { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', o = []; while (o.length < 12) for (const n of crypto.getRandomValues(new Uint8Array(24))) if (n < 248 && o.length < 12) o.push(A[n % 31]); return o.join('').replace(/(.{4})(?=.)/g, '$1-'); }
  async login(req) {
    const b0 = await req.json(), code = b0.code, ip = req.headers.get('cf-connecting-ip') || '-', now = Date.now(), b = this.bad[ip] || { n: 0, t: 0 }, name = String(b0.name || '').trim().slice(0, 24);
    if (b.n >= 8 && now - b.t < 900000) return json({ error: 'Trop d’essais. Réessaie dans 15 minutes.' }, 429);
    if (typeof code !== 'string' || code.length < 6 || code.length > 100) return json({ error: 'Le code doit faire au moins 6 caractères.' }, 400);
    if (!this.auth) {
      if (!name) return json({ error: 'Écris ton prénom.' }, 400);
      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      this.auth = { name, salt, hash: await this.hash(code, salt), token: b64(crypto.getRandomValues(new Uint8Array(32))) };
      this.origin = new URL(req.url).origin; await this.ctx.storage.put({ auth: this.auth, origin: this.origin });
      return json({ token: this.auth.token });
    }
    const h = await this.sha(code.toUpperCase().replace(/[^A-Z0-9]/g, '')), m = this.team.find(x => x.code === h);
    if (m) { const token = b64(crypto.getRandomValues(new Uint8Array(32))); m.tokens = [...m.tokens, await this.sha(token)].slice(-5); await this.ctx.storage.put('team', this.team); delete this.bad[ip]; return json({ token }); }
    if (await this.hash(code, this.auth.salt) === this.auth.hash) { delete this.bad[ip]; return json({ token: this.auth.token }); }
    this.bad[ip] = { n: (now - b.t < 900000 ? b.n : 0) + 1, t: now };
    return json({ error: 'Code incorrect ou accès retiré.' }, 403);
  }
  /** Personne connectée : {id, name, admin} ou null. */
  async who(req) {
    const t = req.headers.get('x-token'); if (!this.auth || !t) return null;
    if (t === this.auth.token) return { id: 'admin', name: this.auth.name || 'Responsable', admin: true };
    const h = await this.sha(t), m = this.team.find(x => x.tokens.includes(h)); return m ? { id: m.id, name: m.name, admin: false } : null;
  }
  async note(me, text) { this.log = [{ t: Date.now(), who: me.name, text }, ...this.log].slice(0, 60); await this.ctx.storage.put('log', this.log); }
  pref(id) { const p = this.prefs[id] || {}; return { only: !!p.only, notify: { ...this.cfg.notify, ...p.notify } }; }
  async fetch(req) {
    const u = new URL(req.url), p = u.pathname.slice(5), M = req.method, now = Date.now();
    try {
      if (p === 'hello') return json({ ready: !!this.auth });
      if (p === 'login' && M === 'POST') return await this.login(req);
      if (p === 'rx' && M === 'POST') return await this.antenna(req);
      const me = await this.who(req); if (!me) return json({ error: 'Accès refusé' }, 401);
      const no = () => json({ error: 'Réservé au responsable de l’équipe.' }, 403);
      if (p === 'state') {
        const w = apt(u.searchParams.get('ap')), idle = now - this.seen > 60000 || (w && w.icao !== this.view?.icao);
        if (w?.icao !== this.view?.icao) { this.local = []; this.localAt = 0; } this.view = w; this.seen = now; if (idle || !(await this.ctx.storage.getAlarm())) await this.wake(); return json(this.state(now, me, u.searchParams.get('sel')));
      }
      if (p === 'airports') return json({ list: E.findAirports(AIRPORTS, (u.searchParams.get('q') || '').slice(0, 40)) });
      if (p.startsWith('airport/')) { const a = apt(p.slice(8)); return a ? json(a) : json({ error: 'Code d’aéroport inconnu' }, 404); }
      if (p === 'team' && M === 'POST') {
        if (!me.admin) return no(); const { name, id } = await req.json(), n = String(name || '').trim().slice(0, 24); let x = this.team.find(q => q.id === id);
        if (!x) { if (!n) return json({ error: 'Écris un prénom.' }, 400); if (this.team.length >= 15) return json({ error: 'L’équipe est complète (15 personnes).' }, 400); if ([this.auth.name, ...this.team.map(q => q.name)].some(q => q?.toLowerCase() === n.toLowerCase())) return json({ error: 'Ce prénom est déjà pris. Ajoute une initiale.' }, 400); x = { id: crypto.randomUUID().slice(0, 8), name: n, at: now }; this.team.push(x); await this.note(me, `invite ${n}`); }
        const code = this.newCode(); x.code = await this.sha(code.replace(/-/g, '')); x.tokens = []; this.subs = this.subs.filter(s => s.uid !== x.id); await this.ctx.storage.put({ team: this.team, subs: this.subs });
        return json({ name: x.name, code });
      }
      const tm = p.match(/^team\/([\w-]+)$/);
      if (tm && M === 'DELETE') {
        if (!me.admin) return no(); const x = this.team.find(q => q.id === tm[1]); if (!x) return json({ error: 'Personne introuvable' }, 404);
        this.team = this.team.filter(q => q !== x); this.subs = this.subs.filter(s => s.uid !== x.id); delete this.prefs[x.id]; await this.ctx.storage.put({ team: this.team, subs: this.subs, prefs: this.prefs });
        for (const v of this.visits.values()) if (v.who?.id === x.id) { v.who = null; await this.save(v); }
        await this.note(me, `retire l’accès de ${x.name}`); return json({ ok: 1 });
      }
      if (p === 'me' && M === 'PATCH') { const b = await req.json(), o = this.prefs[me.id] ||= {}; if ('only' in b) o.only = !!b.only; if (b.notify) for (const k in CFG.notify) if (k in b.notify) (o.notify ||= {})[k] = !!b.notify[k]; await this.ctx.storage.put('prefs', this.prefs); return json({ ok: 1 }); }
      const bm = p.match(/^restore\/([\w-]+)$/);
      if (bm && M === 'POST') { const v = this.bin.find(x => x.id === bm[1]); if (!v) return json({ error: 'Trop tard, ce vol n’est plus disponible.' }, 404); this.bin = this.bin.filter(x => x !== v); delete this.skip[E.bare(v.reg)]; this.visits.set(v.id, v); await this.save(v); await this.ctx.storage.put({ bin: this.bin, skip: this.skip }); await this.note(me, `remet ${v.reg}`); await this.wake(); return json({ ok: 1 }); }
      if (p === 'visits' && M === 'POST') {
        const { visits } = await req.json(), made = [], refus = [];
        for (const x of (Array.isArray(visits) ? visits : []).slice(0, 40)) {
          const c = E.clean(x);
          if (!E.validReg(c.reg)) { refus.push(c.reg || '?'); continue; }
          const sta = +x.sta || null, std = +x.std || null;
          // même avion, même créneau : on complète au lieu de créer un doublon
          if (x.sync) { const r = await this.sync(c, sta, std, x); if (r) { made.push(r); continue; } if (c.cancelled) continue; }
          const same = [...this.visits.values()].find(v => v.reg === c.reg && !E.finished(v, now) && (!sta || !v.sta || Math.abs(v.sta - sta) < 3 * 3600000));
          const v = same || { id: crypto.randomUUID().slice(0, 8), reg: c.reg, created: now, st: E.newState(), services: [], dest: this.cfg.base };
          if (c.dest && apt(c.dest) && !['taxiin', 'bloc', 'taxiout', 'gone'].includes(v.st.phase)) v.dest = apt(c.dest).icao;
          for (const k of ['type', 'from', 'to', 'stand', 'notes', 'handler', 'cs']) if (c[k] || !(k in v)) v[k] = c[k];
          for (const k of ['paxIn', 'paxOut']) if (c[k] != null || !(k in v)) v[k] = c[k];
          v.sta = sta || v.sta || null; v.std = std || v.std || null; v.vip = c.vip || !!v.vip; v.auto = false; if (c.type) { v.tp = c.type; if (same?.type && same.st.last && same.type !== c.type) E.ev(v, 'mismatch') || v.st.events.push({ k: 'mismatch', t: now, was: c.type, is: same.type }); }
          if (v.handler === this.cfg.mine) await this.remember(v, this.cfg.mine); this.dropScan(v.reg);
          if (same?.st.last && c.type) v.type = same.type;
          if (c.arrived && v.sta && v.sta <= now && ['wait', 'origin'].includes(v.st.phase)) E.mark(v, 'bloc', v.sta, true);
          for (const s of c.services) if (!v.services.some(o => o.n === s.n)) v.services.push(s);
          if (!same && this.visits.size >= MAXV) this.purge(now);
          this.visits.set(v.id, v); await this.save(v); made.push(v.id);
        }
        if (made.length) await this.note(me, visits.some(x => x.sync) ? `met à jour ${made.length} vol${made.length > 1 ? 's' : ''} depuis une capture` : made.length === 1 ? `ajoute ${this.visits.get(made[0]).reg}` : `importe ${made.length} vols`);
        await this.wake();
        return json({ made, refus });
      }
      const m = p.match(/^visits\/([\w-]+)(\/mark|\/park|\/take|\/svc)?$/);
      if (m) {
        const v = this.visits.get(m[1]); if (!v) return json({ error: 'Vol introuvable' }, 404);
        if (M === 'DELETE') { if (v.auto && !v.ack) { this.skip[E.bare(v.reg)] = now; for (const k in this.skip) if (now - this.skip[k] > 432e5) delete this.skip[k]; await this.ctx.storage.put('skip', this.skip); } this.visits.delete(v.id); await this.ctx.storage.delete('v:' + v.id); this.bin = [{ ...v, st: { ...v.st, trail: [] } }, ...this.bin].slice(0, 12); await this.ctx.storage.put('bin', this.bin); await this.note(me, `retire ${v.reg}`); return json({ ok: 1 }); }
        const b = await req.json();
        if (m[2] === '/take') {
          if (b.on && v.who && v.who.id !== me.id && !b.force) return json({ taken: v.who.name });
          v.who = b.on ? { id: me.id, name: me.name } : null; if (b.on && v.auto) { v.ack = true; v.handler ||= this.cfg.mine; await this.remember(v, v.handler); } await this.note(me, `${b.on ? 'prend' : 'laisse'} ${v.reg}`);
        } else if (m[2] === '/svc') {
          const n = String(b.n || '').trim().slice(0, 40), o = v.services.find(x => x.n === n); if (!n) return json({ error: 'Service manquant' }, 400);
          if (b.do === 'remove') v.services = v.services.filter(x => x !== o); else if (!o) { if (v.services.length < 25) v.services.push({ n, done: false }); } else if (b.do === 'done') { o.done = !!b.done; o.by = b.done ? me.name : ''; o.at = b.done ? now : null; }
        } else if (m[2] === '/park') {                                  // « garé chez… » : apprend l'emplacement
          const n = String(b.n || '').trim().slice(0, 40), q = v.st.park || (v.st.last?.ground && v.st.last); if (!n) return json({ error: 'Société manquante' }, 400);
          v.handler = n; if (q && ['bloc', 'taxiout', 'gone'].includes(v.st.phase)) { this.cfg.spots = E.learn(this.cfg.spots, n, q.lat, q.lon); await this.ctx.storage.put('cfg', this.cfg); await this.remember(v, n); }
        } else if (m[2]) { if (!['takeoff', 'landing', 'bloc', 'offblock', 'gone'].includes(b.k)) return json({ error: 'Étape inconnue' }, 400); E.mark(v, b.k, Math.min(+b.t || now, now + 60000)); await this.note(me, `pointe ${v.reg}`); }
        else {
          const c = E.clean({ ...v, ...b, reg: v.reg });
          for (const k of ['type', 'from', 'to', 'stand', 'notes', 'handler', 'paxIn', 'paxOut', 'vip']) if (k in b) v[k] = c[k];
          for (const k of ['sta', 'std']) if (k in b) { v[k] = +b[k] || null; if (k === 'std') v.st.stdr = false; else v.st.late = 0; }
          if ('ack' in b) { v.ack = !!b.ack; v.handler ||= this.cfg.mine; await this.remember(v, v.handler); }
          if (b.reg) { const r = E.normReg(b.reg); if (!E.validReg(r)) return json({ error: 'Immatriculation incorrecte' }, 400); v.reg = r; v.swap = null; v.tp = ''; v.st = E.newState(); this.dropScan(r); }
          if ('done' in b) v.done = !!b.done;
          if ('dest' in b) { const a = apt(b.dest); if (!a) return json({ error: 'Code d’aéroport inconnu' }, 400); if (a.icao !== v.dest) { v.dest = a.icao; v.st = { ...E.newState(), hex: v.st.hex }; } }
        }
        await this.save(v); await this.wake(); return json({ ok: 1 });
      }
      if (p === 'cfg' && M === 'PATCH') {
        if (!me.admin) return no();
        const b = await req.json(), n = (x, a, z, d) => Number.isFinite(+x) ? Math.min(z, Math.max(a, +x)) : d;
        if ('lead' in b) this.cfg.lead = n(b.lead, 2, 90, 15); if ('lead2' in b) this.cfg.lead2 = n(b.lead2, 1, 60, 10); if (b.watch) { const w = this.cfg.watch; if ('on' in b.watch) w.on = !!b.watch.on; if ('unk' in b.watch) w.unk = !!b.watch.unk; if ('from' in b.watch) w.from = Math.round(n(b.watch.from, 0, 23, 6)); if ('to' in b.watch) w.to = Math.round(n(b.watch.to, 1, 24, 23)); }
        if ('stdLead' in b) this.cfg.stdLead = n(b.stdLead, 5, 180, 30); if ('taxi' in b) this.cfg.taxi = n(b.taxi, 1, 30, 6);
        if ('base' in b) { const a = apt(b.base); if (!a) return json({ error: 'Code d’aéroport inconnu' }, 400); if (a.icao !== this.cfg.base) { this.cfg.base = a.icao; this.metar = null; this.metarAt = 0; } }
        if ('mine' in b) this.cfg.mine = String(b.mine).trim().slice(0, 40) || 'Jet Aviation';
        if (Array.isArray(b.spots)) this.cfg.spots = b.spots.slice(0, 200).map(z => ({ n: String(z.n || '').slice(0, 40), lat: n(z.lat, -90, 90, 0), lon: n(z.lon, -180, 180, 0), r: n(z.r, 30, 800, 80) })).filter(z => z.n);
        await this.ctx.storage.put('cfg', this.cfg); return json({ cfg: this.cfg });
      }
      if (p === 'icons' && M === 'POST') { const b = await req.json(); for (const q of (Array.isArray(b.icons) ? b.icons : []).slice(0, 20)) if (/^\d{144}$/.test(q?.sig)) this.cfg.icons = [...this.cfg.icons.filter(o => o.sig !== q.sig), { sig: q.sig, name: String(q.name || '').trim().slice(0, 40) }].slice(-60); await this.ctx.storage.put('cfg', this.cfg); return json({ ok: 1 }); }
      if (p === 'rxkey' && M === 'POST') { if (!me.admin) return no(); this.rxKey = b64(crypto.getRandomValues(new Uint8Array(24))); await this.ctx.storage.put('rxKey', this.rxKey); return json({ key: this.rxKey }); }
      if (p === 'push' && M === 'POST') {
        const { sub, off } = await req.json();
        if (!(this.env.TEST ? /^https?:/ : /^https:\/\//).test(sub?.endpoint || '') || !sub.keys?.p256dh || !sub.keys?.auth) return json({ error: 'Abonnement invalide' }, 400);
        this.subs = this.subs.filter(s => s.endpoint !== sub.endpoint); if (!off) this.subs.push({ endpoint: sub.endpoint, keys: sub.keys, uid: me.id }); this.subs = this.subs.slice(-40);
        await this.ctx.storage.put('subs', this.subs); return json({ ok: 1 });
      }
      if (p === 'push/test' && M === 'POST') return json({ sent: await this.send(this.subs.filter(s => (s.uid || 'admin') === me.id).map(s => [s, { title: 'AuBloc est prêt', body: 'Les alertes arriveront ici, même téléphone verrouillé.', tag: 'test' }])) });
      if (p === 'shot' && M === 'POST') {
        const b = await req.json();
        if (!/^image\/(png|jpeg|webp)$/.test(b.media) || typeof b.image !== 'string' || b.image.length > 7e6) return json({ error: 'Image non prise en charge ou trop lourde' }, 400);
        return json(await readShot(this.env, b.image, b.media));
      }
      return json({ error: 'Inconnu' }, 404);
    } catch (e) { console.error(e); return json({ error: 'Erreur du serveur' }, 500); }
  }
  /** Capture plus récente du planning : elle fait foi pour les horaires. Renvoie l'id mis à jour, ou null si le vol est nouveau. */
  async sync(c, sta, std, x) {
    const now = Date.now(), gap = v => Math.min(sta && v.sta ? Math.abs(v.sta - sta) : 9e15, std && v.std ? Math.abs(v.std - std) : 9e15, v.auto || (!v.sta && !v.std) ? 0 : 9e15);
    const v = [...this.visits.values()].filter(v => E.bare(v.reg) === E.bare(c.reg) && !E.finished(v, now)).sort((a, b) => gap(a) - gap(b))[0]; if (!v || gap(v) > 12 * 3600000) return null;
    if (c.cancelled) { v.done = true; await this.save(v); return v.id; }
    if (sta && sta !== v.sta) { v.sta = sta; v.st.late = 0; v.st.events = v.st.events.filter(e => e.k !== 'notoff'); } if (std && std !== v.std) { v.std = std; v.st.stdr = false; }
    for (const k of ['from', 'to', 'stand', 'cs']) if (c[k]) v[k] = c[k]; for (const k of ['paxIn', 'paxOut']) if (c[k] != null) v[k] = c[k];
    if (c.type) { v.tp = c.type; if (!v.st.last) v.type = c.type; }
    for (const s of c.services) { const o = v.services.find(q => q.n === s.n); if (!o) v.services.push(s); else if (s.done && !o.done) { o.done = true; o.by = 'planning'; o.at = null; } }
    if (c.arrived && v.sta && v.sta <= now && ['wait', 'origin'].includes(v.st.phase)) E.mark(v, 'bloc', v.sta, true);
    v.auto = false; v.handler ||= c.handler || this.cfg.mine; await this.remember(v, v.handler); this.dropScan(v.reg); await this.save(v); return v.id;
  }
  state(now, me, sel) {
    return {
      me, team: [{ id: 'admin', name: this.auth.name || 'Responsable', admin: true }, ...this.team.map(x => ({ id: x.id, name: x.name, on: x.tokens.length > 0 }))], only: this.pref(me.id).only, log: this.log.slice(0, 25), bin: this.bin.map(v => ({ id: v.id, reg: v.reg })),
      now, visits: [...this.visits.values()].map(v => ({ ...v, st: v.id === sel ? v.st : { ...v.st, trail: [] }, fin: E.finished(v, now) })), local: this.local, localAt: this.localAt,
      cfg: { ...this.cfg, notify: this.pref(me.id).notify, taxi: this.taxi(), taxiAuto: this.taxis.length >= 5 }, feeds: this.feeds.status(), metar: this.metar, key: this.vapid.pub, vision: !!this.env.ANTHROPIC_API_KEY, hist: this.hist, watching: this.watching(now), radar: E.unsure(this.scan, this.hist, this.cfg.mine), rx: { key: !!this.rxKey, at: this.rxAt, n: this.rxN }, view: this.view || null,
      names: this.names(), rw: Object.fromEntries([...new Set([this.cfg.base, this.view?.icao, ...[...this.visits.values()].map(v => v.dest)])].filter(Boolean).map(c => [c, RUNWAYS[c] || []])),
    };
  }
  names() {
    const o = {}, put = c => { if (c && !o[c]) { const a = E.airport(AIRPORTS, c); if (a) o[c] = [a[5].split(',')[0], a[2], a[3], a[7] || '']; } };
    for (const v of this.visits.values()) { put(v.from); put(v.to); put(v.dest); v.st.events.forEach(e => put(e.ap)); }
    put(this.cfg.base); put(this.view?.icao); return o;
  }
  taxi() { if (this.taxis.length < 5) return this.cfg.taxi; const s = [...this.taxis].sort((a, b) => a - b); return Math.round(s[s.length >> 1]); }
  // --- stockage : une écriture par évènement, sinon une par minute -------------
  async save(v) { this.saved[v.id] = Date.now(); await this.ctx.storage.put('v:' + v.id, v); }
  purge(now) {
    const old = [...this.visits.values()].filter(v => E.finished(v, now)).sort((a, b) => (a.sta || a.created) - (b.sta || b.created));
    for (const v of old.slice(0, 20)) { this.visits.delete(v.id); this.ctx.storage.delete('v:' + v.id); }
  }
  // --- boucle de suivi --------------------------------------------------------
  async wake() { const a = await this.ctx.storage.getAlarm(); if (!a || a > Date.now() + 1500) await this.ctx.storage.setAlarm(Date.now() + 200); }
  async alarm() {
    const t0 = Date.now();
    if (this.q.length && t0 - this.polled < 3500) { await this.flush(); if (this.q.length) return this.ctx.storage.setAlarm(Date.now() + 1000); return this.ctx.storage.setAlarm(Math.max(Date.now() + 500, this.polled + (this.pace(t0) || 45000))); }
    this.polled = t0;
    try { await this.poll(t0); } catch (e) { console.error('poll', e); }
    await this.flush(); if (this.q.length) return this.ctx.storage.setAlarm(Date.now() + 1000);
    const gap = this.pace(Date.now());
    if (gap) await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, t0 + gap));
  }
  /** Avions à suivre : une seule visite ouverte par immatriculation, la plus proche dans le temps. */
  active(now) {
    const m = new Map();
    for (const v of [...this.visits.values()].filter(v => !E.finished(v, now)).sort((a, b) => (a.sta || a.created) - (b.sta || b.created)))
      if (!m.has(v.reg) && (!v.sta || v.sta - now < 12 * 3600000)) m.set(v.reg, v);
    return [...m.values()];
  }
  watching(now) { const h = +new Date(now).toLocaleString('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hour12: false }) % 24, w = this.cfg.watch; return w.on && (w.from < w.to ? h >= w.from && h < w.to : h >= w.from || h < w.to); }
  dropScan(reg) { for (const [h, q] of this.scan) if (E.bare(q.reg) === E.bare(reg)) this.scan.delete(h); }
  pace(now) {
    const vs = this.active(now), viewer = now - this.seen < 40000;
    if (vs.some(v => v.st.phase === 'taxiin' || (v.st.phase === 'appr' && (v.st.nm ?? 99) < 7))) return 4000;   // touché et arrêt au plus précis
    if (vs.some(v => ['appr', 'taxiin', 'taxiout'].includes(v.st.phase) || (v.st.phase === 'fly' && (v.st.nm ?? 999) < 60))) return 10000;
    if (viewer || this.watching(now)) return 15000;
    if (vs.some(v => ['fly', 'origin'].includes(v.st.phase))) return 20000;
    return vs.length ? 45000 : 0;
  }
  async poll(now) {
    const vs = this.active(now), viewer = now - this.seen < 40000, look = this.watching(now), B = this.cfg.base;
    if (now - this.metarAt > 600000) { this.metarAt = now; this.ctx.waitUntil(this.getMetar()); }
    const got = new Map(), take = l => { for (const a of l || []) if (a.hex) got.set(a.hex, E.normAc(a, Date.now())); };
    // Un relevé par aéroport utile : ceux de la liste (3 au plus par tour), puis celui affiché à l'écran.
    const dests = [...new Set(vs.filter(v => v.st.phase !== 'gone').map(v => v.dest))], pick = look || dests.length > 3 ? [...new Set([look && B, ...[0, 1, 2].map(i => dests[(this.rot + i) % dests.length])].filter(Boolean))].slice(0, 3) : dests;
    const W = viewer ? this.view : null;
    for (const c of pick) if (c !== W?.icao) { const a = apt(c); if (a) take(await this.feeds.get('point', a.lat, a.lon, c === B && look ? 60 : 25)); }
    if (W) {
      const near = await this.feeds.get('point', W.lat, W.lon, 80);
      if (near && this.view?.icao === W.icao) {
        take(near); this.localAt = Date.now();
        this.local = near.filter(a => a.hex && a.lat != null).map(a => E.normAc(a, Date.now())).filter(a => Date.now() - a.t < 60000 && !/^(TWR|GND|SERV)$/.test(a.type))
          .map(a => ({ ...a, d: E.dist(a.lat, a.lon, W.lat, W.lon) })).sort((a, b) => a.d - b.d).slice(0, 300);
      }
    }
    const byReg = () => new Map([...got.values()].filter(a => a.reg).map(a => [E.bare(a.reg), a]));
    let idx = byReg();
    const far = vs.filter(v => !idx.has(E.bare(v.reg)) && !['bloc', 'gone', 'taxiin'].includes(v.st.phase));
    const known = far.filter(v => v.st.hex), unk = far.filter(v => !v.st.hex);
    if (known.length) take(await this.feeds.get('hex', known.slice(0, 40).map(v => v.st.hex).join(',')));
    for (let i = 0; i < Math.min(4, unk.length); i++) take(await this.feeds.get('reg', unk[(this.rot + i) % unk.length].reg));
    this.rot += 4;
    // Habitués encore loin : un relevé toutes les 2 minutes, par paquets.
    if (look && now - this.farAt > 120000) {
      this.farAt = now; const hs = Object.keys(this.hx).filter(k => this.hist[k] === this.cfg.mine).map(k => this.hx[k]).filter(h => !got.has(h));
      if (hs.length) { this.hr = ((this.hr || 0) + 1) % Math.ceil(hs.length / 40); take(await this.feeds.get('hex', hs.slice(this.hr * 40, this.hr * 40 + 40).join(','))); }
    }
    await this.digest(got, look);
  }
  /** Antenne personnelle (antenne/aubloc_antenne.py) : positions poussées toutes les quelques secondes. */
  async antenna(req) {
    const now = Date.now(); if (!this.rxKey || req.headers.get('x-antenna') !== this.rxKey) return json({ error: 'Clé refusée' }, 401);
    const b = await req.json(), rev = this.rev ||= {}, got = new Map(); for (const k in this.hx) rev[this.hx[k]] = k;
    for (const a of (Array.isArray(b.aircraft) ? b.aircraft : []).slice(0, 250)) {
      if (typeof a?.hex !== 'string' || typeof a.lat !== 'number' || typeof a.lon !== 'number' || !((a.seen_pos ?? 99) < 60)) continue;
      const q = E.normAc(a, now); if (!q.reg && rev[q.hex]) q.reg = E.normReg(rev[q.hex]); q.src = 'antenne'; got.set(q.hex, q);
    }
    this.rxAt = now; this.rxN = got.size; await this.digest(got, this.watching(now)); if (this.q.length) await this.wake();
    const fast = this.active(now).some(v => ['appr', 'taxiin', 'taxiout', 'bloc'].includes(v.st.phase)) || [...this.scan.values()].some(q => q.final || q.st.phase === 'taxiin'), a = apt(this.cfg.base);
    return json({ next: fast ? 3 : 15, lat: a.lat, lon: a.lon });
  }
  /** Applique des positions aux avions de la liste, puis à la veille. */
  async digest(got, look) {
    const now = Date.now(), idx = new Map([...got.values()].filter(a => a.reg).map(a => [E.bare(a.reg), a])), vs = this.active(now), cfg = { ...this.cfg, taxi: this.taxi() };
    for (const v of vs) {
      const t = Date.now(), a = idx.get(E.bare(v.reg)) || (v.st.hex && got.get(v.st.hex)), dest = apt(v.dest), c = { airports: AIRPORTS, runways, dest, from: v.from ? apt(v.from) : null, cfg };
      const evs = [...(a ? E.observe(v, a, t, c) : []), ...E.tick(v, t, c)];
      if (evs.some(e => e.k === 'seen')) await this.origin4(v);
      if (evs.some(e => e.k === 'bloc')) {
        const r = E.settle(v, this.cfg);
        if (r.learn && !evs.find(e => e.k === 'bloc').approx) { this.cfg.spots = E.learn(this.cfg.spots, this.cfg.mine, v.st.park.lat, v.st.park.lon); await this.ctx.storage.put('cfg', this.cfg); }
        if (r.away) { const e = { k: 'elsewhere', t, n: r.away.n }; v.st.events.push(e); evs.push(e); }
      }
      const cs = (v.cs || '').split('/')[0].trim();                                     // même vol, autre avion
      if (cs && v.st.phase === 'wait' && !v.swap) { const o = [...got.values()].find(x => x.cs === cs && x.reg && E.bare(x.reg) !== E.bare(v.reg)); if (o) { v.swap = { reg: o.reg, type: o.type }; const e = { k: 'swap', t, cs, reg: o.reg }; v.st.events.push(e); evs.push(e); } }
      if (E.astray(v, t)) { this.visits.delete(v.id); await this.ctx.storage.delete('v:' + v.id); continue; }
      for (const e of evs) await this.notify(v, e, t);
      if (v.st.hex && this.hist[E.bare(v.reg)] && this.hx[E.bare(v.reg)] !== v.st.hex) { this.hx[E.bare(v.reg)] = v.st.hex; await this.ctx.storage.put('hx', this.hx); }
      if (evs.length || t - (this.saved[v.id] || 0) > 60000 && a) await this.save(v);
    }
    if (!look) return;
    const known = new Set([...this.visits.values()].filter(v => !E.finished(v, now)).flatMap(v => [E.bare(v.reg), v.swap ? E.bare(v.swap.reg) : ''])), before = new Set(E.unsure(this.scan, this.hist, this.cfg.mine).map(q => q.reg));
    const r = E.watch(this.scan, [...got.values()], now, { airports: AIRPORTS, runways, dest: apt(this.cfg.base), cfg }, this.hist, known, this.skip);
    for (const [reg, n] of r.parked) await this.remember({ reg }, n);
    for (const f of r.found) {
      if (this.visits.size >= MAXV) this.purge(now);
      const { v, e } = E.adopt(f, crypto.randomUUID().slice(0, 8), now, this.cfg.mine); this.visits.set(v.id, v); await this.save(v);
      if (this.hx[E.bare(v.reg)] !== v.st.hex && this.hist[E.bare(v.reg)]) { this.hx[E.bare(v.reg)] = v.st.hex; await this.ctx.storage.put('hx', this.hx); }
      if (!e.quiet) await this.notify(v, e, now);
    }
    if (this.cfg.watch.unk) for (const q of E.unsure(this.scan, this.hist, this.cfg.mine)) if (!before.has(q.reg) && q.phase !== 'bloc') await this.push({ title: `${q.reg} · Arrivée non prévue au planning`, body: `${E.typeName(q.type)} · société inconnue`, tag: 'u' + q.reg, k: 'unplanned' });
  }
  /** Avion découvert en plein vol : la trace du jour donne l'heure et le lieu du décollage. */
  async origin4(v) {
    const L = lastLeg(await this.feeds.trace(v.st.hex)); if (!L) return;
    const ap = L.alt < 6000 ? E.nearest(AIRPORTS, L.lat, L.lon, 15000) : null; if (!ap) return;
    v.st.events.unshift({ k: 'takeoff', t: L.t, ap: ap[0], approx: !L.exact });
    v.st.trail = L.path.filter((_, i) => i % Math.ceil(L.path.length / 200) === 0).concat(v.st.trail);
  }
  async notify(v, e, now) {
    if (e.k === 'bloc' && !e.approx) { const l = E.ev(v, 'landing'); if (l && !l.approx && l.ap === this.cfg.base) { this.taxis = [...this.taxis, Math.max(1, (e.t - l.t) / 60000)].slice(-30); await this.ctx.storage.put('taxis', this.taxis); } }
    const co = ['bloc', 'onground', 'moved'].includes(e.k) ? E.company(v, this.cfg.spots, this.hist) : null;
    if (co?.how === 'vu') await this.remember(v, co.n);
    const key = { origin: 'seen', onground: 'seen', moved: 'offblock' }[e.k] || e.k;
    const nm = c => { const a = E.airport(AIRPORTS, c); return a ? `${a[5].split(',')[0]} (${c})` : c; };
    const hms = new Date(e.t).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris' }), hm = t => new Date(t).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
    const d = E.describe(e, v, nm, hm, this.cfg.mine), T = E.times(v, { taxi: this.taxi() }), bits = [d.body];
    if (['bloc', 'moved', 'onground'].includes(e.k)) bits.push(co?.how === 'vu' ? `chez ${co.n}` : 'société à confirmer');
    if (['takeoff', 'landing', 'bloc', 'gone', 'offblock'].includes(e.k)) bits.unshift(hms);
    if (['takeoff', 'seen', 'landing', 'soon', 'soon2'].includes(e.k) && T.bloc && !T.bloc.real) bits.push(`parking vers ${hm(T.bloc.t)}`);
    if (e.k === 'unplanned') bits.push(E.typeName(v.type));
    if (['soon', 'soon2', 'tojet', 'landing', 'bloc'].includes(e.k)) { if (v.paxIn != null) bits.push(`${v.paxIn} pax`); if (v.stand) bits.push(`poste ${v.stand}`); }
    await this.push({ title: `${e.k === 'unplanned' ? `${d.title.toUpperCase()} · ${v.reg}` : `${v.reg} · ${d.title}`}`, body: bits.filter(Boolean).join(' · '), tag: v.id + e.k, id: v.id, who: v.who?.id, k: key, hot: ['unplanned', 'tojet', 'swap', 'mismatch', 'elsewhere', 'leave'].includes(e.k) });
  }
  /** Retient la dernière société vue pour un avion, pour la proposer avant sa prochaine arrivée. */
  async remember(v, n) { const k = E.bare(v.reg); if (this.hist[k] === n) return; delete this.hist[k]; this.hist[k] = n; const ks = Object.keys(this.hist); if (ks.length > 600) delete this.hist[ks[0]]; await this.ctx.storage.put('hist', this.hist); }
  /** Met en file pour chaque appareil, selon les réglages de sa personne. */
  push({ who, k, ...data }) {
    for (const s of this.subs) { const id = s.uid || 'admin', p = this.pref(id); if (k && p.notify[k] === false) continue; if (p.only && who && who !== id) continue; this.q.push([s, data]); }
  }
  async flush() { const l = this.q.splice(0, 30); if (l.length) await this.send(l); }   // 50 requêtes sortantes au plus par exécution
  async send(l) {
    let ok = 0; const dead = [];
    await Promise.all(l.map(async ([s, data]) => { try { const c = await sendPush(s, data, this.vapid, this.origin); if (c === 404 || c === 410) dead.push(s.endpoint); else if (c < 300) ok++; else console.warn('push', c); } catch (e) { console.warn('push', e.message); } }));
    if (dead.length) { this.subs = this.subs.filter(s => !dead.includes(s.endpoint)); await this.ctx.storage.put('subs', this.subs); }
    return ok;
  }
  async getMetar() {
    try {
      const o = JSON.parse(this.env.FEEDS || '{}'), r = await fetch((o.wx || 'https://aviationweather.gov') + '/api/data/metar?ids=' + this.cfg.base + '&format=json', { headers: { 'User-Agent': 'AuBloc/1.0' }, signal: AbortSignal.timeout(8000) });
      const m = (await r.json())[0]; if (m) this.metar = { id: this.cfg.base, raw: m.rawOb, wdir: m.wdir, wspd: m.wspd, wgst: m.wgst ?? null, temp: m.temp, vis: m.visib, t: (m.obsTime || 0) * 1000 };
    } catch (e) { console.warn('metar', e.message); }
  }
}
