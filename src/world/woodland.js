import {
  BufferGeometry, Float32BufferAttribute, InstancedMesh, MeshLambertMaterial,
  DoubleSide, Object3D, Color, Vector3,
} from 'three';
import { bareSurfaceAt, heightAt, normalAt, RUNWAY, SURFACES } from '../sim/terrain.js';
import { LAKE, lakeQ } from '../sim/lake.js';
import { rng } from '../sim/treeShapes.js';
import { LOCATION, worldToClub } from '../sim/location.js';
import { CAR_PARK, TRACK } from './ground.js';
import { canopy, floorUniforms } from './canopy.js';
import { addCloudShadows } from './clouds.js';
import { GRASS_WIND_GLSL, grassWindUniforms } from './grassWind.js';
import { snowUniforms } from './snow.js';
import { plantFade } from './plantFade.js';
import { QUALITY } from './quality.js';

export function canGrow(x, z) {
  if (LAKE && lakeQ(x, z) < 1.3) return false;
  const surface = bareSurfaceAt(x, z);
  if (surface !== SURFACES.rough && surface !== SURFACES.grass) return false;
  if (LOCATION.layout.mown) return surface === SURFACES.rough;
  // With no mowing polygons, use the strip and pits in ground.js.
  const [cx, cz] = worldToClub(x, z);
  if (Math.abs(cx - RUNWAY.x) < RUNWAY.length / 2 + 26 && Math.abs(cz - RUNWAY.z) < RUNWAY.width / 2 + 26) return false;
  if (Math.abs(cx + 8) < 66 && Math.abs(cz - 12) < 42) return false;
  if (LOCATION.data) return true;
  return !onTrack(x, z);
}

export function onTrack(x, z) {
  if (x > CAR_PARK.x0 - 1 && x < CAR_PARK.x1 + 1 && z > CAR_PARK.z0 - 1 && z < CAR_PARK.z1 + 1) return true;
  for (let i = 1; i < TRACK.length; i++) {
    const [a, b] = TRACK[i - 1], dx = TRACK[i][0] - a, dz = TRACK[i][1] - b;
    const t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz)));
    if ((x - a - t * dx) ** 2 + (z - b - t * dz) ** 2 < 6.25) return true;
  }
  return false;
}

// Each instance is a small patch. Curved blades and broad leaves taper
// towards their tips. Fallen leaves sit in the terrain's tangent plane.
function patch(kind) {
  const pos = [], col = [], indices = [], spine = [];
  const rnd = rng(7291);
  const fallen = kind === 'leaves', grass = kind === 'grass';
  const count = fallen ? 14 : grass ? 19 : 17;
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + rnd() * 0.4, dx = Math.cos(a), dz = Math.sin(a);
    const small = !grass && !fallen && i >= 10;
    const x = (rnd() - 0.5) * (fallen ? 0.8 : grass ? 0.4 : 0.08) + (small ? 0.23 : 0);
    const z = (rnd() - 0.5) * (fallen ? 0.8 : grass ? 0.4 : 0.08) + (small ? 0.16 : 0);
    const len = (fallen ? 0.14 : grass ? 0.16 : 0.36) * (0.45 + rnd() * 0.65) * (small ? 0.6 : 1);
    const h = fallen ? 0.012 : (grass ? 0.23 : 0.21) * (0.45 + rnd() * 0.75) * (small ? 0.55 : 1);
    const w = len * (grass ? 0.075 : 0.18);
    const base = pos.length / 3;
    const tone = 0.6 + rnd() * 0.6;
    const vertex = (t, y, side, light) => {
      if (grass) spine.push(x + dx * t * len, y, z + dz * t * len, (i * 0.618034) % 1);
      pos.push(x + dx * t * len - dz * side * w, y, z + dz * t * len + dx * side * w);
      const k = tone * light;
      col.push(k, k * (fallen ? 0.55 + tone * 0.45 : 1), k * 0.85);
    };
    vertex(0, fallen ? 0.006 : -0.016, 0, fallen ? 0.85 : 0.28);
    if (grass) {
      vertex(0.12, h * 0.8, -1, 0.8);
      vertex(0.12, h * 0.8, 1, 1);
      vertex(1, h * 1.6, 0, 1.25);
      indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    } else {
      // Broader in the middle with a raised midrib, then taper and curl.
      vertex(0.28, h * 0.72, -0.78, 0.74);
      vertex(0.28, h * 0.72, 0.78, 0.88);
      vertex(0.54, h * 1.12, 0, 1.3);
      vertex(0.68, h * 0.93, -1, 0.81);
      vertex(0.68, h * 0.93, 1, 1);
      vertex(1, h * (0.55 + rnd() * 0.4), 0, 1.15);
      for (const v of [0, 1, 2, 2, 1, 3, 3, 1, 4, 2, 3, 5, 5, 3, 4, 5, 4, 6]) indices.push(base + v);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  if (grass) geo.setAttribute('plantSpine', new Float32BufferAttribute(spine, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function batch(kind, capacity, radius) {
  const mat = addCloudShadows(new MeshLambertMaterial({ side: DoubleSide, vertexColors: true, transparent: kind === 'grass', forceSinglePass: true }));
  const prev = mat.onBeforeCompile;
  mat.userData.patchRadius = { value: radius };
  mat.customProgramCacheKey = () => 'woodland-' + kind + radius;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.patchRadius = mat.userData.patchRadius;
    Object.assign(shader.uniforms, grassWindUniforms, snowUniforms, floorUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float patchRadius, uSnow, uSnowLine, litter;
        ${GRASS_WIND_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 root = instanceMatrix[3].xyz;
        // (Each plant grows in over its own stretch of the way there, so no
        // ring of them springs up round the camera.)
        float last = patchRadius * (0.62 + 0.38 * fract(sin(dot(floor(root.xz * 8.0), vec2(12.9898, 78.233))) * 43758.5453));
        float scalePatch = ${kind === 'grass' ? '1.0' : '1.0 - smoothstep(last - 0.45 * patchRadius, last, distance(cameraPosition, root))'};
        float cover = max(uSnow, smoothstep(uSnowLine - 60.0, uSnowLine + 60.0, root.y));
        ${kind === 'leaves' ? 'scalePatch *= litter * (1.0 - smoothstep(0.0, 0.25, cover));' : `
          scalePatch *= 1.0 - smoothstep(0.1, 0.85, cover);
          vec2 sway = grassBend(root.xz) * 0.64;
          vec3 local = transpose(mat3(instanceMatrix)) * vec3(sway.x, 0.0, sway.y);
          transformed += local * max(position.y, 0.0) / length(instanceMatrix[0].xyz);
          transformed.y *= 1.0 - 0.36 * dot(sway, sway);`}
        transformed *= scalePatch;`);
    if (kind === 'grass') plantFade(shader, 'patchRadius');
  };
  const mesh = new InstancedMesh(patch(kind), mat, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

export class Woodland {
  constructor(quality) {
    this.radius = quality === QUALITY.low ? 13 : quality === QUALITY.high ? 28 : 20;
    // Allow for a four metre camera move along each axis before rebuilding.
    this.extent = this.radius + 6;
    const capacity = (this.extent * 2) ** 2;
    this.meshes = ['grass', 'herbs', 'leaves'].map(k => batch(k, capacity, this.radius));
    [this.grass, this.herbs, this.leaves] = this.meshes;
  }

  setGrassDistance(distance) {
    this.grass.material.visible = distance > 0;
    this.grass.material.userData.patchRadius.value = Math.min(this.radius, distance);
  }

  index(trees, bushes) {
    canopy.index(trees, bushes);
    this.x = this.z = null;
  }

  season(s) {
    floorUniforms.leafCover.value = 1 - s.bare;
    floorUniforms.litter.value = Math.min(1, 0.12 + s.autumn * 0.72 + s.bare * 0.48);
    this.grass.material.color.setRGB(1 + s.dry * 0.55, 1 - s.bare * 0.25, 1);
    this.herbs.material.color.setRGB(1 + s.autumn * 0.7, 1 - s.bare * 0.4, 1);
  }

  update(camera) {
    const x = Math.round(camera.x / 8) * 8, z = Math.round(camera.z / 8) * 8;
    if (x === this.x && z === this.z) return;
    this.x = x;
    this.z = z;
    canopy.draw(x, z);
    for (const m of this.meshes) m.count = 0;
    const obj = new Object3D(), normal = new Vector3(), up = new Vector3(0, 1, 0), color = new Color();
    const e = this.extent;
    // Seed per square metre, independent of which way the camera arrived.
    for (let i = x - e; i < x + e; i++) for (let j = z - e; j < z + e; j++) {
      const seed = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
      const rnd = rng(1 + seed % 2147483646);
      const px = i + rnd(), pz = j + rnd();
      const broad = canopy.sample(px, pz, 1);
      const shade = Math.max(broad, canopy.sample(px, pz, 0));
      if (!shade || !canGrow(px, pz)) continue;
      obj.position.set(px, heightAt(px, pz), pz);
      normalAt(px, pz, normal);
      obj.quaternion.setFromUnitVectors(up, normal);
      obj.rotateY(rnd() * Math.PI * 2);
      const put = (mesh, size, hue, sat, light) => {
        obj.scale.setScalar(size);
        obj.updateMatrix();
        mesh.setMatrixAt(mesh.count, obj.matrix);
        mesh.setColorAt(mesh.count++, color.setHSL(hue, sat, light));
      };
      if (rnd() < 0.85 - shade * 0.4) {
        const herbs = rnd() < shade * 0.8;
        put(herbs ? this.herbs : this.grass, 0.52 + rnd() * 0.85, herbs ? 0.23 + rnd() * 0.07 : 0.18 + rnd() * 0.06,
          0.46, (0.17 + 0.1 * rnd()) * (1 - 0.36 * shade));
      }
      if (rnd() < broad) put(this.leaves, 0.7 + rnd() * 0.65, 0.045 + rnd() * 0.075, 0.67, 0.17 + rnd() * 0.14);
    }
    for (const m of this.meshes) {
      for (const attr of [m.instanceMatrix, m.instanceColor]) {
        if (!attr || !m.count) continue;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, m.count * attr.itemSize);
        attr.needsUpdate = true;
      }
    }
  }
}
