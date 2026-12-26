// Tree shapes for the instanced woods: a few broadleaf and conifer variants
// so neighbouring trees don't look identical.
//  - Broadleaf crowns: several lumpy blobs merged into one billowy canopy,
//    darker underneath and inside, lighter on top.
//  - Conifers: stacked tiers with ragged lower edges.
//  - Trunks with a couple of branch stubs.
// Shapes are unit sized: crowns fit a radius-1 sphere at the origin;
// conifers stand on y = 0 with radius 1 at the base and height 1; trunks
// rise from y = 0 to 1. Colours are per vertex (shading), tinted per tree.
import { ShaderChunk, IcosahedronGeometry, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Vector3, CatmullRomCurve3, TubeGeometry } from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, noise3, crownClumps, lumpScale } from '../sim/treeShapes.js';

const ni = (g) => (g.index ? g.toNonIndexed() : g);

function shade(geo, fn) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const col = [];
  const v = new Vector3();
  const nv = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    nv.fromBufferAttribute(n, i);
    const c = fn(v, nv);
    col.push(c[0], c[1], c[2]);
  }
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  return geo;
}

/**
 * A billowy broadleaf crown (unit radius): distinct leaf clumps with dark
 * gaps between them. `detail` 2 is full detail (~2200 triangles); 1 (~550)
 * and 0 (~140) are for trees further away and slower devices.
 */
export function broadleafCrown(seed, detail = 2) {
  // Clump layout shared with the collisions (src/sim/treeShapes.js).
  const parts = crownClumps(seed).map(([x, y, z, r]) => new IcosahedronGeometry(r, detail).translate(x, y, z));
  let geo = mergeGeometries(parts.map(ni));
  // Leafy lumps on each clump.
  const p = geo.attributes.position;
  const v = new Vector3();
  let max = 0;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(lumpScale(v, seed));
    p.setXYZ(i, v.x, v.y, v.z);
    max = Math.max(max, v.length());
  }
  geo.scale(1 / max, 1 / max, 1 / max);
  // Weld shared corners so the canopy is smoothly lit, not faceted.
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo, 1e-4);
  geo.computeVertexNormals();
  const ss = (e0, e1, x) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  geo = shade(geo, (pos, nrm) => {
    // Gaps between clumps (closer to the middle) fall into shadow; the
    // underside is darker, sunlit tops lighter.
    const gap = 0.5 + 0.55 * ss(0.45, 0.95, pos.length());
    const top = 0.62 + 0.28 * (pos.y * 0.5 + 0.5) + 0.12 * Math.max(0, nrm.y);
    const k = gap * top * (0.88 + 0.24 * noise3(pos.x * 7, pos.y * 7, pos.z * 7 + seed));
    return [k, k * 1.02, k * 0.9];
  });
  return geo;
}

/**
 * A distant broadleaf crown (unit radius): one lumpy blob, ~80 triangles,
 * shaded like the full crown. Reads as a tree from a few hundred metres.
 */
export function blobCrown(seed) {
  let geo = ni(new IcosahedronGeometry(1, 1));
  const p = geo.attributes.position;
  const v = new Vector3();
  let max = 0;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(0.85 + 0.3 * noise3(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7));
    p.setXYZ(i, v.x, v.y, v.z);
    max = Math.max(max, v.length());
  }
  geo.scale(1 / max, 1 / max, 1 / max);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo, 1e-4);
  geo.computeVertexNormals();
  return shade(geo, (pos, nrm) => {
    const top = 0.62 + 0.28 * (pos.y * 0.5 + 0.5) + 0.12 * Math.max(0, nrm.y);
    const k = 0.85 * top * (0.9 + 0.2 * noise3(pos.x * 5, pos.y * 5, pos.z * 5 + seed));
    return [k, k * 1.02, k * 0.9];
  });
}

/**
 * A conifer, radius 1 at the base and 1 tall: many overlapping tiers of
 * drooping boughs with uneven, star-shaped edges (bough tips), getting
 * narrower towards a thin spire. Drawn double-sided so the undersides of the
 * boughs show from below.
 */
export function conifer(seed) {
  const rnd = rng(seed);
  const parts = [];
  const tiers = 7 + Math.floor(rnd() * 2);
  const SIDES = 14;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = (1 - t * 0.86) * (0.9 + rnd() * 0.14);
    const h = 0.24 - t * 0.09;
    const g = new ConeGeometry(r, h, SIDES, 2, true);
    const p = g.attributes.position;
    const phase = rnd() * 10;
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k);
      const x = p.getX(k);
      const z = p.getZ(k);
      const rim = (h / 2 - y) / h; // 0 at the tip, 1 at the rim
      if (rim < 0.01) continue;
      // Bough tips: the rim pokes out and in, and droops between them.
      const a = Math.atan2(z, x);
      const lobe = noise3(Math.cos(a) * 2.2 + phase, Math.sin(a) * 2.2, i * 3.7);
      const s = 1 + (lobe - 0.5) * 0.32 * rim;
      p.setXYZ(k, x * s, y - rim * rim * (0.02 + (1 - lobe) * 0.05), z * s);
    }
    // Each tier a little off-centre and turned, so they don't line up.
    g.rotateY(rnd() * Math.PI);
    g.translate((rnd() - 0.5) * 0.04 * r, 0.05 + t * 0.8 + h / 2, (rnd() - 0.5) * 0.04 * r);
    parts.push(ni(g));
  }
  // Thin spire.
  parts.push(ni(new ConeGeometry(0.07, 0.16, 7, 1, true).translate(0, 0.05 + 0.8 + 0.08, 0)));
  let geo = mergeGeometries(parts);
  let top = 0;
  const pp = geo.attributes.position;
  for (let i = 0; i < pp.count; i++) top = Math.max(top, pp.getY(i));
  geo.scale(1, 1 / top, 1);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo, 1e-4);
  geo.computeVertexNormals();
  geo = shade(geo, (pos) => {
    // Darker low down and deep inside each tier, lighter bough tips.
    const rr = Math.hypot(pos.x, pos.z);
    const outer = rr / Math.max(0.08, 1 - pos.y * 0.86);
    const k = (0.5 + 0.45 * pos.y) * (0.7 + 0.4 * Math.min(1, outer)) * (0.9 + 0.2 * noise3(pos.x * 9, pos.y * 9, pos.z * 9));
    return [k * 0.92, k, k * 0.95];
  });
  return geo;
}

/**
 * A tube along a curve whose radius tapers from r0 to r1 (end may be capped
 * by the crown, so it's left open).
 */
function taperedTube(points, r0, r1, radial = 6, segs = 5, round = false) {
  const curve = new CatmullRomCurve3(points);
  const g = new TubeGeometry(curve, segs, 1, radial, false);
  const p = g.attributes.position;
  const v = new Vector3();
  const c = new Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, c);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(p, k).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(k, v.x, v.y, v.z);
    }
  }
  if (round) {
    g.deleteAttribute('uv');
    return g; // indexed: stays smoothly lit
  }
  return ni(g);
}

/**
 * A broadleaf trunk for a tree 1 unit tall (scaled by the tree height): a
 * flared, slightly crooked trunk that forks into a handful of limbs reaching
 * up and out into the crown, each with a smaller side branch.
 */
/**
 * A broadleaf trunk for a tree 1 unit tall; `tp` its species' trunk
 * (src/world/species.js WOOD): `top` where it forks, its main `limbs` (how
 * many), where they leave it (`y0`), their angle up (`up`, radians) and
 * length (`len`), and thickness (`limbR`).
 */
export function trunk(seed, detailed = false, tp = {}, { stemOnly = false } = {}) {
  // Detailed (close up): rounder, finer, with more side branches.
  const R = detailed ? 2 : 1;
  const tube = (pts, r0, r1, radial, segs) => taperedTube(pts, r0, detailed ? Math.max(r1 * 0.5, 0.001) : r1, radial * R - (detailed ? 2 : 0), segs * R, detailed);
  const rnd = rng(seed);
  // The first value of this generator is nearly zero for small seeds.
  const lean = (noise3(seed * 0.37, 1.1, 0.7) - 0.5) * 0.026;
  const top = tp.top ?? 0.56;
  const parts = [
    tube([
      new Vector3(0, 0, 0),
      new Vector3(lean * 0.3 + (rnd() - 0.5) * 0.006, top * 0.35, (rnd() - 0.5) * 0.006),
      new Vector3(lean * 0.7, top * 0.7, (rnd() - 0.5) * 0.01),
      new Vector3(lean, top, 0),
      // (No thicker at its end than the limbs that take over; a stem that runs
      // on up to the top, as thin as a twig.)
    ], 0.024, top > 0.7 ? 0.0035 : 0.0055, 7, 6),
    // Root flare.
    detailed
      ? new CylinderGeometry(0.022, 0.036, 0.04, 14, 2, true).translate(0, 0.02, 0).deleteAttribute('uv')
      : ni(new CylinderGeometry(0.022, 0.034, 0.03, 7, 1, true).translate(0, 0.015, 0)),
  ];
  // Buttresses run down into the ground. Keep the same angular
  // pattern at both distances without adding extra meshes.
  const base = parts[1].attributes.position;
  for (let i = 0; i < base.count; i++) {
    const angle = Math.atan2(base.getZ(i), base.getX(i));
    const foot = Math.max(0, 1 - base.getY(i) / 0.04);
    const ridge = Math.max(0, Math.sin(angle * 5 + seed) + 0.35 * Math.cos(angle * 3));
    const k = 1 + foot * foot * (ridge * 0.65 - 0.08);
    base.setXYZ(i, base.getX(i) * k, base.getY(i), base.getZ(i) * k);
  }
  // Leafy crowns carry their own connected limbs, even in winter. Only
  // the classic solid crown needs separate branches on its trunk.
  const [few, many] = tp.limbs ?? [5, 6];
  const limbs = stemOnly ? 0 : few + Math.floor(rnd() * (many - few + 1));
  const pick = (range, a, b) => (range ? range[0] + rnd() * (range[1] - range[0]) : a + rnd() * b);
  for (let i = 0; i < limbs; i++) {
    const az = (i / limbs) * Math.PI * 2 + rnd() * 0.8;
    const y0 = Math.min(top - 0.01, pick(tp.y0, 0.3, 0.16));
    const up = pick(tp.up, 0.55, 0.45); // 30-55 degrees above level (average)
    // The crown supplies the long forks. Keep trunk stubs inside that
    // framework so they do not spear out past the outer leaves.
    const len = pick(tp.len, 0.17, 0.1) * 0.70;
    const dir = new Vector3(Math.cos(az) * Math.cos(up), Math.sin(up), Math.sin(az) * Math.cos(up));
    const start = new Vector3(lean * (y0 / top), y0, 0);
    const mid = start.clone().addScaledVector(dir, len * 0.5);
    // Stronger elbows in old spreading trees than in slender leaders.
    const elbow = len * (tp.barkRelief === 1 ? 0.15 : 0.055) * Math.sin(seed + i * 2.4);
    mid.x -= Math.sin(az) * elbow;
    mid.z += Math.cos(az) * elbow;
    mid.y += len * 0.04;
    const end = start.clone().addScaledVector(dir, len);
    end.y += len * 0.15; // curving upwards
    const r0 = Math.max(0.003, 0.0085 - (y0 - 0.3) * 0.02) * (tp.limbR ?? 1);
    parts.push(tube([start, mid, end], r0, 0.0025, 5, 4));
    // A side branch from about halfway along.
    const az2 = az + (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 0.5);
    const d2 = new Vector3(Math.cos(az2) * 0.7, 0.7, Math.sin(az2) * 0.7).normalize();
    const s2 = mid.clone();
    parts.push(tube([s2, s2.clone().addScaledVector(d2, len * 0.3), s2.clone().addScaledVector(d2, len * 0.55).add(new Vector3(0, len * 0.06, 0))], r0 * 0.55, 0.0018, 4, 3));
    if (detailed) {
      // Close up: another side branch, further out, the other way.
      const az3 = az - (az2 - az) * 0.8;
      const d3 = new Vector3(Math.cos(az3) * 0.75, 0.65, Math.sin(az3) * 0.75).normalize();
      const s3 = new CatmullRomCurve3([start, mid, end]).getPoint(0.75);
      parts.push(tube([s3, s3.clone().addScaledVector(d3, len * 0.25), s3.clone().addScaledVector(d3, len * 0.45).add(new Vector3(0, len * 0.05, 0))], r0 * 0.4, 0.0018, 4, 3));
    }
  }
  const geo = mergeGeometries(parts);
  geo.computeVertexNormals();
  if (detailed) {
    const relief = new Float32Array(geo.attributes.position.count).fill(tp.barkRelief ?? 0.65);
    geo.setAttribute('aBark', new Float32BufferAttribute(relief, 1));
  }
  return shade(geo, (pos) => {
    // Darker at the foot and in the crown's shade, a little mottled.
    const k = (0.7 + 0.5 * Math.min(1, pos.y / 0.3)) * (pos.y > 0.4 ? 0.8 : 1) * (0.9 + 0.2 * noise3(pos.x * 90, pos.y * 40, pos.z * 90));
    return [k, k, k];
  });
}

/** A plain trunk for distant broadleaf trees: a tapering post into the crown. */
export function simpleTrunk() {
  const geo = taperedTube([new Vector3(0, 0, 0), new Vector3(0, 0.3, 0), new Vector3(0, 0.56, 0)], 0.022, 0.01, 5, 2);
  geo.computeVertexNormals();
  return shade(geo, (pos) => {
    const k = 0.7 + 0.45 * Math.min(1, pos.y / 0.3);
    return [k, k, k];
  });
}

/** A conifer trunk for a tree 1 unit tall: straight, tapering, up almost to the tip (its top tiers hang on it). */
export function coniferTrunk() {
  const geo = taperedTube([new Vector3(0, 0, 0), new Vector3(0, 0.35, 0), new Vector3(0, 0.7, 0), new Vector3(0, 0.98, 0)], 0.018, 0.002, 6, 4);
  geo.computeVertexNormals();
  return shade(geo, (pos) => {
    const k = 0.75 + 0.4 * Math.min(1, pos.y / 0.2);
    return [k, k * 0.95, k * 0.9];
  });
}

// Add light transmitted through backlit foliage after cloud and terrain
// shadows attenuate the directional light. Distant cards also contain bark.
export function leafLighting(shadow = 1) {
  const chunk = shadow > 0 ? ShaderChunk.lights_fragment_begin
    : ShaderChunk.lights_fragment_begin.replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap[^;]*;/, '');
  return chunk
    .replace('directionalLightShadow.shadowIntensity,',
      `directionalLightShadow.shadowIntensity * ${shadow.toFixed(2)},`)
    .replace(/(getDirectionalLightInfo\([\s\S]*?)(RE_Direct\()/, `$1
      #ifdef IMPOSTOR
        if (leaf)
      #endif
      {
        float facing = max(dot(-geometryViewDir, directLight.direction), 0.0);
        float back = max(-dot(geometryNormal, directLight.direction), 0.0);
        // The normal belongs to a whole spray, so even a side-on spray
        // has some blades facing away from us. Keep the original diffuse
        // term outside the forward lobe. Moonlight is below the threshold.
        float lobe = facing * facing;
        lobe *= lobe;
        float sun = smoothstep(0.32, 1.35, directLight.color.r);
        float through = back * (0.22 + 0.52 * lobe);
        vec3 scatter = vec3(1.15, 1.04, 0.65) * through;
        scatter += vec3(1.78, 1.32, 0.32) * sun * lobe
          * (0.58 + 0.66 * back) * leafExposure;
        reflectedLight.directDiffuse += directLight.color * BRDF_Lambert(bareColour)
          * scatter * (1.0 - snowMask);
      }
      $2`);
}

/**
 * Shared state for the leaf shader: time and wind (m/s, blowing towards
 * dir), and the season (src/world/seasons.js): how bare the broadleaves
 * are, how far into autumn colour, how fresh the spring green.
 */
export const leafUniforms = {
  uLeafTime: { value: 0 },
  uWindSpeed: { value: 0 },
  uWindDir: { value: new Vector3(1, 0, 0) },
  uBare: { value: 0 },
  uAutumn: { value: 0 },
  uFresh: { value: 0 },
};

/**
 * Leaves: mottled colour (lighter and darker patches across each crown) and
 * a gentle sway that only starts once the wind is fairly strong. Add after
 * addCloudShadows, whose noise and world position this reuses.
 */
export function addLeafShading(material) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    Object.assign(shader.uniforms, leafUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uLeafTime;\nuniform float uWindSpeed;\nuniform vec3 uWindDir;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        {
          // Nothing in light winds, building up from 3 to 10 m/s.
          float k = smoothstep(3.0, 10.0, uWindSpeed);
          if (k > 0.0) {
            mat3 m = mat3(instanceMatrix);
            vec3 s2 = vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]));
            float hgt = sqrt(s2.y);
            vec3 org = instanceMatrix[3].xyz;
            float ph = org.x * 0.05 + org.z * 0.07; // gusts roll across the woods
            float gust = 0.45 + 0.4 * sin(uLeafTime * 0.9 - ph) + 0.15 * sin(uLeafTime * 2.1 - ph * 1.6);
            #ifdef CONIFER
              float bend = position.y * position.y; // shapes stand on y = 0, 1 tall
            #else
              float bend = smoothstep(-1.0, 1.0, position.y); // crowns centred on 0
              bend *= bend;
            #endif
            // Metres at the top of the tree, along the wind.
            float metres = k * gust * 0.11 * min(hgt, 8.0) * bend;
            // Small leafy flutter on top.
            vec3 fl = vec3(sin(uLeafTime * 5.3 + position.x * 9.0 + ph), 0.0, cos(uLeafTime * 4.7 + position.z * 9.0 + ph)) * 0.1 * k * bend;
            vec3 w = uWindDir * metres + fl;
            // World-space offset into the tree's own (rotated, scaled) space.
            transformed += (transpose(m) * w) / s2;
          }
        }
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBare;\nuniform float uAutumn;\nuniform float uFresh;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 wp = vCloudWorld;
          // (Leaf cards have their texture's own mottling: spared the work.)
          #ifndef FLUFFY
          float m = cNoise(wp.xz * 0.45 + wp.y * 0.6) * 0.6 + cNoise(wp.xz * 1.7 - wp.y * 1.3) * 0.4;
          diffuseColor.rgb *= mix(vec3(0.84, 0.86, 0.86), vec3(1.12, 1.12, 0.96), m);
          #endif
          // Pull vivid greens towards olive and blue-green. Use the green
          // fraction to leave brown bark and autumn colours alone.
          vec3 albedo = diffuseColor.rgb;
          float green = smoothstep(0.0, 0.36, (albedo.g - max(albedo.r, albedo.b)) / max(albedo.g, 0.001));
          float value = dot(albedo, vec3(0.3, 0.55, 0.15));
          vec3 foliage = mix(albedo, vec3(value), 0.37) * vec3(0.88, 0.73, 0.93);
          diffuseColor.rgb = mix(albedo, foliage, green);
          #ifndef CONIFER
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
          // Each tree turns its own colour in autumn (by where it stands),
          // from yellow through orange to brown, some later than others.
          #ifndef SPECIES
          if (uAutumn > 0.0) {
            float tone = cNoise(wp.xz * 0.09 + 7.0);
            float turn = uAutumn * smoothstep(0.15, 0.6, tone + uAutumn * 0.6);
            vec3 autumnCol = mix(vec3(2.3, 1.85, 0.55), mix(vec3(2.4, 1.15, 0.35), vec3(1.5, 0.95, 0.55), step(0.7, tone)), smoothstep(0.35, 0.65, tone));
            diffuseColor.rgb = mix(diffuseColor.rgb, lum * autumnCol, turn);
          }
          // New leaves in spring: paler, fresher green.
          diffuseColor.rgb = mix(diffuseColor.rgb, lum * vec3(1.15, 1.75, 0.6), uFresh * 0.5);
          #endif
          // Winter: bare. Most of the crown goes (see-through), what's left
          // is grey-brown twigs. (Leafy crowns, src/world/fluffy.js, lose
          // their leaf cards instead.)
          #ifndef FLUFFY
          if (uBare > 0.0) {
            float twigs = cNoise(wp.xz * 2.3 + wp.y * 1.9) * 0.55 + cNoise(vec2(wp.x + wp.z, wp.y) * 6.1) * 0.45;
            if (twigs < uBare * 0.82) discard;
            diffuseColor.rgb = mix(diffuseColor.rgb, lum * vec3(1.25, 1.05, 0.9), uBare);
          }
          #endif
          #endif
        }`);
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|leaves`;
  material.needsUpdate = true;
  return material;
}
