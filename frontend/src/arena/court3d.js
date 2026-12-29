/* eslint-disable */
/* The arena: a glossy hardwood half court, a hoop with a moving net, a ball, and a hanging scoreboard. */
import * as THREE from 'three';
import { paintCourt, HOOP } from './floor.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), smooth = t => t * t * (3 - 2 * t);
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c };
const RIM = V(0, 3.05, HOOP), RB = .122;

function ballMaps() {
  const w = 1024, h = 512, a = canvas(w, h), b = canvas(w, h), ac = a.getContext('2d'), bc = b.getContext('2d'), A = ac.createImageData(w, h), B = bc.createImageData(w, h);
  for (let j = 0; j < h; j++) { const v = (j + .5) / h * Math.PI, sy = Math.sin(v), y = Math.cos(v), row = Math.round(j / 5.2), nx = Math.max(6, Math.round(sy * 196));
    for (let i = 0; i < w; i++) {
      const u = (i + .5) / w * Math.PI * 2, x = Math.cos(u) * sy, z = Math.sin(u) * sy, q = y * y + z * z || 1e-6, c = .62 - .24 * (z * z - y * y) / q, d = Math.min(Math.abs(x), Math.abs(y), Math.abs(Math.abs(x) - c) * .86), seam = smooth(clamp((d - .010) / .012));
      const fx = (i / w * nx + (row & 1) * .5) % 1 - .5, fy = (j / 5.2 - row), peb = clamp(1.15 - (fx * fx * 4 + fy * fy * 4) * 1.2), k = (j * w + i) * 4, n = .94 + .06 * peb;
      A.data[k] = (24 + (206 - 24) * seam) * n; A.data[k + 1] = (18 + (92 - 18) * seam) * n; A.data[k + 2] = (16 + (34 - 16) * seam) * n; A.data[k + 3] = 255;
      const e = 255 * (seam * (.62 + .38 * peb)); B.data[k] = B.data[k + 1] = B.data[k + 2] = e; B.data[k + 3] = 255;
    } }
  ac.putImageData(A, 0, 0); bc.putImageData(B, 0, 0); return [a, b];
}
const tex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t };

export class Arena {
  constructor({ lite = false, still = false } = {}) {
    this.still = still; const R = this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); this.el = R.domElement; this.lite = lite; this.q = 1;
    R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.12; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
    const s = this.s = new THREE.Scene(); s.background = new THREE.Color('#0a0c10'); s.fog = new THREE.Fog('#0a0c10', 17, 42); this.cam = new THREE.PerspectiveCamera(36, 1, .1, 90);
    { // light panels of the arena, only seen in reflections
      const e = new THREE.Scene(); e.background = new THREE.Color('#14161b'); const lamp = (x, y, z, w, d, k) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, .1, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k * .96, k * .9) })); m.position.set(x, y, z); e.add(m) };
      for (let i = -2; i <= 2; i++) { lamp(i * 5, 11, -2, 2.4, 9, 9) } lamp(-14, 4, 0, .2, 14, 2.4); lamp(14, 4, 0, .2, 14, 2.4); const p = new THREE.PMREMGenerator(R); s.environment = p.fromScene(e, .03).texture; s.environmentIntensity = .62; p.dispose();
    }
    const key = new THREE.SpotLight('#fff3e0', 900, 40, .62, .55, 2); key.position.set(-3.5, 15, 9.5); key.target.position.set(0, 0, 4.2); key.castShadow = true; key.shadow.mapSize.set(lite ? 1024 : 2048, lite ? 1024 : 2048); key.shadow.radius = 5; key.shadow.bias = -.0004; key.shadow.camera.near = 6; key.shadow.camera.far = 26; s.add(key, key.target);
    const back = new THREE.SpotLight('#cfe0ff', 260, 40, .7, .8, 2); back.position.set(7, 11, -7); back.target.position.set(0, 1, 5); s.add(back, back.target); this.back = back;
    const world = this.world = new THREE.Group(); s.add(world);

    // floor
    const W = 24, H = 20, fc = canvas(2048, Math.round(2048 * H / W)); paintCourt(fc, { x0: -W / 2, y0: -5, w: W, h: H });
    const ft = tex(fc); ft.anisotropy = R.capabilities.getMaxAnisotropy(); this.floorTex = ft;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshPhysicalMaterial({ map: ft, roughness: .46, clearcoat: .75, clearcoatRoughness: .13, envMapIntensity: .9, transparent: true, opacity: .9 })); floor.renderOrder = -2;
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -5 + H / 2); floor.receiveShadow = true; s.add(floor); this.floor = floor;
    const under = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshBasicMaterial({ color: '#0a0c10' })); under.rotation.x = -Math.PI / 2; under.position.y = -12; s.add(under);

    this.hoop(world); this.board3d(world); this.crowd(s);
    const [ba, bb] = ballMaps(), bm = new THREE.MeshPhysicalMaterial({ map: tex(ba), bumpMap: tex(bb, false), bumpScale: 1.6, roughness: .52, clearcoat: .22, clearcoatRoughness: .5 });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(RB, 48, 32), bm); this.ball.castShadow = true; this.ball.visible = false; world.add(this.ball);

    // what stands on the floor is drawn again upside down, seen faintly through the varnish
    this.mirror = new THREE.Group(); this.mirror.scale.y = -1; s.add(this.mirror); const copy = o => { const c = o.clone(true); c.traverse(m => { m.castShadow = false; m.receiveShadow = false }); this.mirror.add(c); return c };
    copy(this.hoopG); copy(this.boardG); this.ball2 = copy(this.ball); this.net2 = new THREE.InstancedMesh(this.net.geometry, this.net.material, this.net.count); this.net2.instanceMatrix = this.net.instanceMatrix; this.net2.frustumCulled = false; this.mirror.add(this.net2);

    this.marks = new THREE.Group(); s.add(this.marks); this.trails = new THREE.Group(); s.add(this.trails);
    this.flights = []; this.sw = 0; this.swT = 0; this.t = 0; this.pose = null; this.goal = null; this.flash = 0; this.need = true;
  }
  hoop(w) {
    const g = this.hoopG = new THREE.Group(), dark = new THREE.MeshPhysicalMaterial({ color: '#1b1e24', roughness: .5, clearcoat: .5, clearcoatRoughness: .3 }), pad = new THREE.MeshPhysicalMaterial({ color: '#9d1b1b', roughness: .55, clearcoat: .3 }), steel = new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: .28, metalness: .9 });
    const add = (geo, m, x, y, z, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; g.add(o); return o };
    add(new THREE.BoxGeometry(1.1, .5, 1.9), pad, 0, .25, -2.6); add(new THREE.BoxGeometry(.46, 2.1, .4), pad, 0, 1.35, -2.1, .2); add(new THREE.BoxGeometry(.2, .2, 2.75), dark, 0, 3.05, -.45, -.2); add(new THREE.BoxGeometry(.12, .12, 2.6), dark, 0, 2.55, -.55, -.36);
    const bz = HOOP - .375, glass = new THREE.MeshPhysicalMaterial({ color: '#dfeaf2', roughness: .06, metalness: 0, transparent: true, opacity: .16, envMapIntensity: 2, side: THREE.DoubleSide, depthWrite: false }), gl = add(new THREE.BoxGeometry(1.8, 1.05, .03), glass, 0, 3.425, bz); gl.castShadow = false;
    const white = new THREE.MeshStandardMaterial({ color: '#fff', roughness: .5, emissive: '#fff', emissiveIntensity: .12 }), frame = (x, y, W, H, t, m, z) => { add(new THREE.BoxGeometry(W + t, t, t), m, x, y + H / 2, z); add(new THREE.BoxGeometry(W + t, t, t), m, x, y - H / 2, z); add(new THREE.BoxGeometry(t, H, t), m, x - W / 2, y, z); add(new THREE.BoxGeometry(t, H, t), m, x + W / 2, y, z) };
    frame(0, 3.425, 1.8, 1.05, .045, white, bz + .012); frame(0, 3.3, .59, .45, .045, white, bz + .02); this.led = new THREE.MeshBasicMaterial({ color: '#3a0b0b' }); frame(0, 3.425, 1.88, 1.13, .02, this.led, bz);
    add(new THREE.BoxGeometry(1.86, .07, .09), pad, 0, 2.87, bz);
    const rm = new THREE.MeshPhysicalMaterial({ color: '#e2410f', roughness: .32, metalness: .4, clearcoat: .8 }), rim = add(new THREE.TorusGeometry(.228, .011, 12, 64), rm, 0, 3.05, HOOP, Math.PI / 2); add(new THREE.BoxGeometry(.16, .05, .16), rm, 0, 3.03, HOOP - .30); this.rim = rim; w.add(g);
    const N = 12, L = 6; this.N = N; this.L = L; this.net = new THREE.InstancedMesh(new THREE.CylinderGeometry(.0062, .0062, 1, 5), new THREE.MeshStandardMaterial({ color: '#fff', roughness: .8, emissive: '#fff', emissiveIntensity: .1 }), N * L * 2); this.net.castShadow = true; this.net.frustumCulled = false; w.add(this.net); this.weave(0, 0);
  }
  weave(a, t) { // a: how hard the net still moves
    const p = (i, l) => { const u = l / this.L, th = (i + (l % 2) * .5) / this.N * Math.PI * 2, bulge = Math.sin(clamp(u * 1.2 - t * 2.2 + .6) * Math.PI) * .05 * a, r = .224 - .105 * u ** .8 + bulge + Math.sin(t * 17 + u * 4) * .022 * a * u, lift = Math.sin(t * 15 - u * 2.6) * .10 * a * u * u; return V(RIM.x + Math.cos(th) * r + Math.sin(t * 11) * .03 * a * u, 3.045 - .43 * u + lift, RIM.z + Math.sin(th) * r) };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0); let n = 0; for (let l = 0; l < this.L; l++) for (let i = 0; i < this.N; i++) for (const s of [0, 1]) { const A = p(i, l), B = p(l % 2 ? i + s : i - s, l + 1), d = B.clone().sub(A), len = d.length(); q.setFromUnitVectors(up, d.normalize()); m.compose(A.add(B).multiplyScalar(.5), q, V(1, len, 1)); this.net.setMatrixAt(n++, m) }
    this.net.instanceMatrix.needsUpdate = true;
  }
  board3d(w) {
    const g = this.boardG = new THREE.Group(), c = this.bc = canvas(1280, 640); this.bt = tex(c); const face = new THREE.MeshBasicMaterial({ map: this.bt, toneMapped: false }), dark = new THREE.MeshPhysicalMaterial({ color: '#121419', roughness: .4, clearcoat: .6 });
    const fw = 5, fh = 2.5, box = new THREE.Mesh(new THREE.BoxGeometry(fw + .24, fh + .24, fw * .62), dark); g.add(box);
    for (const [x, z, r] of [[0, fw * .31 + .012, 0], [0, -fw * .31 - .012, Math.PI]]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), face); f.position.set(x, 0, z); f.rotation.y = r; g.add(f) }
    for (const [x, r] of [[fw / 2 + .132, Math.PI / 2], [-fw / 2 - .132, -Math.PI / 2]]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(fw * .6, fw * .3), face); f.position.set(x, 0, 0); f.rotation.y = r; g.add(f) }
    this.ring = new THREE.MeshBasicMaterial({ color: '#d8232a', toneMapped: false }); const ring = new THREE.Mesh(new THREE.BoxGeometry(fw + .4, .13, fw * .62 + .16), this.ring); ring.position.y = -fh / 2 - .24; g.add(ring); const base = new THREE.Mesh(new THREE.BoxGeometry(fw + .37, .13, fw * .62 + .13), dark); base.position.y = ring.position.y - .012; g.add(base); const cap = ring.clone(); cap.material = dark; cap.position.y = fh / 2 + .2; g.add(cap);
    for (const x of [-1.9, 1.9]) for (const z of [-1.1, 1.1]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, 9), dark); r.position.set(x, 5.8, z); g.add(r) }
    this.boardAt = V(-2.7, 6.1, -1.2); g.position.copy(this.boardAt); w.add(g);
  }
  /* the stands are a photograph of a real crowd, wrapped around the court in two tiers, with light boards along the floor */
  crowd(s) {
    const G = this.stands = new THREE.Group(); G.position.z = 5; s.add(G); const mats = [];
    for (const [r, y, h, lean, n, tone] of [[13.2, 1.15, 5.6, 7.5, 5, '#b9b4ae'], [22, 8.2, 8, 10, 7, '#6d6a68']]) { const m = new THREE.MeshBasicMaterial({ color: '#15171c', side: THREE.BackSide, fog: false }); m.userData = { n, tone }; mats.push(m); const t = new THREE.Mesh(new THREE.CylinderGeometry(r + lean, r, h, 72, 1, true), m); t.position.y = y + h / 2; G.add(t); const wall = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1.2, 72, 1, true), new THREE.MeshBasicMaterial({ color: '#0c0d11', side: THREE.BackSide, fog: false })); wall.position.y = y - .6; G.add(wall) }
    new THREE.TextureLoader().load('/arena/crowd.webp', t => { t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.MirroredRepeatWrapping; t.anisotropy = 4; for (const m of mats) { const q = t.clone(); q.repeat.set(m.userData.n, 1); q.needsUpdate = true; m.map = q; m.color.set(m.userData.tone); m.needsUpdate = true } this.need = true });
    const c = this.lc = canvas(2048, 96), lt = this.lt = tex(c); this.ribbon('GAMESCORER'); const glow = new THREE.MeshBasicMaterial({ map: lt, toneMapped: false, fog: false }), back = new THREE.MeshStandardMaterial({ color: '#0d0f13', roughness: .5 }), L = this.leds = new THREE.Group(); s.add(L);
    for (const [x, z, ry, w] of [[-6.1, -3.7, 0, 9], [6.1, -3.7, 0, 9], [-10.6, 4.6, Math.PI / 2, 15], [10.6, 4.6, -Math.PI / 2, 15]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, .85, .14), [back, back, back, back, glow, back]); b.position.set(x, .43, z); b.rotation.y = ry; L.add(b) }
  }
  ribbon(text, bg = '#0b0d12', ink = '#ffffff') { const k = text + bg; if (k === this.rk) return; this.rk = k; const x = this.lc.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, 2048, 96); x.font = '850 70px Mona, sans-serif'; try { x.fontStretch = 'extra-condensed' } catch (e) { } x.fillStyle = ink; x.textBaseline = 'middle'; x.textAlign = 'center'; for (let i = 0; i < 5; i++) x.fillText(text, 205 + i * 410, 52); this.lt.needsUpdate = true; this.need = true }
  /* the hanging board: d = {a:{n,c,ink}, b, s:[..], clock, shot, f:[..], note} */
  score(d) {
    const key = JSON.stringify(d); if (key === this.bk) return; this.bk = key; const c = this.bc.getContext('2d'), W = 1280, H = 640; c.fillStyle = '#06070a'; c.fillRect(0, 0, W, H);
    const T = (s, x, y, px, col, al = 'center', st = '75%', w = 800) => { c.font = `${w} ${px}px Mona, sans-serif`; try { c.fontStretch = 'condensed'; c.letterSpacing = '0px' } catch (e) { } c.textAlign = al; c.textBaseline = 'alphabetic'; c.fillStyle = col; c.fillText(s, x, y, 420) };
    [d.a, d.b].forEach((t, i) => { const x = i ? 660 : 20; c.fillStyle = t.c; c.fillRect(x, 20, 600, 118); T(t.n.toUpperCase(), x + 300, 106, 84, t.ink); T(String(d.s[i]), i ? 1022 : 258, 440, 330, '#fff'); T('FOULS', i ? 1130 : 150, 590, 44, '#8f98a6'); T(String(d.f[i]), i ? 1022 : 258, 594, 74, d.f[i] >= 7 ? '#ffcf33' : '#fff'); });
    T(d.clock, 640, 300, 150, '#ffcf33'); T(d.note || '', 640, 372, 46, '#c8ced8'); if (d.shot != null) T(String(d.shot), 640, 590, 120, d.shot <= 3 ? '#ff4a3d' : '#6fe38b');
    c.globalAlpha = .34; c.fillStyle = '#000'; for (let x = 0; x < W; x += 5) c.fillRect(x, 0, 1.4, H); for (let y = 0; y < H; y += 5) c.fillRect(0, y, W, 1.4); c.globalAlpha = 1; this.bt.needsUpdate = true; this.need = true;
  }
  mount(el) { if (this.el.parentNode !== el) el.prepend(this.el); this.size() }
  size() { const p = this.el.parentNode; if (!p) return; const w = p.clientWidth, h = p.clientHeight; if (!w || !h) return; const d = Math.min(devicePixelRatio || 1, this.lite ? 1.75 : 2) * this.q; this.r.setPixelRatio(d); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.need = true; if (this.mode) this.view(this.mode, true) }
  /* camera places. 'score' always fits the whole court, whatever the shape of the space */
  view(mode, now) {
    this.mode = mode; const a = this.cam.aspect; let g;
    if (mode === 'hero') g = a > 1.15 ? { p: V(5.2, 2.7, 12.2), t: V(-1.9, 3.15, .4), f: 39 } : { p: V(3.0, 2.8, 14), t: V(-1.1, 3.1, .6), f: a > .7 ? 46 : 52 };
    else { const f = 30, dir = V(0, a > 1 ? 1.12 : 1.9, 1).normalize(), t = V(0, .3, 5.35), c = this.cam.clone(); c.fov = f; c.updateProjectionMatrix(); let lo = 5, hi = 60; const pts = [[-7.7, 0, 0], [7.7, 0, 0], [-7.7, 0, 11.1], [7.7, 0, 11.1], [0, 4.05, 1.1]].map(q => V(...q)); for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; c.position.copy(t).addScaledVector(dir, m); c.lookAt(t); c.updateMatrixWorld(); pts.every(q => { const n = q.clone().project(c); return Math.abs(n.x) < .985 && Math.abs(n.y) < .97 }) ? hi = m : lo = m } g = { p: t.clone().addScaledVector(dir, hi), t, f } }
    this.goal = g; if (now || !this.pose || this.still) { this.pose = { p: g.p.clone(), t: g.t.clone(), f: g.f }; this.mv = null } else this.mv = { p: this.pose.p.clone(), t: this.pose.t.clone(), f: this.pose.f, k: 0 };
    this.boardG.visible = this.mirror.children[1].visible = mode === 'hero'; { const h = mode === 'hero', m = this.floor.material; this.r.toneMappingExposure = h ? 1.12 : .92; this.back.intensity = h ? 260 : 0; m.envMapIntensity = h ? .9 : .2; m.opacity = h ? .9 : .98; m.clearcoat = h ? .75 : .06; m.roughness = h ? .46 : .75; this.s.fog.near = h ? 17 : 60; this.s.fog.far = h ? 42 : 140; this.stands.visible = true } this.need = true;
  }
  /* arrive from a courtside seat */
  fly() { const g = this.goal; this.mv = { p: V(5.4, 1.7, 13.4), t: V(-.4, 2.7, 1.4), f: 46, k: 0 }; this.pose = { p: this.mv.p.clone(), t: this.mv.t.clone(), f: 46 }; this.need = true }
  pick(cx, cy) { const b = this.el.getBoundingClientRect(), r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2((cx - b.left) / b.width * 2 - 1, 1 - (cy - b.top) / b.height * 2), this.cam); const h = r.ray.intersectPlane(new THREE.Plane(V(0, 1, 0), 0), V()); return h && Math.abs(h.x) <= 7.9 && h.z > -.6 && h.z < 11.5 ? { x: clamp(h.x, -7.4, 7.4), y: clamp(h.z, .1, 10.9) } : null }
  at(x, y, z = 0) { const n = V(x, z, y).project(this.cam), b = this.el; return { x: (n.x + 1) / 2 * b.clientWidth, y: (1 - n.y) / 2 * b.clientHeight } }
  mark(x, y, color, made = true, fresh) {
    const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false, toneMapped: false }), w = new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, depthWrite: false, toneMapped: false }), n = this.marks.children.length * 2;
    if (made) { const a = new THREE.Mesh(new THREE.CircleGeometry(.24, 32), w), b = new THREE.Mesh(new THREE.CircleGeometry(.19, 32), m); b.position.z = .002; g.add(a, b) } else for (const r of [.785, -.785]) { const a = new THREE.Mesh(new THREE.PlaneGeometry(.44, .11), w), b = new THREE.Mesh(new THREE.PlaneGeometry(.38, .06), m); a.rotation.z = b.rotation.z = r; b.position.z = .002; g.add(a, b) }
    g.children.forEach(c => c.renderOrder = -1 + (n + (c.material === m ? 1 : 0)) / 1000); g.rotation.x = -Math.PI / 2; g.position.set(x, .012 + this.marks.children.length * .0002, y); g.userData.k = fresh && !this.still ? 0 : 1; g.scale.setScalar(g.userData.k || .001); this.marks.add(g); this.need = true; return g;
  }
  drop(g) { if (g) { this.marks.remove(g); this.need = true } }
  clear() { this.marks.clear(); this.trails.clear(); this.flights = []; this.ball.visible = this.ball2.visible = false; this.need = true }
  /* throw the ball from a spot on the floor; done() runs when it reaches the hoop */
  shoot(x, y, color, made = true, done, name, ink) {
    const A = V(x, 2.05, y), side = made ? 0 : (x > 0 ? -1 : 1), E = V(RIM.x + side * .24, 3.05 + (made ? .02 : .1), RIM.z + (made ? 0 : .1)), D = Math.hypot(x, y - HOOP), top = Math.max(A.y, E.y) + .75 + D * .24, T = (.62 + D * .062) * (this.still ? .01 : 1);
    const h1 = Math.sqrt(top - A.y), h2 = Math.sqrt(top - E.y), um = h1 / (h1 + h2), pos = u => { const v = (u - um) * (h1 + h2); return V(A.x + (E.x - A.x) * u, top - v * v, A.z + (E.z - A.z) * u) };
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([...Array(25)].map((_, i) => pos(i / 24))), 64, .035, 8), line = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .95, depthWrite: false, toneMapped: false })); { const n = geo.attributes.position.count, C = new Float32Array(n * 4); for (let i = 0; i < n; i++) C.set([1, 1, 1, .25 + .75 * (Math.floor(i / 9) / 64) ** 1.3], i * 4); geo.setAttribute('color', new THREE.BufferAttribute(C, 4)); line.material.vertexColors = true } geo.setDrawRange(0, 0); this.trails.add(line);
    this.flights.forEach(f => { if (!f.hit) { f.hit = 1; f.done && f.done() } }); this.flights = this.flights.filter(f => f.line && f.hit); this.flights.push({ pos, T, t: 0, made, done, line, n: geo.index.count, side, ball: true, color, name, ink }); this.flights.slice(0, -1).forEach(f => f.ball = false); this.ball.visible = this.ball2.visible = true; this.need = true;
  }
  tick(dt) {
    this.t += dt; const b = this.ball; let on = this.need;
    if (this.mv) { const m = this.mv; m.k = Math.min(1, m.k + dt / 1.9); const e = m.k < .5 ? 4 * m.k ** 3 : 1 - (2 - 2 * m.k) ** 3 / 2; this.pose.p.lerpVectors(m.p, this.goal.p, e); this.pose.p.y += Math.sin(e * Math.PI) * 1.2; this.pose.t.lerpVectors(m.t, this.goal.t, e); this.pose.f = m.f + (this.goal.f - m.f) * e; if (m.k === 1) this.mv = null; on = true }
    for (const f of this.flights) {
      f.t += dt; on = true; const u = f.t / f.T;
      if (u < 1) { if (f.ball) { b.position.copy(f.pos(u)); b.rotation.x -= dt * 11 } f.line.geometry.setDrawRange(0, Math.floor(f.n * u / 48) * 48) }
      else {
        if (!f.hit) { f.hit = 1; f.t0 = f.t; if (f.made) { this.sw = 1; this.swT = 0; this.flash = 1; this.fc = f.color; this.ribbon(f.name || 'GOOD', f.color, f.ink); clearTimeout(this.rt); this.rt = setTimeout(() => this.ribbon('GAMESCORER'), 2600) } f.line.geometry.setDrawRange(0, f.n); f.done && f.done() }
        const s = f.t - f.t0; f.line.material.opacity = .95 * clamp(1 - s / 1.1) ** 1.4;
        if (f.ball) { // falls through the net and bounces away
          const fall = f.made ? Math.max(0, s * 1.0) : s; let y = f.made ? 3.05 - 1.6 * fall - 4.9 * fall * fall * .75 : 3.15 + 1.6 * s - 4.9 * s * s, t1 = f.made ? .72 : 1.0, z = RIM.z + (f.made ? s * .35 : s * 1.4), xx = f.made ? 0 : f.side * (.24 + s * 1.3);
          if (s > t1) { const q = s - t1, p = .62, n = Math.floor(q / p), v = (q % p) / p; y = RB + 4 * v * (1 - v) * .75 * .45 ** n } b.position.set(xx, Math.max(RB, y), z); b.rotation.x += dt * 4;
          const out = clamp((s - 1.7) / .3); b.scale.setScalar(Math.max(.001, 1 - out)); if (out >= 1) { f.gone = true; b.visible = false; b.scale.setScalar(1) }
        } else if (s > 1.2) f.gone = true;
      }
    }
    this.flights = this.flights.filter(f => { if (f.gone) { this.trails.remove(f.line); f.line.geometry.dispose() } return !f.gone });
    if (this.sw > .01) { this.swT += dt; this.sw = Math.exp(-this.swT * 3.4); this.weave(this.sw, this.swT); on = true } else if (this.sw) { this.sw = 0; this.weave(0, 0); on = true }
    if (this.flash > .01) { this.flash *= Math.exp(-dt * 2.4); this.led.color.set('#3a0b0b').lerp(new THREE.Color(this.fc || '#fff'), this.flash); this.ring.color.set('#d8232a').lerp(new THREE.Color(this.fc || '#fff'), clamp(this.flash * 1.5)); on = true }
    for (const m of this.marks.children) if (m.userData.k < 1) { m.userData.k = Math.min(1, m.userData.k + dt / .38); const k = m.userData.k - 1; m.scale.setScalar(Math.max(.001, 1 + 2.7 * k * k * k + 1.7 * k * k)); on = true }
    const sway = this.mode === 'hero' && !this.still; if (sway) on = true; if (!on) return false; this.need = false;
    this.ball2.position.copy(b.position); this.ball2.rotation.copy(b.rotation); this.ball2.scale.copy(b.scale); this.ball2.visible = b.visible;
    const c = this.cam, P = this.pose; c.position.copy(P.p); if (sway) { c.position.x += Math.sin(this.t * .16) * .55 + (this.mx || 0) * .5; c.position.y += Math.sin(this.t * .21) * .12 - (this.my || 0) * .2 } if (Math.abs(c.fov - P.f) > .001) { c.fov = P.f; c.updateProjectionMatrix() } c.lookAt(P.t); this.r.render(this.s, c); return true;
  }
}
