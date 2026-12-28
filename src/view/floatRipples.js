// A small travelling wave grid shared by lakes and rivers. Its origin
// drifts with the current. Only moving wet floats supply energy.
import { DataTexture, LinearFilter, RGFormat, Vector2 } from 'three';

const N = 192, CELL = .085, STEP = 1 / 60, LIFE = 4;
const pixels = new Uint8Array(N * N * 2);
const texture = new DataTexture(pixels, N, N, RGFormat);
texture.magFilter = texture.minFilter = LinearFilter;
texture.needsUpdate = true;
export const rippleUniforms = {
  floatNormals: { value: texture },
  floatCentre: { value: new Vector2() },
  floatActive: { value: false },
};
export const FLOAT_GLSL = `
  uniform sampler2D floatNormals;
  uniform vec2 floatCentre;
  uniform bool floatActive;
  vec2 floatSlope(vec2 p, float footprint) {
    if (!floatActive) return vec2(0.);
    vec2 q = (p - floatCentre) / ${N * CELL};
    float edge = max(abs(q.x), abs(q.y));
    if (edge >= .5) return vec2(0.);
    vec2 slope = texture2D(floatNormals, q + .5).rg - vec2(128. / 255.);
    return 1.55 * slope * (1. - smoothstep(.35, .49, edge)) * (1. - smoothstep(.12, .45, footprint));
  }
  // Vary the sky and subsurface light on opposite faces of the wave.
  float waveLight(vec2 slope, vec3 v) {
    return 1. + clamp(3.8 * dot(slope, v.xz) + .95 * length(slope), -.36, .46);
  }`;

export class FloatRipples {
  constructor() {
    this.current = new Float32Array(N * N);
    this.previous = new Float32Array(N * N);
    this.buffer = new Float32Array(N * N);
    this.centre = rippleUniforms.floatCentre.value;
    this.clear();
  }

  clear() {
    this.life = this.time = 0;
    this.current.fill(0);
    this.previous.fill(0);
    rippleUniforms.floatActive.value = false;
  }

  // Shift by whole cells so old wave fronts stay in place.
  #move(x, z) {
    const dx = Math.round((x - this.centre.x) / CELL);
    const dz = Math.round((z - this.centre.y) / CELL);
    for (const a of [this.current, this.previous]) {
      this.buffer.fill(0);
      const left = Math.max(0, dx), right = N + Math.min(dx, 0);
      if (left < right) for (let j = Math.max(0, dz); j < N + Math.min(dz, 0); j++) {
        this.buffer.set(a.subarray(j * N + left, j * N + right), (j - dz) * N + left - dx);
      }
      a.set(this.buffer);
    }
    this.centre.x += dx * CELL;
    this.centre.y += dz * CELL;
  }

  disturb(x, z, vx, vz, dt) {
    const speed = Math.hypot(vx, vz);
    if (speed < .12) return;
    if (!this.life) this.centre.set(x, z);
    if (Math.hypot(x - this.centre.x, z - this.centre.y) > 2) this.#move(x, z);
    this.life = LIFE;
    const steps = Math.min(24, Math.ceil(speed * dt / CELL));
    const impulse = Math.min(1, speed / 3) * dt * .24 / steps;
    for (let i = 0; i < steps; i++) {
      const t = dt * i / steps;
      const u = (x - this.centre.x - vx * t) / CELL + (N - 1) / 2;
      const v = (z - this.centre.y - vz * t) / CELL + (N - 1) / 2;
      for (let j = Math.floor(v) - 2; j <= v + 2; j++) for (let k = Math.floor(u) - 2; k <= u + 2; k++) {
        const weight = Math.max(0, 1 - ((k - u) ** 2 + (j - v) ** 2) / 4);
        this.current[j * N + k] -= impulse * weight * weight;
      }
    }
  }

  update(dt, water) {
    if (!this.life) return;
    this.life -= dt;
    if (this.life <= 0) return this.clear();
    if (water) {
      this.centre.x += water.flowX * dt;
      this.centre.y += water.flowZ * dt;
    }
    this.time += dt;
    while (this.time >= STEP) {
      this.time -= STEP;
      const a = this.current, b = this.previous;
      for (let j = 1; j < N - 1; j++) for (let k = 1; k < N - 1; k++) {
        const i = j * N + k;
        const laplace = a[i-1] + a[i+1] + a[i-N] + a[i+N] - 4 * a[i];
        const damping = j < 12 || k < 12 || j >= N - 12 || k >= N - 12 ? .73 : .972;
        b[i] = a[i] + damping * (a[i] - b[i]) + .12 * laplace;
      }
      this.previous = a;
      this.current = b;
    }
    const a = this.current;
    const gain = 255 / (2 * CELL) * Math.min(1, this.life);
    for (let i = N; i < a.length - N; i++) {
      pixels[2*i] = Math.max(0, Math.min(255, Math.round(128 + gain * (a[i+1] - a[i-1]))));
      pixels[2*i+1] = Math.max(0, Math.min(255, Math.round(128 + gain * (a[i+N] - a[i-N]))));
    }
    texture.needsUpdate = true;
    rippleUniforms.floatActive.value = true;
  }
}
