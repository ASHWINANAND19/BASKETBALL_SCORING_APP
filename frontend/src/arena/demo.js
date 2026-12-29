/* eslint-disable */
/* A practice game with made-up teams: anyone can try the scorer without an account, and nothing of it is saved. */
import { worth, HOOP } from './floor.js';
const T = (id, n, ab, c, c2, ink, star, men) => ({ id, n, ab, c, c2, ink, star, men: men.map(([no, name], i) => ({ k: id + i, no, name })) });
const HOME = T('harbor', 'Harbor', 'HAR', '#c8202b', '#111318', '#fff', 2, [[4, 'Omar Haddad'], [7, 'Ryan Cole'], [11, 'Jordan Hayes'], [23, 'Leo Martinez']]), AWAY = T('eastside', 'Eastside', 'EAS', '#1d4ed0', '#f4b821', '#fff', 0, [[3, 'Priya Nair'], [9, 'Sam Okafor'], [14, 'Chen Wei'], [30, 'Diego Alvarez']]);
export const EMPTY = { a: { ...HOME, n: 'Home', men: [] }, b: { ...AWAY, n: 'Away', men: [] } };
function spot(R) { // where people really shoot from: at the rim, around the paint, and behind the arc
  const k = R(); let r, a; if (k < .40) { r = .5 + R() * 1.7; a = R() * Math.PI } else if (k < .58) { r = 2.4 + R() * 3.6; a = .15 + R() * 2.84 } else { r = 6.95 + R() * .9; a = [.13, .72, 1.57, 2.42, 3.01][R() * 5 | 0] + (R() - .5) * .3 }
  let x = Math.cos(a) * r, y = HOOP + Math.sin(a) * r; if (y < 2.99 && Math.abs(x) > 6.3) x = Math.sign(x) * (6.75 + R() * .5); return { x: Math.max(-7.3, Math.min(7.3, x)), y: Math.max(.3, y) };
}
export function practice(cut = 330) {
  let q = 77; const R = () => (q = q * 16807 % 2147483647) / 2147483647, ev = [], sc = [0, 0], tm = [HOME, AWAY], not = w => (w + 1 + (R() * 3 | 0)) % 4; let t = 8, s = 0;
  while (t < cut && Math.max(...sc) < 16) {
    const w = R() < .42 ? tm[s].star : R() * 4 | 0, z = spot(R), v = worth(z.x, z.y), at = Math.round(t * 10) / 10, made = R() < (v === 2 ? .35 : .5);
    if (R() < .1) { ev.push({ t: at, k: 'pf', s: 1 - s, w: R() * 4 | 0, p: 0 }); s = 1 - s } else { if (made && R() < .5) ev.push({ t: at, k: 'ast', s, w: not(w), p: 0 }); ev.push({ t: at, k: 'fg', s, w, v, made, p: made ? v : 0, x: +z.x.toFixed(2), y: +z.y.toFixed(2) }); if (made) sc[s] += v; else ev.push({ t: at, k: 'reb', s: 1 - s, w: R() * 4 | 0, p: 0 }); s = 1 - s }
    t += 4 + R() * 11;
  }
  return { id: 'practice', demo: true, a: HOME, b: AWAY, ev, end: 0, full: 600, T: cut, on: false, ot: false, base: 0, to: [0, 0], shotOn: true, toOn: true, date: 'Today' };
}
