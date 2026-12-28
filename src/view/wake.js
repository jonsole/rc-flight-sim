// What a plane does to the water: foam trailing off its floats, spreading
// and fading on the surface; drops thrown up beside them; and a splash where
// something hits. From the wet slices of its floats (src/sim/hydro.js).
import {
  DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3,
} from 'three';
import { FloatRipples } from './floatRipples.js';
import { LAYER } from '../world/layers.js';

const FOAM = 700;
const FOAM_LIFE = 5; // s
const DROPS = 900;
const G = 9.81;

const _r = new Vector3();
const _w = new Vector3();
const _v = new Vector3();

function patches(max, material, flat) {
  const quad = new PlaneGeometry(1, 1);
  if (flat) quad.rotateX(-Math.PI / 2);
  const geo = new InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  const at = new InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(DynamicDrawUsage);
  const look = new InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(DynamicDrawUsage); // size, opacity, seed
  geo.setAttribute('at', at);
  geo.setAttribute('look', look);
  geo.instanceCount = 0;
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, geo, at, look, n: 0, vel: new Float32Array(max * 3), age: new Float32Array(max), size: new Float32Array(max), much: new Float32Array(max) };
}

function patchMaterial(flat) {
  const mat = new MeshBasicMaterial({ transparent: true, depthWrite: false });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec3 at; attribute vec3 look; varying vec2 pUv; varying vec2 pLook;\n${shader.vertexShader.replace('#include <project_vertex>', /* glsl */ `
      pLook = look.yz;
      ${flat ? `
      pUv = position.xz * 2.0;
      float c = cos(look.z * 6.2832), s = sin(look.z * 6.2832);
      vec3 p = at + vec3(position.x * c - position.z * s, 0.0, position.x * s + position.z * c) * look.x;
      vec4 mvPosition = viewMatrix * vec4(p, 1.0);` : `
      pUv = position.xy * 2.0;
      vec4 mvPosition = viewMatrix * vec4(at, 1.0);
      mvPosition.xy += position.xy * look.x;`}
      gl_Position = projectionMatrix * mvPosition;`)}`;
    shader.fragmentShader = /* glsl */ `
      varying vec2 pUv; varying vec2 pLook;
      float wkHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float wkNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wkHash(i), wkHash(i + vec2(1.0, 0.0)), f.x), mix(wkHash(i + vec2(0.0, 1.0)), wkHash(i + 1.0), f.x), f.y);
      }
      ${shader.fragmentShader.replace('#include <map_fragment>', flat ? /* glsl */ `
        float r2 = dot(pUv, pUv);
        if (r2 >= 1.0) discard;
        // Lacy: it breaks into threads and islands as it fades.
        vec2 q = pUv * 2.2 + pLook.y * 57.0;
        float lace = 0.6 * wkNoise(q * 1.7) + 0.4 * wkNoise(q * 4.6);
        diffuseColor.a *= (1.0 - r2) * smoothstep(0.75 - 0.6 * pLook.x, 0.95 - 0.35 * pLook.x, lace) * min(1.0, pLook.x * 1.4);` : /* glsl */ `
        float r2 = dot(pUv, pUv);
        if (r2 >= 1.0) discard;
        diffuseColor.a *= (1.0 - r2) * pLook.x;`)}`;
  };
  mat.customProgramCacheKey = () => (flat ? 'wakeFoam' : 'wakeDrops');
  return mat;
}

export class Wake {
  constructor() {
    this.ripples = new FloatRipples();
    this.foam = patches(FOAM, patchMaterial(true), true);
    this.foam.mesh.renderOrder = LAYER.wake;
    this.drops = patches(DROPS, patchMaterial(false), false);
    this.root = new Group();
    this.root.add(this.foam.mesh, this.drops.mesh);
    this.seed = 4711;
    this.laid = [0, 0];
    this.clear();
  }

  clear() {
    this.ripples.clear();
    for (const p of [this.foam, this.drops]) {
      p.n = 0;
      p.mesh.visible = false;
    }
    this.owed = 0;
    this.wet = null;
  }

  #rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  #add(P, max, x, y, z, vx, vy, vz, size, much) {
    if (P.n >= max) return;
    const i = P.n++;
    P.at.setXYZ(i, x, y, z);
    P.look.setXYZ(i, size, much, this.#rnd());
    P.vel.set([vx, vy, vz], 3 * i);
    P.age[i] = 0;
    P.size[i] = size;
    P.much[i] = much;
  }

  #drop(P, i) {
    const l = --P.n;
    if (i === l) return;
    for (const a of [P.at.array, P.look.array, P.vel]) a.copyWithin(3 * i, 3 * l, 3 * l + 3);
    for (const a of [P.age, P.size, P.much]) a[i] = a[l];
  }

  /** @param {import('three').Color} light  how white water looks just now */
  update(dt, ac, light) {
    if (dt <= 0) return;
    const { foam, drops } = this;
    const W = ac.water;
    if (!W && !foam.n && !drops.n && !this.ripples.life) return;
    foam.mesh.material.color.copy(light);
    drops.mesh.material.color.copy(light);
    for (let i = foam.n - 1; i >= 0; i--) {
      const t = (foam.age[i] += dt);
      if (t > FOAM_LIFE) { this.#drop(foam, i); continue; }
      const a = foam.at.array;
      const calm = Math.exp(-t * 1.2);
      a[3 * i] += (foam.vel[3 * i] * calm + (W?.flowX ?? 0)) * dt;
      a[3 * i + 2] += (foam.vel[3 * i + 2] * calm + (W?.flowZ ?? 0)) * dt;
      foam.look.array[3 * i] = foam.size[i] * (1 + 1.1 * Math.sqrt(t));
      foam.look.array[3 * i + 1] = foam.much[i] * (1 - t / FOAM_LIFE) ** 1.5;
    }
    const level = W?.level ?? -Infinity;
    for (let i = drops.n - 1; i >= 0; i--) {
      const t = (drops.age[i] += dt);
      const [a, v] = [drops.at.array, drops.vel];
      v[3 * i + 1] -= G * dt;
      const slow = Math.exp(-dt * 1.6);
      for (let j = 0; j < 3; j++) {
        v[3 * i + j] *= slow;
        a[3 * i + j] += v[3 * i + j] * dt;
      }
      if (t > 1.5 || a[3 * i + 1] < level) { this.#drop(drops, i); continue; }
      drops.look.array[3 * i + 1] = drops.much[i] * (1 - t / 1.5);
    }

    if (W) {
      _w.copy(ac.omega).applyQuaternion(ac.orientation);
      const at = (p) => {
        _r.copy(p).applyQuaternion(ac.orientation);
        _v.crossVectors(_w, _r).add(ac.velocity);
        _r.add(ac.position);
      };
      for (const side of [0, 1]) {
        // Foam off the last wet part of the bottom; spray from where it meets the water.
        const wet = ac.slices.filter((s) => (s.side < 0 ? 0 : 1) === side && s.wet > 0 && s.depth > 0);
        if (!wet.length) { this.laid[side] = 0; continue; }
        const last = wet.at(-1);
        at(last.pos);
        const vx = _v.x - W.flowX;
        const vz = _v.z - W.flowZ;
        const speed = Math.hypot(vx, vz);
        const gap = 0.09 + 0.02 * speed;
        this.laid[side] += speed * dt;
        let k = Math.floor(this.laid[side] / gap);
        this.laid[side] -= k * gap;
        k = Math.min(k, 6);
        const much = Math.min(0.95, Math.max(0, (speed - 0.6) / 4.5));
        for (let i = 0; i < k && much > 0.02; i++) {
          const b = (i / k) * dt;
          const out = (this.#rnd() - 0.5) * 0.5;
          this.#add(foam, FOAM, _r.x - vx * b, W.level + 0.006, _r.z - vz * b, vx * 0.06 - vz * out * 0.2, 0, vz * 0.06 + vx * out * 0.2, 0.13 + 0.05 * this.#rnd() + 0.012 * speed, much);
        }
        // Sheets of drops, out to both sides and a little back.
        const first = wet[0];
        at(first.pos);
        this.ripples.disturb(_r.x, _r.z, _v.x - W.flowX, _v.z - W.flowZ, dt);
        if (speed > 1.8) {
          const many = Math.min(220, 26 * (speed - 1.8)) * Math.min(1, 0.3 + first.depth / 0.03) * dt + (this.spare ?? 0);
          this.spare = many % 1;
          const [ux, uz] = [vx / speed, vz / speed];
          for (let i = 0; i < Math.floor(many); i++) {
            const s = this.#rnd() < 0.5 ? -1 : 1;
            const o = s * (0.35 + 0.65 * this.#rnd()) * Math.min(1.9, 0.27 * speed);
            const up = (0.3 + 0.8 * this.#rnd()) * Math.min(1.7, 0.27 * speed);
            const f = 0.55 * speed * this.#rnd();
            const l = -this.#rnd() * 0.15;
            this.#add(drops, DROPS, _r.x + ux * l - uz * s * 0.035, W.level + 0.01, _r.z + uz * l + ux * s * 0.035,
              ux * f - uz * o, up, uz * f + ux * o, 0.01 + 0.022 * this.#rnd() ** 2, 0.55);
          }
        }
      }
      // Splashes: whatever just went in.
      const now = new Set();
      for (const c of ac.contacts) {
        if (!c.wet) continue;
        now.add(c);
        if (!this.wet || this.wet.has(c)) continue;
        at(c.pos);
        const hit = Math.min(8, -_v.y + 0.25 * _v.length());
        if (hit < 0.8) continue;
        for (let i = 0; i < 9 * hit; i++) {
          const a = this.#rnd() * 6.283;
          const o = this.#rnd() * 0.35 * hit;
          this.#add(drops, DROPS, _r.x, W.level + 0.01, _r.z, Math.cos(a) * o + _v.x * 0.3, (0.25 + 0.5 * this.#rnd()) * Math.min(4.5, hit), Math.sin(a) * o + _v.z * 0.3, 0.015 + 0.03 * this.#rnd() ** 2, 0.7);
        }
        this.#add(foam, FOAM, _r.x, W.level + 0.006, _r.z, 0, 0, 0, 0.12 * hit, Math.min(0.9, hit / 4));
      }
      this.wet = now;
    }
    this.ripples.update(dt, W);
    for (const P of [foam, drops]) {
      P.mesh.visible = P.n > 0;
      P.geo.instanceCount = P.n;
      P.at.needsUpdate = P.look.needsUpdate = true;
    }
  }
}
