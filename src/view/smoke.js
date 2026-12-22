import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, PointsMaterial, Vector3 } from 'three';

const LIFE = 6;
const MAX = 1800;

// One draw call. Emit by distance through the air, interpolating between
// frames so a fast roll still leaves a continuous trail at low frame rates.
export class SmokeTrail {
  constructor() {
    this.position = new BufferAttribute(new Float32Array(MAX * 3), 3).setUsage(DynamicDrawUsage);
    this.age = new BufferAttribute(new Float32Array(MAX), 1).setUsage(DynamicDrawUsage);
    this.drift = new Float32Array(MAX * 3);
    this.last = new Vector3();
    this.source = new Vector3();
    this.wind = new Vector3();
    const geo = new BufferGeometry();
    geo.setAttribute('position', this.position);
    geo.setAttribute('puffAge', this.age);
    const material = new PointsMaterial({ transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = 'attribute float puffAge; varying float life;\n' + shader.vertexShader.replace(
        '#include <logdepthbuf_vertex>', `
          life = puffAge / ${LIFE.toFixed(1)};
          gl_PointSize *= projectionMatrix[1][1] * (0.32 + 1.35 * sqrt(life));
          #include <logdepthbuf_vertex>`);
      shader.fragmentShader = 'varying float life;\n' + shader.fragmentShader.replace(
        '#include <map_particle_fragment>', `
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float falloff = max(0.0, 1.0 - dot(p, p));
          diffuseColor.a *= 0.68 * falloff * falloff * (1.0 - life) / (1.0 + 14.0 * life);
          if (diffuseColor.a < 0.002) discard;
          #include <map_particle_fragment>`);
    };
    this.mesh = new Points(geo, material);
    this.mesh.frustumCulled = false;
    this.clear();
  }

  clear() {
    this.count = 0;
    this.emitting = false;
    this.mesh.visible = false;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  update(dt, aircraft, wind, enabled) {
    if (dt <= 0) return;
    const emit = enabled && !aircraft.crashed && !aircraft.held && aircraft.airspeed > 2;
    if (!emit && !this.count) return;
    const pos = this.position.array, age = this.age.array, drift = this.drift;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      const t = age[i] + dt;
      if (t >= LIFE) continue;
      age[n] = t;
      for (let j = 0; j < 3; j++) {
        const velocity = drift[3 * i + j];
        drift[3 * n + j] = velocity;
        pos[3 * n + j] = pos[3 * i + j] + velocity * dt;
      }
      n++;
    }
    if (emit) {
      const tip = this.source.set(-0.33 * aircraft.wingSpan, 0, 0)
        .applyQuaternion(aircraft.orientation).add(aircraft.position);
      const w = wind.at(tip, aircraft.time, this.wind);
      if (!this.emitting) this.last.copy(tip);
      this.last.addScaledVector(w, dt);
      const steps = Math.min(32, Math.floor(this.last.distanceTo(tip) / 0.08));
      const skip = Math.max(0, n + steps - MAX);
      if (skip) {
        pos.copyWithin(0, skip * 3);
        drift.copyWithin(0, skip * 3);
        age.copyWithin(0, skip);
        n -= skip;
      }
      for (let j = 1; j <= steps; j++) {
        const k = j / steps;
        const a = 0.09 * Math.sin((aircraft.time - dt * (1 - k)) * 12);
        this.position.setXYZ(n, this.last.x + k * (tip.x - this.last.x),
          this.last.y + k * (tip.y - this.last.y), this.last.z + k * (tip.z - this.last.z));
        drift[3 * n] = w.x + a;
        drift[3 * n + 1] = w.y + 0.22 + a;
        drift[3 * n + 2] = w.z - a;
        age[n++] = dt * (1 - k);
      }
      if (steps) this.last.copy(tip);
    }
    this.emitting = emit;
    this.count = n;
    this.mesh.visible = n > 0;
    this.mesh.geometry.setDrawRange(0, n);
    this.position.needsUpdate = this.age.needsUpdate = true;
  }
}
