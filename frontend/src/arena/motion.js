/* eslint-disable */
/* Movement for every section. Things wait until they are seen, move once, and then stay put. */
import { $, $$, calm } from './ui.js';
const E = 'cubic-bezier(.16,.84,.2,1)', SPR = 'cubic-bezier(.3,1.5,.5,1)';
const go = (el, k, d = 700, delay = 0, easing = E) => el.animate(k, { duration: d, delay, easing, fill: 'backwards' });
const rise = (y = 34) => [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }];
const swing = (el, delay = 0, y = -70) => { el.style.transformOrigin = '50% 0'; el.animate([{ opacity: 0, translate: `0 ${y}px`, rotate: '-13deg' }, { opacity: 1, translate: '0 0', rotate: '8deg', offset: .42, easing: 'ease-in-out' }, { rotate: '-4.5deg', offset: .64, easing: 'ease-in-out' }, { rotate: '2deg', offset: .83, easing: 'ease-in-out' }, { rotate: '0deg' }], { duration: 1500, delay, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' }) };
export function count(el, delay = 0, ms = 1000) {
  const s = el.textContent, m = s.match(/^(\D*?)(\.?\d+(?:\.\d+)?)(%?)$/); if (!m) return; const end = parseFloat(m[2]), dec = (m[2].split('.')[1] || '').length, dot = m[2][0] === '.', t0 = performance.now() + delay, w = el.offsetWidth; el.style.minWidth = w + 'px'; const node = el.firstChild; if (!node || node.nodeType !== 3) return;
  const put = v => { let x = v.toFixed(dec); if (dot) x = x.replace(/^0/, ''); node.data = m[1] + x + m[3] }; put(0); const f = t => { if (!node.isConnected) return; const k = Math.min(1, Math.max(0, (t - t0) / ms)); put(end * (1 - (1 - k) ** 4)); if (k < 1) requestAnimationFrame(f); else { node.data = s; el.style.minWidth = '' } }; requestAnimationFrame(f);
}
const grow = (el, from, delay) => go(el, [{ clipPath: from }, { clipPath: 'inset(0 0 0 0)' }], 1000, delay);
/* what moves, and how: [selector, move(element, place in its group)] */
const RULES = [
  ['.h h2,.ph h1,.fields h1,.band h1,.day,.vh h1,.cp h2', el => go(el, [{ clipPath: 'inset(0 0 100% 0)', transform: 'translateY(70%)' }, { clipPath: 'inset(-12% -4% -12% -4%)', transform: 'none' }], 850)],
  ['.lead', (el, i) => { const d = i * 110; go(el, rise(60), 800, d); swing($('.jersey.big', el), d + 160); count($('.one b', el), d + 250, 1200); $$('li', el).forEach((l, j) => { go(l, [{ opacity: 0, transform: 'translateX(34px)' }, { opacity: 1, transform: 'none' }], 600, d + 380 + j * 75) }) }],
  ['.gc', (el, i) => { const d = i % 3 * 100; go(el, [{ opacity: 0, transform: 'perspective(1000px) translateY(50px) rotateX(-38deg)' }, { opacity: 1, transform: 'perspective(1000px)' }], 850, d); $$('.face b', el).forEach(b => count(b, d + 220, 1000)); $$('.stars .jersey', el).forEach((j, n) => swing(j, d + 420 + n * 120, -20)) }],
  ['.st tbody tr,.box tbody tr', (el, i) => { const d = Math.min(i, 11) * 45; $$('th,td', el).forEach(c => go(c, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], 520, d)); $$('.form i', el).forEach((f, n) => go(f, [{ transform: 'scale(0) rotate(-90deg)' }, { transform: 'none' }], 460, d + 300 + n * 70, SPR)) }],
  ['.tc', (el, i) => { const d = i % 4 * 80; go(el, rise(60), 800, d); $$('.fan .jersey', el).forEach((j, n) => go(j, [{ transform: 'translateY(-120%)' }, {}], 950, d + 180 + n * 90)); go($('em', el), rise(26), 700, d + 380) }],
  ['.lv,.kept,.bar,.cr,.sub,.find', (el, i) => { go(el, rise(36), 700, i * 90); const p = $('.pg', el); if (p) grow(p, 'inset(0 100% 0 0)', i * 90 + 300); $$('.ms .mark', el).forEach((m, n) => go(m, [{ transform: 'scale(0)' }, { transform: 'none' }], 480, i * 90 + 260 + n * 45, SPR)) }],
  ['.five button', (el, i) => swing(el, 200 + i * 110, -110)],
  ['.pb .huge', el => swing(el, 180, -240)],
  ['.quad div', (el, i) => { go(el, rise(28), 700, 260 + i * 90); count($('b', el), 320 + i * 90, 1200) }],
  ['.rd', (el, i) => { $$('.tie', el).forEach((t, n) => go(t, [{ opacity: 0, transform: 'translateX(-40px)' }, { opacity: 1, transform: 'none' }], 700, i * 340 + n * 70)); $$('.tie b', el).forEach(b => count(b, i * 340 + 200, 800)); el.style.setProperty('--d', i * 340 + 420 + 'ms'); el.classList.add('wire') }],
  ['.g3>.tie', (el, i) => go(el, rise(40), 700, i * 80)],
  ['.champ', el => { go(el, [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }], 900); $$('.fan .jersey', el).forEach((j, n) => swing(j, 500 + n * 120, -170)); confetti(el) }],
  ['.card.box,.card.pad,.show', (el, i) => { go(el, rise(44), 750, i % 3 * 90); inside(el) }]
];
function inside(el) {
  $$('.cmp>div', el).forEach((r, i) => { const [a, b] = $$('i', r), d = 200 + i * 80; if (a) grow(a, 'inset(0 0 0 100%)', d); if (b) grow(b, 'inset(0 100% 0 0)', d); $$('b', r).forEach(x => count(x, d, 900)) });
  $$('.zone i', el).forEach((x, i) => grow(x, 'inset(0 100% 0 0)', 250 + i * 130)); $$('.zone b,.fact b', el).forEach((x, i) => count(x, 250 + i * 130)); $$('.topr', el).forEach((r, i) => { $$('.jersey', r).forEach((j, n) => swing(j, 180 + i * 130 + n * 60, -30)); $$('b', r).forEach(x => count(x, 260 + i * 130, 800)) });
  const t = $('.track svg', el); if (t) go(t, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 1600, 200, 'cubic-bezier(.5,0,.2,1)'); $$('.plays li', el).forEach((l, i) => i < 12 && go(l, [{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], 560, 160 + i * 55)); $$('.show .fan>span', el.parentNode).forEach((j, i) => swing(j, 200 + i * 120, -80));
}
function confetti(el) { const c = getComputedStyle(el), box = document.createElement('i'); box.className = 'conf'; el.append(box); for (let i = 0; i < 46; i++) { const p = document.createElement('b'); p.style.cssText = `left:${Math.random() * 100}%;background:${['#fff', '#ffcf33', c.color, '#e2661c'][i % 4]}`; box.append(p); p.animate([{ transform: 'translateY(-30px) rotate(0)' }, { transform: `translate(${(Math.random() - .5) * 90}px,230px) rotate(${(Math.random() - .5) * 1400}deg)` }], { duration: 1600 + Math.random() * 1600, delay: 500 + Math.random() * 700, easing: 'cubic-bezier(.3,.2,.6,1)', fill: 'both' }) } setTimeout(() => box.remove(), 4300) }
let io = null; const jobs = new Map(), run = el => { const j = jobs.get(el); if (!j) return; jobs.delete(el); el.removeAttribute('data-wait'); j() };
export function reveal(root) {
  if (calm.matches || !root) return; if (!io && 'IntersectionObserver' in window) io = new IntersectionObserver(l => l.forEach(e => { if (e.isIntersecting || e.boundingClientRect.top < 0) { io.unobserve(e.target); run(e.target) } }), { rootMargin: '0px 0px -7% 0px', threshold: .01 });
  for (const [sel, fn] of RULES) { const n = new Map(); for (const el of $$(sel, root)) { if (el.closest('.sco,#sheet')) continue; const i = n.get(el.parentNode) || 0; n.set(el.parentNode, i + 1); jobs.set(el, () => fn(el, i)); if (io) { el.setAttribute('data-wait', ''); io.observe(el) } else run(el) } }
}
export function forget() { if (io) io.disconnect(); jobs.clear() }
/* a bar that slides under the chosen link or tab */
export function ink(box, on) { if (!box) return; let b = $(':scope>.ink', box); if (!b) { b = document.createElement('i'); b.className = 'ink'; box.append(b) } if (!on || !on.offsetWidth) { b.style.opacity = 0; return } b.style.opacity = 1; b.style.transform = `translateX(${on.offsetLeft}px) scaleX(${on.offsetWidth})` }
/* rows glide to their new places when a table is sorted */
export function shuffle(box, paint, key) { if (calm.matches) return paint(); const old = new Map($$(key, box).map(r => [r.dataset.k, r.getBoundingClientRect().top])); paint(); if (!old.size) return; $$(key, box).forEach(r => { const y = old.get(r.dataset.k); if (y == null) return go(r, [{ opacity: 0 }, { opacity: 1 }], 400); const d = y - r.getBoundingClientRect().top; if (d) [...r.children].forEach(c => go(c, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], 620)) }) }
/* moving between pages: what you pressed grows into the next page, the rest slides past */
export function travel(change, from, dir, name) {
  const root = document.documentElement; if (calm.matches || !document.startViewTransition) return false; let src = from && from.isConnected && from.offsetParent !== undefined ? from : null; if (src) { const r = src.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) src = null } if (src) src.style.viewTransitionName = 'morph'; root.style.setProperty('--dir', dir); root.dataset.go = name || '';
  const t = document.startViewTransition(() => { if (src) src.style.viewTransitionName = ''; const to = change(); if (src && to) { to.style.viewTransitionName = 'morph'; t0 = to } }); let t0 = null; t.finished.catch(() => { }).then(() => { if (t0) t0.style.viewTransitionName = ''; }); t.ready.catch(() => { }); t.updateCallbackDone && t.updateCallbackDone.catch(e => console.error(e)); return true;
}
