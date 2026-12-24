import { useEffect, useRef } from 'react'

// Animated smoke behind the page, the same effect the other habiff.si pages
// draw behind their hero (same shader, same pointer trail, same drift speed),
// tinted to Rume's solar orange. Plain WebGL, no three.js, so it adds ~3 KB.
// Reduced motion: draw one static frame with no pointer tracking or RAF loop.
// If WebGL is unavailable the static backdrop shows alone.

const TRAIL_N = 6
const TINT = '#ff8a3d'
const SHADOW = '#1a1426'

const VERT = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`

const FRAG = `
precision highp float;
uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uMouse;
uniform vec2 uVel;
uniform vec3 uTrail[${TRAIL_N}];
uniform vec3 uTint;
uniform vec3 uShadow;
uniform float uMotion;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = r * p * 2.03 + 11.7; a *= 0.5; }
  return v * 1.14;
}
// three.js ACES filmic, as the other pages' post-processing applies it.
vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 aces(vec3 color) {
  const mat3 ACESInputMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 ACESOutputMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color *= 1.0 / 0.6;
  color = ACESInputMat * color;
  color = RRTAndODTFit(color);
  color = ACESOutputMat * color;
  return clamp(color, 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution.xy;
  vec2 asp = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 p = (uv - 0.5) * asp * 2.2;
  float t = uTime;

  vec2 warp = vec2(0.0);
  float glow = 0.0;
  for (int i = 0; i < ${TRAIL_N}; i++) {
    vec3 tr = uTrail[i];
    vec2 d = (uv - tr.xy) * asp * 2.2;
    float fall = exp(-dot(d, d) * 3.2) * tr.z;
    float ang = fall * 1.6 * uMotion;
    mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
    warp += (rot * d - d) + uVel * fall * 0.35 * uMotion;
    glow += fall;
  }
  vec2 dm = (uv - uMouse) * asp * 2.2;
  warp += uVel * exp(-dot(dm, dm) * 2.0) * 0.25 * uMotion;

  vec2 q = p + warp;
  vec2 w1 = vec2(fbm(q + vec2(0.0, t * 0.05)), fbm(q + vec2(5.2, -t * 0.04)));
  vec2 w2 = vec2(fbm(q + 2.4 * w1 + vec2(1.7, 9.2) + t * 0.03), fbm(q + 2.4 * w1 + vec2(8.3, 2.8) - t * 0.025));
  float f = fbm(q + 2.8 * w2);
  float smoke = smoothstep(0.32, 0.82, f);
  float wisps = smoothstep(0.5, 0.95, fbm(q * 1.9 + w2 * 1.5 - t * 0.02));

  float density = smoke * 0.75 + wisps * 0.35;
  float alpha = clamp(density * 0.50, 0.0, 0.50);
  vec3 deep = mix(uShadow, uTint, 0.62);
  vec3 col = mix(uShadow, deep, smoothstep(0.30, 0.95, f) * 0.9 + wisps * 0.2);
  col += deep * glow * 0.32;
  alpha = clamp(alpha + glow * 0.12 * smoke, 0.0, 0.58);

  float vig = smoothstep(1.25, 0.35, length((uv - 0.5) * asp));
  alpha *= mix(0.55, 1.0, vig);

  col *= 0.62;

  float portrait = step(uResolution.x, uResolution.y * 0.95);
  vec2 focusC = mix(vec2(0.70, 0.50), vec2(0.50, 0.46), portrait);
  vec2 fd = (uv - focusC) * asp;
  fd.x *= mix(0.85, 1.0, portrait);
  float pocket = 1.0 - smoothstep(0.10, 0.62, length(fd));
  col *= 1.0 - 0.35 * pocket;
  alpha *= 1.0 - 0.18 * pocket;

  col = toSRGB(aces(col));
  col += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col * alpha, alpha);
}
`

function hexToLinear(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return [c[0], c[1], c[2]]
}

const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt))
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export function SmokeField() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'high-performance' })
    if (!gl) return

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return
    gl.useProgram(prog)

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'position')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

    const u = (name: string) => gl.getUniformLocation(prog, name)
    const uTime = u('uTime')
    const uRes = u('uResolution')
    const uMouse = u('uMouse')
    const uVel = u('uVel')
    const uTrail = u('uTrail')
    gl.uniform3fv(u('uTint'), hexToLinear(TINT))
    gl.uniform3fv(u('uShadow'), hexToLinear(SHADOW))

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reduced = motionQuery.matches
    gl.uniform1f(u('uMotion'), reduced ? 0.25 : 1)
    gl.clearColor(0, 0, 0, 0)

    const target = { x: 0.5, y: 0.5, seen: false }
    const onMove = (e: PointerEvent) => {
      target.x = e.clientX / window.innerWidth
      target.y = 1 - e.clientY / window.innerHeight
      target.seen = true
    }

    const mouse = { x: 0.5, y: 0.5 }
    const vel = { x: 0, y: 0 }
    const trail = Array.from({ length: TRAIL_N }, () => ({ x: 0.5, y: 0.5, s: 0 }))
    const trailData = new Float32Array(TRAIL_N * 3)
    let time = 0
    let last = performance.now()
    let raf = 0

    const draw = () => {
      for (let i = 0; i < TRAIL_N; i++) trailData.set([trail[i].x, trail[i].y, trail[i].s], i * 3)
      gl.uniform1f(uTime, time)
      gl.uniform2f(uMouse, mouse.x, mouse.y)
      gl.uniform2f(uVel, vel.x, vel.y)
      gl.uniform3fv(uTrail, trailData)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }

    const resetStatic = () => {
      time = 0
      mouse.x = 0.5
      mouse.y = 0.5
      vel.x = 0
      vel.y = 0
      target.x = 0.5
      target.y = 0.5
      target.seen = false
      for (const point of trail) {
        point.x = 0.5
        point.y = 0.5
        point.s = 0
      }
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      gl.viewport(0, 0, w, h)
      gl.uniform2f(uRes, w, h)
      if (reduced) draw()
    }

    const frame = (now: number) => {
      raf = 0
      if (reduced) return
      raf = requestAnimationFrame(frame)
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      time += dt

      const px = mouse.x
      const py = mouse.y
      mouse.x = damp(mouse.x, target.x, 30, dt)
      mouse.y = damp(mouse.y, target.y, 30, dt)
      const vx = (mouse.x - px) / Math.max(dt, 0.001)
      const vy = (mouse.y - py) / Math.max(dt, 0.001)
      vel.x = damp(vel.x, clamp(vx, -3, 3), 4, dt)
      vel.y = damp(vel.y, clamp(vy, -3, 3), 4, dt)
      const speed = Math.min(1, Math.hypot(vx, vy) * 0.9)
      trail[0].x = mouse.x
      trail[0].y = mouse.y
      trail[0].s = damp(trail[0].s, target.seen ? 0.35 + speed * 0.65 : 0, 3, dt)
      for (let i = 1; i < TRAIL_N; i++) {
        trail[i].x = damp(trail[i].x, trail[i - 1].x, 7, dt)
        trail[i].y = damp(trail[i].y, trail[i - 1].y, 7, dt)
        trail[i].s = damp(trail[i].s, trail[i - 1].s * 0.82, 2.2, dt)
      }
      draw()
    }

    const start = () => {
      if (raf || reduced || document.hidden) return
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }
    const onMotionChange = () => {
      reduced = motionQuery.matches
      gl.uniform1f(u('uMotion'), reduced ? 0.25 : 1)
      if (reduced) {
        stop()
        window.removeEventListener('pointermove', onMove)
        resetStatic()
        draw()
      } else {
        window.addEventListener('pointermove', onMove, { passive: true })
        start()
      }
    }
    const onVisibility = () => (document.hidden ? stop() : start())
    const onLost = (e: Event) => {
      e.preventDefault()
      stop()
    }

    resize()
    resetStatic()
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVisibility)
    motionQuery.addEventListener('change', onMotionChange)
    canvas.addEventListener('webglcontextlost', onLost)
    if (reduced) draw()
    else {
      window.addEventListener('pointermove', onMove, { passive: true })
      start()
    }

    return () => {
      stop()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('visibilitychange', onVisibility)
      motionQuery.removeEventListener('change', onMotionChange)
      canvas.removeEventListener('webglcontextlost', onLost)
      gl.deleteBuffer(buf)
      gl.deleteProgram(prog)
    }
  }, [])

  return <canvas ref={ref} aria-hidden="true" className="smoke-field" />
}
