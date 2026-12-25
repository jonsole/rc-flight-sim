// Camera-local field vegetation. One shared geometry per type, repeated
// on a fixed world grid so a flyby never rearranges the grass.
import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh,
  Frustum, Matrix4, MeshLambertMaterial, Object3D, Sphere, Vector3,
} from 'three';
import { bareSurfaceAt, heightAt, normalAt, RUNWAY, SURFACES } from '../sim/terrain.js';
import { inField, worldToClub, LOCATION } from '../sim/location.js';
import { noise3, rng } from '../sim/treeShapes.js';
import { addCloudShadows } from './clouds.js';
import { snowUniforms } from './snow.js';
import { GRASS_WIND_GLSL, grassWindUniforms } from './grassWind.js';
import { inLake } from '../sim/lake.js';
import { onTrack } from './woodland.js';
import { plantFade } from './plantFade.js';
import { grassRange } from './quality.js';
import { WASH_GLSL, washUniforms } from './grassWash.js';

function patch(kind) {
  const flower = kind === 'flowers', cut = kind === 'cut';
  const rnd = rng(6593);
  const pos = [], colors = [], indices = [], spine = [];
  const point = (x, y, z, r, g, b) => {
    pos.push(x, y, z);
    colors.push(r, g, b);
    return pos.length / 3 - 1;
  };
  const count = flower ? 5 : cut ? 65 : 40;
  let x = 0, z = 0;
  for (let i = 0; i < count; i++) {
    const a = rnd() * 6.283, dx = Math.cos(a), dz = Math.sin(a);
    if (flower || i % (cut ? 5 : 4) === 0) {
      x = (rnd() - 0.5) * (cut ? 0.48 : 0.92);
      z = (rnd() - 0.5) * (cut ? 0.48 : 0.92);
    } else {
      x += dx * (cut ? 0.02 : 0.048);
      z += dz * (cut ? 0.02 : 0.048);
    }
    const h = (flower ? 0.45 : cut ? 0.056 : 0.33) * (0.55 + rnd() * 0.65);
    const lean = h * (flower ? 0.12 : 0.24 + rnd() * 0.62);
    const w = flower ? 0.005 : cut ? 0.008 : 0.011;
    const light = 0.68 + rnd() * 0.48;
    // All vertices of a stem and its bloom share one stable fade phase.
    const phase = (i * 0.618034) % 1;
    const blade = (t, side, k) => {
      spine.push(x + dx * lean * t * t, h * t, z + dz * lean * t * t, phase);
      const value = light * k;
      return point(x + dx * lean * t * t - dz * side * w, h * t, z + dz * lean * t * t + dx * side * w,
        value * (0.12 + t * 0.12), value * 0.31, value * 0.055);
    };
    const base = blade(-0.06, -0.6, cut ? 0.56 : 0.36);
    blade(-0.06, 0.6, cut ? 0.56 : 0.36);
    if (cut) {
      blade(1, 0, 1.22);
      indices.push(base, base + 1, base + 2);
    } else {
      blade(0.6, -1, 0.92);
      blade(0.6, 1, 1.06);
      blade(1, 0, 1.32);
      for (const n of [0, 1, 2, 2, 1, 3, 2, 3, 4]) indices.push(base + n);
    }
    if (!flower) continue;
    const cx = x + dx * lean, cz = z + dz * lean;
    // Collapse petals into the flower head, never towards the ground.
    spine.push(cx, h, cz, phase);
    const centre = point(cx, h, cz, 1, 0.49, 0.03);
    const yellow = rnd() < 0.5;
    for (let j = 0; j < 7; j++) {
      const angle = j * Math.PI * 2 / 7;
      const petal = (offset) => point(cx + Math.cos(angle + offset) * 0.035,
        h + 0.011 + Math.sin(angle + a) * 0.016, cz + Math.sin(angle + offset) * 0.035,
        1, yellow ? 0.72 : 0.98, yellow ? 0.06 : 0.86);
      spine.push(cx, h, cz, phase, cx, h, cz, phase);
      indices.push(centre, petal(-0.38), petal(0.38));
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.setAttribute('plantSpine', new Float32BufferAttribute(spine, 4));
  geo.setIndex(indices);
  // Treat the tufts as a softly lit surface. Vertical blade normals
  // otherwise produce black slivers on the shaded side of every tuft.
  const normals = new Float32Array(pos.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  return geo;
}

function batch(kind, radius, capacity) {
  const mat = addCloudShadows(new MeshLambertMaterial({ side: DoubleSide, vertexColors: true, transparent: true, forceSinglePass: true }));
  const prev = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => 'meadow-' + radius;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, grassWindUniforms, snowUniforms, washUniforms);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal *= faceDirection;');
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uSnow, uSnowLine;
        ${GRASS_WIND_GLSL}
        ${WASH_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 root = instanceMatrix[3].xyz;
        float snow = max(uSnow, smoothstep(uSnowLine - 60.0, uSnowLine + 60.0, root.y));
        vec2 sway = grassBend(root.xz) * ${kind === 'cut' ? '0.38' : '1.0'};
        vec3 wake = grassWash(root);
        vec2 bend = sway + wake.xy;
        vec3 local = transpose(mat3(instanceMatrix)) * vec3(bend.x, 0.0, bend.y);
        transformed += local * max(transformed.y, 0.0) / length(instanceMatrix[0].xyz);
        transformed.y *= (1.0 - 0.36 * dot(sway, sway)) * (1.0 - 0.7 * wake.z);
        transformed *= 1.0 - smoothstep(0.03, 0.62, snow);`);
    plantFade(shader, radius.toFixed(1));
  };
  const mesh = new InstancedMesh(patch(kind), mat, capacity);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  if (kind !== 'flowers') mesh.setColorAt(0, new Color());
  mesh.count = 0;
  return mesh;
}

export class Meadow {
  constructor(quality, setting) {
    const range = grassRange(quality, setting);
    this.radius = range.rough;
    this.near = range.cut;
    // Grid recentres every 6 m. Five metres covers the diagonal movement.
    const cells = (2 * (this.radius + 5)) ** 2;
    this.cut = batch('cut', this.near, (4 * (this.near + 5)) ** 2);
    this.rough = batch('rough', this.radius, cells);
    this.flowers = batch('flowers', this.radius, cells);
    this.meshes = [this.cut, this.rough, this.flowers];
    this.frustum = new Frustum();
    this.view = new Matrix4();
    this.previous = new Matrix4();
    this.patch = new Sphere();
    // Preserve the complete local grid while the visible subset changes.
    this.batches = this.meshes.map(mesh => ({
      mesh, count: 0, radius: mesh === this.cut ? this.near : this.radius,
      matrices: new Float32Array(mesh.instanceMatrix.array.length),
      colors: mesh === this.flowers ? null : new Float32Array(mesh.instanceMatrix.count * 3),
      slots: new Int32Array(mesh.instanceMatrix.count),
    }));
  }

  season(day, s) {
    for (const m of [this.cut, this.rough]) {
      m.material.color.setRGB(1 + 0.65 * s.dry, 1 - 0.28 * s.bare, 1);
    }
    this.flowers.material.visible = day >= 106 && day <= 263;
  }

  update(camera, viewCamera) {
    const rebuilt = this.rebuild(camera);
    if (viewCamera) {
      this.view.multiplyMatrices(viewCamera.projectionMatrix, viewCamera.matrixWorldInverse);
      if (!rebuilt && this.filtered && this.previous.equals(this.view)) return;
      this.previous.copy(this.view);
      this.frustum.setFromProjectionMatrix(this.view);
    } else if (!rebuilt && !this.filtered) return;
    this.filtered = !!viewCamera;
    for (const batch of this.batches) {
      const { mesh, matrices, colors, slots, radius } = batch;
      // Include the whole tuft at maximum scale, even bent by wind or wash.
      this.patch.radius = mesh === this.cut ? 1 : 4;
      let n = 0, first = Infinity, end = 0;
      for (let i = 0; i < batch.count; i++) {
        if (viewCamera) {
          const root = this.patch.center.fromArray(matrices, i * 16 + 12);
          if (root.distanceToSquared(camera) >= radius * radius || !this.frustum.intersectsSphere(this.patch)) continue;
        }
        // Keep the original draw order. Send only slots that changed.
        if (rebuilt || slots[n] !== i) {
          slots[n] = i;
          for (let k = 0; k < 16; k++) mesh.instanceMatrix.array[n * 16 + k] = matrices[i * 16 + k];
          if (colors) for (let k = 0; k < 3; k++) mesh.instanceColor.array[n * 3 + k] = colors[i * 3 + k];
          first = Math.min(first, n);
          end = n + 1;
        }
        n++;
      }
      mesh.count = n;
      if (end > first) {
        for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) {
          if (!attr) continue;
          // A hidden batch may still have a pending GPU upload.
          for (const { start, count } of attr.updateRanges) {
            first = Math.min(first, start / attr.itemSize);
            end = Math.max(end, (start + count) / attr.itemSize);
          }
          attr.clearUpdateRanges();
          attr.addUpdateRange(first * attr.itemSize, (end - first) * attr.itemSize);
          attr.needsUpdate = true;
        }
      }
    }
  }

  rebuild(camera) {
    const x = Math.round(camera.x / 6) * 6, z = Math.round(camera.z / 6) * 6;
    // Skip whole batches once the camera climbs above their fade range.
    // The flying fields are levelled around y=0. Allow for sloping edges.
    const high = (camera.y ?? 0) > this.radius + 12;
    const aboveCut = (camera.y ?? 0) > this.near + 12;
    if (x === this.x && z === this.z && high === this.high && aboveCut === this.aboveCut) return false;
    this.aboveCut = aboveCut;
    this.high = high;
    this.x = x;
    this.z = z;
    for (const batch of this.batches) {
      batch.count = 0;
      batch.slots.fill(-1);
    }
    if (high) return true;
    const obj = new Object3D(), tint = new Color(), up = new Vector3(0, 1, 0), normal = new Vector3();
    const plant = (px, pz, cut, rnd) => {
      if (!inField(px, pz) || inLake(px, pz)) return;
      if (!LOCATION.data && onTrack(px, pz)) return;
      const surface = bareSurfaceAt(px, pz);
      if (surface !== (cut ? SURFACES.grass : SURFACES.rough)) return;
      const [cx, cz] = worldToClub(px, pz);
      if (RUNWAY.style !== 'none' && Math.abs(cx - RUNWAY.x) < RUNWAY.length / 2 + 0.45 &&
        Math.abs(cz - RUNWAY.z) < RUNWAY.width / 2 + 0.45) return;
      const richness = noise3(px * 0.18, 7, pz * 0.18);
      if (rnd() > 0.48 + 0.65 * richness) return;
      obj.position.set(px, heightAt(px, pz), pz);
      normalAt(px, pz, normal);
      obj.quaternion.setFromUnitVectors(up, normal);
      obj.rotateY(rnd() * Math.PI * 2);
      obj.scale.setScalar(0.54 + richness * 0.45 + rnd() * 0.41);
      obj.updateMatrix();
      const batch = this.batches[cut ? 0 : 1];
      obj.matrix.toArray(batch.matrices, batch.count * 16);
      tint.setRGB(1.17 - richness * 0.64, 0.79 + rnd() * 0.26, 1).toArray(batch.colors, batch.count++ * 3);
      if (!cut && richness > 0.38 && rnd() < 0.39) {
        const flowers = this.batches[2];
        obj.matrix.toArray(flowers.matrices, flowers.count++ * 16);
      }
    };
    for (const cut of [true, false]) {
      // Without a separate mowing layout the entire field is cut.
      if (cut ? aboveCut : !LOCATION.layout.mown) continue;
      const r = (cut ? this.near : this.radius) + 5, step = cut ? 0.5 : 1;
      for (let i = x - r; i < x + r; i += step) for (let j = z - r; j < z + r; j += step) {
        const seed = (Math.imul(2 * i, 73856093) ^ Math.imul(2 * j, 19349663)) >>> 0;
        const rnd = rng(1 + seed % 2147483646);
        const px = i + rnd() * step, pz = j + rnd() * step;
        if ((px - x) ** 2 + (pz - z) ** 2 < r * r) plant(px, pz, cut, rnd);
      }
    }
    return true;
  }
}
