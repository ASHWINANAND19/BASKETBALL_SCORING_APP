/* eslint-disable */
/* Real arenas. A photograph fills the space and the arena's own big screen shows our game.
   Every place in a photo is written as x, y in thousandths of the photo's width. */
import { $, esc, calm, jersey } from './ui.js';
export const V = {
  memphis: { n: 'FedExForum, Memphis', by: 'Simon Ray', url: 'https://unsplash.com/photos/people-watching-football-game-on-stadium-wvetcyGHgMk', h: 698, q: [[391.0, 156.6], [601.2, 155.9], [596.5, 268.4], [396.5, 269.9]], crowd: [40, 400, 960, 640] },
  toronto: { n: 'Air Canada Centre, Toronto', by: 'Ryan', url: 'https://unsplash.com/photos/basketball-arena-with-large-flag-OywyPkrDEvg', h: 750, q: [[502.3, 175.4], [636.7, 171.9], [628.5, 263.3], [498.8, 274.2]], q2: [[385.2, 176.6], [457.4, 176.6], [468.0, 273.4], [398.4, 260.2]], crowd: [30, 260, 970, 700] },
  la: { n: 'Staples Center, Los Angeles', by: 'Marius Christensen', url: 'https://unsplash.com/photos/people-watching-football-game-during-nighttime-_Ghzg0xvHW0', h: 667, q: [[377.7, 67.2], [534.4, 66.0], [531.2, 133.2], [382.4, 134.0]], crowd: [200, 220, 780, 560] },
  oakland: { n: 'Oracle Arena, Oakland', by: 'David Vives', url: 'https://unsplash.com/photos/a-basketball-game-is-being-played-in-a-large-arena-4f0AIAtqq7Q', h: 750, q: [[400.8, 149.2], [498.8, 144.9], [498.0, 197.3], [402.0, 202.7]], q2: [[338.3, 146.9], [383.2, 149.6], [390.2, 205.9], [346.1, 196.9]], crowd: [40, 230, 960, 480] },
  newyork: { n: 'Madison Square Garden, New York', by: 'Shaun', url: 'https://unsplash.com/photos/baseball-stadium-9DGcIxU90mA', h: 750, q: [[624.2, 143.0], [736.7, 137.9], [728.9, 214.1], [625.4, 219.1]], q2: [[500.0, 137.9], [605.5, 143.0], [604.7, 219.1], [507.8, 214.1]] }
};
export const place = (k, inner = '') => `<div class="venue" data-venue="${k}"><img alt="" src="/arena/${k}${innerWidth * Math.min(2, devicePixelRatio || 1) > 1500 ? '' : '-s'}.webp" draggable="false" decoding="async"><canvas width="1280" height="640"></canvas>${V[k].q2 ? '<canvas width="1280" height="640"></canvas>' : ''}<i class="crowd"></i>${inner}</div>`;

/* the 3x3 matrix that takes four points to four others */
function solve(p, r) {
  const A = []; for (let i = 0; i < 4; i++) { const [x, y] = p[i], [u, v] = r[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]) }
  for (let c = 0; c < 8; c++) { let b = c; for (let i = c + 1; i < 8; i++) if (Math.abs(A[i][c]) > Math.abs(A[b][c])) b = i;[A[c], A[b]] = [A[b], A[c]]; for (let i = 0; i < 8; i++) if (i !== c) { const f = A[i][c] / A[c][c]; if (f) for (let j = c; j < 9; j++) A[i][j] -= f * A[c][j] } }
  return A.map((a, i) => a[8] / a[i]);
}
const css = h => `matrix3d(${[h[0], h[3], 0, h[6], h[1], h[4], 0, h[7], 0, 0, 1, 0, h[2], h[5], 0, 1].map(v => +v.toFixed(9)).join()})`, put = (h, x, y) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w] };
const box = q => { const x = q.map(p => p[0]), y = q.map(p => p[1]), a = Math.min(...x), b = Math.max(...x), c = Math.min(...y), d = Math.max(...y); return { cx: (a + b) / 2, cy: (c + d) / 2, s: b - a } };

export class Venue {
  constructor(el, { at = [.5, .3], grow = 1 } = {}) {
    this.el = el; this.v = V[el.dataset.venue]; this.img = $('img', el); [this.c, this.c2] = el.querySelectorAll('canvas'); this.at = at; this.grow = grow; this.z = this.zt = 0; this.t = 0; this.mx = this.my = this.px = this.py = 0; this.size(); this.key = ''; this.draws = 0;
    const fx = $('.crowd', el); this.fx = fx; if (!calm.matches) for (let i = 0; i < 9; i++) fx.append(document.createElement('i')); this.fl = [...fx.children].map((e, i) => ({ e, t: .4 + i * .37 }));
  }
  size() { this.W = this.el.clientWidth; this.H = this.el.clientHeight; this.need = true }
  /* z = 0 is the seat in the stands, z = 1 is right in front of the big screen */
  tick(dt) {
    if (!this.W) this.size(); if (!this.W) return; const { v, W, H } = this, still = calm.matches; this.t += dt; const e1 = 1 - Math.exp(-dt * 9); this.z += (this.zt - this.z) * (still ? 1 : e1); if (Math.abs(this.zt - this.z) < .0004) this.z = this.zt; this.px += (this.mx - this.px) * e1 * .4; this.py += (this.my - this.py) * e1 * .4;
    if (still && !this.need) return; this.need = false;
    const breathe = still ? 1.02 : 1.035 + Math.sin(this.t * .13) * .012, k = Math.max(W / 1000, H / v.h) * breathe * this.grow, b0 = box(v.q), lim = (o, size, len) => Math.min(0, Math.max(size - len, o));
    let ox = lim(W * this.at[0] - b0.cx * k, W, 1000 * k), oy = lim(H * this.at[1] - b0.cy * k, H, v.h * k); if (!still) { ox = lim(ox - this.px * W * .018 + Math.sin(this.t * .19) * 3, W, 1000 * k); oy = lim(oy - this.py * H * .014, H, v.h * k) }
    let h = [k, 0, ox, 0, k, oy, 0, 0]; this.k = k;
    if (this.z > 0) { // the four corners of the screen glide to the four corners of the view
      const z = this.z, e = z * z * (3 - 2 * z), a = v.q.map(p => [p[0] * k + ox, p[1] * k + oy]), A = box(a), room = H - (this.foot || 90), w = Math.min(W * .94, room * .94 * 2), r = [[-.5, -.25], [.5, -.25], [.5, .25], [-.5, .25]], X = W / 2, Y = room / 2 + 4, s = A.s * (w / A.s) ** e, g = (s - A.s) / (w - A.s || 1), cx = A.cx + (X - A.cx) * g, cy = A.cy + (Y - A.cy) * g;
      h = solve(v.q, a.map((p, i) => [cx + s * ((p[0] - A.cx) / A.s * (1 - e) + r[i][0] * e), cy + s * ((p[1] - A.cy) / A.s * (1 - e) + r[i][1] * e)]));
    }
    if (this.z !== this.pz) { this.pz = this.z; this.el.parentElement.style.setProperty('--z', this.z.toFixed(3)) }
    this.h = h; const iw = 1600, f = 1000 / iw, H1 = [h[0] * f, h[1] * f, h[2], h[3] * f, h[4] * f, h[5], h[6] * f, h[7] * f]; this.img.style.transform = css(H1);
    [[this.c, v.q], [this.c2, v.q2]].forEach(([c, q]) => { if (c) c.style.transform = css(solve([[0, 0], [1280, 0], [1280, 640], [0, 640]], q.map(p => put(h, ...p)))) });
    for (const p of this.fl) if ((p.t -= dt) < 0) { p.t = .5 + Math.random() * 3.2; if (this.z > .7 || !this.v.crowd) continue; const [a, b, c, d] = this.v.crowd, [x, y] = put(h, a + Math.random() * (c - a), b + Math.random() * (d - b)); if (x < 0 || y < 0 || x > W || y > H) continue; p.e.style.left = x + 'px'; p.e.style.top = y + 'px'; p.e.animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'scale(1)', offset: .25 }, { opacity: 0, transform: 'scale(.5)' }], { duration: 190 + Math.random() * 130 }) }
  }
  /* what the screens show; it is only painted again when it changes */
  show(d, fn = scoreboard) { const k = JSON.stringify(d); if (k === this.key) return; this.key = k; for (const c of [this.c, this.c2]) if (c) { fn(c.getContext('2d'), d); led(c.getContext('2d')) } }
}
const T = (c, s, x, y, px, col, al = 'center', max = 9999, w = 800) => { c.font = `${w} ${px}px Mona, sans-serif`; try { c.fontStretch = 'extra-condensed' } catch (e) { } c.textAlign = al; c.fillStyle = col; c.fillText(s, x, y, max) };
let dots; function led(c) { if (!dots) { const p = document.createElement('canvas'); p.width = p.height = 5; const x = p.getContext('2d'); x.fillStyle = 'rgba(0,0,0,.20)'; x.fillRect(0, 0, 5, 1); x.fillRect(0, 0, 1, 5); dots = p } c.fillStyle = c.createPattern(dots, 'repeat'); c.fillRect(0, 0, 1280, 640) }
/* the arena scoreboard: d = {a, b, s, clock, f, note, top:[[name,pts],..], hit:{c, ink, p, n, k}} */
export function scoreboard(c, d) {
  c.fillStyle = '#07090d'; c.fillRect(0, 0, 1280, 640);
  [d.a, d.b].forEach((t, i) => { const x = i ? 1280 : 0, m = i ? -1 : 1, X = p => x + m * p; c.fillStyle = t.c; c.beginPath(); c.moveTo(X(0), 0); c.lineTo(X(470), 0); c.lineTo(X(400), 520); c.lineTo(X(0), 520); c.fill(); c.fillStyle = 'rgba(0,0,0,.16)'; c.fillRect(i ? 890 : 0, 400, 390, 120); T(c, t.n.toUpperCase(), X(34), 106, 92, t.ink, i ? 'right' : 'left', 400); T(c, String(d.s[i]), X(205), 385, 340, t.ink, 'center', 370, 900); T(c, 'FOULS ' + d.f[i], X(34), 480, 56, t.ink, i ? 'right' : 'left'); if (d.f[i] >= 7) T(c, 'BONUS', X(345), 480, 56, t.ink) });
  T(c, d.clock, 640, 250, 176, '#ffd23c', 'center', 380); T(c, d.note, 640, 335, 60, d.note === 'LIVE' ? '#ff5560' : '#c9d0da'); T(c, 'FIRST TO 21', 640, 470, 46, '#8b95a4');
  c.fillStyle = '#12151c'; c.fillRect(0, 520, 1280, 120); (d.top || []).forEach((l, i) => { T(c, `${l[0].toUpperCase()}   ${l[1]} PTS`, i ? 1246 : 34, 602, 58, '#fff', i ? 'right' : 'left', 590) });
  if (d.hit) { const k = d.hit.k, w = 1500 * Math.min(1, k * 1.5); c.save(); c.beginPath(); c.moveTo(-220, 0); c.lineTo(w, 0); c.lineTo(w - 200, 640); c.lineTo(-220, 640); c.clip(); c.fillStyle = d.hit.c; c.fillRect(0, 0, 1280, 640); T(c, '+' + d.hit.p, 400, 500, 520, d.hit.ink, 'center', 700, 900); T(c, d.hit.n[0].toUpperCase(), 700, 300, 130, d.hit.ink, 'left', 560); T(c, (d.hit.n[1] || '').toUpperCase(), 700, 430, 130, d.hit.ink, 'left', 560); c.restore() }
}
const shirts = new Map(), shirt = (t, no) => { const k = t.id + t.c + no; if (!shirts.has(k)) { const i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(jersey(t, '').replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="636"').replace(/<text[\s\S]*?<\/text>/, '')); shirts.set(k, i) } return shirts.get(k) };
/* a player or a team on the big screen: d = {t, no, big, small, num} */
export function feature(c, d) {
  const t = d.t; c.fillStyle = t.c; c.fillRect(0, 0, 1280, 640); c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.moveTo(560, 0); c.lineTo(1280, 0); c.lineTo(1280, 640); c.lineTo(420, 640); c.fill();
  const i = shirt(t, d.no); if (i.complete && i.naturalWidth) { c.drawImage(i, 40, 36, 440, 583); T(c, String(d.no), 260, 390, 226, t.ink, 'center', 300) } T(c, d.small.toUpperCase(), 1240, 120, 74, t.ink, 'right', 700); T(c, d.num, 1240, 430, 330, t.ink, 'right', 720, 900); T(c, d.big.toUpperCase(), 1240, 570, 112, t.ink, 'right', 740); return i.complete;
}
export const credit = () => Object.values(V).map(v => `<li><a href="${v.url}">${esc(v.n)}</a><span>Photo by ${esc(v.by)} on Unsplash. Screens, signs and floor marks changed.</span></li>`).join('');
