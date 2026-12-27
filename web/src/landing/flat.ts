/** The half court as a flat drawing: first paint, no WebGL, and reduced motion. Metres; the rim is at 0,0. */
export const BACK = -1.575
export const END = BACK + 11
export const ARC = 6.75
export const SIDE = 6.6
export const JOIN = Math.sqrt(ARC * ARC - SIDE * SIDE)
export const KEY = 2.45

/** The same colours as the page, so the drawing follows the design tokens. */
export function colours() {
  const css = getComputedStyle(document.documentElement)
  const v = (name: string) => css.getPropertyValue(name).trim()
  return {
    ground: v('--sky'),
    sky: v('--sky-light'),
    court: v('--sky-court'),
    arc: v('--sky-deep'),
    red: v('--red'),
    blue: v('--blue'),
    ink: v('--ink'),
  }
}

export function drawFlat(canvas: HTMLCanvasElement, w: number, h: number): void {
  const x = canvas.getContext('2d')
  if (!x || !w || !h) return
  const c = colours()
  const d = Math.min(devicePixelRatio || 1, 2)
  canvas.width = w * d
  canvas.height = h * d
  const tall = h > w
  const k = (tall ? w / 15.5 : Math.min((w * 0.52) / 15.5, h / 12)) * d
  x.fillStyle = c.ground
  x.fillRect(0, 0, w * d, h * d)
  x.setTransform(k, 0, 0, k, (tall ? w / 2 : w * 0.72) * d, (tall ? h - (9.9 * k) / d - 20 : h / 2 - (3.9 * k) / d) * d)
  x.fillStyle = c.court
  x.fillRect(-7.5, BACK, 15, 11)
  const arc = () => {
    x.beginPath()
    x.moveTo(-SIDE, BACK)
    x.lineTo(-SIDE, JOIN)
    x.arc(0, 0, ARC, Math.PI - Math.asin(JOIN / ARC), Math.asin(JOIN / ARC), true)
    x.lineTo(SIDE, BACK)
  }
  arc()
  x.fillStyle = c.arc
  x.fill()
  x.fillStyle = c.red
  x.fillRect(-KEY, BACK, KEY * 2, 5.8)
  x.strokeStyle = '#fff'
  x.lineWidth = 0.09
  x.strokeRect(-7.5, BACK, 15, 11)
  arc()
  x.stroke()
  x.strokeRect(-KEY, BACK, KEY * 2, 5.8)
  x.beginPath()
  x.arc(0, BACK + 5.8, 1.8, 0, Math.PI)
  x.stroke()
  x.beginPath()
  x.arc(0, 0, 0.4, 0, 7)
  x.stroke()
  x.fillStyle = '#fff'
  x.fillRect(-0.9, -0.5, 1.8, 0.1)
}
