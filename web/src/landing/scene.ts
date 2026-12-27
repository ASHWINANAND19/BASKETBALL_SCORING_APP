/**
 * The half court on the landing page, in 3D. The scroll position places everything, so it plays the
 * same both ways. It draws only while it is on screen and something moves, and lowers its own
 * resolution on slow devices.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RingGeometry,
  Scene,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
} from 'three'
import { ARC, BACK, colours, END, JOIN, KEY, SIDE } from './flat'

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => t * t * (3 - 2 * t)
const part = (p: number, a: number, b: number) => clamp((p - a) / (b - a))

type Vec = [number, number, number]

interface Options {
  canvas: HTMLCanvasElement
  stage: HTMLElement
  /** How far the story has been scrolled, 0 to 1. */
  progress: () => number
  /** Called once the first picture is ready, and with false if the graphics card gives up. */
  onReady: (ready: boolean) => void
}

export function startScene({ canvas, stage, progress, onReady }: Options): () => void {
  const c = colours()
  const r = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  const scene = new Scene()
  const cam = new PerspectiveCamera(38, 1, 0.05, 140)
  scene.background = new Color(c.sky)

  // The ground is flat paint, drawn in order without depth, so its layers never flicker.
  const paint = (color: string, opacity = 1) =>
    new MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthTest: opacity < 1,
      depthWrite: false,
      side: DoubleSide,
    })
  let layer = -900
  const lay = (geometry: BufferGeometry, color: string, x = 0, z = 0, opacity = 1) => {
    const m = new Mesh(geometry, paint(color, opacity))
    m.rotation.x = -Math.PI / 2
    m.position.set(x, opacity < 1 ? 0.004 : 0, z)
    m.renderOrder = layer++
    scene.add(m)
    return m
  }
  const box = (x0: number, z0: number, x1: number, z1: number, color: string) =>
    lay(new PlaneGeometry(x1 - x0, z1 - z0), color, (x0 + x1) / 2, (z0 + z1) / 2)
  const upright = (geometry: BufferGeometry, color: string, x: number, y: number, z: number) => {
    const m = new Mesh(geometry, paint(color))
    m.position.set(x, y, z)
    m.renderOrder = layer++
    scene.add(m)
  }

  // A pale sun and a row of flats, then the ground over their feet
  upright(new CircleGeometry(9, 64), '#ffffff', -9, 12, -70)
  const flats: [number, number, number][] = [
    [-44, 15, 9],
    [-33, 9, 11],
    [-20, 19, 8],
    [-10, 7, 10],
    [2, 13, 9],
    [12, 22, 7],
    [21, 10, 12],
    [34, 16, 9],
    [46, 8, 12],
  ]
  const pane = new PlaneGeometry(1.1, 1.3)
  flats.forEach(([x, h, w], n) => {
    upright(new PlaneGeometry(w, h), n % 2 ? '#a9d3f8' : '#b9dcfa', x, h / 2, -56)
    for (let i = 0; i < Math.floor(h / 3); i++)
      for (let j = 0; j < Math.floor(w / 2.6); j++) upright(pane, c.sky, x - w / 2 + 1.7 + j * 2.5, h - 1.9 - i * 2.9, -56)
  })
  box(-150, -56, 150, 60, c.ground)
  box(-7.5, BACK, 7.5, END, c.court)
  const a0 = Math.asin(JOIN / ARC)
  const area = new Shape()
  area.moveTo(-SIDE, -BACK)
  area.lineTo(-SIDE, -JOIN)
  area.absarc(0, 0, ARC, Math.PI + a0, 2 * Math.PI - a0, false)
  area.lineTo(SIDE, -BACK)
  lay(new ShapeGeometry(area, 72), c.arc)
  box(-KEY, BACK, KEY, BACK + 5.8, c.red)

  const L = 0.065
  const line = (x0: number, z0: number, x1: number, z1: number) =>
    box(Math.min(x0, x1) - L / 2, Math.min(z0, z1) - L / 2, Math.max(x0, x1) + L / 2, Math.max(z0, z1) + L / 2, '#fff')
  line(-7.5, BACK, 7.5, BACK)
  line(-7.5, END, 7.5, END)
  line(-7.5, BACK, -7.5, END)
  line(7.5, BACK, 7.5, END)
  line(-KEY, BACK, -KEY, BACK + 5.8)
  line(KEY, BACK, KEY, BACK + 5.8)
  line(-KEY, BACK + 5.8, KEY, BACK + 5.8)
  line(-SIDE, BACK, -SIDE, JOIN)
  line(SIDE, BACK, SIDE, JOIN)
  const ring = (radius: number, z: number, from: number, length: number) =>
    lay(new RingGeometry(radius - L / 2, radius + L / 2, 96, 1, from, length), '#fff', 0, z)
  ring(ARC, 0, Math.PI + a0, Math.PI - 2 * a0)
  ring(1.8, BACK + 5.8, Math.PI, Math.PI)
  ring(1.25, 0, Math.PI, Math.PI)
  // Flat shadow shapes, sun from the left and behind
  const shade = (points: [number, number][]) => {
    const s = new Shape()
    points.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)))
    lay(new ShapeGeometry(s), c.ink, 0, 0, 0.2)
  }
  shade([[-0.1, -2.75], [0.1, -2.75], [1.9, 0.8], [1.7, 0.8]])
  shade([[0.75, 0.75], [2.65, 0.75], [3.25, 1.95], [1.35, 1.95]])

  // The hoop
  scene.add(new HemisphereLight('#ffffff', '#6f9fe0', 0.85 * Math.PI))
  const sun = new DirectionalLight('#ffffff', 0.75 * Math.PI)
  sun.position.set(-5, 9, 6)
  scene.add(sun)
  const solid = (color: string) => new MeshLambertMaterial({ color })
  const put = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number) => {
    const m = new Mesh(geometry, material)
    m.position.set(x, y, z)
    scene.add(m)
    return m
  }
  const post = solid(c.blue)
  const W = 0.95
  put(new BoxGeometry(0.24, 3.3, 0.24), post, 0, 1.65, -2.75)
  put(new BoxGeometry(0.18, 0.18, 2.25), post, 0, 3.3, -1.65)
  put(new BoxGeometry(W * 2, 1.15, 0.07), solid('#ffffff'), 0, 3.45, -0.52)
  const mark = (w: number, h: number, y: number, color: string) => {
    const g = new Group()
    const m = new MeshBasicMaterial({ color })
    const t = 0.055
    const bars: [number, number, number, number][] = [
      [w, t, 0, h / 2],
      [w, t, 0, -h / 2],
      [t, h + t, w / 2, 0],
      [t, h + t, -w / 2, 0],
    ]
    for (const [a, b, x, q] of bars) {
      const e = new Mesh(new PlaneGeometry(a, b), m)
      e.position.set(x, q, 0)
      g.add(e)
    }
    g.position.set(0, y, -0.48)
    scene.add(g)
  }
  mark(W * 2 - 0.07, 1.08, 3.45, c.blue)
  mark(0.66, 0.5, 3.4, c.red)
  const rim = put(new TorusGeometry(0.36, 0.028, 14, 56), solid(c.red), 0, 3.05, 0)
  rim.rotation.x = Math.PI / 2
  put(new BoxGeometry(0.16, 0.06, 0.16), solid(c.red), 0, 3.05, -0.42)
  const net = put(
    new CylinderGeometry(0.35, 0.21, 0.56, 32, 4, true),
    new MeshBasicMaterial({ map: netTexture(), transparent: true, alphaTest: 0.3, side: DoubleSide }),
    0,
    2.76,
    0,
  )
  const RAD = 0.2
  const ball = put(new SphereGeometry(RAD, 48, 32), new MeshStandardMaterial({ map: ballTexture(), roughness: 0.62 }), 0, 1, 0)
  const drop = lay(new CircleGeometry(1, 40), c.ink, 0, 0, 0.28)

  // The shot, from outside the arc
  const FROM: Vec = [2.75, 1.5, 6.5]
  const APEX = 5
  const up = Math.sqrt(2 * (APEX - FROM[1]))
  const time = up + Math.sqrt(2 * (APEX - 3.05))
  const shot = (t: number): Vec => {
    const s = t * time
    return [FROM[0] * (1 - t), FROM[1] + up * s - (s * s) / 2, FROM[2] * (1 - t)]
  }
  const dot = new SphereGeometry(0.035, 10, 8)
  const white = new MeshBasicMaterial({ color: '#ffffff' })
  const dots = Array.from({ length: 29 }, (_, i) => put(dot, white, ...shot((i + 1) / 30)))

  // Where the camera is, and what it looks at, along the story
  const keys: [number, Vec, Vec][] = [
    [0, [3.25, 1.05, 9.9], [1.05, 1.62, 2]],
    [0.27, [2.6, 1.9, 10.6], [0.9, 3.75, 1]],
    [0.47, [2.1, 3.3, 4.3], [0, 3, 0]],
    [0.6, [1.7, 4.2, 5.6], [0, 2.3, 0]],
    [0.86, [0, 20, 4.3], [0, 0, 3.95]],
    [1, [0, 20, 4.3], [0, 0, 3.95]],
  ]
  let w = 0
  let h = 0
  let quality = 1
  let p = progress()
  let tall = false
  let high = 1
  let dirty = true
  const size = () => {
    w = stage.clientWidth
    h = stage.clientHeight
    if (!w || !h) return
    tall = h > w
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2, Math.sqrt((3.2e6 * quality) / (w * h))))
    r.setSize(w, h, false)
    cam.aspect = w / h
    cam.fov = tall ? 46 : 36
    const f = Math.tan((cam.fov * Math.PI) / 360) * 2
    // How high to stand to see the whole court
    high = tall ? Math.max(16 / (f * cam.aspect), 12.5 / (f * 0.52)) : Math.max(16.5 / (f * cam.aspect * 0.54), 13 / f)
    dirty = true
  }

  const place = (now: number) => {
    let i = 0
    while (i < keys.length - 2 && p > keys[i + 1][0]) i++
    const [a, A, U] = keys[i]
    const [b, B, V] = keys[i + 1]
    const t = ease(part(p, a, b))
    const top = part(p, 0.62, 0.86)
    const y0 = i >= 4 ? high : A[1]
    const y1 = i + 1 >= 4 ? high : B[1]
    cam.position.set(mix(A[0], B[0], t), mix(y0, y1, t), mix(A[2], B[2], t) + (tall ? 2.2 * (1 - top) : 0))
    cam.setViewOffset(w, h, tall ? 0 : -w * mix(0.16, 0.225, ease(top)), tall ? -h * mix(0.21, 0.16, top) : 0, w, h)
    cam.lookAt(mix(U[0], V[0], t), mix(U[1], V[1], t), mix(U[2], V[2], t))

    // The ball is dribbled in place, then shot, through the net, and down
    const fly = part(p, 0.07, 0.47)
    const fall = part(p, 0.47, 0.6)
    const rest = part(p, 0.6, 0.72)
    let [x, y, z] = shot(fly)
    let squash = 1
    if (p <= 0.47) {
      const hold = 1 - ease(part(p, 0.015, 0.07))
      if (hold > 0) {
        const d = (now / 760) % 1
        const bounce = 4 * d * (1 - d)
        y = mix(y, RAD + bounce * 1.25, hold)
        squash = 1 - 0.16 * hold * clamp(1 - bounce * 9)
      }
    } else {
      x = 0.25 * fall + 0.5 * rest
      z = 0.35 * fall + 1.1 * rest
      y = mix(3.05, RAD, fall * fall) + (rest ? Math.abs(Math.sin(rest * Math.PI * 2)) * (1 - rest) * 0.9 : 0)
    }
    ball.position.set(x, y - RAD * (1 - squash), z)
    ball.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash))
    ball.rotation.set(-p * 26 + 0.4, 0.5, 0.35)
    const above = Math.max(0, y - RAD)
    const spread = RAD * (0.95 + above * 0.07)
    drop.position.set(x + above * 0.5, 0.006, z + above * 0.32)
    drop.scale.set(spread, spread, 1)
    drop.material.opacity = 0.3 / (1 + above * 0.35)
    const pull = Math.sin(part(p, 0.465, 0.54) * Math.PI)
    net.scale.set(1 - 0.18 * pull, 1 + 0.24 * pull, 1 - 0.18 * pull)
    net.position.y = 2.76 - 0.07 * pull
    dots.forEach((m, n) => {
      m.visible = fly > (n + 1) / 30 + 0.02
      m.scale.setScalar(mix(1, 3.2, top))
    })
  }

  const start = performance.now()
  let request = 0
  let last = 0
  let slow = 0
  let frames = 0
  let drawn = -1
  const frame = (now: number) => {
    request = 0
    if (document.hidden || stage.getBoundingClientRect().bottom < 0) return
    const dt = Math.min(60, now - last || 16)
    const want = progress()
    last = now
    p = Math.abs(want - p) < 2e-4 ? want : mix(p, want, 1 - Math.exp(-dt / 85))
    const moving = p !== want || p < 0.07
    if (dirty || moving || drawn !== p) {
      place(now)
      r.render(scene, cam)
      if (drawn < 0) onReady(true)
      drawn = p
      dirty = false
    }
    // A slow device gets fewer pixels, never fewer frames
    if (moving && now - start > 1500) {
      frames++
      if (dt > 24) slow++
      if (frames === 50) {
        if (slow > 18 && quality > 0.2) {
          quality *= 0.6
          size()
        }
        frames = slow = 0
      }
    }
    if (moving || dirty) wake()
  }
  const wake = () => {
    request ||= requestAnimationFrame(frame)
  }
  const resized = new ResizeObserver(() => {
    size()
    wake()
  })
  resized.observe(stage)
  const gone = (e: Event) => {
    e.preventDefault()
    onReady(false)
  }
  addEventListener('scroll', wake, { passive: true })
  document.addEventListener('visibilitychange', wake)
  canvas.addEventListener('webglcontextlost', gone)
  size()
  wake()

  return () => {
    cancelAnimationFrame(request)
    request = -1 // nothing wakes it again
    resized.disconnect()
    removeEventListener('scroll', wake)
    document.removeEventListener('visibilitychange', wake)
    canvas.removeEventListener('webglcontextlost', gone)
    scene.traverse((o) => {
      if (!(o instanceof Mesh)) return
      o.geometry.dispose()
      for (const m of [o.material].flat() as (Material & { map?: { dispose(): void } })[]) {
        m.map?.dispose()
        m.dispose()
      }
    })
    r.dispose()
  }
}

function texture(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  return t
}

const netTexture = () =>
  texture(512, 256, (x) => {
    x.strokeStyle = '#fff'
    x.lineWidth = 9
    x.lineCap = 'round'
    for (let i = -4; i < 16; i++)
      for (const s of [1, -1]) {
        x.beginPath()
        x.moveTo(i * 42.67, 0)
        x.lineTo(i * 42.67 + s * 128, 256)
        x.stroke()
      }
  })

/** The seams are worked out on the sphere, then drawn into its map. */
const ballTexture = () =>
  texture(1024, 512, (x) => {
    x.fillStyle = '#ee7a24'
    x.fillRect(0, 0, 1024, 512)
    for (let i = 0; i < 9000; i++) {
      x.fillStyle = Math.random() < 0.5 ? 'rgba(150,60,10,.22)' : 'rgba(255,190,120,.2)'
      x.beginPath()
      x.arc(Math.random() * 1024, Math.random() * 512, 1.7, 0, 7)
      x.fill()
    }
    x.fillStyle = '#1c1420'
    const dot = (a: number, b: number, c: number) => {
      const u = (Math.atan2(c, -a) / (2 * Math.PI) + 1) % 1
      const v = Math.acos(b / Math.hypot(a, b, c)) / Math.PI
      x.beginPath()
      x.ellipse(u * 1024, v * 512, Math.min(200, 4.5 / Math.max(0.03, Math.sin(v * Math.PI))), 4.5, 0, 0, 7)
      x.fill()
    }
    for (let i = 0; i < 2600; i++) {
      const t = (i / 2600) * 2 * Math.PI
      const s = Math.sin(t)
      const k = Math.cos(t)
      const bend = 0.62 + 0.16 * Math.cos(2 * t)
      dot(k, 0, s)
      dot(0, k, s)
      dot(bend, s * 0.8, k * 0.8)
      dot(-bend, s * 0.8, k * 0.8)
    }
  })
