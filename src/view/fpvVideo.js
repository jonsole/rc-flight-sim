// What the FPV goggles show: the finished picture, copied back off the screen
// and drawn again the way each video system would deliver it over the link
// (src/sim/videoLink.js).
//
//   analog  coarse (240 lines) even close by, colour smeared; grain, then black
//           and white sparkles, then lines that tear and roll, then snow
//   dji     sharp; then soft and blocky as the bit rate falls; bands that
//           stick on an older picture; then it freezes
//   walksnail  like dji, but a little soft at its best, and its bands stick and
//           smear for longer before it freezes
//   hdzero  720 lines that shimmer a little even close by; then fine detail
//           goes and coloured pixels sprinkle over it, more and more; then nothing
//
// (Copying keeps the screen's own smoothing and colours, and costs nothing
// in the other views, which never come here.)

import {
  FramebufferTexture, LinearFilter, Mesh, NoColorSpace, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2,
} from 'three';
import { VIDEO_SYSTEMS } from '../sim/videoLink.js';

const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How strongly each effect shows (0..1) at a signal to noise ratio, dB. */
export const EFFECTS = {
  analog: (snr) => ({
    grain: 0.13 + 0.42 * smooth(30, 8, snr),
    sparkle: smooth(15, 2, snr) ** 1.5,
    fade: smooth(14, 5, snr), // of the colour
    tear: smooth(9, 0, snr),
    gone: smooth(6, -3, snr),
  }),
  dji: (snr) => ({
    grain: 0, sparkle: smooth(7, 2, snr), fade: smooth(14, 4, snr), tear: 0, gone: 0,
  }),
  walksnail: (snr) => ({
    // (Compressed harder: never quite as crisp as DJI.)
    grain: 0, sparkle: 0.9 * smooth(12, 2, snr) ** 1.3, fade: 0.14 + 0.86 * smooth(17, 4, snr), tear: 0, gone: 0,
  }),
  hdzero: (snr) => ({
    // (Never quite clean: it shimmers and drops the odd pixel right beside you.)
    grain: 0.42 + 0.58 * smooth(20, 3, snr), sparkle: 0.002 + 0.998 * smooth(10, 0, snr) ** 1.5, fade: smooth(14, 4, snr), tear: smooth(5, 0, snr), gone: 0,
  }),
};

const COMMON = /* glsl */ `
precision highp float;
uniform sampler2D uPic;
uniform sampler2D uHeld;
uniform vec2 uSeed;   // (new every frame)
uniform float uSlow;  // (new a few times a second)
uniform float uGrain, uSparkle, uFade, uTear, uGone, uRoll;
varying vec2 vUv;
float h21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 h23(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
float wave(float x) { // smooth noise along the lines
  float i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(h21(vec2(i, uSeed.x)), h21(vec2(i + 1.0, uSeed.x)), f);
}
vec3 pic(vec2 uv) { return texture2D(uPic, uv).rgb; }
`;

const BODY = {
  analog: /* glsl */ `
  // What a camera's composite signal really carries: about 380 points along
  // each of 240 lines, whatever the screen.
  const vec2 LINES = vec2(380.0, 240.0);
  const vec3 LUMA = vec3(0.299, 0.587, 0.114);
  vec3 along(vec2 uv) { // one line, smeared along itself
    float d = 0.62 / LINES.x;
    return 0.32 * pic(uv) + 0.23 * (pic(uv - vec2(d, 0.0)) + pic(uv + vec2(d, 0.0))) + 0.11 * (pic(uv - vec2(2.0 * d, 0.0)) + pic(uv + vec2(2.0 * d, 0.0)));
  }
  void main() {
    vec2 uv = vUv;
    // Losing the sync: lines slip sideways, and the picture rolls.
    uv.y = fract(uv.y + uRoll);
    float line = floor(uv.y * LINES.y);
    float slip = wave(line / 18.0) - 0.5;
    uv.x += uTear * (0.35 * slip * slip * slip * 4.0 + 0.012 * (h21(vec2(line, uSeed.y)) - 0.5));
    uv.x += 0.0012 * (h21(vec2(line, uSeed.x)) - 0.5);
    float inside = step(0.0, uv.x) * step(uv.x, 1.0);
    // Each line is one row of the picture, blurred into the next by the goggles.
    float at = uv.y * LINES.y - 0.5;
    float row = floor(at), part = smoothstep(0.15, 0.85, at - row);
    vec3 b = mix(along(vec2(uv.x, (row + 0.5) / LINES.y)), along(vec2(uv.x, (row + 1.5) / LINES.y)), part);
    float y = dot(b, LUMA);
    // Colour is far softer again, and lands a little late.
    vec2 px = vec2(1.0 / LINES.x, 0.0);
    vec2 cv = vec2(uv.x, (floor(uv.y * LINES.y * 0.5) + 0.5) / (LINES.y * 0.5));
    vec3 before = pic(cv - px * 7.0), near = pic(cv - px * 3.0);
    vec3 wide = 0.25 * (before + near + b + pic(cv + px * 2.0));
    vec3 chroma = wide - dot(wide, LUMA);
    // The camera's sharpening: a halo beside every edge.
    y += 0.4 * (y - 0.5 * dot(near + pic(cv + px * 3.0), LUMA)) * 0.6;
    // Little range: skies burn out, shadows block up.
    y = y * 1.14 - 0.035;
    // Its reflection off something, late.
    y += 0.10 * uFade * (dot(pic(uv - vec2(0.018, 0.0)), LUMA) - 0.4);
    vec2 cell = floor(uv * LINES);
    float n = h21(cell + uSeed * 91.0) - 0.5;
    y += uGrain * n * 0.55;
    chroma += (h23(floor(uv * LINES * vec2(0.16, 0.5)) + uSeed * 57.0) - 0.5) * uGrain * 0.22 * (1.0 - uFade * 0.6);
    // Sparkles: short dashes along the lines, white or black, with a tail.
    float run = uv.x * 46.0 + h21(vec2(line, uSeed.x + 3.0)) * 46.0;
    vec2 dash = vec2(floor(run), line);
    float hit = h21(dash + uSeed * 23.0);
    float tail = max(0.0, 1.0 - fract(run) * (1.5 + 9.0 * h21(dash + 7.7)));
    y = mix(y, step(0.35, h21(dash + 3.1)), step(1.0 - 0.75 * uSparkle, hit) * tail);
    vec3 col = min(y, 1.0) * vec3(0.95) + 0.035 + chroma * 0.9 * (1.0 - uFade);
    // Snow.
    float snow = h21(cell + uSeed * 37.0 + 5.0);
    snow = 0.08 + 0.75 * snow * snow + 0.12 * (wave(line / 40.0) - 0.5);
    col = mix(col, vec3(snow), max(uGone, uTear * (1.0 - inside)));
    col *= 0.95 + 0.05 * step(0.5, fract(vUv.y * LINES.y));
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }`,
  dji: /* glsl */ `
  const vec2 GRID = vec2(80.0, 45.0); // 16 px blocks of 1280 x 720
  void main() {
    vec2 block = floor(vUv * GRID);
    vec2 uv = vUv;
    vec2 px = 1.0 / vec2(1280.0, 720.0);
    // Few bits: fine detail smears, within each block (so their edges show),
    // and here and there a block is left with next to none.
    vec2 lo = block / GRID + px, hi = (block + 1.0) / GRID - px;
    float pick = h21(block + 11.0 * uSlow);
    float r = uFade * (pick < uFade * 0.12 ? 14.0 : 3.0 + 3.0 * pick);
    vec3 sharp = pic(uv);
    vec3 low = 0.2 * sharp;
    low += 0.1 * (pic(clamp(uv + px * vec2(r, 0.0), lo, hi)) + pic(clamp(uv - px * vec2(r, 0.0), lo, hi)) + pic(clamp(uv + px * vec2(0.0, r), lo, hi)) + pic(clamp(uv - px * vec2(0.0, r), lo, hi)));
    low += 0.1 * (pic(clamp(uv + px * r * 0.6, lo, hi)) + pic(clamp(uv - px * r * 0.6, lo, hi)) + pic(clamp(uv + px * vec2(r, -r) * 0.6, lo, hi)) + pic(clamp(uv + px * vec2(-r, r) * 0.6, lo, hi)));
    vec3 col = mix(sharp, low, smoothstep(0.0, 0.25, uFade));
    // (Colours in fewer steps.)
    float steps = mix(255.0, 28.0, uFade * uFade);
    col = floor(col * steps + 0.5) / steps;
    // Lost packets: from somewhere along a row of blocks, the old picture stays.
    float row = floor(block.y / 2.0);
    float bad = step(1.0 - 0.8 * uSparkle, h21(vec2(row, uSlow * 13.0)));
    float from = h21(vec2(row + 40.0, uSlow * 17.0)) * GRID.x * 0.8;
    float len = (0.2 + h21(vec2(row + 80.0, uSlow * 19.0))) * GRID.x;
    bad *= step(from, block.x) * step(block.x, from + len);
    vec3 off = h23(block + uSlow * 7.0) - 0.5;
    vec3 held = texture2D(uHeld, uv + off.xy * px * 40.0 * step(0.75, off.z + 0.5)).rgb;
    col = mix(col, held, bad);
    gl_FragColor = vec4(mix(col, vec3(0.015), uGone), 1.0);
  }`,
  hdzero: /* glsl */ `
  const vec2 SIZE = vec2(1280.0, 720.0);
  void main() {
    vec2 uv = vUv;
    // Groups of lines arrive shifted when it can hardly find them.
    float band = floor(uv.y * 90.0);
    uv.x = fract(uv.x + uTear * step(0.72, h21(vec2(band, uSeed.x))) * (h21(vec2(band, uSeed.y)) - 0.5) * 0.12);
    vec2 px = 1.0 / SIZE;
    // 720 lines and no more, a little soft, edges sharpened by the camera.
    vec2 mid = (floor(uv * SIZE) + 0.5) * px;
    vec3 sharp = 0.4 * pic(mid) + 0.15 * (pic(mid + px * vec2(1.0, 0.0)) + pic(mid - px * vec2(1.0, 0.0)) + pic(mid + px * vec2(0.0, 1.0)) + pic(mid - px * vec2(0.0, 1.0)));
    // Colour is coarser than brightness, and a bit washed out.
    vec2 b4 = (floor(uv * SIZE / 6.0) + 0.5) * 6.0 * px;
    vec3 tint = 0.5 * (pic(b4 + px * 1.5) + pic(b4 - px * 1.5));
    const vec3 LUMA = vec3(0.299, 0.587, 0.114);
    float lum = dot(sharp, LUMA);
    sharp = vec3(lum) + 0.88 * mix(sharp - lum, tint - dot(tint, LUMA), 0.7);
    // The coarse picture gets through when the fine detail doesn't.
    vec2 b8 = (floor(uv * SIZE / 8.0) + 0.5) * 8.0 * px;
    vec3 coarse = 0.4 * pic(uv) + 0.15 * (pic(b8 + px * 3.0) + pic(b8 - px * 3.0) + pic(b8 + px * vec2(3.0, -3.0)) + pic(b8 + px * vec2(-3.0, 3.0)));
    vec3 col = mix(sharp, coarse, uFade * 0.85);
    // Coloured pixels: fine, all over, and more where there is detail.
    vec2 cell = floor(uv * SIZE / 2.0);
    vec3 n = h23(cell + uSeed * 71.0) - 0.5;
    n = mix(vec3(n.x), n, 0.45);
    float detail = min(1.0, length(sharp - coarse) * 5.0);
    col += n * uGrain * (0.16 + 0.35 * detail);
    // Dropped ones: dots and short dashes of the wrong colour.
    vec2 dot2 = floor(uv * SIZE / vec2(h21(vec2(band, uSeed.y + 9.0)) > 0.6 ? 14.0 : 4.0, 2.0));
    float hit = h21(dot2 + uSeed * 43.0);
    vec3 wrong = h23(dot2 + uSeed * 29.0);
    wrong = mix(vec3(wrong.x), wrong, 0.6);
    col = mix(col, wrong, step(1.0 - 0.42 * uSparkle, hit) * 0.8);
    // Nothing left: near black, with a few specks.
    vec3 none = vec3(0.02) + 0.05 * step(0.995, h21(cell + uSeed * 13.0));
    gl_FragColor = vec4(clamp(mix(col, none, uGone), 0.0, 1.0), 1.0);
  }`,
};

BODY.walksnail = BODY.dji; // (the same sort of compressed video)

export class FpvVideo {
  constructor() {
    this.scene = new Scene();
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.materials = {};
    this.quad = new Mesh(new PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.size = new Vector2();
    this.pic = null; // this frame (or the frozen one)
    this.held = null; // one a little older (the stuck bands)
    this.roll = 0;
    this.slow = 0;
    this.slowFor = 0;
    this.heldFor = 0;
  }

  #texture(old) {
    if (old && old.image.width === this.size.x && old.image.height === this.size.y) return old;
    old?.dispose();
    const t = new FramebufferTexture(this.size.x, this.size.y);
    t.minFilter = t.magFilter = LinearFilter;
    t.colorSpace = NoColorSpace; // (the screen's own values, passed straight on)
    t.generateMipmaps = false;
    t.fresh = true;
    return t;
  }

  #material(key) {
    return (this.materials[key] ??= new ShaderMaterial({
      uniforms: Object.fromEntries(['uPic', 'uHeld', 'uSlow', 'uGrain', 'uSparkle', 'uFade', 'uTear', 'uGone', 'uRoll'].map((k) => [k, { value: k === 'uPic' || k === 'uHeld' ? null : 0 }])
        .concat([['uSeed', { value: new Vector2() }]])),
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: COMMON + BODY[key],
      depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    }));
  }

  /** Is the goggles' picture stuck? (Then the scene needn't be drawn.) */
  stuck(link) {
    return link.frozen && this.pic != null && !this.pic.fresh;
  }

  /** Call when not in FPV: gives the textures back. */
  release() {
    this.pic?.dispose();
    this.held?.dispose();
    this.pic = this.held = null;
  }

  /** After the scene is drawn: what comes out of the goggles. */
  draw(renderer, link, dt) {
    const key = Object.keys(BODY).find((k) => VIDEO_SYSTEMS[k] === link.system);
    if (!key) return;
    renderer.getDrawingBufferSize(this.size);
    const stuck = this.stuck(link);
    const { codec } = link.system;
    if (!stuck) {
      this.pic = this.#texture(this.pic);
      renderer.copyFramebufferToTexture(this.pic);
      this.pic.fresh = false;
      if (codec) {
        this.held = this.#texture(this.held);
        this.heldFor += dt;
        if (this.held.fresh || this.heldFor > 0.5) {
          renderer.copyFramebufferToTexture(this.held);
          this.held.fresh = false;
          this.heldFor = 0;
        }
      }
    }
    const m = this.#material(key);
    const u = m.uniforms;
    const e = EFFECTS[key](link.snr);
    u.uPic.value = this.pic;
    u.uHeld.value = this.held;
    if (!(stuck && codec)) u.uSeed.value.set(1 + Math.random() * 97, 1 + Math.random() * 97);
    if ((this.slowFor += dt) > 0.15 && !stuck) {
      this.slowFor = 0;
      this.slow = 1 + Math.floor(Math.random() * 97);
    }
    u.uSlow.value = this.slow;
    if (!(stuck && codec)) {
      u.uGrain.value = e.grain;
      u.uSparkle.value = e.sparkle;
      u.uFade.value = e.fade;
      u.uTear.value = e.tear;
    }
    u.uGone.value = link.noPicture ? 1 : e.gone;
    // Rolls while the sync is lost, and settles back when it's found.
    this.roll = e.tear > 0.75 ? (this.roll + dt * 1.3 * e.tear) % 1 : this.roll * Math.exp(-dt * 12);
    u.uRoll.value = this.roll;
    this.quad.material = m;
    renderer.render(this.scene, this.camera);
  }
}
