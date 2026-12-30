// The smoke trail: puffs left along the plane's path, which billow out,
// wander on the eddies the plane stirred up and thin away as they spread
// (the same smoke in more air), rather than just fading.
import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3,
} from 'three';

const LIFE = 14; // s
const MAX = 2400;
const SPACING = 0.08; // m between new puffs
const EDDY = 3.5; // s: how long the stirred air takes to settle

/** How wide a puff is (m) at an age (s). */
export const puffSize = (age) => 0.3 + 0.52 * age ** 0.85;
/**
 * The share of puffs still needed at an age: as they widen they overlap,
 * and fewer, each standing for more of the smoke, look the same.
 */
export const puffShare = (age) => Math.min(1, 0.52 / puffSize(age));

// A petrol engine's exhaust: a thin jet from a pipe the width of a finger,
// slowed at once by the air around it and gone in a couple of seconds.
export const EXHAUST_LIFE = 1.7; // s
export const exhaustSize = (age) => 0.035 + 0.2 * age ** 0.8; // m
const JET = 0.22; // s: how quickly the air stops it
const EXHAUST = 2; // added to a puff's seed: it's exhaust, and its rank is how thick it is

const GLSL = /* glsl */ `
  attribute vec3 puffAt;
  attribute vec3 puff; // age (s), rank (0-1: which go first), seed (+2: exhaust, rank its thickness)
  varying vec2 puffUv;
  varying vec3 puffLook; // opacity, seed, age (0-1)
`;

/** How much a petrol engine is smoking (0..1): starting, or its throttle just opened. */
export function exhaustSmoke({ engine: e }) {
  if (e?.state !== 'running') return 0;
  return Math.max(Math.max(0, 1 - e.since / 1.2), Math.min(1, 1.6 * Math.max(0, e.carb - e.settled - 0.12)));
}

// One draw call. Emit by distance through the air, interpolating between
// frames so a fast roll still leaves a continuous trail at low frame rates.
export class SmokeTrail {
  constructor() {
    const quad = new PlaneGeometry(1, 1);
    const geo = new InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    this.position = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(DynamicDrawUsage);
    this.puff = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(DynamicDrawUsage);
    geo.setAttribute('puffAt', this.position);
    geo.setAttribute('puff', this.puff);
    this.drift = new Float32Array(MAX * 3); // with the wind
    this.eddy = new Float32Array(MAX * 3); // stirred about, dying down
    this.last = new Vector3();
    this.source = new Vector3();
    this.wind = new Vector3();
    this.back = new Vector3();
    this.made = 0;
    this.seed = 7919;
    const material = new MeshBasicMaterial({ transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = GLSL + shader.vertexShader.replace('#include <project_vertex>', /* glsl */ `
        bool exhaust = puff.z > 1.5;
        float size = exhaust ? 0.035 + 0.2 * pow(puff.x, 0.8) : 0.3 + 0.52 * pow(puff.x, 0.85);
        float share = min(1.0, 0.52 / size);
        vec4 mvPosition = viewMatrix * vec4(puffAt, 1.0);
        float away = -mvPosition.z;
        puffUv = position.xy * 2.0;
        // (Each turned its own way.)
        float turn = puff.z * 6.2832;
        mvPosition.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * size;
        gl_Position = projectionMatrix * mvPosition;
        float life = puff.x / ${LIFE.toFixed(1)};
        // The same smoke spread wider, by fewer puffs; those on their way
        // out go gently, and one right in front of the eye doesn't fill it.
        float some = 1.2 * pow(0.3 / size, 1.25) / share;
        some *= clamp((share - puff.y) / (0.25 * share), 0.0, 1.0);
        some *= (1.0 - life * life) * smoothstep(0.2, 0.8 + 0.6 * size, away);
        if (exhaust) {
          life = puff.x / EXHAUST_LIFE;
          some = puff.y * pow(0.035 / size, 0.55) * (1.0 - life) * (1.0 - life) * smoothstep(0.05, 0.3, away);
        }
        puffLook = vec3(some, puff.z, life);`.replaceAll('EXHAUST_LIFE', EXHAUST_LIFE.toFixed(1)));
      shader.fragmentShader = /* glsl */ `
        varying vec2 puffUv;
        varying vec3 puffLook;
        float pfHash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        float pfNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(pfHash(i), pfHash(i + vec2(1.0, 0.0)), f.x), mix(pfHash(i + vec2(0.0, 1.0)), pfHash(i + 1.0), f.x), f.y);
        }
      ` + shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
        float r2 = dot(puffUv, puffUv);
        if (r2 >= 1.0 || puffLook.x < 0.002) discard;
        float soft = (1.0 - r2) * (1.0 - r2);
        // Wisps, more broken up the older it is.
        vec2 at = puffUv * 1.7 + puffLook.y * 61.0;
        float wisp = 0.65 * pfNoise(at) + 0.35 * pfNoise(at * 2.3 + 9.0);
        soft *= mix(1.0, smoothstep(0.18, 0.75, wisp) * 1.6, min(1.0, 0.25 + 2.5 * puffLook.z));
        diffuseColor.a *= 1.0 - exp(-1.5 * puffLook.x * soft);
        diffuseColor.rgb *= 0.86 + 0.2 * wisp;
        if (diffuseColor.a < 0.002) discard;`);
    };
    material.customProgramCacheKey = () => 'smokePuffs';
    this.mesh = new Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.clear();
  }

  clear() {
    this.count = 0;
    this.emitting = false;
    this.mesh.visible = false;
    this.mesh.geometry.instanceCount = 0;
  }

  #rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647 - 0.5;
  }

  update(dt, aircraft, wind, enabled) {
    if (dt <= 0) return;
    const emit = enabled && !aircraft.crashed && !aircraft.held && aircraft.airspeed > 2;
    if (!emit && !this.count) return;
    const { drift, eddy } = this;
    const pos = this.position.array;
    const puff = this.puff.array;
    const calm = Math.exp(-dt / EDDY);
    const slowed = Math.exp(-dt / JET);
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      const t = puff[3 * i] + dt;
      const jet = puff[3 * i + 2] >= EXHAUST;
      if (jet ? t >= EXHAUST_LIFE : t >= LIFE || puffShare(t) <= puff[3 * i + 1]) continue;
      puff[3 * n] = t;
      puff[3 * n + 1] = puff[3 * i + 1];
      puff[3 * n + 2] = puff[3 * i + 2];
      for (let j = 0; j < 3; j++) {
        const w = drift[3 * i + j];
        const e = eddy[3 * i + j] * (jet ? slowed : calm);
        drift[3 * n + j] = w;
        eddy[3 * n + j] = e;
        pos[3 * n + j] = pos[3 * i + j] + (w + e) * dt;
      }
      n++;
    }
    if (emit) {
      const tip = this.source.set(-0.33 * aircraft.wingSpan, 0, 0)
        .applyQuaternion(aircraft.orientation).add(aircraft.position);
      const w = wind.at(tip, aircraft.time, this.wind);
      if (!this.emitting) this.last.copy(tip);
      this.last.addScaledVector(w, dt);
      const steps = Math.min(32, Math.floor(this.last.distanceTo(tip) / SPACING));
      const skip = Math.max(0, n + steps - MAX);
      if (skip) {
        for (const a of [pos, puff, drift, eddy]) a.copyWithin(0, skip * 3);
        n -= skip;
      }
      for (let j = 1; j <= steps; j++, n++) {
        const k = j / steps;
        // Neighbours are carried round by the same eddies, of a few sizes.
        const s = this.made++ * SPACING;
        const swirl = (a, b, c) => 0.17 * Math.sin(s * 0.55 + a) + 0.13 * Math.sin(s * 1.27 + b) + 0.08 * Math.sin(s * 3.1 + c);
        this.position.setXYZ(n, this.last.x + k * (tip.x - this.last.x),
          this.last.y + k * (tip.y - this.last.y), this.last.z + k * (tip.z - this.last.z));
        drift[3 * n] = w.x;
        drift[3 * n + 1] = w.y + 0.08;
        drift[3 * n + 2] = w.z;
        eddy[3 * n] = swirl(0, 1.3, 4.1) + 0.3 * this.#rnd();
        eddy[3 * n + 1] = 0.12 + swirl(2.1, 5.2, 0.7) + 0.3 * this.#rnd();
        eddy[3 * n + 2] = swirl(4.4, 2.9, 2.2) + 0.3 * this.#rnd();
        // (Golden ratio steps: whatever share is left is evenly spread.)
        this.puff.setXYZ(n, dt * (1 - k), (this.made * 0.6180339887) % 1, this.#rnd() + 0.5);
      }
      if (steps) this.last.copy(tip);
    }
    this.emitting = emit;
    this.#show(n);
  }

  #show(n) {
    this.count = n;
    this.mesh.visible = n > 0;
    this.mesh.geometry.instanceCount = n;
    this.position.needsUpdate = this.puff.needsUpdate = true;
  }

  /** A petrol engine's exhaust: a wisp as it fires up, a puff when it's opened up. (After update.) */
  exhaust(dt, aircraft, wind) {
    const amount = exhaustSmoke(aircraft);
    if (!(amount > 0) || dt <= 0) {
      this.owed = 0;
      return;
    }
    const pipe = this.source.fromArray(aircraft.def.engine.exhaust).applyQuaternion(aircraft.orientation).add(aircraft.position);
    const w = wind.at(pipe, aircraft.time, this.wind);
    // Down out of the pipe, and swept back in the prop's wash.
    const back = this.back.set(-0.3 * aircraft.propWash - 0.3, -1.2, 0).applyQuaternion(aircraft.orientation);
    const v = aircraft.velocity;
    // Close enough together to run into one jet, however fast it leaves them behind.
    const past = Math.hypot(w.x + back.x - v.x, w.y + back.y - v.y, w.z + back.z - v.z);
    const rate = Math.min(260, 25 + past / 0.05);
    this.owed = (this.owed ?? 0) + rate * dt;
    const steps = Math.min(20, Math.floor(this.owed));
    this.owed = Math.min(1, this.owed - steps);
    let n = this.count;
    for (let k = 0; k < steps && n < MAX; k++, n++) {
      const age = (dt * (k + 0.5)) / steps; // let out since the last frame
      const r = () => (0.25 + 0.05 * past) * this.#rnd();
      const go = [back.x + r(), back.y + r(), back.z + r()];
      const air = [w.x, w.y + 0.1, w.z];
      const at = [pipe.x, pipe.y, pipe.z];
      const by = [v.x, v.y, v.z];
      for (let j = 0; j < 3; j++) {
        this.drift[3 * n + j] = air[j];
        this.eddy[3 * n + j] = go[j];
        this.position.array[3 * n + j] = at[j] + (air[j] + go[j] - by[j]) * age;
      }
      this.puff.setXYZ(n, age, 0.75 * amount, EXHAUST + this.#rnd() + 0.5);
    }
    this.#show(n);
  }
}
