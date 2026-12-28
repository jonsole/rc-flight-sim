// Sun glare: what a dazzling sun does to the picture, drawn over it.
//
// Light scattered in your eye (or a camera's lens) puts a glow round the sun:
// burnt out next to it, and falling off fast with the angle from it, with a
// thin veil over the rest. And eyes and cameras close down for it, so
// everything else goes darker and trees and planes against the light turn to
// silhouettes. Look close to it and it dazzles: the glow spreads until a
// plane near the sun is all but lost in it, so keep out of it. An FPV camera's lens shows faint ghosts too, in a line through
// the middle. Hills, trees and buildings in front of the sun block it, so
// does a cloud while it's over the sun, and mist dims it.
import { CustomBlending, AddEquation, Color, Matrix4, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector2, Vector3 } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { heightAt } from '../sim/terrain.js';
import { Obstacles } from '../sim/obstacles.js';
import { CLOUD_GLSL, cloudUniforms } from '../world/clouds.js';
import { clearOfHills } from '../world/hillShade.js';

const _f = new Vector3();
const _p = new Vector3();
const _m = new Matrix4();
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const glareMaterial = () => new ShaderMaterial({
  uniforms: {
    ...cloudUniforms,
    from: { value: new Vector3() }, // where you look from
    toWorld: { value: new Matrix4() }, // from the screen to directions
    sunDir: { value: new Vector3(0, 1, 0) },
    sunAt: { value: new Vector2() }, // on the screen (-1..1)
    aspect: { value: 1 },
    glow: { value: 0 },
    dim: { value: 0 },
    dazzle: { value: 0 },
    lens: { value: 0 },
    tint: { value: new Color(1, 1, 1) },
  },
  vertexShader: /* glsl */ `
    uniform mat4 toWorld;
    uniform vec3 from;
    varying vec2 vAt;
    varying vec3 vDir;
    varying float vClear;
    ${CLOUD_GLSL}
    void main() {
      // The cloud over the sun from here, the very one whose shadow you'd be
      // in (clouds.js): at its base, and a little way up its side.
      float up = max(cloudSunDir.y, 0.08);
      float cloud = 0.0;
      for (int i = 0; i < 2; i++) {
        float rise = cloudShape.x + float(i) * 0.25 * cloudShape.y - from.y;
        if (rise > 0.0) cloud = max(cloud, cloudDensity(from.xz + cloudSunDir.xz / up * rise) * (1.0 - 0.3 * float(i)));
      }
      vClear = 1.0 - 0.96 * smoothstep(0.0, 0.8, cloud);
      vAt = position.xy;
      vDir = (toWorld * vec4(position.xy, 1.0, 1.0)).xyz;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 sunDir; uniform vec2 sunAt; uniform float aspect;
    uniform float glow; uniform float dim; uniform float dazzle; uniform float lens; uniform vec3 tint;
    varying vec2 vAt;
    varying vec3 vDir;
    varying float vClear;
    float ghost(vec2 at, float along, float size) {
      return 1.0 - smoothstep(size * 0.7, size, length(at - sunAt * vec2(aspect, 1.0) * along));
    }
    void main() {
      float deg = 114.592 * asin(min(1.0, 0.5 * length(normalize(vDir) - sunDir))); // from the sun
      // Fine rays round it, from the edge of the pupil: uneven, close in only.
      vec2 off = (vAt - sunAt) * vec2(aspect, 1.0);
      float az = atan(off.y, off.x);
      float rays = 0.5 + 0.22 * sin(az * 7.0 + 0.6) + 0.17 * sin(az * 17.0 + 2.1) + 0.11 * sin(az * 31.0 + 4.0);
      float burnt = 1.6 * exp(-deg * deg / 3.4);
      float halo = (0.95 + 1.3 * dazzle) * exp(-deg / (4.2 + 5.5 * dazzle)) * (0.8 + 0.4 * rays) + (0.42 + 0.75 * dazzle) * exp(-deg / (12.0 + 7.0 * dazzle));
      float veil = (0.07 + 0.16 * dazzle) / (1.0 + deg * deg / 500.0);
      // Whitest in the middle, the sun's own colour further out.
      vec3 c = (burnt * mix(tint, vec3(1.0), 0.8) + halo * mix(tint, vec3(1.0), 0.35) + veil * tint) * glow * vClear;
      if (lens > 0.0) {
        vec2 at = vAt * vec2(aspect, 1.0);
        c += lens * glow * vClear * (ghost(at, -0.35, 0.09) * vec3(0.05, 0.09, 0.06) + ghost(at, -0.8, 0.2) * vec3(0.05, 0.035, 0.06)
          + ghost(at, 0.45, 0.045) * vec3(0.1, 0.07, 0.03) + ghost(at, -1.25, 0.12) * vec3(0.03, 0.05, 0.08));
      }
      // (A little grain, or the veil shows in bands.)
      c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      c = 1.0 - exp(-max(c, 0.0) * 1.25);
      // Over a picture closed down by dim: c + picture * (1 - c) * (1 - dim).
      float cover = 1.0 - (1.0 - max(c.r, max(c.g, c.b))) * (1.0 - dim * vClear);
      gl_FragColor = vec4(c, cover);
    }`,
  transparent: true,
  depthTest: false,
  depthWrite: false,
  toneMapped: false,
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
});

const REACH = Math.cos((60 * Math.PI) / 180); // looking further than this from it: none

export class SunGlare {
  constructor() {
    this.quad = new FullScreenQuad(glareMaterial());
    this.level = 0; // of the glow
    this.dazzle = 0; // how much looking near it blinds you
    this.dim = 0; // how far your eyes have closed down
    this.seen = 1; // how much of the sun is in view (not blocked)
    this.frame = 0;
  }

  /**
   * @param {import('three').PerspectiveCamera} camera
   * @param {{ sunDir: Vector3, sunElevation: number }} world
   * @param {Obstacles} obstacles
   * @param {boolean} [lens]  seen by a camera (FPV), not your eyes
   */
  update(camera, world, obstacles, dt, enabled = true, lens = false) {
    let glow = 0;
    let dim = 0;
    let dazzle = 0;
    const sun = world.sunDir;
    if (enabled && world.sunElevation > -1) {
      camera.getWorldDirection(_f);
      const toward = _f.dot(sun); // 1 looking straight at it
      if (toward > REACH) {
        // Is it blocked? (Every few frames: it changes slowly.)
        if (this.frame++ % 3 === 0) this.seen = this.#visible(camera.position, sun, obstacles);
        // (Mist and cloud around you diffuse the sun: no glare. A sun on
        // the horizon can be looked at.)
        const day = smooth(-1, 7, world.sunElevation);
        glow = this.seen * (0.25 + 0.75 * day) * smooth(-1, 1, world.sunElevation) * (1 - Math.min(1, (world.fogNow ?? 0) * 1.2));
        glow *= smooth(REACH, Math.cos((45 * Math.PI) / 180), toward);
        // The nearer the middle of your view, the more they close down.
        dim = glow * (lens ? 0.3 : 0.16) * smooth(Math.cos((38 * Math.PI) / 180), Math.cos((6 * Math.PI) / 180), toward);
        // Dazzled looking within ~25 degrees of it, more the nearer.
        const off = (Math.acos(Math.min(1, toward)) * 180) / Math.PI;
        dazzle = glow * (1 - smooth(4, 26, off));
      }
    }
    // A blink of dazzle at once; eyes and cameras adjust in their own time.
    this.level += (glow - this.level) * (1 - Math.exp(-dt * 12));
    // (Your sight takes a moment to come back.)
    this.dazzle += (dazzle - this.dazzle) * (1 - Math.exp(-dt * (dazzle > this.dazzle ? 10 : 2.5)));
    this.dim += (dim - this.dim) * (1 - Math.exp(-dt * 3));
    if (this.idle) return;
    const u = this.quad.material.uniforms;
    u.glow.value = this.level;
    u.dim.value = this.dim;
    u.dazzle.value = this.dazzle;
    u.lens.value = lens ? 1 : 0;
    u.aspect.value = camera.aspect;
    u.from.value.copy(camera.position);
    u.sunDir.value.copy(sun);
    // Warmer the lower it is.
    const low = 1 - smooth(0, 25, world.sunElevation);
    u.tint.value.setRGB(1, 0.96 - 0.2 * low, 0.88 - 0.42 * low);
    u.toWorld.value.copy(camera.projectionMatrixInverse);
    _m.extractRotation(camera.matrixWorld);
    u.toWorld.value.premultiply(_m);
    _p.copy(camera.position).addScaledVector(sun, 1000).project(camera);
    u.sunAt.value.set(_p.x, _p.y);
  }

  get idle() {
    return this.level < 0.004 && this.dim < 0.004;
  }

  /** Over the picture just drawn. */
  draw(renderer) {
    if (this.idle) return;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    this.quad.render(renderer);
    renderer.autoClear = auto;
  }

  /** How much of the sun gets through (0-1): the ground and scenery in the way (clouds: the shader). */
  #visible(from, sun, obstacles) {
    let through = clearOfHills(from.x, from.y, from.z);
    // (Overcast, there's no gap to look through.)
    through *= 1 - 0.95 * smooth(0.8, 0.95, cloudUniforms.cloudCover.value);
    // Along the ray for 300 m: the ground, then trees and buildings.
    const near = [];
    for (let d = 1; d < 300 && through > 0.02; d += d < 40 ? 1.5 : 4) {
      const x = from.x + sun.x * d;
      const y = from.y + sun.y * d;
      const z = from.z + sun.z * d;
      const ground = heightAt(x, z);
      if (y < ground) return 0;
      if (y > ground + 60) continue; // (above everything here)
      for (const s of obstacles.near(x, z, 1, near)) {
        const hit = Obstacles.test(s, x, y, z);
        if (hit) through *= hit.soft ? 0.55 + 0.4 * (hit.sparse ?? 0) : 0;
      }
    }
    return through;
  }
}
