/* eslint-disable */
/* The 3x3 half court, drawn once: used as the 3D floor and behind every shot chart.
   Metres: x runs -7.5..7.5 from the middle, y runs 0..11 from the baseline under the hoop. */
export const HOOP = 1.575, ARC = 6.75;
export const worth = (x, y) => Math.hypot(x, y - HOOP) > ARC || (y < 2.99 && Math.abs(x) > 6.6) ? 2 : 1;
export function paintCourt(cv, { x0 = -7.5, y0 = 0, w = 15, h = 11, paint = '#b3201f', apron = '#17191d', logo = true } = {}) {
  const c = cv.getContext('2d'), k = cv.width / w, X = x => (x - x0) * k, Y = y => (y - y0) * k; let s = 7; const R = () => (s = s * 16807 % 2147483647) / 2147483647;
  // maple planks
  const pw = .0572 * 1.35 * k;
  for (let x = 0, i = 0; x < cv.width; x += pw, i++) for (let y = -R() * 2.2 * k; y < cv.height;) { const l = (.7 + R() * 1.9) * k, t = R(); c.fillStyle = `hsl(${31 + t * 5} ${46 + R() * 9}% ${64 + (t - .5) * 9}%)`; c.fillRect(x, y, pw + .6, l + .6); c.fillStyle = 'rgba(82,44,14,.20)'; c.fillRect(x, y, pw, Math.max(.6, k * .006)); y += l }
  c.fillStyle = 'rgba(82,44,14,.16)'; for (let x = 0; x < cv.width; x += pw) c.fillRect(x, 0, Math.max(.5, k * .005), cv.height);
  c.lineWidth = Math.max(.4, k * .004); for (let i = 0; i < 2600; i++) { const x = R() * cv.width, y = R() * cv.height, l = R() * .9 * k; c.strokeStyle = R() < .6 ? 'rgba(98,54,18,.09)' : 'rgba(255,236,200,.10)'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (R() - .5) * 1.5, y + l); c.stroke() }
  // paint is a stain, so the planks show through
  const stain = (f, col, a) => { c.save(); c.globalCompositeOperation = 'multiply'; c.globalAlpha = a; c.fillStyle = col; f(); c.restore(); c.save(); c.globalAlpha = .55; c.fillStyle = col; f(); c.restore() };
  const box = (x, y, a, b) => c.fillRect(X(x), Y(y), a * k, b * k);
  if (x0 < -7.5 || y0 < 0) stain(() => { c.beginPath(); c.rect(0, 0, cv.width, cv.height); c.rect(X(-7.5), Y(0), 15 * k, 11 * k); c.fill('evenodd') }, apron, 1), c.save(), c.globalAlpha = .55, c.fillStyle = apron, c.beginPath(), c.rect(0, 0, cv.width, cv.height), c.rect(X(-7.5), Y(0), 15 * k, 11 * k), c.fill('evenodd'), c.restore();
  stain(() => box(-2.45, 0, 4.9, 5.8), paint, .95);
  stain(() => { c.beginPath(); c.arc(X(0), Y(11), 1.8 * k, Math.PI, 0); c.fill() }, paint, .95);
  c.strokeStyle = '#fffaf2'; c.lineWidth = .05 * k * 1.25; c.lineCap = 'butt';
  c.strokeRect(X(-7.475), Y(.025), 14.95 * k, 10.95 * k); c.strokeRect(X(-2.45), Y(0), 4.9 * k, 5.8 * k);
  c.beginPath(); c.arc(X(0), Y(5.8), 1.8 * k, 0, Math.PI); c.stroke(); c.save(); c.setLineDash([.3 * k, .26 * k]); c.beginPath(); c.arc(X(0), Y(5.8), 1.8 * k, Math.PI, 0); c.stroke(); c.restore();
  c.beginPath(); c.arc(X(0), Y(11), 1.8 * k, Math.PI, 0); c.stroke();
  const a = Math.asin((2.99 - HOOP) / ARC); c.beginPath(); c.moveTo(X(6.6), Y(0)); c.lineTo(X(6.6), Y(2.99)); c.arc(X(0), Y(HOOP), ARC * k, a, Math.PI - a); c.lineTo(X(-6.6), Y(0)); c.stroke();
  c.beginPath(); c.moveTo(X(-1.25), Y(1.2)); c.lineTo(X(-1.25), Y(HOOP)); c.arc(X(0), Y(HOOP), 1.25 * k, Math.PI, 0, true); c.lineTo(X(1.25), Y(1.2)); c.stroke();
  for (const m of [-1, 1]) for (const y of [1.75, 2.95, 3.85, 4.75]) box(m * 2.45 + (m > 0 ? 0 : -.12), y, .12, y === 2.6 ? .4 : .06);
  return cv;
}
