// Trois réseaux ADS-B au même format, qui se relaient en cas de panne ou de quota.
const wait = ms => new Promise(r => setTimeout(r, ms));
export class Feeds {
  constructor(env) {
    const o = JSON.parse(env.FEEDS || '{}'), key = env.ADSBLOL_KEY;
    this.list = [
      { id: 'adsb.fi', gap: 1100, batch: true, url: { point: (a, b, r) => `/v3/lat/${a}/lon/${b}/dist/${r}`, hex: h => `/v2/hex/${h}`, reg: r => `/v2/registration/${r}` }, base: o.fi || 'https://opendata.adsb.fi/api' },
      { id: 'airplanes.live', gap: 1100, batch: true, url: { point: (a, b, r) => `/point/${a}/${b}/${r}`, hex: h => `/hex/${h}`, reg: r => `/reg/${r}` }, base: o.live || 'https://api.airplanes.live/v2' },
      { id: 'adsb.lol', gap: 300, batch: false, url: { point: (a, b, r) => `/v2/point/${a}/${b}/${r}`, hex: h => `/v2/hex/${h}`, reg: r => `/v2/reg/${r}` }, base: o.lol || 'https://api.adsb.lol', headers: key ? { 'x-api-key': key } : {} },
    ].map(p => ({ ...p, next: 0, down: 0, fails: 0, ok: 0, err: '' }));
    this.lol = this.list[2];
  }
  async one(p, path) {
    const d = p.next - Date.now(); p.next = Math.max(Date.now(), p.next) + p.gap;
    if (d > 0) await wait(d);
    const r = await fetch(p.base + path, { headers: { Accept: 'application/json', 'User-Agent': 'AuBloc/1.0 (suivi personnel)', ...p.headers }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; e.retry = +r.headers.get('retry-after') || 0; throw e; }
    return r.json();
  }
  /** Renvoie un tableau d'avions, ou null si aucune source ne répond. */
  async get(kind, ...args) {
    for (const p of this.list) {
      if (p.down > Date.now()) continue;
      try {
        let ac = [];
        if (kind === 'hex' && !p.batch) for (const h of args[0].split(',').slice(0, 4)) { const j = await this.one(p, p.url.hex(h)); ac.push(...(j.ac || j.aircraft || [])); }
        else { const j = await this.one(p, p.url[kind](...args)); ac = j.ac || j.aircraft || []; }
        p.fails = 0; p.err = ''; p.ok = Date.now(); this.used = p.id;
        return ac;
      } catch (e) {
        if (e.status === 404) { p.ok = Date.now(); return []; }
        p.fails++; p.err = String(e.message || e).slice(0, 80);
        p.down = Date.now() + Math.min(600000, e.retry ? e.retry * 1000 : (e.status === 403 ? 300000 : 15000 * 2 ** Math.min(p.fails, 5)));
      }
    }
    return null;
  }
  /** Trace du jour : retrouve le dernier décollage d'un avion repéré déjà en l'air. */
  async trace(hex) {
    if (this.lol.down > Date.now()) return null;
    try { return await this.one(this.lol, `/1/trace/full/${hex}`); } catch { return null; }
  }
  status() { return this.list.map(p => ({ id: p.id, ok: p.ok, err: p.down > Date.now() ? p.err || 'pause' : '', until: p.down > Date.now() ? p.down : 0 })); }
}
/** Début du dernier vol dans une trace [[dt,lat,lon,alt,gs,cap,drapeaux…]]. */
export function lastLeg(j) {
  const T = j?.trace; if (!Array.isArray(T) || T.length < 2) return null;
  let i = T.length - 1; if (T[i][3] === 'ground') return null;
  while (i > 0 && T[i - 1][3] !== 'ground' && !(T[i][6] & 2) && T[i][0] - T[i - 1][0] < 2400) i--;
  const p = T[i], seenGround = i > 0 && T[i - 1][3] === 'ground';
  return { t: (j.timestamp + p[0]) * 1000, lat: p[1], lon: p[2], alt: +p[3] || 0, exact: seenGround, path: T.slice(i).map(q => [q[1], q[2], +q[3] || 0]) };
}
