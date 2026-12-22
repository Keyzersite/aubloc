// Accès au serveur. Avec ?demo, un simulateur local répond à la place.
import { demoApi } from './demo-api.js';
export function makeApi(ls) {
  if (globalThis.AUBLOC_DEMO || new URLSearchParams(location.search).has('demo')) return demoApi(globalThis.AUBLOC_PLAN);
  const reg = () => navigator.serviceWorker?.ready;
  return {
    async call(method, path, body) {
      const r = await fetch('/api/' + path, { method, headers: { 'x-token': ls.get('token', '') || '', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
      return { status: r.status, data: await r.json() };
    },
    async subscribed() { if (!('PushManager' in window) || !navigator.serviceWorker?.controller) return false; return !!(await (await reg()).pushManager.getSubscription()); },
    async push(on, key) {
      if (!('PushManager' in window)) throw Error('Notifications indisponibles ici. Sur iPhone, ajoute l’appli à l’écran d’accueil et ouvre-la depuis son icône.');
      if (on && await Notification.requestPermission() !== 'granted') throw Error('Autorise les notifications dans les réglages du téléphone.');
      const pm = (await reg()).pushManager; let s = await pm.getSubscription();
      if (on) { s ||= await pm.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) }); await this.call('POST', 'push', { sub: s.toJSON() }); }
      else if (s) { await this.call('POST', 'push', { sub: s.toJSON(), off: true }); await s.unsubscribe(); }
    },
  };
}
