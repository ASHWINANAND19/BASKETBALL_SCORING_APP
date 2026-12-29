/* Teams, games and tournaments, as the server last sent them. Every number on the site is counted from the plays of each game. */
export const teams = [], games = [], open = [], cups = []; // games = finished, open = still being played
export const store = { state: 'wait', skew: 0, me: null, mail: false };
export const team = id => teams.find(t => t.id === id);
export const find = id => open.find(g => g.id === id) || games.find(g => g.id === id);
export const when = d => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
const day = ms => { const d = new Date(ms); return d.toDateString() === new Date().toDateString() ? 'Today' : when(d) };
export const clockOf = s => { const d = new Date(s); return isNaN(d) ? '' : when(d) + ', ' + s.slice(11, 16) };
export const now = () => Date.now() + store.skew;

/* ev: {t, k, s, w, p} with k = fg | ft | reb | ast | pf | tf | uf | to; p = points it scored; a shot also has v (what it was worth), made, x, y. */
export const score = (g, t = 1e9) => { const s = [0, 0]; for (const e of g.ev) if (e.t <= t) s[e.s] += e.p || 0; return s };
export const fouls = (g, t = 1e9) => { const f = [0, 0]; for (const e of g.ev) if (e.t <= t) f[e.s] += e.k === 'uf' ? 2 : e.k === 'pf' || e.k === 'tf' ? 1 : 0; return f };
const zero = () => ({ g: 0, pts: 0, fgm: 0, fga: 0, m2: 0, a2: 0, ftm: 0, fta: 0, reb: 0, ast: 0, pf: 0, uf: 0 });
export function put(l, e) {
  if (e.k === 'fg') { l.fga++; if (e.made) l.fgm++; if (e.v === 2) { l.a2++; if (e.made) l.m2++ } l.pts += e.p } else if (e.k === 'ft') { l.fta++; if (e.made) l.ftm++; l.pts += e.p }
  else if (e.k === 'reb') l.reb++; else if (e.k === 'ast') l.ast++; else if (e.k !== 'to') { l.pf++; if (e.k === 'uf') l.uf++ }
}
/* eight player lines and two team lines */
export function lines(g, t = 1e9) { const P = [...Array(8)].map(zero), M = [zero(), zero()]; for (const e of g.ev) { if (e.t > t) continue; put(M[e.s], e); if (e.w != null) put(P[e.s * 4 + e.w], e) } return { P, M } }
export const pct = (m, a) => a ? (m / a * 100).toFixed(0) + '%' : '0%';
export const winner = g => { const s = score(g); return s[0] === s[1] ? -1 : s[0] > s[1] ? 0 : 1 }; // -1: level, only while it is being played
export const won = g => (winner(g) ? g.b : g.a).id;

/* the same draw as the server's (api/index.py), used to preview a tournament while you pick teams */
export function draw(format, ids) {
  const out = [], put = (r, i, a, b) => out.push({ r, i, a, b, game: null, time: '' });
  if (format === 'league') { const q = ids.length % 2 ? [...ids, null] : [...ids], n = q.length; for (let r = 1; r < n; r++) { let i = 0; for (let k = 0; k < n / 2; k++) if (q[k] && q[n - 1 - k]) put(r, i++, q[k], q[n - 1 - k]); q.splice(1, 0, q.pop()) } return out }
  let size = 2; while (size < ids.length) size *= 2; const byes = size - ids.length, left = [...ids]; for (let i = 0; i < size / 2; i++) put(1, i, left.shift(), i < byes ? null : left.shift());
  for (let r = 2, n = size / 4; n >= 1; r++, n /= 2) for (let i = 0; i < n; i++) put(r, i); return out;
}
export function settle(cup) { if (cup.format === 'knockout') cup.fix.filter(f => f.r > 1).forEach(f => ['a', 'b'].forEach((k, j) => { const p = cup.fix.find(x => x.r === f.r - 1 && x.i === f.i * 2 + j); f[k] = p.game ? won(p.game) : p.b === null ? p.a : undefined })); return cup }

/* ---------- what the server sends ---------- */
/* a running game saves every 20 seconds, so one that has gone quiet isn't live any more */
const QUIET = g => g.on ? 5 * 60e3 : 30 * 60e3;
const wide = e => Array.isArray(e) ? { t: e[0], k: e[1], s: e[2], w: e[3], p: e[5] ? e[4] : 0, ...(e[4] ? { v: e[4], made: !!e[5] } : {}), ...(e[7] != null ? { x: e[6], y: e[7] } : {}) } : e; // finished games come with short plays
/* a game or tournament counts once every owner in it agreed: ask = still to answer, no = said no */
const agree = x => { const id = store.me && store.me.id, a = x.ask || [], n = x.no || []; x.ok = !a.length && !n.length; x.asks = !!id && a.includes(id); x.part = !!id && (x.own || []).includes(id) };
function shape(g) {
  if (Array.isArray(g.ev[0])) g.ev = g.ev.map(wide);
  g.live = !g.done && (g.ev.length > 0 || g.T > 0) && now() - g.saved < QUIET(g); g.date = g.ended ? day(g.ended) : 'Today'; g.ago = -(g.ended || g.saved); g.mine = !!store.me && g.owner === store.me.id; agree(g);
  g.now = g.now || (() => g.hand ? g.T : g.ot ? g.full : g.on ? Math.min(g.full, g.T + Math.max(0, now() - g.saved) / 1000) : g.T); return g;
}
export function place(g) { // a game changes in place, so a page that shows it keeps showing it
  const was = find(g.id); if (was) { if (was !== g) Object.assign(was, g); g = was } for (const l of [open, games]) { const i = l.indexOf(g); if (i >= 0) l.splice(i, 1) } shape(g); (g.done ? games : open).push(g); return g;
}
export function drop(id) { for (const l of [open, games]) { const i = l.findIndex(g => g.id === id); if (i >= 0) l.splice(i, 1) } }
const fixes = c => { c.fix.forEach(f => { f.b = f.bye ? null : f.b ?? undefined; f.a = f.a ?? undefined; f.time = f.at ? clockOf(f.at) : '' }); return c };
const into = (l, x) => { const was = l.find(o => o.id === x.id); if (was) return Object.assign(was, x); l.unshift(x); return x };
export const putCup = c => { const x = into(cups, fixes(c)); link(); return x }, putTeam = t => { const x = into(teams, t); link(); return x };
export const lose = (l, id) => { const i = l.findIndex(x => x.id === id); if (i >= 0) l.splice(i, 1) };
/* tie everything together: whose it is, and which game belongs to which place in a tournament */
export function link() {
  const id = store.me && store.me.id; [teams, cups].forEach(l => { l.forEach(x => { x.mine = !!id && x.owner === id; if (l === cups) agree(x) }); l.sort((a, b) => b.mine - a.mine) }); [...open, ...games].forEach(shape);
  for (const c of cups) for (const f of c.fix) { const g = f.gid && find(f.gid); f.game = g && g.done ? g : null; f.live = g && g.live ? g : null; f.wait = g && !g.done ? g : null }
}
/* hold = ids of games this device is still sending: what we have here is newer */
export function load(d, hold = () => false) {
  store.skew = d.now - Date.now(); store.me = d.me; store.mail = !!d.mail; teams.splice(0, 1e9, ...d.teams); const keep = [...open, ...games].filter(g => hold(g.id)), old = new Map([...open, ...games].map(g => [g.id, g])); open.length = games.length = 0;
  for (const g of d.games) if (!hold(g.id)) { const was = old.get(g.id); place(!was ? g : was.ver > g.ver ? was : Object.assign(was, g)) } // an answer can be older than what we saved meanwhile
 ; keep.forEach(place); cups.splice(0, 1e9, ...d.cups.map(fixes)); link(); store.state = 'ok';
}
export const lives = () => open.filter(g => g.live && !(g.no || []).length).sort((a, b) => b.saved - a.saved), waiting = () => open.filter(g => g.mine).sort((a, b) => b.saved - a.saved);
/* games that don't count yet are only shown to those who are part of them */
export const quiet = () => games.filter(g => !g.ok && g.mine).sort((x, y) => x.ago - y.ago), asked = () => [...cups.filter(c => c.asks), ...[...open, ...games].filter(g => g.asks && !cups.some(c => c.id === g.cup && c.asks))];
export const seen = () => cups.filter(c => c.ok || c.mine || c.part);
export const list = () => games.filter(g => g.ok).sort((x, y) => x.ago - y.ago);
export const star = () => lives()[0] || list()[0] || null; // the game on the big screen
export const of = id => list().filter(g => g.a.id === id || g.b.id === id);
/* a team that has been deleted lives on in its games */
export const teamOf = id => { const t = team(id); if (t) return t; const g = of(id)[0]; return g && { ...(g.a.id === id ? g.a : g.b), mine: false, gone: true } };
/* one player: by team and key, so a new number or a new place in the team changes nothing */
export const manOf = (id, k) => { const t = teamOf(id); if (!t) return null; const m = t.men.find(m => m.k === k); if (m) return { t, m }; for (const g of of(id)) { const m = (g.a.id === id ? g.a : g.b).men.find(m => m.k === k); if (m) return { t, m, left: true } } return null };

export function record(id, pool = games.filter(g => g.ok)) { const o = { w: 0, l: 0, d: 0, pf: 0, pa: 0, form: [] }; for (const g of [...pool].sort((x, y) => x.ago - y.ago)) { const i = g.a.id === id ? 0 : g.b.id === id ? 1 : -1; if (i < 0) continue; const s = score(g), w = winner(g); o.pf += s[i]; o.pa += s[1 - i]; if (w < 0) { o.d++; continue } const W = w === i; W ? o.w++ : o.l++; o.form.push(W) } o.n = o.w + o.l + o.d; o.avg = o.n ? o.pf / o.n : 0; return o }
/* one line for every game in which match(player, team) is true for someone */
export function total(match, pool = list()) {
  const o = zero(); o.best = 0; o.w = 0; o.log = [];
  for (const g of pool) for (const i of [0, 1]) { const t = i ? g.b : g.a, w = t.men.findIndex(m => match(m, t)); if (w < 0) continue; const l = zero(); for (const e of g.ev) if (e.s === i && e.w === w) { put(o, e); put(l, e) } o.g++; if (winner(g) === i) o.w++; if (l.pts >= o.best) { o.best = l.pts; o.top = g } o.log.push({ g, i, w, l }) }
  return o;
}
export const season = (id, k) => total((m, t) => t.id === id && m.k === k, of(id));
/* everything an account has played, also from before the player was linked to it */
export const career = uid => { const own = new Set(teams.flatMap(t => t.men.filter(m => m.uid === uid).map(m => t.id + '/' + m.k))); return total((m, t) => m.uid === uid || own.has(t.id + '/' + m.k)) };
export function leaders(k) { const out = []; for (const t of teams) t.men.forEach((m, j) => { const s = season(t.id, m.k); if (s.g) out.push({ t, j, m, s, v: k === 'fg' ? s.fgm / Math.max(1, s.fga) * 100 : s[k] / s.g }) }); return out.sort((x, y) => y.v - x.v) }
export function table(c) { const pool = c.fix.filter(f => f.game).map(f => f.game), rec = new Map(c.teams.map(id => [id, record(id, pool)])); return c.teams.map(id => ({ id, ...rec.get(id) })).sort((x, y) => y.w - x.w || (() => { const same = c.teams.filter(i => rec.get(i).w === x.w); if (same.length !== 2) return 0; const m = pool.find(g => [g.a.id, g.b.id].includes(x.id) && [g.a.id, g.b.id].includes(y.id)); return m ? won(m) === x.id ? -1 : 1 : 0 })() || y.avg - x.avg) }
