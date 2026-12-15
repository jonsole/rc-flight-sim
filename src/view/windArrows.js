import { Color, DynamicDrawUsage, InstancedMesh, LatheGeometry, MeshBasicMaterial, Object3D, Vector2, Vector3 } from 'three';

const MAX_ARROWS = 720;
const up = new Vector3(0, 1, 0);
const blue = new Color(0x007aff), cyan = new Color(0x00d7ed);
const amber = new Color(0xffad00), red = new Color(0xff2820);
const wrap = (x, half) => x - 2 * half * Math.floor((x + half) / (2 * half));

// Advect a small volume of tracers around the watched model. Wrap in world
// space so camera turns and aircraft motion don't drag the wind along.
export class WindArrows {
  constructor() {
    const profile = [[0, -0.5], [0.032, -0.5], [0.032, 0.15], [0.105, 0.15], [0, 0.5]];
    const geometry = new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 8);
    const material = new MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, fog: false });
    this.mesh = new InstancedMesh(geometry, material, MAX_ARROWS);
    this.mesh.name = 'Wind arrows';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.points = Array.from({ length: MAX_ARROWS }, () => new Vector3());
    this.arrow = new Object3D();
    this.velocity = new Vector3();
    this.view = new Vector3();
    this.tint = new Color();
    this.sample = {};
    this.local = {};
  }

  update(dt, wind, ground, focus, camera, settings = {}) {
    const { windArrowDensity, windArrowRange } = settings;
    const limit = windArrowDensity === 'dense' ? MAX_ARROWS : windArrowDensity === 'sparse' ? 120 : 360;
    const range = windArrowRange === 'field' ? 120 : windArrowRange === 'close' ? 18 : 36;
    const reseed = limit !== this.limit || range !== this.range;
    this.limit = limit;
    this.range = range;
    const { mesh, velocity, arrow, view, tint, sample } = this;
    const floor = ground.heightAt(focus.x, focus.z);
    this.local.speed = wind.at(focus, 0, velocity, focus.y - floor, this.local).length();
    let count = 0;
    for (let i = 0; i < limit; i++) {
      const p = this.points[i];
      // Keep a denser layer at flying height to show wind shear on final.
      const half = i % 3 === 0 ? 5 : 15;
      const centreY = Math.max(focus.y, floor + half);
      // Refill the entire volume on a range change. Use a deterministic
      // distribution so the visualisation never advances the gust RNG.
      if (reseed) p.set(
        focus.x + ((i * 0.754877666 % 1) * 2 - 1) * range,
        centreY + ((i * 0.569840291 % 1) * 2 - 1) * half,
        focus.z + ((i + 0.5) * 2 / limit - 1) * range);
      const x = wrap(p.x - focus.x, range);
      const z = wrap(p.z - focus.z, range);
      const y = wrap(p.y - centreY, half);
      p.set(focus.x + x, centreY + y, focus.z + z);
      const agl = p.y - ground.heightAt(p.x, p.z);
      if (agl < 0.3) {
        // Recycle a descending tracer above the terrain.
        if (dt > 0) p.y += 2 * half - 1;
        continue;
      }
      const speed = wind.at(p, 0, velocity, agl, sample).length();
      arrow.position.copy(p);
      p.addScaledVector(velocity, dt);
      if (speed < 0.08) continue;
      view.copy(arrow.position).applyMatrix4(camera.matrixWorldInverse);
      if (view.z > -3) continue;
      const screenHeight = -2 * view.z / camera.projectionMatrix.elements[5];
      // Leave a clear sight line to the model and shrink at the volume edges.
      const gap = Math.hypot(view.x, view.y) / screenHeight;
      const fade = Math.min(1, (range - Math.max(Math.abs(x), Math.abs(z))) / (range / 6),
        (half - Math.abs(y)) / (half / 5), agl, (gap - 0.05) * 16, -view.z - 3);
      if (fade <= 0) continue;
      const length = Math.min(Math.min(0.6 + 0.35 * speed, 5) * Math.max(1, range / 60), screenHeight * 0.095) * fade;
      arrow.scale.setScalar(length);
      arrow.quaternion.setFromUnitVectors(up, velocity.normalize());
      arrow.updateMatrix();
      mesh.setMatrixAt(count, arrow.matrix);
      const gust = sample.disturbance;
      if (gust < 0.8) tint.copy(blue).lerp(cyan, gust / 0.8);
      else if (gust < 1.5) tint.copy(cyan).lerp(amber, (gust - 0.8) / 0.7);
      else tint.copy(amber).lerp(red, Math.min(1, (gust - 1.5) / 1.5));
      mesh.setColorAt(count++, tint);
    }
    mesh.count = count;
    mesh.visible = count > 0;
    if (count) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }
}
