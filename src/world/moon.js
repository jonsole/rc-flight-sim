// The Moon as it is: where it stands over a field, how much of it is lit and
// which way round, and how bright that makes the night.
//
// Its place comes from the largest terms of the lunar theory (Meeus,
// "Astronomical Algorithms", chapter 47), good to a few hundredths of a degree,
// as seen from the field and not from the middle of the Earth (up to a degree
// different). Directions are in the sky's own frame (nightSky.js).
import { AdditiveBlending, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace, Texture, TextureLoader, Vector3 } from 'three';
import { fromEcliptic, sunAt } from './nightSky.js';

const deg = Math.PI / 180;
const AU = 149597870.7; // km

// [D, M, M', F, longitude (sine, millionths of a degree), distance (cosine, m)]
const LONGITUDE = [
  [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968], [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149], [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733], [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0], [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210],
];
const HEIGHT = [
  [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237], [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271], [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198], [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822],
];

/** Where the Moon is from the middle of the Earth (km, the sky's frame). */
export function moonFromEarth(jd) {
  const t = (jd - 2451545) / 36525;
  const D = (297.8501921 + 445267.1114034 * t) * deg;
  const M = (357.5291092 + 35999.0502909 * t) * deg;
  const A = (134.9633964 + 477198.8675055 * t) * deg;
  const F = (93.272095 + 483202.0175233 * t) * deg;
  let lon = 218.3164477 + 481267.88123421 * t;
  let lat = 0;
  let r = 385000.56;
  for (const [d, m, a, f, s, c] of LONGITUDE) {
    const x = d * D + m * M + a * A + f * F;
    lon += s * 1e-6 * Math.sin(x);
    r += c * 1e-3 * Math.cos(x);
  }
  for (const [d, m, a, f, s] of HEIGHT) lat += s * 1e-6 * Math.sin(d * D + m * M + a * A + f * F);
  const l = (lon - 1.39697 * t) * deg; // (from the equinox of the day to 2000's)
  const b = lat * deg;
  return fromEcliptic([Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)]).map((v) => v * r);
}

/**
 * The Moon from a field whose zenith is `up` (the sky's frame):
 * { dir, sun (the way to the sun from the Moon), lit (0 new to 1 full), light
 * (how much light it gives: 1 when full, as the eye judges it), waxing }
 */
export function moonAt(jd, up = [0, 0, 0]) {
  const c = moonFromEarth(jd);
  const p = c.map((v, i) => v - 6378 * up[i]);
  const far = Math.hypot(...p);
  const dir = p.map((v) => v / far);
  const s = sunAt(jd).map((v, i) => v * AU - c[i]);
  const sun = s.map((v) => v / Math.hypot(...s));
  const cos = -(sun[0] * dir[0] + sun[1] * dir[1] + sun[2] * dir[2]);
  const angle = Math.acos(Math.max(-1, Math.min(1, cos))) / deg;
  // (Half a moon gives not half but a tenth of a full one's light; to eyes
  // used to the dark it looks like a third.)
  const light = Math.sqrt(10 ** (-0.4 * (0.026 * angle + 4e-9 * angle ** 4)));
  const sd = sunAt(jd);
  const waxing = sd[0] * c[1] - sd[1] * c[0] > 0; // (east of the sun)
  return { dir, sun, lit: (1 + cos) / 2, light, waxing };
}

/** The Moon's phase that night as a little picture. */
export function phaseSign(jd) {
  const { lit, waxing } = moonAt(jd);
  if (lit < 0.03) return '🌑';
  if (lit > 0.97) return '🌕';
  const i = lit < 0.35 ? 0 : lit < 0.65 ? 1 : 2;
  return waxing ? ['🌒', '🌓', '🌔'][i] : ['🌘', '🌗', '🌖'][i];
}

// Its disc is drawn twice as wide as life (0.52°), like the sun's.
const RADIUS = 0.5 * deg;
const REACH = 5; // the glow round it, in radii

export class MoonView {
  constructor() {
    this.uniforms = {
      dir: { value: new Vector3(0, -1, 0) },
      north: { value: new Vector3(0, 1, 0) },
      sun: { value: new Vector3(0, 1, 0) },
      face: { value: new Texture() },
      ready: { value: 0 },
      dark: { value: 0 }, // how dark the sky is, 0-1
      glow: { value: 0 },
      clear: { value: 1 },
    };
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      // Its light adds to the sky's: by day and at dusk its dark part looks like
      // the sky round it. (The stars behind it hide themselves: nightSky.js.)
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform vec3 dir, north;
        varying vec2 at;
        varying vec3 right, up;
        void main() {
          up = normalize(north - dot(north, dir) * dir);
          right = cross(dir, up);
          at = position.xy * ${REACH.toFixed(1)};
          vec3 d = dir + (right * at.x + up * at.y) * ${Math.tan(RADIUS).toFixed(6)};
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
          gl_Position.z = gl_Position.w; // (behind everything)
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 dir, sun;
        uniform sampler2D face;
        uniform float ready, dark, glow, clear;
        varying vec2 at;
        varying vec3 right, up;
        void main() {
          float r = length(at);
          float edge = fwidth(r);
          float disc = 1.0 - smoothstep(1.0 - edge, 1.0 + 0.2 * edge, r);
          vec2 p = at / max(1.0, r * 1.001);
          float z = sqrt(max(0.0, 1.0 - dot(p, p)));
          vec3 n = p.x * right + p.y * up - z * dir;
          // Moon dust: as bright at the edge as in the middle when it's full.
          float in0 = max(0.0, dot(n, sun));
          float lit = min(1.3, 2.0 * in0 / (in0 + z + 0.02));
          vec2 uv = vec2(0.5 + atan(p.x, z) / 3.14159265, 0.5 + asin(clamp(p.y, -1.0, 1.0)) / 3.14159265);
          vec3 rock = mix(vec3(0.5), texture2D(face, uv).rgb, ready);
          vec3 c = rock * (lit * mix(0.8, 2.1, dark) + 0.02 * dark) * disc; // (and earthshine)
          // Yellower, and dimmer, the lower it is.
          float air = 1.0 / (max(dir.y, 0.0) + 0.06) - 0.94;
          vec3 through = exp(-air * vec3(0.012, 0.035, 0.075));
          float halo = max(0.0, 1.0 - r / ${REACH.toFixed(1)});
          c += vec3(0.75, 0.85, 1.0) * glow * dark * 0.035 * halo * halo * halo;
          gl_FragColor = vec4(c * through * clear, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(2, 2), material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** @param {object} o { dir, north, sun (Vector3s, the game's axes), dark, glow } */
  set({ dir, north, sun, dark, glow }) {
    const u = this.uniforms;
    u.dir.value.copy(dir);
    u.north.value.copy(north);
    u.sun.value.copy(sun);
    u.dark.value = dark;
    u.glow.value = glow;
    this.mesh.visible = dir.y > -0.03;
    if (this.mesh.visible) this.#load();
  }

  #load() {
    this.loading ??= new TextureLoader().loadAsync(new URL('./moonFace.jpg', import.meta.url).href).then((t) => {
      t.colorSpace = SRGBColorSpace;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      this.uniforms.face.value = t;
      this.uniforms.ready.value = 1;
    }).catch(() => { this.loading = null; }); // (try again next time)
  }
}
