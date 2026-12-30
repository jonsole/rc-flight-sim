// The night sky as it is: where the stars, the planets and the Milky Way are
// for a place, a date and a time.
//
// Everything is first a direction in the sky's own frame (J2000: x towards
// right ascension 0, y towards 6 h, z to the north celestial pole), and one
// matrix (skyMatrix) turns that whole sky to the horizon. The stars are the
// Yale Bright Star Catalogue's (tools/bake_stars.py); the planets are worked out
// from their orbits here.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, Matrix3, Points, ShaderMaterial, TextureLoader, Texture, LinearFilter, RepeatWrapping, Vector3,
} from 'three';
import { isBST } from './sun.js';

const deg = Math.PI / 180;

/** Julian day for a day of the year (1-366) and hours (universal time; may run over either way). */
export function julianDay(year, day, hours) {
  return Date.UTC(year, 0, 1) / 86400000 + 2440587.5 + (day - 1) + hours / 24;
}

/** Universal time (hours) for the field's clock: `zone` is how far ahead its clocks are in winter. */
export const universalTime = (clock, day, zone = 0, year = undefined) => clock - zone - (isBST(day, year) ? 1 : 0);

/** Greenwich mean sidereal time (degrees): which right ascension is due south at longitude 0. */
export function siderealTime(jd) {
  const t = (jd - 2451545) / 36525;
  return (((280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * t * t) % 360) + 360) % 360;
}

/** Row-major 3x3 products. */
const times = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
const aboutZ = (a) => [Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1];
const aboutY = (a) => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];

/** The Earth's axis has swung round since 2000 (a third of a degree by 2027). */
function precession(jd) {
  const t = (jd - 2451545) / 36525;
  const s = deg / 3600;
  return times(aboutZ(-(2306.2181 * t + 1.09468 * t * t) * s), times(aboutY((2004.3109 * t - 0.42665 * t * t) * s), aboutZ(-(2306.2181 * t + 0.30188 * t * t) * s)));
}

/**
 * The matrix (row-major, 9 numbers) from the sky's frame to the game's: x
 * east, y up, z south. `trueNorth`: the bearing of true north on the field's
 * map (degrees), whose own north can be a little off it.
 */
export function skyMatrix(jd, lat, lon, trueNorth = 0) {
  const lst = (siderealTime(jd) + lon) * deg;
  const [s, c] = [Math.sin(lat * deg), Math.cos(lat * deg)];
  const [sl, cl] = [Math.sin(lst), Math.cos(lst)];
  // East, up and north, for a direction with the equator and equinox of the day.
  const east = [-sl, cl, 0];
  const up = [c * cl, c * sl, s];
  const north = [-s * cl, -s * sl, c];
  const [st, ct] = [Math.sin(trueNorth * deg), Math.cos(trueNorth * deg)];
  const x = east.map((e, i) => e * ct + north[i] * st);
  const z = east.map((e, i) => e * st - north[i] * ct);
  return times([...x, ...up, ...z], precession(jd));
}

/** A direction in the sky's frame from right ascension and declination (degrees). */
export const skyDirection = (ra, dec) => [Math.cos(dec * deg) * Math.cos(ra * deg), Math.cos(dec * deg) * Math.sin(ra * deg), Math.sin(dec * deg)];

/** Turned by a matrix from skyMatrix. */
export const turned = (m, [x, y, z]) => [0, 3, 6].map((r) => m[r] * x + m[r + 1] * y + m[r + 2] * z);

// The planets' orbits (E. M. Standish, JPL: "Keplerian elements for approximate
// positions of the major planets", good to a few arcminutes 1800-2050): size
// (au), eccentricity, tilt, mean longitude, perihelion and node (degrees), and
// how each changes in a century.
const ORBITS = {
  Mercury: [[0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  Venus: [[0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255], [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418]],
  Earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]],
  Mars: [[1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  Jupiter: [[5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  Saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
};
// How bright each is (magnitude at 1 au from both, and with the angle i, in
// degrees, between the sun and us as seen from it), and its colour (as B-V).
const LOOKS = {
  Mercury: [(i) => -0.42 + 0.038 * i - 0.000273 * i * i + 0.000002 * i ** 3, 0.95],
  Venus: [(i) => -4.4 + 0.0009 * i + 0.000239 * i * i - 0.00000065 * i ** 3, 0.8],
  Mars: [(i) => -1.52 + 0.016 * i, 1.45],
  Jupiter: [(i) => -9.4 + 0.005 * i, 0.85],
  Saturn: [(i) => -9.2 + 0.044 * i, 1.0], // (its rings about half open)
};
export const PLANETS = Object.keys(LOOKS);

/** A planet's place round the sun (au, J2000 ecliptic). */
function heliocentric(name, t) {
  const [at, rate] = ORBITS[name];
  const [a, e, I, L, peri, node] = at.map((v, i) => v + rate[i] * t);
  const M = ((L - peri) % 360) * deg;
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const [x, y] = [a * (Math.cos(E) - e), a * Math.sqrt(1 - e * e) * Math.sin(E)];
  const [w, o, i] = [(peri - node) * deg, node * deg, I * deg];
  const [u, v] = [x * Math.cos(w) - y * Math.sin(w), x * Math.sin(w) + y * Math.cos(w)];
  return [u * Math.cos(o) - v * Math.cos(i) * Math.sin(o), u * Math.sin(o) + v * Math.cos(i) * Math.cos(o), v * Math.sin(i)];
}

/** From the ecliptic (the plane of the Earth's orbit) to the sky's frame. */
export const fromEcliptic = ([x, y, z]) => {
  const tilt = 23.43928 * deg;
  return [x, y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt)];
};

/** Where the sun is from the Earth (au, the sky's frame). */
export const sunAt = (jd) => fromEcliptic(heliocentric('Earth', (jd - 2451545) / 36525).map((v) => -v));

/** Where the planets are: [{ name, dir (in the sky's frame), mag, bv }]. */
export function planetsAt(jd) {
  const t = (jd - 2451545) / 36525;
  const earth = heliocentric('Earth', t);
  return PLANETS.map((name) => {
    const p = heliocentric(name, t);
    const [x, y, z] = p.map((v, i) => v - earth[i]);
    const far = Math.hypot(x, y, z);
    const r = Math.hypot(...p);
    const i = Math.acos(Math.max(-1, Math.min(1, (r * r + far * far - Math.hypot(...earth) ** 2) / (2 * r * far)))) / deg;
    const [look, bv] = LOOKS[name];
    return { name, dir: fromEcliptic([x, y, z]).map((v) => v / far), mag: look(i) + 5 * Math.log10(r * far), bv };
  });
}

/** The baked stars: { count, dir, mag, bv } (brightest first). */
export function readStars({ count, data }) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const out = { count, dir: new Float32Array(3 * count), mag: new Float32Array(count), bv: new Float32Array(count) };
  for (let i = 0; i < count; i++) {
    out.dir.set(skyDirection((view.getUint16(6 * i, true) / 65536) * 360, (view.getInt16(6 * i + 2, true) / 32767) * 90), 3 * i);
    out.mag[i] = view.getUint8(6 * i + 4) / 30 - 1.6;
    out.bv[i] = view.getUint8(6 * i + 5) / 100 - 0.4;
  }
  return out;
}

/** A star's colour to the eye from its B-V: blue-white through white to orange. */
export function starColour(bv, out = new Color()) {
  // (Its temperature, Ballesteros 2012, and a black body's tint, softened: the
  // eye sees only a hint of it.)
  const x = 0.92 * Math.max(-0.4, Math.min(2, bv));
  const T = Math.max(2500, Math.min(20000, 4600 * (1 / (x + 1.7) + 1 / (x + 0.62)))) / 100;
  const cl = (v) => Math.max(0, Math.min(255, v)) / 255;
  const r = T <= 66 ? 1 : cl(329.7 * (T - 60) ** -0.1332);
  const g = T <= 66 ? cl(99.47 * Math.log(T) - 161.12) : cl(288.12 * (T - 60) ** -0.0755);
  const b = T >= 66 ? 1 : cl(138.52 * Math.log(T - 10) - 305.04);
  return out.setRGB(...[r, g, b].map((v) => 1 + 0.75 * (v - 1)));
}

/**
 * The faintest star (magnitude) to be seen overhead with the sun this high
 * (degrees), at a place whose darkest skies show `darkest`. The first few come
 * out soon after sunset and the last a good hour and a half later.
 */
export function faintest(sunElevation, darkest = 6) {
  const T = [[-1, -5], [-4, -2], [-6, 0.5], [-9, 2.8], [-12, 4.4], [-15, 5.6], [-18, 6.5]];
  let v = sunElevation >= -1 ? -9 : 6.5;
  for (let i = 1; i < T.length; i++) {
    const [[a, p], [b, q]] = [T[i - 1], T[i]];
    if (sunElevation < a && sunElevation >= b) v = p + ((q - p) * (a - sunElevation)) / (a - b);
  }
  return Math.min(v, darkest);
}

/** How much more air there is to look through than overhead, at this height (its sine). */
const AIR = /* glsl */ `
  float airMass(float up) { return 1.0 / (max(up, 0.0) + 0.025 * exp(-11.0 * max(up, 0.0))); }
`;

/** The Milky Way, for the night sky's own shader: its light in a direction (world axes). */
export const MILKY_WAY_GLSL = AIR + /* glsl */ `
  uniform sampler2D milkyWay;
  uniform float milkyLevel;
  uniform mat3 skyTurn;
  vec3 milkyLight(vec3 d) {
    if (milkyLevel <= 0.0 || d.y < 0.0) return vec3(0.0);
    vec3 s = d * skyTurn; // (back to the sky's own frame)
    vec2 at = vec2(0.5 - atan(s.y, s.x) / 6.2831853, 0.5 + asin(clamp(s.z, -1.0, 1.0)) / 3.14159265);
    float v = texture2D(milkyWay, at).r;
    // (Less its even background, which the dark sky's colour already has.)
    v = max(0.0, v * v - 0.03);
    return vec3(0.82, 0.88, 1.0) * v * milkyLevel * exp(-0.22 * (airMass(d.y) - 1.0));
  }
`;

export class NightSky {
  constructor() {
    this.turn = new Matrix3();
    this.uniforms = {
      skyTurn: { value: this.turn },
      limit: { value: -9 },
      moon: { value: new Vector3(0, -1, 0) }, // where it is, hiding those behind it
      clear: { value: 1 },
      px: { value: 1 },
      time: { value: 0 },
    };
    this.milky = { milkyWay: { value: new Texture() }, milkyLevel: { value: 0 }, skyTurn: this.uniforms.skyTurn };
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: AIR + /* glsl */ `
        attribute float mag;
        attribute vec3 tint;
        uniform mat3 skyTurn;
        uniform vec3 moon;
        uniform float limit, clear, px, time;
        varying vec3 light;
        varying float soft;
        void main() {
          vec3 d = skyTurn * position;
          float air = airMass(d.y);
          // How far above the faintest there is to see: dimmed by the air low down.
          float over = limit - mag - 0.22 * (air - 1.0);
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
          gl_Position.z = gl_Position.w; // (behind everything)
          if (over <= 0.0 || d.y < -0.01 || distance(d, moon) < 0.0088) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          // Bright ones look bigger as well as brighter.
          float size = 1.9 + 1.1 * max(0.0, over - 2.4);
          float level = pow(min(1.0, 0.14 + 0.17 * over), 2.2) * (1.0 + 0.12 * max(0.0, over - 5.0));
          // They twinkle, more the lower they are; planets (tint's sign) don't.
          float n = fract(dot(position, vec3(127.1, 311.7, 74.7)) * 43.7);
          float beat = sin(time * (5.0 + 4.0 * n) + 40.0 * n) * sin(time * (3.1 + 2.0 * n) + 90.0 * n);
          level *= 1.0 + step(0.0, tint.r) * min(0.45, 0.05 * air) * beat;
          light = abs(tint) * level * clear;
          gl_PointSize = max(2.0, size * px);
          soft = gl_PointSize;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 light;
        varying float soft;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(p, p);
          // (A point only two pixels wide is just that: lit all over.)
          float disc = soft < 2.5 ? 1.0 : exp(-3.2 * r2) * (1.0 - smoothstep(0.7, 1.0, r2));
          gl_FragColor = vec4(light * disc, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new Points(new BufferGeometry(), material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.onBeforeRender = (renderer) => {
      this.uniforms.px.value = renderer.getPixelRatio();
      this.uniforms.time.value = (performance.now() / 1000) % 1000;
    };
    this.jd = 0;
  }

  /** The stars and the Milky Way's picture, fetched the first time it's dark. */
  async load() {
    this.loading ??= (async () => {
      const { default: baked } = await import('./stars.json');
      this.#fill(readStars(baked));
      if (typeof document === 'undefined') return;
      const map = await new TextureLoader().loadAsync(new URL('./milkyWay.jpg', import.meta.url).href);
      map.wrapS = RepeatWrapping;
      map.generateMipmaps = false;
      map.minFilter = map.magFilter = LinearFilter;
      this.milky.milkyWay.value = map;
      this.milkyReady = true;
      this.#level();
    })().catch((e) => {
      console.warn('No stars:', e.message);
      this.loading = null; // (try again next time)
    });
    return this.loading;
  }

  #fill(stars) {
    const n = stars.count + PLANETS.length;
    const dir = new Float32Array(3 * n);
    const mag = new Float32Array(n);
    const tint = new Float32Array(3 * n);
    dir.set(stars.dir, 3 * PLANETS.length); // (the planets first)
    mag.set(stars.mag, PLANETS.length);
    const c = new Color();
    stars.bv.forEach((bv, i) => starColour(bv, c).toArray(tint, 3 * (i + PLANETS.length)));
    const g = this.points.geometry;
    g.setAttribute('position', new BufferAttribute(dir, 3));
    g.setAttribute('mag', new BufferAttribute(mag, 1));
    g.setAttribute('tint', new BufferAttribute(tint, 3));
    this.#planets();
  }

  #planets() {
    const g = this.points.geometry;
    if (!g.attributes.position) return;
    const c = new Color();
    planetsAt(this.jd).forEach(({ dir, mag, bv }, i) => {
      starColour(bv, c);
      g.attributes.position.setXYZ(i, ...dir);
      g.attributes.mag.setX(i, mag);
      g.attributes.tint.setXYZ(i, -c.r, -c.g, -c.b);
    });
    for (const k of ['position', 'mag', 'tint']) g.attributes[k].needsUpdate = true;
  }

  #level() {
    // (Seen only where and when the faint stars are.)
    const l = this.uniforms.limit.value;
    this.milky.milkyLevel.value = this.milkyReady ? 0.075 * Math.max(0, Math.min(1, (l - 4.6) / 1.8)) * this.uniforms.clear.value : 0;
  }

  /**
   * @param {object} o { jd, matrix (skyMatrix's), sunElevation, darkest, moonlight
   *   (0-1: a bright moon drowns the faint stars) }
   */
  set({ jd, matrix, sunElevation, darkest = 6, moonlight = 0 }) {
    this.jd = jd;
    this.turn.set(...matrix);
    this.uniforms.limit.value = faintest(sunElevation, darkest - 1.9 * moonlight);
    this.points.visible = this.uniforms.limit.value > -5;
    this.#level();
    if (!this.points.visible) return;
    this.load();
    this.#planets();
  }

  /** How clear the air is here, 0 to 1 (mist, falling snow). */
  setClear(v) {
    this.uniforms.clear.value = v;
    this.#level();
  }
}
