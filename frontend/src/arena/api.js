/* Talking to the server: loading everything, saving a game while it is being scored, and hearing about live games. */
import * as D from './data.js';
const mem = {}, disk = { get: k => { try { return localStorage.getItem(k) ?? mem[k] ?? null } catch (e) { return mem[k] ?? null } }, set: (k, v) => { delete mem[k]; try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch (e) { try { localStorage.removeItem('gs-all'); if (k !== 'gs-all') localStorage.setItem(k, v) } catch (x) { mem[k] = v } } }, keys: () => { try { return Object.keys(localStorage) } catch (e) { return Object.keys(mem) } } };
let key = disk.get('gs-key'); const SID = Math.random().toString(36).slice(2) + Date.now().toString(36);
export const on = { change() { }, out() { }, sync() { }, taken() { } }; // app.js listens here
let edits = 0; // how often this device changed something
/* plain: asked without the login, so that Vercel can answer everyone with the same copy */
export async function call(method, path, body, { plain, ...more } = {}) {
  const used = key, cut = new AbortController(), t = setTimeout(() => cut.abort(), 2e4); // a dead connection must not hold up the next try
  let r; try { r = await fetch('/v2' + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key && !plain ? { Authorization: 'Bearer ' + key } : {}) }, body: body && JSON.stringify(body), signal: cut.signal, ...more }) } catch (e) { clearTimeout(t); throw Object.assign(new Error('We can\'t reach the server. Check your connection and try again.'), { status: 0 }) }
  const d = await r.json().catch(() => null); clearTimeout(t); if (r.ok && !d) throw Object.assign(new Error('The connection broke off. Try again.'), { status: 0 }); if (r.ok) { if (method !== 'GET') edits++; return d } if (r.status === 401 && key && key === used && path !== '/login') { logout(); on.out() }
  throw Object.assign(new Error(d && typeof d.detail === 'string' ? d.detail : r.status === 422 ? 'Something here isn\'t filled in right.' : 'Something went wrong. Try again in a moment.'), { status: r.status });
}
export const loggedIn = () => !!key;
export async function login(path, body) { const d = await call('POST', path, body); key = d.token; disk.set('gs-key', key); D.store.me = d.me; D.link(); refresh(); return d.me }
export function renew(d) { key = d.token; disk.set('gs-key', key); D.store.me = d.me; D.link() } // a new password ends all other logins
export function logout() { key = null; disk.set('gs-key', null); disk.set('gs-all', null); D.store.me = null; for (const g of D.waiting()) if (!g.live) D.drop(g.id); D.link() }

/* ---------- everything on the site ---------- */
let pulling = null, tries = 0, timer = 0;
export function refresh() { return pulling = pulling || pull().finally(() => pulling = null) }
let base = null; // teams, finished games and tournaments, and the number of that version
async function pull() {
  clearTimeout(timer); const mine = key, was = edits;
  try {
    const [m, l] = await Promise.all([call('GET', '/me'), call('GET', '/live', null, { plain: true })]); if (!base || base.rev !== m.rev) base = await call('GET', '/all?rev=' + m.rev, null, { plain: true });
    if (key !== mine || edits !== was) { timer = setTimeout(refresh, 0); return } if (key && !m.me) { logout(); on.out() }
    const G = new Map(); for (const g of [...base.games, ...l.games, ...m.games]) { const o = G.get(g.id); if (!o || g.ver >= o.ver) G.set(g.id, g) } const d = { now: m.now, me: m.me, mail: m.mail, teams: base.teams, games: [...G.values()], cups: base.cups }, text = JSON.stringify(d);
    tries = 0; D.load(d, id => out.has(id) || on.busy(id)); d.games.forEach(g => { if (!out.has(g.id) && on.busy(g.id)) other(g) }); restore(); disk.set('gs-all', text);
  } catch (e) { if (D.store.state !== 'ok') D.store.state = 'off'; timer = setTimeout(refresh, Math.min(30e3, 2e3 * 1.6 ** tries++)) } on.change();
}
export function first() { try { const d = JSON.parse(disk.get('gs-all')); if (d) { const saved = d.now - Date.now(); D.load(d); D.store.skew = Math.abs(saved) < 6e4 ? saved : 0; restore() } } catch (e) { disk.set('gs-all', null) } refresh(); listen() } // last visit's data shows at once

/* ---------- saving a game ---------- */
const out = new Map(), bare = ({ fly, m, ...e }) => e; // out: games with something still to send
let seq = 0; // tells the server which of two saves is the newer one
const pack = g => ({ ver: g.ver, sid: SID, seq: seq = Math.max(seq + 1, Date.now()), ev: g.ev.map(bare), T: Math.min(g.T, g.full), on: !!g.on, ot: !!g.ot, base: g.base || 0, to: g.to, done: !!g.done });
export const unsaved = () => out.size;
export function save(g, wait = 250) { if (g.demo) return; let o = out.get(g.id); if (!o) out.set(g.id, o = { g, n: 0 }); o.dirty = true; o.g = g; disk.set('gs-game-' + g.id, JSON.stringify(pack(g))); clearTimeout(o.t); if (!o.busy) o.t = setTimeout(() => send(o), wait) }
async function send(o, sid) {
  const { g } = o, b = pack(g); if (o.sid) b.sid = o.sid; if (o.seq) { b.seq = o.seq; o.seq = 0 } o.busy = true; o.dirty = false;
  try {
    const d = await call('PUT', '/games/' + g.id, b); o.busy = false; o.sid = null; o.n = 0; g.ver = d.ver; g.saved = d.now; if (d.own) { g.own = d.own; g.ask = d.ask; g.no = d.no } D.store.skew = d.now - Date.now(); if (g.done) g.ended = d.ended;
    if (o.dirty) { disk.set('gs-game-' + g.id, JSON.stringify(pack(g))); o.t = setTimeout(() => send(o), 60) } else { out.delete(g.id); disk.set('gs-game-' + g.id, null) } D.place(g); if (d.cup) D.putCup(d.cup); else D.link(); on.sync(true); if (b.done) on.change();
  } catch (e) {
    o.busy = false; if ([403, 404, 409, 422].includes(e.status)) { out.delete(g.id); disk.set('gs-game-' + g.id, null); try { const d = await call('GET', '/games/' + g.id); D.place(Object.assign(g, d.game)) } catch (x) { if (x.status === 404) D.drop(g.id) } D.link(); on.taken(g, e.message); return }
    o.dirty = true; on.sync(false, e.status === 401); o.t = setTimeout(() => send(o), Math.min(20e3, 1200 * 1.7 ** o.n++));
  }
}
/* a game that this phone couldn't send before it was closed */
function restore() { for (const k of disk.keys()) if (k.startsWith('gs-game-')) { const id = k.slice(8), g = D.find(id); if (out.has(id) || !D.store.me) continue; if (!g || !g.mine) { if (D.store.state === 'ok' && !g) disk.set(k, null); continue } try { const b = JSON.parse(disk.get(k)); Object.assign(g, { ev: b.ev, T: b.T, on: false, ot: b.ot, base: b.base, to: b.to, done: b.done, ver: b.ver, end: b.done ? Math.max(1, b.T, ...b.ev.map(e => e.t)) : 0, ended: b.done ? g.ended || D.now() : null }); D.place(g); const o = { g, n: 0, sid: b.sid, seq: b.seq }; out.set(id, o); send(o) } catch (e) { disk.set(k, null) } } D.link() }
/* leaving the page: the clock stops for everyone watching */
export function leaving(g) { if (!g || g.demo || g.done || !key) return; g.on = false; const o = out.get(g.id); disk.set('gs-game-' + g.id, JSON.stringify({ ...pack(g), ...(o && o.sid ? { sid: o.sid } : {}) })); call('PUT', '/games/' + g.id, pack(g), { keepalive: true }).then(d => { g.ver = d.ver; if (!out.has(g.id)) disk.set('gs-game-' + g.id, null) }).catch(() => { }) }

/* ---------- live games ---------- */
on.busy = () => false;
/* the game open in this scorer was scored on another device */
function other(x) { const g = D.find(x.id); if (g && x.ver > g.ver) { D.place(x); D.link(); on.taken(g, 'Updated from your other device.') } }
/* Ask what is new: every 2 seconds while a game's clock runs, every 5 while it stands still or the scorer is open. With
   nothing on, every 20, and only while someone is using the page: a forgotten tab would keep the database awake for nothing. */
let used = Date.now(), last = Date.now(), asking = false;
const due = () => { const l = D.lives(), t = Date.now(); return !document.hidden && (l.length || t - used < 3e5) && t - last >= (l.some(g => g.on && !on.busy(g.id)) ? 2e3 : l.length || D.waiting().some(g => on.busy(g.id)) ? 5e3 : 20e3) };
async function look() {
  if (asking || D.store.state !== 'ok' || !due()) return; asking = true; last = Date.now();
  try {
    const d = await call('GET', '/live', null, { plain: true }); let hit = null; for (const id of d.gone) if (!out.has(id) && D.find(id)) { D.drop(id); hit = id }
    for (const g of d.games) { if (out.has(g.id)) continue; if (on.busy(g.id)) { other(g); continue } const was = D.find(g.id); if (!was || g.ver > was.ver) { D.place(g); hit = g.id } }
    D.link(); if (base && d.rev > base.rev) await refresh(); else if (hit) on.change(hit);
  } catch (e) { } asking = false;
}
function listen() { setInterval(look, 500) }
for (const e of ['pointerdown', 'keydown', 'scroll', 'pointermove']) addEventListener(e, () => { used = Date.now() }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { used = last = Date.now(); if (D.store.state === 'ok') refresh() } });
addEventListener('online', () => { refresh(); for (const o of out.values()) if (!o.busy) { clearTimeout(o.t); send(o) } });
