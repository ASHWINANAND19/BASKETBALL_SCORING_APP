/* eslint-disable */
/* Without 3D the scorer still works: the same court, seen from above. */
export class Flat {
  constructor() { this.flat = true; this.el = document.createElement('div'); this.el.className = 'flat'; this.el.innerHTML = '<svg viewBox="-7.5 0 15 11"></svg>'; this.v = this.el.firstChild }
  mount(el) { if (this.el.parentNode !== el) el.prepend(this.el) } size() { } view() { } score() { } tick() { return false } clear() { this.v.innerHTML = '' }
  box() { const b = this.v.getBoundingClientRect(), p = this.el.getBoundingClientRect(), k = Math.min(b.width / 15, b.height / 11); return { k, x: b.left + (b.width - 15 * k) / 2, y: b.top + (b.height - 11 * k) / 2, p } }
  pick(cx, cy) { const b = this.box(), x = (cx - b.x) / b.k - 7.5, y = (cy - b.y) / b.k; return Math.abs(x) < 7.5 && y > 0 && y < 11 ? { x, y } : null }
  at(x, y) { const b = this.box(); return { x: b.x - b.p.left + (x + 7.5) * b.k, y: b.y - b.p.top + y * b.k } }
  mark(x, y, c, made) { const m = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); for (const [k, v] of Object.entries({ cx: x, cy: y, r: .24, fill: made ? c : '#fff', stroke: made ? '#fff' : c, 'stroke-width': .08 })) m.setAttribute(k, v); this.v.append(m); return m }
  drop(m) { m && m.remove() } shoot(x, y, c, made, done) { setTimeout(() => done && done(), 250) }
}
