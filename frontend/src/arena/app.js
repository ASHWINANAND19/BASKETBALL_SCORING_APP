import * as D from './data.js';
import * as api from './api.js';
import { practice, EMPTY } from './demo.js';
import { $, $$, esc, clamp, mmss, calm, jersey, mark, num, box, plays, tracker, compare, tops, say1, cols } from './ui.js';
import { paintCourt, worth, HOOP } from './floor.js';
import { Flat } from './flat.js';
import { Venue, place, scoreboard, feature } from './venue.js';
import { reveal, forget, ink, travel, count } from './motion.js';
export const me = { get in() { return !!D.store.me }, get id() { return D.store.me?.id }, get name() { return D.store.me?.name || '' }, get username() { return D.store.me?.username || '' } }, frameHooks = [], hook = {};
export const ctx = { game: null, tab: 'summary' }, pages = {};
const main = $('main'), body = document.body, core = { view: 'home', at: '' };
const touch = matchMedia('(pointer:coarse)').matches;

/* ---------- the court picture behind every shot chart ---------- */
const paintBg = () => { const c = paintCourt(Object.assign(document.createElement('canvas'), { width: 1200, height: 880 }), {}); c.toBlob(b => document.documentElement.style.setProperty('--court', `url(${URL.createObjectURL(b)})`), 'image/jpeg', .9) };

/* ---------- arena: one 3D scene, moved between the pages that show it ---------- */
let A = null, wall = Date.now(), last = 0, raf = 0, slow = 0, seen = 0;
function arena() { if (A) return A; try { if (!window.Arena) throw 0; A = new window.Arena({ lite: touch || innerWidth < 700, still: calm.matches }) } catch (e) { A = new Flat() } return A }
function stage(sel, view, now) { const el = $(sel); if (!el || !A) return; const moved = A.el.parentNode !== el; A.mount(el); A.view(view, now || moved && !A.pose); }
function frame(ts) {
  raf = requestAnimationFrame(frame); const dt = Math.min(.05, (ts - last) / 1000 || .016); step(dt, (Date.now() - wall) / 1000); wall = Date.now(); last = ts;
  if (venue && scrollY < venueEnd) venue.tick(dt);
  if (A && A.el.isConnected && core.view === 'score') { const drew = A.tick(dt); if (drew && ++seen > 50 && A.r) { slow = slow * .95 + dt * .05; if (slow > .026 && A.q > .55) { A.q -= .15; seen = 0; slow = 0; A.size() } } }
}
document.addEventListener('visibilitychange', () => { cancelAnimationFrame(raf); if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame) } });

/* the 3D court is only fetched when someone is about to score */
let court = null; const loadCourt = () => court = court || import('./court3d.js').then(m => { window.Arena = m.Arena }).catch(() => { }).then(arena);
const toss = (x, y, c, made, done, n, k) => A ? A.shoot(x, y, c, made, done, n, k) : setTimeout(done, 300);

/* ---------- the real arena behind the top of a page ---------- */
let venue = null, venueEnd = 0;
export function openVenue(o) { const el = $('.venue', main); if (!el) return venue = null; venue = new Venue(el, o); const im = $('img', el), on = () => el.classList.add('lit'); im.complete && im.naturalWidth ? on() : (im.onload = on, im.onerror = on); venueEnd = el.closest('section').offsetTop + el.closest('section').offsetHeight; venue.tick(0); return venue }
/* page tops: the arena's screen goes through a few things worth knowing */
let reel = [], rt = 0;
export const venueHead = (k, title, x = '') => `<section class="vh">${place(k)}<div class="in"><h1>${title}</h1>${x}</div></section>`;
export function openHead(items, at) { reel = items; rt = 0; openVenue({ at: at || [innerWidth > 820 ? .72 : .5, innerWidth > 820 ? .36 : .36], grow: innerWidth > 820 ? 1.08 : 1 }); headStep(0) }
function headStep(dt) { if (!venue || !reel.length) return; rt += dt; const i = Math.floor(rt / 4) % reel.length, x = reel[i](); if (x.t) venue.show({ ...x, i, r: Math.min(2, Math.floor(rt * 4)) }, feature); else venue.show(x, scoreboard) }

/* ---------- score strip ---------- */
export const left = g => g.ot ? 'Overtime' : mmss(g.full - g.now());
const bug = (g, t) => { const s = D.score(g, t), live = g.live, w = !live && D.winner(g); return `<button class="sc${live ? ' on' : ''}" data-game="${g.id}"><span class="st">${live ? `<i></i><em>${left(g)}</em>` : `Final <small>${g.date}</small>`}</span>${[g.a, g.b].map((tm, i) => `<span class="r${!live && w !== i ? ' lost' : ''}">${mark(tm)}<span>${esc(tm.n)}</span><b>${s[i]}</b></span>`).join('')}</button>` };
function strip() { const l = [...D.lives().map(g => bug(g, 1e9)), ...D.list().slice(0, 14).map(g => bug(g))]; $('#strip').innerHTML = l.length ? `<div class="in">${l.join('')}</div>` : ''; body.classList.toggle('nostrip', !l.length) }
const find = id => id === 'practice' ? ctx.practice : D.find(id);
/* while the first answer is on its way, or when there is nothing yet */
export const none = (t, x = '') => `<div class="card pad none${D.store.state === 'wait' ? ' wait' : ''}"><p>${D.store.state === 'ok' ? t : D.store.state === 'wait' ? 'Getting the scores' : 'We can\'t reach the server right now. Trying again.'}</p>${D.store.state === 'ok' ? x : ''}</div>`;

/* ---------- home ---------- */
const avg = v => v.toFixed(1), lead = () => D.seen().find(c => c.format === 'league' && c.fix.some(f => f.game)) || D.seen()[0];
pages.home = {
  html() {
    const col = ([k, n]) => { const l = D.leaders(k).slice(0, 5), f = l[0]; return !f ? '' : `<div class="card lead" style="--c:${f.t.c}"><h3>${n}</h3><button class="one" data-player="${f.t.id}/${f.m.k}">${jersey(f.t, f.m.no, 'big')}<div><span>${esc(f.m.name)}</span><small>${esc(f.t.n)}</small><b>${avg(f.v)}</b></div></button><ol start="2">${l.slice(1).map((x, i) => `<li><i>${i + 2}</i>${mark(x.t)}<button data-player="${x.t.id}/${x.m.k}">${esc(x.m.name)}</button><b>${avg(x.v)}</b></li>`).join('')}</ol></div>` };
    const last = D.list().slice(0, 3), L = D.star(), c = lead();
    return `<section class="hero"><div class="pin">${place('memphis')}<i class="dark"></i><i class="dark"></i><i class="dark"></i><div class="copy"><h1>Your game,<br>on the big board.</h1><p>Score 3x3 from your phone. Everyone else gets the live score, the box score and the stats.</p><div class="row"><button class="btn red" data-start>Score a game</button><span id="watch">${watch(L)}</span></div></div><button class="btn red near" data-star>Open this game</button></div></section>
    <div class="wrap">${last.length ? `<section id="leaders"><header class="h"><h2>Season leaders</h2><a class="plain" href="#stats">All stats</a></header><div class="g3">${[['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists']].map(col).join('')}</div></section>
    <section><header class="h"><h2>Latest games</h2><a class="plain" href="#games">All games</a></header><div class="g3">${last.map(gcard).join('')}</div></section>` : none('No games have been played yet. Make two teams, then score the first one.', '<div class="row"><a class="btn red" href="#new-team">New team</a><a class="btn grey" href="#score">Try a practice game</a></div>')}
    ${c ? `<section id="standings"><header class="h"><h2>${esc(c.n)}${c.format === 'league' ? ' standings' : ''}</h2><button class="plain" data-cup="${c.id}">See the tournament</button></header>${hook.standings(c)}</section>` : ''}</div>`;
  },
  enter() { const el = $('.hero'); el.classList.toggle('first', !core.up); const wide = innerWidth / innerHeight > 1.05; openVenue({ at: wide ? [.64, .3] : [.5, .3], grow: wide ? 1.2 : 1 }); hs = null; idle = 9; const pin = $('.pin'), copy = $('.copy'), near = $('.near');
    onscroll = () => { const len = el.offsetHeight - pin.offsetHeight, k = Math.max(0, Math.min(1, (scrollY - el.offsetTop + 60) / (len * .82 || 1))); venue.zt = k; copy.style.opacity = Math.max(0, 1 - k * 3.4); copy.style.transform = `translateY(${-k * 130}px)`; copy.inert = k > .3; const on = k > .9 && !!D.star(); near.classList.toggle('on', on); near.inert = !on }; onscroll() },
  leave() { onscroll = null }
};
const watch = L => L ? `<button class="btn glass" data-star>${L.live ? '<i class="pulse"></i>Watch live' : 'See the last game'}</button>` : '<a class="btn glass" href="#score">Try a practice game</a>';
export function gcard(g) { const s = D.score(g), w = D.winner(g), { P } = D.lines(g), star = i => { let b = 0; for (let j = 1; j < 4; j++) if (P[i * 4 + j].pts > P[i * 4 + b].pts) b = j; const t = i ? g.b : g.a, l = P[i * 4 + b]; return `<div>${jersey(t, t.men[b].no)}<span>${esc(t.men[b].name)}</span><b>${l.pts} PTS</b><b>${l.reb} REB</b></div>` }; return `<button class="card gc" data-game="${g.id}"><span class="fin">Final, ${g.date}</span><span class="face">${[g.a, g.b].map((t, i) => `<span class="${w === i ? '' : 'lost'}">${mark(t, 'xl')}<em>${esc(t.n)}</em><b>${s[i]}</b></span>`).join('')}</span><span class="stars">${star(0)}${star(1)}</span></button>` }
const board = (g, t, x = {}) => ({ a: g.a, b: g.b, s: D.score(g, t), f: D.fouls(g, t), clock: g.ot && g.live ? 'OT' : mmss((g.full || 600) - t), note: g.live ? 'LIVE' : 'FINAL', ...x });
let hs = null, seenN = 0, idle = 0, hit = null;
export const boardNow = (g = D.star()) => { if (!g) return { a: EMPTY.a, b: EMPTY.b, s: [0, 0], f: [0, 0], clock: '10:00', note: 'NEXT GAME', top: [] }; const t = 1e9, { P } = D.lines(g, t); return { ...board(g, g.live ? g.now() : g.end), s: D.score(g), f: D.fouls(g), top: [g.a, g.b].map((m, i) => { let b = 0; for (let j = 1; j < m.men.length; j++) if (P[i * 4 + j].pts > P[i * 4 + b].pts) b = j; return [m.men[b].name, P[i * 4 + b].pts] }) } };
/* a live basket takes over the big screen for a moment */
function heroStep(dt) {
  if (!venue) return; const L = D.star(), won = L ? L.ev.filter(e => e.p) : [], n = won.length; if (L && hs !== L.id) { hs = L.id; seenN = n; hit = null; const w = $('#watch'); if (w) w.innerHTML = watch(L) }
  if (L && L.live && n > seenN) { const e = won[n - 1], m = e.s ? L.b : L.a; hit = { c: m.c2 === '#ffffff' ? '#0b0d11' : m.c, ink: m.ink, p: e.p, n: (e.w != null ? m.men[e.w].name : m.n).split(' '), k: 0, s: e.s } } seenN = n;
  if (hit && (hit.k += dt / 2.6) > 1) hit = null; const d = boardNow(); if (hit && hit.k < .12) d.s[hit.s] -= hit.p; venue.show(hit ? { ...d, hit: { ...hit, k: hit.k > .88 ? (1 - hit.k) * 5.5 : Math.min(1, Math.round(hit.k * 60) / 9) } } : d);
}

/* ---------- one game: live or finished ---------- */
const teamBtn = t => D.teamOf(t.id) ? `<button data-team="${t.id}">${esc(t.n)}</button>` : esc(t.n);
const TABS = [['summary', 'Summary'], ['box', 'Box score'], ['charts', 'Charts'], ['plays', 'Play by play']];
const G = () => ctx.game;
pages.game = {
  html() {
    const g = G(); if (!g) return `<div class="wrap"><header class="ph"><h1>Game</h1></header>${none('No game has this ID. It may have been deleted.', '<a class="btn grey" href="#games">All games</a>')}</div>`; const rec = t => { const r = D.record(t.id); return r.n ? `${r.w}-${r.l}` : g.demo ? 'Practice' : 'First game' };
    return `<section class="gh" style="--a:${g.a.c};--b:${g.b.c};--ka:${g.a.ink};--kb:${g.b.ink}"><div class="in">${[g.a, g.b].map((t, i) => `<div class="tm ${i ? 'b' : 'a'}">${mark(t, 'xl')}<div><h1>${teamBtn(t)}</h1><p>${rec(t)}</p></div></div><b class="big ${i ? 'b' : 'a'}" data-s="${i}"></b>`).join('')}<div class="mid"><strong></strong><span></span></div></div><div class="fl"><p data-f="0"></p><p data-f="1"></p></div></section>
    <div class="tabs" role="tablist">${TABS.map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${ctx.tab === k}">${n}</button>`).join('')}</div><div class="wrap" id="panel" role="tabpanel"></div>`;
  },
  enter() { gk = ''; if (!G()) return; $('.tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (!b) return; ctx.tab = b.dataset.tab; $$('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b)); gk = ''; gameStep(true) }; gameStep(true) }
};
/* a basket on the live page: the team's colour sweeps across the scoreboard */
function boom(g, i, p, t) { const h = $('.gh'), m = i ? g.b : g.a, e = g.ev.filter(e => e.p && e.s === i && e.t <= t).pop(), x = document.createElement('div'); x.className = 'boom' + (i ? ' b' : ''); x.style.cssText = `--c:${m.c};--k:${m.ink}`; x.innerHTML = `<b>+${p}</b><span>${esc(e && e.w != null ? m.men[e.w].name : m.n)}</span>`; h.append(x); setTimeout(() => x.remove(), 2600) }
/* does it count? what the owners of the teams have said about a game or a tournament, and the buttons to answer */
export function agreed(x, title = '') {
  const cup = !!x.fix, w = cup ? 'tournament' : 'game', ask = x.ask || [], no = x.no || [], T = cup ? x.teams.map(D.team).filter(Boolean) : [x.a, x.b], own = l => T.filter(t => l.includes(D.team(t.id)?.owner)).map(t => esc(t.n)).join(' and ') || 'the other team', my = own([me.id]), b = (k, n, c) => `<button class="${c}" data-answer="${k}" data-of="${x.id}">${n}</button>`;
  const bar = (t, r = '', c = '') => `<div class="kept${c}"><span>${title}${t}</span><span class="row">${r}</span></div>`;
  if (x.asks) return bar(cup ? `<b>${my}</b> is in this tournament. Should its games count in the team's record and stats?` : `Someone scored this game with <b>${my}</b>. Should it count in the team's record and stats?`, b(1, cup ? 'Count them' : 'Count it', 'btn grey') + b(0, 'Don\'t count', 'plain'));
  if (x.part && no.includes(me.id)) return bar(`You said this ${w} doesn't count for ${my}.`, b(1, 'Count it after all', 'plain'), ' soft');
  if (no.length) return bar(`${cup ? 'Some games here don\'t' : 'This game doesn\'t'} count in records and stats, because the owner of ${own(no)} said no.`, '', ' soft');
  if (ask.length) return bar(`${cup ? 'Some games here don\'t' : 'This game doesn\'t'} count in records and stats yet. The owner of ${own(ask)} has to agree. They are asked when they log in.`, '', ' soft');
  return x.part ? b(0, `Don't count this ${w} for ${my}`, 'plain') : '';
}
const answer = async b => { const id = b.dataset.of, yes = b.dataset.answer === '1', c = D.cups.find(x => x.id === id); b.disabled = true; try { const d = await api.call('POST', `/${c ? 'cups' : 'games'}/${id}/answer`, { yes }); if (d.cup) D.putCup(d.cup); else { D.place(d.game); D.link() } gk = ''; api.on.change(); if (core.view === 'cup') redraw(); toast(yes ? 'It counts now' : 'It doesn\'t count for your team'); api.refresh() } catch (e) { b.disabled = false; toast(e.message) } };
const cupOf = g => g.cup && D.cups.find(c => c.id === g.cup);
let gk = '', filt = { s: -1, w: -1 };
function gameStep(fresh) {
  const g = G(); if (!g || !$('.gh')) return; const t = 1e9, n = g.ev.length, st = g.live ? left(g) : g.done || g.demo ? 'Final' : left(g); const m = $('.gh .mid strong'); if (m.textContent !== st) m.textContent = st; const k = [g.id, n, g.live, g.done, D.score(g), g.ask, '/', g.no, g.asks, g.part].join(); if (k === gk) return; gk = k;
  const s = D.score(g, t), f = D.fouls(g, t); $$('.gh .big').forEach((b, i) => { if (!fresh && b.dataset.v && s[i] > +b.dataset.v) boom(g, i, s[i] - b.dataset.v, t); num(b, s[i]); b.classList.toggle('lost', !g.live && s[i] < s[1 - i]) }); $('.gh .mid span').innerHTML = g.live ? `<i class="pulse"></i>${g.on || g.ot ? 'Live' : 'Clock stopped'}` : g.done || g.demo ? g.date || 'Today' : 'Not finished yet';
  $$('.gh [data-f]').forEach((p, i) => p.innerHTML = `Fouls <b>${f[i]}</b>${f[i] >= 7 ? '<em>Bonus</em>' : ''}`);
  const p = $('#panel'), y = $('.scroll', p) && $$('.scroll', p).map(x => x.scrollLeft), T = g.done || g.demo ? g.end : g.now(); p.classList.toggle('calm', !fresh);
  p.innerHTML = ctx.tab === 'box' ? `<div class="g2 boxes">${box(g, t)}</div>` : ctx.tab === 'plays' ? `<div class="card pad">${plays(g, t)}</div>` : ctx.tab === 'charts' ? `<div class="g2 ch"><div class="card pad"><div class="cardt"><h3>Shot chart</h3>${filters(g)}</div>${chart(g, t)}</div><div><div class="card pad"><h3>Lead tracker</h3>${tracker(g, T)}</div><div class="card pad"><h3>Where the points came from</h3>${zones(g, t)}</div></div></div>`
    : `<div class="g2"><div><div class="card pad"><h3>Game leaders</h3><div class="tops">${tops(g, t)}</div></div><div class="card pad"><h3>Lead tracker</h3>${tracker(g, T)}</div></div><div><div class="card pad"><h3>Team comparison</h3>${compare(g, t)}</div><div class="card pad"><h3>${g.live ? 'Latest plays' : 'Last plays'}</h3>${plays(g, t, { max: 7 })}</div></div></div>`;
  if (fresh) { reveal(p); ink($('.tabs'), $('.tabs [aria-selected=true]')) }
  if (y) $$('.scroll', p).forEach((x, i) => x.scrollLeft = y[i] || 0);
  p.insertAdjacentHTML('beforeend', `<div class="row"><button class="btn grey" data-share>Share this game</button>${cupOf(g) ? `<button class="btn grey" data-cup="${g.cup}">Back to ${esc(cupOf(g).n)}</button>` : ''}</div>`);
  p.insertAdjacentHTML('afterbegin', agreed(g));
  if (g.demo || g.mine && g.done && D.now() - g.ended < 864e5) p.insertAdjacentHTML('beforeend', '<button class="plain" data-fixit>Last basket was wrong? Go back to the scorer</button>');
  if (g.mine && g.done) p.insertAdjacentHTML('beforeend', '<button class="plain" data-erase>Delete this game</button>');
}
const filters = g => `<select id="fil" aria-label="Whose shots"><option value="-1,-1">Both teams</option>${[g.a, g.b].map((t, i) => `<option value="${i},-1"${filt.s === i && filt.w < 0 ? ' selected' : ''}>${esc(t.n)}</option>${t.men.map((m, j) => `<option value="${i},${j}"${filt.s === i && filt.w === j ? ' selected' : ''}>${m.no} ${esc(m.name)}</option>`).join('')}`).join('')}</select>`;
document.addEventListener('change', e => { if (e.target.id === 'fil') { const [s, w] = e.target.value.split(',').map(Number); filt = { s, w }; gk = ''; gameStep() } });
export function chart(g, t, all) {
  const l = g.ev.filter(e => e.k === 'fg' && e.x != null && e.t <= t && (all || filt.s < 0 || e.s === filt.s) && (all || filt.w < 0 || e.w === filt.w)), in2 = l.filter(e => e.v === 2), in1 = l.filter(e => e.v === 1), mk = a => a.filter(e => e.made).length;
  return `<div class="court"><svg viewBox="-7.5 0 15 11" role="img" aria-label="${mk(l)} of ${l.length} shots made">${l.map((e, i) => { const c = e.s ? g.b.c : g.a.c; return e.made ? `<circle cx="${e.x}" cy="${e.y}" r=".25" fill="${c}" stroke="#fff" stroke-width=".07" style="--i:${i}"/>` : `<path d="M${e.x - .17} ${e.y - .17}l.34 .34m0-.34l-.34 .34" stroke="#fff" stroke-width=".19" style="--i:${i}"/><path d="M${e.x - .17} ${e.y - .17}l.34 .34m0-.34l-.34 .34" stroke="${c}" stroke-width=".1" style="--i:${i}"/>` }).join('')}</svg></div><div class="leg"><span><svg viewBox="-1 -1 2 2"><circle r=".8" fill="#5a6473"/></svg>Made</span><span><svg viewBox="-1 -1 2 2"><path d="M-.6-.6l1.200 1.200m0-1.200l-1.200 1.200" stroke="#5a6473" stroke-width=".4"/></svg>Missed</span><b>Inside the arc ${mk(in1)}/${in1.length}</b><b>From two ${mk(in2)}/${in2.length}</b></div>`.replace(/1\.200/g, '1.2');
}
function zones(g, t) {
  const Z = [['At the rim', e => e.k === 'fg' && e.v === 1 && Math.hypot(e.x, e.y - HOOP) < 2.3], ['Mid-range', e => e.k === 'fg' && e.v === 1 && !(Math.hypot(e.x, e.y - HOOP) < 2.3)], ['Two-pointers', e => e.k === 'fg' && e.v === 2], ['Free throws', e => e.k === 'ft']];
  return `<div class="cmp">${Z.map(([n, f]) => { const [x, y] = [0, 1].map(i => g.ev.filter(e => e.t <= t && e.s === i && f(e)).reduce((a, e) => a + e.p, 0)); return `<div class="${x > y ? 'l' : y > x ? 'r' : ''}"><b>${x}</b><span>${n}</span><b>${y}</b><i style="--c:${g.a.c};--w:${x / (x + y || 1)}"></i><i style="--c:${g.b.c};--w:${y / (x + y || 1)}"></i></div>` }).join('')}</div>`;
}

/* ---------- scorer ---------- */
let g = null, S = null, pend = null, miss = false, auto = 0, beat = 0;
const fresh = g => ({ on: false, shot: 12, to: g.to, tl: 0, ot: g.ot ? 1 : 0, base: g.base, over: false, shotOn: g.shotOn !== false, toOn: g.toOn !== false });
const sync = wait => { if (!g || g.demo) return; g.on = S.on; g.ot = !!S.ot; g.base = S.base || 0; g.to = S.to; api.save(g, wait); D.place(g) };
/* open the scorer for a game of yours */
export function setup(x) { ctx.setup = x; go('score/' + x.id) }
/* a game that is over opens again, without its last basket */
function reopen(x) { let i = x.ev.length - 1; while (i > 0 && !x.ev[i].p) i--; x.ev.splice(i, 1); x.done = false; x.end = 0; x.T = Math.min(x.T, x.full); g = x; S = fresh(x); if (!x.demo) sync(0); setup(x) }
pages.score = {
  html: () => ctx.score === null ? `<div class="wrap"><header class="ph"><h1>Scorer</h1></header>${none('This game isn\'t yours to score, or it has been deleted.', '<a class="btn grey" href="#games">All games</a>')}</div>` : `<section class="sco"><div class="bug"><div class="tm a"></div><b class="big a" data-s="0"></b><div class="clk"><button id="clock"></button><button id="shot"></button></div><b class="big b" data-s="1"></b><div class="tm b"></div></div>
    <div class="ros a" data-i="0"></div><div class="floor"><div class="stage" id="floorStage"></div><div id="pend" hidden></div><div class="ask" id="ask"></div></div><div class="ros b" data-i="1"></div>
    <div class="tools"><button class="tool" id="undo">Undo</button><button class="tool" id="auto">Play the rest</button><button class="tool" id="more">More</button></div></section>`,
  enter() {
    if (ctx.score === null) return; const o = ctx.setup || ctx.score; ctx.setup = null; pend = null; miss = false; auto = 0;
    if (o ? g !== o || S.over : !g || !g.demo || S.over) { g = o || (ctx.practice = practice()); S = fresh(g) } g.hand = true; $('#auto').hidden = !g.demo; $('.sco').classList.toggle('demo', !!g.demo);
    S.on = false; [g.a, g.b].forEach((t, i) => { const c = i ? 'b' : 'a'; $('.bug .tm.' + c).innerHTML = `${mark(t, 'xl')}<div><h2>${esc(t.n)}</h2><p></p></div>`; $('.ros.' + c).innerHTML = `<div class="men">${t.men.map((m, j) => `<button data-w="${j}">${jersey(t, m.no)}<span>${esc(m.name.split(' ')[0])}</span><small></small></button>`).join('')}</div><div class="quick"><button data-q="1" style="--c:${t.c};--k:${t.ink}">+1</button><button data-q="2" style="--c:${t.c};--k:${t.ink}">+2</button><button class="tool" data-foul>Foul</button><button class="tool" data-to>Time-out</button></div>`; $('.bug .tm.' + c).style.setProperty('--c', t.c); $('.bug .tm.' + c).style.setProperty('--k', t.ink) });
    wire(); if (A) courtOn(); else loadCourt().then(() => { if (core.view === 'score') { courtOn(); paint() } }); paint();
  }, leave() { if (!g || !S) return; auto = 0; pend = null; if (S.on) { S.on = false; if (!S.over) sync(0) } g.ev.forEach(e => { delete e.fly }); g.hand = false }
};
function courtOn() { stage('#floorStage', 'score', true); if (A.fly && core.up && !calm.matches) A.fly(); A.clear(); for (const e of g.ev) if (e.k === 'fg' && e.x != null) e.m = A.mark(e.x, e.y, e.s ? g.b.c : g.a.c, e.made) }
const shown = () => { const s = [0, 0]; for (const e of g.ev) if (!e.fly) s[e.s] += e.p || 0; return s };
function paint() {
  const s = shown(), f = D.fouls(g), { P } = D.lines(g);
  $$('.bug .big').forEach((b, i) => { num(b, s[i]); b.classList.toggle('up', s[i] > s[1 - i]) });
  [0, 1].forEach(i => { $(`.bug .tm.${i ? 'b' : 'a'} p`).innerHTML = `<span>Fouls <b>${f[i]}</b></span>${f[i] >= 10 ? '<em>2 shots and ball</em>' : f[i] >= 7 ? '<em>Bonus</em>' : ''}`;
    const r = $(`.ros[data-i="${i}"]`); r.classList.toggle('pick', !!pend); $('[data-to]', r).hidden = !S.toOn; $('[data-to]', r).disabled = !!S.to[i]; $$('[data-w]', r).forEach((b, j) => { const l = P[i * 4 + j], tm = i ? g.b : g.a; $('small', b).textContent = `${l.pts} pts`; b.disabled = l.uf > 1; b.setAttribute('aria-label', `${tm.men[j].name}, number ${tm.men[j].no}, ${l.pts} points${l.uf > 1 ? ', out of the game' : ''}`) }) });
  $('#undo').disabled = !g.ev.length || S.over;
  const a = $('#ask'); a.innerHTML = S.over ? '' : pend ? `<b>${pend.v === 2 ? '2 points' : '1 point'}</b><span>Who shot it?</span><div class="seg"><button data-m="0" aria-pressed="${!miss}">Made</button><button data-m="1" aria-pressed="${miss}">Missed</button></div><button class="x" data-x aria-label="Cancel this shot">Cancel</button>` : S.ot ? '<span>Overtime. First team to score 2 wins.</span>' : '<span>Tap the court where the shot was taken</span>'; a.classList.toggle('on', !!pend); a.classList.toggle('up', !!pend && pend.y > 5);
  if (!pend && g.demo && !S.over) a.innerHTML = '<span>Practice. Tap where the shot was taken</span>'; const p = $('#pend'); p.hidden = !pend; if (pend) { const q = A.at(pend.x, pend.y); p.style.transform = `translate(${q.x}px,${q.y}px)` } clock();
}
/* the screen stays on while the clock runs, or the phone would lock in the middle of a game */
let lamp = null, asked = false; async function awake() { const want = core.view === 'score' && !!S && S.on && !document.hidden; if (want && !lamp && !asked && navigator.wakeLock) { asked = true; try { lamp = await navigator.wakeLock.request('screen'); lamp.onrelease = () => lamp = null } catch (e) { } setTimeout(() => asked = false, 5e3) } else if (!want && lamp) { lamp.release(); lamp = null } }
let ck = '';
function clock() {
  const c = $('#clock'), sh = $('#shot'); if (!c) return; const t = S.tl > 0 ? mmss(S.tl) : S.ot ? 'OT' : mmss(g.full - g.T), sub = S.tl > 0 ? 'Time-out' : S.on ? 'Tap to stop' : 'Tap to start', k = t + sub + Math.ceil(S.shot) + S.on; if (k === ck && c.firstChild) return; ck = k;
  c.innerHTML = `<b>${t}</b><span>${S.ot ? 'Overtime' : sub}</span>`; c.classList.toggle('run', S.on); sh.hidden = !S.shotOn; sh.innerHTML = `<b>${Math.ceil(S.shot)}</b><span>Shot clock</span>`; sh.classList.toggle('low', S.shot <= 3);
}
let au; const beep = () => { try { const o = au.createOscillator(), v = au.createGain(); o.type = 'square'; o.frequency.value = 330; v.gain.setValueAtTime(.12, au.currentTime); v.gain.exponentialRampToValueAtTime(.001, au.currentTime + .7); o.connect(v).connect(au.destination); o.start(); o.stop(au.currentTime + .7) } catch (e) { } };
function scoreStep(dt) {
  if (!g) return; if (dt > 60 && S.on) { S.on = false; sync(0); clock(); toast('The clock was stopped while this page was away. Check the time.', true); return } if (S.tl > 0) { S.tl = Math.max(0, S.tl - dt); clock() }
  if (S.on && !S.over) { if ((beat += dt) > 20) { beat = 0; sync() } if (!S.ot) g.T = Math.min(g.full, g.T + dt); const was = S.shot; S.shot = Math.max(0, S.shot - dt); if (was > 0 && !S.shot && S.shotOn) beep(); clock(); if (g.T >= g.full && !S.ot) { beep(); time() } }
  if (auto && !S.over && (auto -= dt) <= 0) { auto = .85; bot() }
  if (pend && A.mv) { const q = A.at(pend.x, pend.y); $('#pend').style.transform = `translate(${q.x}px,${q.y}px)` }
}
function time() { S.on = false; const s = D.score(g); if (s[0] === s[1]) { S.ot = 1; S.base = s[0]; sync(0); paint() } else finish() }
function push(e) { g.ev.push({ t: Math.floor(g.T * 10) / 10, ...e }); const x = g.ev[g.ev.length - 1]; S.tl = 0; return x }
function won() { const s = shown(); if (S.over || g.ev.some(e => e.fly)) return; if (S.ot ? Math.max(...s) - S.base >= 2 : Math.max(...s) >= 21) finish() }
/* a shot: the ball flies first, the board changes when it drops through */
function shot(s, w, x, y, v, made) {
  if (S.over) return; const q = D.score(g); if (S.ot ? Math.max(...q) - S.base >= 2 : Math.max(...q) >= 21) return; // the winning ball is already in the air
  const c = s ? g.b.c : g.a.c, e = push({ k: 'fg', s, w, v, made, p: made ? v : 0 }); if (x != null) { e.x = x; e.y = y } e.fly = true; S.shot = 12; navigator.vibrate && navigator.vibrate(made ? 14 : 6);
  if (x != null) e.m = A && A.mark(x, y, c, made, true); toss(x ?? 0, y ?? (v === 2 ? 8.6 : 4.4), c, made, () => { if (!g.ev.includes(e)) return; e.fly = false; if (core.view === 'score') { paint(); const t = $(`.bug .tm.${s ? 'b' : 'a'}`); if (made && !calm.matches) t.animate([{ filter: 'brightness(2.2)' }, { filter: 'none' }], 700) } won() }, (w != null ? (s ? g.b : g.a).men[w].name.split(' ').pop() : (s ? g.b : g.a).n).toUpperCase(), (s ? g.b : g.a).ink); $('#say').textContent = say1(g, e); sync(); paint();
}
function add(k, s, w, x = {}) { if (S.over) return; if (k === 'pf' || k === 'tf' || k === 'uf') S.on = false; const e = push({ k, s, w, p: 0, ...x }); $('#say').textContent = say1(g, e); if (k === 'ft') { e.fly = true; toss(0, 5.8, s ? g.b.c : g.a.c, e.made, () => { if (g.ev.includes(e)) { e.fly = false; if (core.view === 'score') paint(); won() } }) } sync(); paint(); return e }
function finish() {
  if (S.over) return; const s = D.score(g); if (s[0] === s[1]) return; S.over = true; S.on = false; auto = 0; g.end = Math.max(1, g.T, ...g.ev.map(e => e.t)); g.ev.forEach(e => { delete e.fly });
  if (!g.demo) { g.done = true; g.ended = D.now(); sync(0); D.link() } ctx.tab = 'summary'; paint(); strip(); const id = g.id; setTimeout(() => { if (core.view === 'score' && S.over && g.id === id) go('game/' + id) }, 1400);
}
function bot() { const R = Math.random, s = R() < .52 ? 0 : 1, tm = s ? g.b : g.a, w = R() < .4 ? tm.star ?? 0 : R() * tm.men.length | 0, a = R() * Math.PI, far = R() < .38, r = far ? 7.1 + R() * .7 : .8 + R() * 5; let x = clamp(Math.cos(a) * r, -7.2, 7.2), y = clamp(HOOP + Math.sin(a) * r, .4, 10.4); if (!S.ot) g.T = Math.min(g.full - 1, g.T + 4 + R() * 9); shot(s, Math.min(w, tm.men.length - 1), x, y, worth(x, y), R() < .55) }
export function pop(title, items) { const d = $('#sheet'); d.innerHTML = `<div class="in"><p>${title}</p><div>${items.map((x, i) => `<button class="tool ${x[2] || ''}" data-i="${i}">${x[0]}</button>`).join('')}</div></div>`; d.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { d.close(); items[+b.dataset.i][1]() } else if (e.target === d) d.close() }; d.showModal() }
function man(s, w) {
  const tm = s ? g.b : g.a, m = tm.men[w], l = D.lines(g).P[s * 4 + w]; pop(`${jersey(tm, m.no)}<span><b>${esc(m.name)}</b><small>${l.pts} points, ${l.reb} rebounds, ${l.ast} assists, ${l.pf} fouls</small></span>`, [['+1', () => shot(s, w, null, null, 1, true), 'pt'], ['+2', () => shot(s, w, null, null, 2, true), 'pt'], ['Free throw made', () => add('ft', s, w, { made: true, p: 1, v: 1 })], ['Free throw missed', () => add('ft', s, w, { made: false, v: 1 })], ['Rebound', () => add('reb', s, w)], ['Assist', () => add('ast', s, w)], ['Foul', () => add('pf', s, w)], ['Technical foul', () => add('tf', s, w)], ['Unsportsmanlike foul', () => add('uf', s, w), 'w2']]);
}
function wire() {
  const fl = $('#floorStage'); fl.onpointerdown = e => { fl._p = [e.clientX, e.clientY] }; fl.onclick = e => { if (S.over || auto) return; const p = A && A.pick(e.clientX, e.clientY); if (!p) return; pend = { ...p, v: worth(p.x, p.y) }; miss = false; paint() };
  $('#ask').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.m) miss = b.dataset.m === '1'; else pend = null; paint() };
  $$('.ros').forEach(r => r.onclick = e => { const b = e.target.closest('button'), s = +r.dataset.i; if (!b || S.over) return; if (b.dataset.w) { const w = +b.dataset.w; if (!pend) return man(s, w); const p = pend; pend = null; shot(s, w, p.x, p.y, p.v, !miss) } else if (b.dataset.q) { pend = null; shot(s, null, null, null, +b.dataset.q, true) } else if ('foul' in b.dataset) add('pf', s, null); else { S.to[s] = 1; add('to', s, null); S.on = false; S.tl = 30; sync(); clock() } });
  $('#clock').onclick = () => { if (S.over || S.ot) return; if (S.tl > 0) S.tl = 0; else { S.on = !S.on; sync(0) } if (!au) try { au = new AudioContext() } catch (e) { } clock() }; $('#shot').onclick = () => { S.shot = 12; clock() };
  $('#undo').onclick = undo; $('#auto').onclick = () => { if (S.over) return; pend = null; S.on = false; auto = auto ? 0 : .01; $('#auto').textContent = auto ? 'Stop' : 'Play the rest'; paint() };
  $('#more').onclick = () => {
    if (S.on) { S.on = false; sync(0) } clock(); if (g.demo) return pop('<span><b>Practice game</b><small>Nothing here is saved. Make two teams to score a real one.</small></span>', [['Start over', () => { g = null; route(true) }], ['New game', () => newGame(), 'w2']]);
    pop(`<span><b>This game</b><small>Fans can watch it with the game ID ${esc(g.id)}. It waits here if you leave.</small></span>`, [['End the game now', () => { if (g.ev.length) time() }], ['Start over', () => pop('<span><b>Start this game over?</b><small>Everything scored so far is removed.</small></span>', [['Start over', () => { Object.assign(g, { ev: [], T: 0, ot: false, base: 0, to: [0, 0] }); S = fresh(g); sync(0); ctx.setup = g; route(true) }], ['Keep scoring', () => { }]])], ['Copy the link for fans', () => copyLink(g)], ['Delete this game', () => pop('<span><b>Delete this game?</b><small>This can\'t be undone.</small></span>', [['Delete', () => removeGame(g, () => go('games'))], ['Keep it', () => { }]])]]);
  };
}
function undo() { if (S.over || !g.ev.length) return; const e = g.ev.pop(); if (e.m && A) A.drop(e.m); if (e.k === 'to') { S.to[e.s] = 0; S.tl = 0 } $('#say').textContent = 'Undone'; if (S.ot && !g.ev.some(x => x.t >= g.full) && D.score(g)[0] !== D.score(g)[1]) S.ot = 0; sync(); paint() }
addEventListener('keydown', e => { if (core.view !== 'score' || $('#sheet').open || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input,select')) return; const k = e.key.toLowerCase(), q = { a: [0, 1], s: [0, 2], k: [1, 1], l: [1, 2] }[k]; if (q) shot(q[0], null, null, null, q[1], true); else if (k === 'z') undo(); else if (k === 'escape') { pend = null; paint() } else if (k === ' ' && e.target === body) { e.preventDefault(); $('#clock').click() } });
export const copyLink = async g => { const u = location.href.split('#')[0] + '#game/' + g.id; try { await navigator.clipboard.writeText(u); toast('Link copied') } catch (e) { pop(`<span><b>Link for fans</b><small class="link">${esc(u)}</small></span>`, [['Close', () => { }, 'w2']]) } };
export async function removeGame(x, then) { if (!x) return; try { const d = await api.call('DELETE', '/games/' + x.id); D.drop(x.id); if (g === x) g = null; if (d.cup) D.putCup(d.cup); else D.link(); strip(); then() } catch (e) { toast(e.message) } }
let tt = 0; export function toast(t, stay) { const d = $('#toast'); d.textContent = t; d.classList.toggle('on', !!t); clearTimeout(tt); if (t && !stay) tt = setTimeout(() => d.classList.remove('on'), 3600) }
/* new game: pick two teams and a length. With cup and fix it is a tournament game, so the teams are set */
export async function begin(o, b) { if (b) b.disabled = true; try { const d = await api.call('POST', '/games', o); const x = D.place(d.game); if (d.cup) D.putCup(d.cup); else D.link(); setup(x); return true } catch (e) { if (b) b.disabled = false; toast(e.message); if (e.status === 409) api.refresh() } }
/* teams of other people: their owners are asked */
export const foreign = ids => { const n = ids.map(D.team).filter(t => t && !t.mine && t.owner !== 'gone').map(t => t.n); return n.length ? `You can start right away. It counts in records and stats once the owner of ${n.join(' and ')} agrees.` : '' };
export function newGame(pre = {}) {
  if (!me.in) { ctx.after = 'games'; return go('login') } if (D.store.state !== 'ok') return toast('Still getting your teams. Try again in a moment.');
  if (D.teams.length < 2) return pop(`<span><b>${D.teams.length ? 'One more team' : 'Teams first'}</b><small>A game needs two teams.</small></span>`, [['New team', () => go('new-team'), 'w2'], ['Try a practice game', () => go('score'), 'w2']]);
  const d = $('#sheet'), A = pre.a || D.teams[0].id, o = { a: A, b: pre.b || D.teams.find(t => t.id !== A).id, full: 600 }, many = D.teams.length > 8, pk = k => `<fieldset><legend>${k === 'a' ? 'Home team' : 'Away team'}</legend>${many ? `<input type="search" class="tf" placeholder="Find a team or a player" aria-label="Find the ${k === 'a' ? 'home' : 'away'} team">` : ''}<div class="pick${many ? ' many' : ''}" data-k="${k}">${D.teams.map(t => `<button type="button" data-t="${t.id}" data-q="${esc(words(t))}">${mark(t)}<span>${esc(t.n)}</span></button>`).join('')}</div></fieldset>`;
  d.innerHTML = `<form class="in wide"><p><span><b>New game</b></span></p>${pk('a')}${pk('b')}<div class="two"><fieldset><legend>Length</legend><div class="seg">${[5, 7, 10, 12].map(m => `<button type="button" data-l="${m}">${m} min</button>`).join('')}</div><input type="number" name="len" min="1" max="60" inputmode="numeric" placeholder="Other, in minutes" aria-label="Another length, in minutes"></fieldset><label class="check"><input type="checkbox" name="sh" checked>12-second shot clock</label><label class="check"><input type="checkbox" name="to" checked>One time-out for each team</label></div><p class="hint" id="own"></p><div class="row"><button class="btn red">Start scoring</button><button type="button" class="btn grey" data-x>Cancel</button><a class="plain" href="#new-team">New team</a></div></form>`;
  const p = () => { $$('[data-t]', d).forEach(b => { const k = b.parentNode.dataset.k; b.setAttribute('aria-pressed', o[k] === b.dataset.t)}); $$('[data-l]', d).forEach(b => b.setAttribute('aria-pressed', o.full === b.dataset.l * 60)); $('#own', d).textContent = foreign([o.a, o.b]) };
  d.oninput = e => { if (e.target.name === 'len') { const v = Math.round(+e.target.value); o.full = v >= 1 && v <= 60 ? v * 60 : 600; p() } if (e.target.matches('.tf')) $$('[data-q]', e.target.nextElementSibling).forEach(b => b.hidden = !b.dataset.q.includes(e.target.value.trim().toLowerCase())) };
  d.onclick = e => { const b = e.target.closest('button'); if (e.target === d || (b && 'x' in b.dataset)) return d.close(); if (!b) return; if (b.dataset.t) { const k = b.parentNode.dataset.k, x = k === 'a' ? 'b' : 'a'; if (o[x] === b.dataset.t) o[x] = o[k]; o[k] = b.dataset.t; p() } else if (b.dataset.l) { o.full = b.dataset.l * 60; $('[name=len]', d).value = ''; p() } };
  $('form', d).onsubmit = e => { e.preventDefault(); begin({ ...o, shotOn: e.target.sh.checked, toOn: e.target.to.checked }, $('.btn.red', d)).then(ok => ok && d.open && d.close()) }; p(); d.showModal();
}
/* everything a team can be found by: its name, its players, and the IDs the old website showed */
export const words = t => [t.n, t.id, ...t.men.flatMap(m => [m.name, m.uid || ''])].join(' ').toLowerCase();

/* ---------- moving around ---------- */
const NAV = [['games', 'Games', 'games game'], ['stats', 'Stats', 'stats player'], ['teams', 'Teams', 'teams team new-team'], ['cups', 'Tournaments', 'cups cup new-cup'], ['score', 'Scorer', 'score']];
const OLD = { homepage: 'home', Tournament: 'cups', Teams: 'teams', games: 'games', scoregame: 'score' }; // addresses of the old website
{ const o = location.pathname.split('/'); if (o[1] && !location.hash) history.replaceState(null, '', '/#' + (o[1] === 'ViewTournament' && o[2] ? 'cup/C' + o[2] : OLD[o[1]] || 'home')) }
export function go(v) { if (location.hash.slice(1) === v) route(true); else location.hash = v }
let turn = 0;
/* addresses look like #game/ID, #team/ID, #player/TEAM/KEY, #cup/ID, #score/ID */
function aim(v, id, k) {
  if (v === 'team' || v === 'new-team') ctx.team = id; if (v === 'player') ctx.player = [id, k]; if (v === 'cup' || v === 'new-cup') ctx.cup = id;
  if (v === 'score') { const x = id && find(id); ctx.score = !id ? undefined : x && (x.mine || x.demo) && !x.done ? x : null; if (id === 'practice') ctx.score = ctx.practice }
  if (v === 'game') { ctx.game = find(id) || null; if (!ctx.game && id && id !== 'practice') api.call('GET', '/games/' + encodeURIComponent(id)).then(d => { D.place(d.game); D.link(); if (location.hash.slice(1) === 'game/' + id) route(true) }).catch(() => { }) }
}
const parts = () => location.hash.slice(1).split('/').map(x => { try { return decodeURIComponent(x) } catch (e) { return x } });
export function route(again) {
  const [w, ...arg] = parts(), v = pages[w] ? w : 'home', from = core.view, at0 = location.hash; if (at0 === core.at && core.up && again !== true) return; const my = ++turn; if (core.up && pages[from].leave) pages[from].leave(); if ($('#sheet').open) $('#sheet').close(); core.at = at0;
  const enter = () => { if (my !== turn) return; aim(v, ...arg); core.from = core.up ? from : null; core.view = v; body.dataset.view = v; if (A && A.el.parentNode) A.el.remove(); forget(); venue = null; reel = []; onscroll = null; main.innerHTML = pages[v].html(); scrollTo(0, 0); here(); pages[v].enter && pages[v].enter(); reveal(main); core.up = true; main.classList.remove('out'); return { player: $('.pb .huge', main), team: $('.band', main), game: $('.gh', main) }[v] };
  const at = x => { const i = NAV.findIndex(n => n[2].split(' ').includes(x)); return i < 0 ? x === 'home' ? -1 : 9 : i }, src = pressed; pressed = null;
  if (!core.up || calm.matches) enter(); else if (!travel(enter, src, at(v) < at(from) ? -1 : 1, v === 'score' ? 'court' : '')) { main.classList.add('out'); setTimeout(enter, 190) }
}
let pressed = null;
document.addEventListener('click', e => {
  const an = e.target.closest('[data-answer]'); if (an) return answer(an);
  if (e.target.closest('[data-erase]')) { const x = G(); return pop('<span><b>Delete this game?</b><small>It disappears from every record and stat, also for the other team. This can\'t be undone.</small></span>', [['Delete', () => removeGame(x, () => { api.refresh(); go('games') })], ['Keep it', () => { }]]) }
  const b = e.target.closest('[data-game],[data-newgame],[data-start],[data-star],[data-fixit],[data-team],[data-player],[data-cup],[data-share],[data-carry]'); if (!b) return;
  for (const k of ['team', 'player', 'cup']) if (b.dataset[k]) { pressed = k === 'player' ? $('.jersey', b) : k === 'team' && b.matches('.tc') ? b : null; return go(k + '/' + b.dataset[k]) }
  if ('share' in b.dataset) return hook.share(G()); if (b.dataset.carry) { const x = D.find(b.dataset.carry); return x && setup(x) }
  if (b.dataset.game || 'star' in b.dataset) { const id = b.dataset.game || D.star()?.id; if (!id) return; pressed = b.matches('.gc,.lv,.sc,.tie') ? b : null; if (b.closest('#strip') || core.view !== 'game') ctx.tab = 'summary'; go('game/' + id) }
  else if ('newgame' in b.dataset || 'start' in b.dataset) { if (!me.in && 'start' in b.dataset) go('score'); else newGame() } else reopen(G());
});
let sk = 0;
/* real: seconds on the wall, for the game clock. A slow phone draws fewer frames but must not slow the clock */
function step(dt, real = dt) {
  if ((sk += dt) > .25) { sk = 0; awake(); let old = false; for (const x of D.lives()) { if (D.now() - x.saved > (x.on ? 3e5 : 18e5)) old = true; const c = $(`#strip .on[data-game="${x.id}"]`); if (!c) { old = true; continue } const s = D.score(x), t = left(x); if ($('em', c).textContent !== t) $('em', c).textContent = t; $$('b', c).forEach((b, i) => { if (b.textContent !== '' + s[i]) b.textContent = s[i] }) } if (old) { D.link(); strip() } }
  if (core.view === 'home') heroStep(dt); else if (core.view === 'game') gameStep(); else if (core.view === 'score' && ctx.score !== null) scoreStep(auto ? dt : real); if (reel.length) headStep(dt); for (const f of frameHooks) f(core.view);
}
/* new facts from the server: pages that only show things are drawn again where they stand, forms and the scorer are left alone */
const CALM = ['home', 'games', 'stats', 'teams', 'team', 'player', 'cups', 'cup', 'account'];
export function redraw() { const v = core.view; if (!core.up || $('#sheet').open || main.contains(document.activeElement) && document.activeElement.matches('input,select,textarea')) return; const y = scrollY, x = $$('.scroll', main).map(e => e.scrollLeft); if (pages[v].leave) pages[v].leave(); aim(v, ...parts().slice(1)); venue = null; reel = []; main.innerHTML = pages[v].html(); pages[v].enter && pages[v].enter(); $('.hero')?.classList.remove('first'); $$('.scroll', main).forEach((e, i) => e.scrollLeft = x[i] || 0); scrollTo(0, y); if (onscroll) onscroll() }
let sig = '', late = true; // late: a form that was opened before its team or tournament had arrived
api.on.change = liveId => {
  strip(); links(); const now = [D.store.state, me.id, D.teams.map(t => t.id + t.n + t.c + t.mine + t.men.map(m => m.name + m.no)), D.games.map(g => g.id + g.ver + g.ok).sort(), D.asked().map(x => x.id), D.store.mail, D.waiting().map(g => g.id), D.cups.map(c => c.n + c.ask + '/' + c.no + JSON.stringify(c.fix.map(f => [f.a, f.b, f.gid, f.at, !!f.live])))].join('|'), first = sig === ''; if (now === sig) return; sig = now;
  if (CALM.includes(core.view)) redraw(); else if (core.view === 'game') { const [, id] = location.hash.split('/'); if (!ctx.game && find(id)) redraw(); else gk = '' } else if (D.store.state === 'ok' && (core.view === 'score' && ctx.score === null || /^#new-(team|cup)\//.test(location.hash) && late)) { late = false; route(true) }
  if (D.store.state === 'ok') late = false;
};
api.on.busy = id => core.view === 'score' && !!g && g.id === id;
api.on.sync = (ok, out) => { if (ok) { if (warned) toast(warned = ''); } else { warned = out ? 'Log in again to save this game. It is kept on this device.' : 'No connection. The game is kept on this device and will be sent later.'; toast(warned, true) } }; let warned = '';
api.on.taken = (x, why) => { warned = ''; toast(why); strip(); if (core.view === 'score' && g === x) { S = fresh(x); if (x.done || !D.find(x.id)) go(D.find(x.id) ? 'game/' + x.id : 'games'); else { ctx.setup = x; route(true) } } else redraw() };
api.on.out = () => { links(); if (core.view !== 'score') toast('You have been logged out. Log in again to carry on.') };
addEventListener('pagehide', () => { if (core.view === 'score' && g && S && S.on) { S.on = false; api.leaving(g) } });
addEventListener('beforeunload', e => { if (api.unsaved() && core.view === 'score') e.preventDefault() });
addEventListener('hashchange', () => route()); addEventListener('resize', () => { here(); if (venue) { venue.size(); venueEnd = venue.el.closest('section').offsetTop + venue.el.closest('section').offsetHeight; if (onscroll) onscroll() } if (core.view === 'game') ink($('.tabs'), $('.tabs [aria-selected=true]')); if (A) A.size(); if (core.view === 'score') paint() });
addEventListener('pointermove', e => { if (venue) { venue.mx = e.clientX / innerWidth - .5; venue.my = e.clientY / innerHeight - .5 } if (A) { A.mx = e.clientX / innerWidth - .5; A.my = e.clientY / innerHeight - .5 } }, { passive: true });
export function links() {
  const one = (n, i) => `<a href="#${n[0]}" data-in="${n[2]}">${i && n[0] === 'cups' ? 'Cups' : n[1]}</a>`; $('#nav').innerHTML = NAV.map(n => one(n)).join(''); $('#tabs').innerHTML = one(['home', 'Home', 'home'], 1) + NAV.slice(0, 4).map(n => one(n, 1)).join('');
  const u = $('#me'); u.href = me.in ? '#account' : '#login'; u.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.2"/><path d="M4 21c.6-4.6 3.8-7 8-7s7.4 2.4 8 7"/></svg><span>${me.in ? esc(me.name.split(' ')[0]) : 'Log in'}</span>${D.asked().length ? `<i class="dot" title="Waiting for your answer">${D.asked().length}</i>` : ''}`; mailOn(); here();
}
/* what needs email is only offered once the site can send it */
export const mailOn = () => $$('[data-mail]').forEach(x => x.hidden = !D.store.mail);
const here = () => { $$('[data-in]').forEach(a => a.dataset.in.split(' ').includes(core.view) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')); for (const n of ['#nav', '#tabs']) ink($(n), $(n + ' [aria-current]')) };
export function start() {
  api.first(); late = D.store.state !== 'ok'; links(); strip(); route(); document.fonts.load('800 60px Mona').then(() => { here(); if (venue) venue.key = ''; body.classList.add('ready'); setTimeout(paintBg, 60); setTimeout(loadCourt, 2600) }); raf = requestAnimationFrame(frame);
}
window.GS = { get venue() { return venue }, loadCourt, get A() { return A }, get g() { return g }, get S() { return S }, get T() { return g.T }, set T(v) { g.T = v }, D, api, route, stop() { cancelAnimationFrame(raf); raf = 0 }, run(s, draw) { for (let i = 0; i < s * 30; i++) { step(1 / 30); if (venue) venue.tick(1 / 30); if (A && A.pose) { const r = A.r && A.r.render; if (r) A.r.render = () => { }; A.tick(1 / 30); if (r) A.r.render = r } } if (A && A.pose) { A.need = true; A.tick(.0001) } } };
