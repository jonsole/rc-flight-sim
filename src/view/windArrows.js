import { Color, DynamicDrawUsage, InstancedMesh, LatheGeometry, MeshBasicMaterial, Object3D, Vector2, Vector3 } from 'three';

const COUNT = 360;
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
    this.mesh = new InstancedMesh(geometry, material, COUNT);
    this.mesh.name = 'Wind arrows';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    // Deterministic distribution, independent of the simulation's gust RNG.
    this.points = Array.from({ length: COUNT }, (_, i) => new Vector3(
      (i * 0.754877666 % 1) * 72, (i * 0.569840291 % 1) * 30, (i + 0.5) * 72 / COUNT));
    this.arrow = new Object3D();
    this.velocity = new Vector3();
    this.view = new Vector3();
    this.tint = new Color();
    this.sample = {};
    this.local = {};
  }

  update(dt, wind, ground, focus, camera) {
    const { mesh, velocity, arrow, view, tint, sample } = this;
    const floor = ground.heightAt(focus.x, focus.z);
    this.local.speed = wind.at(focus, 0, velocity, focus.y - floor, this.local).length();
    let count = 0;
    for (let i = 0; i < COUNT; i++) {
      const p = this.points[i];
      // Keep a denser layer at flying height to show wind shear on final.
      const half = i % 3 === 0 ? 5 : 15;
      const centreY = Math.max(focus.y, floor + half);
      const x = wrap(p.x - focus.x, 36);
      const z = wrap(p.z - focus.z, 36);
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
      const fade = Math.min(1, (36 - Math.max(Math.abs(x), Math.abs(z))) / 6,
        (half - Math.abs(y)) / (half / 5), agl, (gap - 0.05) * 16, -view.z - 3);
      if (fade <= 0) continue;
      const length = Math.min(0.6 + 0.35 * speed, 5, screenHeight * 0.095) * fade;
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
