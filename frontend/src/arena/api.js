/* eslint-disable */
/* Talking to the server: loading everything, saving a game while it is being scored, and hearing about live games. */
import * as D from './data.js';
export const URL_ = process.env.REACT_APP_API_URL || 'https://basketball-scoring-app.onrender.com';
const mem = {}, disk = { get: k => { try { return localStorage.getItem(k) } catch (e) { return mem[k] ?? null } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch (e) { mem[k] = v } }, keys: () => { try { return Object.keys(localStorage) } catch (e) { return Object.keys(mem) } } };
let key = disk.get('gs-key'); const SID = Math.random().toString(36).slice(2) + Date.now().toString(36);
export const on = { change() { }, out() { }, sync() { }, taken() { } }; // app.js listens here
export async function call(method, path, body, more = {}) {
  let r; try { r = await fetch(URL_ + '/v2' + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: body && JSON.stringify(body), ...more }) } catch (e) { throw Object.assign(new Error('We can\'t reach the server. Check your connection and try again.'), { status: 0 }) }
  const d = await r.json().catch(() => ({})); if (r.ok) return d; if (r.status === 401 && key && path !== '/login') { logout(); on.out() }
  throw Object.assign(new Error(typeof d.detail === 'string' ? d.detail : r.status === 422 ? 'Something here isn\'t filled in right.' : 'Something went wrong. Try again in a moment.'), { status: r.status });
}
export const loggedIn = () => !!key;
export async function login(path, body) { const d = await call('POST', path, body); key = d.token; disk.set('gs-key', key); D.store.me = d.me; D.link(); refresh(); return d.me }
export function logout() { key = null; disk.set('gs-key', null); disk.set('gs-all', null); D.store.me = null; for (const g of D.waiting()) if (!g.live) D.drop(g.id); D.link() }

/* ---------- everything on the site ---------- */
let pulling = null, tries = 0, timer = 0;
export function refresh() { return pulling = pulling || pull().finally(() => pulling = null) }
async function pull() {
  clearTimeout(timer); const mine = key;
  try { const d = await call('GET', '/all'); if (key !== mine) { timer = setTimeout(refresh, 0); return } if (key && !d.me) { logout(); on.out() } tries = 0; D.load(d, id => out.has(id) || on.busy(id)); d.games.forEach(g => { if (!out.has(g.id) && on.busy(g.id)) other(g) }); restore(); disk.set('gs-all', JSON.stringify(d)) }
  catch (e) { if (D.store.state !== 'ok') D.store.state = 'off'; timer = setTimeout(refresh, Math.min(30e3, 2e3 * 1.6 ** tries++)) } on.change();
}
export function first() { try { const d = JSON.parse(disk.get('gs-all')); if (d) { const saved = d.now - Date.now(); D.load(d); D.store.skew = Math.abs(saved) < 6e4 ? saved : 0; restore() } } catch (e) { disk.set('gs-all', null) } refresh(); listen() } // last visit's data shows at once

/* ---------- saving a game ---------- */
const out = new Map(), bare = ({ fly, m, ...e }) => e; // out: games with something still to send
const pack = g => ({ ver: g.ver, sid: SID, ev: g.ev.map(bare), T: Math.min(g.T, g.full), on: !!g.on, ot: !!g.ot, base: g.base || 0, to: g.to, done: !!g.done });
export const unsaved = () => out.size;
export function save(g, wait = 250) { if (g.demo) return; let o = out.get(g.id); if (!o) out.set(g.id, o = { g, n: 0 }); o.dirty = true; o.g = g; disk.set('gs-game-' + g.id, JSON.stringify(pack(g))); clearTimeout(o.t); if (!o.busy) o.t = setTimeout(() => send(o), wait) }
async function send(o, sid) {
  const { g } = o, b = pack(g); if (o.sid) b.sid = o.sid; o.busy = true; o.dirty = false;
  try {
    const d = await call('PUT', '/games/' + g.id, b); o.busy = false; o.sid = null; o.n = 0; g.ver = d.ver; g.saved = d.now; D.store.skew = d.now - Date.now(); if (g.done) g.ended = d.ended;
    if (o.dirty) { disk.set('gs-game-' + g.id, JSON.stringify(pack(g))); o.t = setTimeout(() => send(o), 60) } else { out.delete(g.id); disk.set('gs-game-' + g.id, null) } D.place(g); if (d.cup) D.putCup(d.cup); else D.link(); on.sync(true); if (b.done) on.change();
  } catch (e) {
    o.busy = false; if ([403, 404, 409, 422].includes(e.status)) { out.delete(g.id); disk.set('gs-game-' + g.id, null); try { const d = await call('GET', '/games/' + g.id); D.place(Object.assign(g, d.game)) } catch (x) { if (x.status === 404) D.drop(g.id) } D.link(); on.taken(g, e.message); return }
    o.dirty = true; on.sync(false, e.status === 401); o.t = setTimeout(() => send(o), Math.min(20e3, 1200 * 1.7 ** o.n++));
  }
}
/* a game that this phone couldn't send before it was closed */
function restore() { for (const k of disk.keys()) if (k.startsWith('gs-game-')) { const id = k.slice(8), g = D.find(id); if (out.has(id) || !D.store.me) continue; if (!g || !g.mine) { if (D.store.state === 'ok' && !g) disk.set(k, null); continue } try { const b = JSON.parse(disk.get(k)); Object.assign(g, { ev: b.ev, T: b.T, on: false, ot: b.ot, base: b.base, to: b.to, done: b.done, ver: b.ver, end: b.done ? Math.max(1, b.T, ...b.ev.map(e => e.t)) : 0, ended: b.done ? g.ended || D.now() : null }); D.place(g); const o = { g, n: 0, sid: b.sid }; out.set(id, o); send(o) } catch (e) { disk.set(k, null) } } D.link() }
/* leaving the page: the clock stops for everyone watching */
export function leaving(g) { if (!g || g.demo || g.done || !key) return; g.on = false; const o = out.get(g.id); disk.set('gs-game-' + g.id, JSON.stringify({ ...pack(g), ...(o && o.sid ? { sid: o.sid } : {}) })); call('PUT', '/games/' + g.id, pack(g), { keepalive: true }).then(d => { g.ver = d.ver; if (!out.has(g.id)) disk.set('gs-game-' + g.id, null) }).catch(() => { }) }

/* ---------- live games ---------- */
let ws = null, back = 0;
function listen() {
  try { ws = new WebSocket(URL_.replace(/^http/, 'ws') + '/v2/live') } catch (e) { return }
  ws.onopen = () => { if (back) refresh(); back = 0 };
  ws.onmessage = e => { const d = JSON.parse(e.data); D.store.skew = d.now - Date.now(); if (d.gone) D.drop(d.gone); if (d.game && !out.has(d.game.id)) { if (on.busy(d.game.id)) other(d.game); else { const was = D.find(d.game.id); if (!was || d.game.ver >= was.ver) D.place(d.game) } } if (d.cup) D.putCup(d.cup); else D.link(); on.change(d.game && !d.game.done ? d.game.id : null) };
  ws.onclose = () => { ws = null; setTimeout(listen, Math.min(30e3, 1500 * 1.7 ** back++)) };
}
on.busy = () => false;
/* the game open in this scorer was scored on another device */
function other(x) { const g = D.find(x.id); if (g && x.ver > g.ver) { D.place(x); D.link(); on.taken(g, 'Updated from your other device.') } }
setInterval(() => { if (!document.hidden && !ws && D.store.state === 'ok') refresh() }, 20e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden && D.store.state === 'ok') refresh() });
addEventListener('online', () => { refresh(); for (const o of out.values()) if (!o.busy) { clearTimeout(o.t); send(o) } });
