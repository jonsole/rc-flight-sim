// Volumetric clouds (Medium and High graphics): real 3D cumulus - lumpy, sunlit on one
// side and shadowed on the other, with soft, wispy edges - in place of the
// flat cloud bases (src/world/clouds.js) the other settings draw.
//
// After the open-source volumetric-clouds demo (github.com/leoawen/
// volumetric-clouds, MIT), made cheap enough for a game:
//   - Where the clouds are and how tall: the same 2D pattern the cloud
//     shadows on the ground use (clouds.js cloudNoise), drawn into a small
//     map around the camera every few frames - so shadows and clouds match.
//   - Their detail: a small 3D noise texture made once, which eats into the
//     edges (puffs, wisps).
//   - Drawn at half the screen's width and height (a quarter of the pixels)
//     and stretched over the sky: clouds are soft, it hardly shows.
//   - Along each line of sight through the cloud layer, a fixed number of
//     samples (the same for every pixel: no grain), each lit by a few more
//     samples towards the sun (light through the cloud: Beer-Lambert, with a
//     forward-scattering glow around the sun).
// The second render target stores opacity-weighted view depth, so terrain
// beyond clouds is obscured while a nearby model remains visible.
import {
  Data3DTexture, RedFormat, UnsignedByteType, LinearFilter, RepeatWrapping, WebGLRenderTarget, ShaderMaterial,
  Mesh, BufferGeometry, Float32BufferAttribute, Vector2, Vector3, Matrix4, HalfFloatType, Color, LinearMipmapLinearFilter,
  CustomBlending, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { CLOUD_GLSL, cloudUniforms } from './clouds.js';
import { fog4, FIELD_GLSL } from './volfog.js';

const MAP = 512; // the cloud pattern map (texels a side)
const SPAN = 16000; // ... covering this many metres around the camera
const N3 = 48; // 3D noise texture size

/** A tileable 3D noise (inverted Worley cells with a little value noise): puffy detail. */
function detailTexture() {
  const n = N3;
  const data = new Uint8Array(n * n * n);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Worley: one random point per cell, on a tiling grid.
  const C = 6;
  const pts = new Float32Array(C * C * C * 3);
  for (let i = 0; i < C * C * C; i++) {
    pts[i * 3] = rnd();
    pts[i * 3 + 1] = rnd();
    pts[i * 3 + 2] = rnd();
  }
  const worley = (x, y, z, cells) => {
    const fx = x * cells, fy = y * cells, fz = z * cells;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    let best = 9;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = ix + dx, cy = iy + dy, cz = iz + dz;
          const wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells, wz = ((cz % cells) + cells) % cells;
          const k = ((wx % C) + (wy % C) * C + (wz % C) * C * C) * 3;
          const px = cx + pts[k], py = cy + pts[k + 1], pz = cz + pts[k + 2];
          const d = (px - fx) ** 2 + (py - fy) ** 2 + (pz - fz) ** 2;
          if (d < best) best = d;
        }
      }
    }
    return Math.sqrt(best);
  };
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const u = x / n, v = y / n, w = z / n;
        // Three octaves of cells: big puffs, smaller ones, fine wisps.
        const a = 1 - Math.min(1, worley(u, v, w, 3));
        const b = 1 - Math.min(1, worley(u, v, w, 6));
        const c = 1 - Math.min(1, worley(u, v, w, 12));
        const val = a * 0.6 + b * 0.28 + c * 0.12;
        data[x + y * n + z * n * n] = Math.max(0, Math.min(255, Math.round(val * 255)));
      }
    }
  }
  const t = new Data3DTexture(data, n, n, n);
  t.format = RedFormat;
  t.type = UnsignedByteType;
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** Uniforms, the cloud pattern and density: shared by the clouds and their sunbeams. */
const SHARED = /* glsl */ `
        precision highp sampler3D;
        uniform vec2 cloudOffset;
        uniform vec2 cloudEvolve;
        uniform float cloudCover;
        uniform vec3 cloudSunDir;
        uniform float cloudShadowStrength;
        uniform vec4 cloudShape;
        uniform vec4 cloudRoll;
        uniform sampler2D cloudMap;
        uniform vec2 bakedOffset;
        uniform vec2 centre;
        uniform sampler3D detail;
        uniform mat4 invProj;
        uniform mat4 camWorld;
        uniform vec3 camPos;
        uniform vec3 lightColor; uniform vec3 shadeColor; uniform vec3 hazeColor;
        uniform float night; uniform float mistFade; uniform float grey;
        varying vec2 vUv;
        ${FIELD_GLSL}
        float cloudThreshold() { return mix(0.66, 0.30, cloudCover) - max(cloudShape.w - 0.1, 0.0) * 0.6; }
        // The pattern (from the map), 0 outside it.
        float pattern(vec2 xz) {
          vec2 uv = (xz - centre + (cloudOffset - bakedOffset)) / ${SPAN.toFixed(1)} + 0.5;
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
          // Smoothed (its fine detail would run straight up a cloud's sides
          // as streaks; the 3D detail gives the small lumps instead) - the
          // more, the taller the clouds.
          return textureLod(cloudMap, uv, cloudShape.y > 1000.0 ? 2.2 : 0.75).r;
        }
        // Cloud density (0..1) at a point: the pattern says where and how
        // tall (flat bases, rounded tops, the densest parts tallest), the 3D
        // detail eats into it (puffs at the edges, wisps).
        // lod: 0 for the samples towards the sun (cheapest), 0.5 looking
        // for cloud, 1 inside it (all the detail).
        float density(vec3 p, float lod) {
          float h = (p.y - cloudShape.x) / cloudShape.y;
          if (h < 0.0 || h > 1.0) return 0.0;
          float t = cloudThreshold();
          // (Drifting with the clouds, rising a little.)
          vec3 q = vec3(p.x + cloudOffset.x, p.y - cloudEvolve.x * 300.0, p.z + cloudOffset.y) / 900.0;
          // The outline wobbles with height (the pattern is flat: unwobbled,
          // every cloud would be a straight-sided column, its shading in
          // vertical flutes).
          vec2 warp = vec2(0.0);
          if (lod > 0.25) {
            vec3 wq = q * 0.45;
            warp = vec2(texture(detail, wq).r, texture(detail, wq + vec3(0.37, 0.11, 0.53)).r) - 0.5;
          }
          float n = pattern(p.xz + warp * cloudShape.y * 0.4 * (0.25 + h));
          float k = (n - t) / (cloudShape.w * 3.0 + 0.1);
          if (k <= -0.18) return 0.0;
          float kk = clamp(k, 0.0, 1.2);
          // A dome: narrower higher up, the strongest parts the tallest.
          // Use the same broad lobes for view and light samples. Their
          // upper edges taper into separate puffs above the shared base.
          float billow = texture(detail, q * 1.45).r;
          float body = min(k, 1.2) - 0.97 * h * h + (billow - 0.46) * (0.22 + 0.68 * h);
          // Break up the rim with finer puffs, retaining a solid interior.
          if (lod > 0.75) body += (texture(detail, q * 4.7).r - 0.46) * 0.16;
          // Its base: flattish, but higher under the thin edges (the
          // underside curving up to them), and lumpy from cloud to cloud.
          float lump = texture(detail, vec3(q.xz * 0.23, 0.37)).r;
          float k1 = min(kk, 1.0);
          // (In metres, whatever the cloud's depth: tens of metres between
          // clouds' bases, or tall clouds' come out in tiers.)
          float bottom = (60.0 * (1.0 - k1) * (1.0 - k1) + 30.0 * (lump - 0.5) + 12.0) / cloudShape.y;
          float d = smoothstep(-0.18, 0.0, k) * smoothstep(0.0, 0.145, body) * smoothstep(bottom, bottom + 40.0 / cloudShape.y, h);
          if (d <= 0.0) return 0.0;
          float det = billow;
          // Thin parts eaten away more than the cores, and the underside more
          // (ragged, not ruled flat).
          float under = 1.0 - smoothstep(bottom, bottom + 80.0 / cloudShape.y, h);
          return clamp((d - (1.0 - det) * (0.55 + 0.35 * under) * (1.1 - d)) * 1.2, 0.0, 1.0);
        }
`;

export class VolumetricClouds {
  /**
   * @param {import('./clouds.js').CloudLayer} layer  the flat clouds (their colours; hidden while these show)
   */
  constructor(layer, medium = false) {
    this.medium = medium;
    this.bakedOffset = new Vector2();
    this.layer = layer;
    this.frame = 0;
    // 1. The cloud pattern around the camera (clouds.js cloudNoise).
    this.mapCentre = new Vector2();
    // (With mipmaps: the 3D clouds read it smoothed, see pattern().)
    this.map = new WebGLRenderTarget(MAP, MAP, { minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: true });
    this.mapPass = new FullScreenQuad(new ShaderMaterial({
      uniforms: { ...cloudUniforms, centre: { value: this.mapCentre } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        ${CLOUD_GLSL}
        uniform vec2 centre;
        varying vec2 vUv;
        void main() {
          vec2 xz = centre + (vUv - 0.5) * ${SPAN.toFixed(1)};
          gl_FragColor = vec4(clamp(cloudNoise(xz), 0.0, 1.0), 0.0, 0.0, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    }));

    // 2. The clouds, at half the screen's size.
    this.rt = new WebGLRenderTarget(2, 2, { count: 2, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, type: HalfFloatType });
    const L = layer.uniforms;
    this.uniforms = {
      ...cloudUniforms,
      cloudMap: { value: this.map.texture },
      bakedOffset: { value: this.bakedOffset },
      centre: { value: this.mapCentre },
      detail: { value: detailTexture() },
      invProj: { value: new Matrix4() },
      camWorld: { value: new Matrix4() },
      camPos: { value: new Vector3() },
      lightColor: L.lightColor,
      shadeColor: L.shadeColor,
      hazeColor: L.hazeColor,
      night: L.night,
      mistFade: L.mistFade,
      grey: L.grey,
      fogMistA: { value: fog4.a },
      fogMistB: { value: fog4.b },
      fogSun: { value: fog4.sun },
      fogUnder: { value: fog4.under },
      fogTop: { value: fog4.top },
    };
    this.pass = new FullScreenQuad(new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        ${SHARED}
        layout(location = 1) out vec4 cloudDepth;
        void main() {
          cloudDepth = vec4(0.0);
          vec4 v = invProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 dir = normalize((camWorld * vec4(v.xyz, 0.0)).xyz);
          float base = cloudShape.x, T = cloudShape.y;
          // Through the layer (slab) along the line of sight.
          // A level view inside the layer still intersects cloud.
          float t0 = 0.0, t1 = 7000.0;
          if (abs(dir.y) > 1e-6) {
            float ta = (base - camPos.y) / dir.y, tb = (base + T - camPos.y) / dir.y;
            t0 = max(min(ta, tb), 0.0);
            t1 = min(max(ta, tb), 7000.0);
          } else if (camPos.y < base || camPos.y > base + T) t1 = 0.0;
          if (t1 <= t0) { gl_FragColor = vec4(0.0); return; }
          // Big steps through clear air; on meeting cloud, back a step and
          // through it in small ones (so tall clouds don't show as slices).
          float coarse = clamp((t1 - t0) / 36.0, 18.0, 88.0); // (thin parts aren't stepped over)
          float trans = 1.0;
          vec3 light = vec3(0.0);
          float distW = 0.0;
          // Sigma: how much each metre of cloud dims the light.
          float sigma = 0.012 + 0.012 * cloudShape.w * 5.0;
          float g = dot(dir, cloudSunDir);
          // Two-lobe phase: a bright glow looking towards the sun, a little back-scatter.
          float hg1 = (1.0 - 0.64) / pow(1.0 + 0.64 - 1.6 * g, 1.5);
          float hg2 = (1.0 - 0.09) / pow(1.0 + 0.09 + 0.6 * g, 1.5);
          float phase = mix(hg2, hg1, 0.7) * 0.6;
          vec3 sunCol = lightColor * (1.0 - 0.3 * grey);
          // Each 2x2 footprint contains four complementary offsets. The
          // reconstruction filter averages them without diagonal bands.
          vec2 cell = mod(floor(gl_FragCoord.xy), 2.0);
          float dither = (2.0 * abs(cell.x - cell.y) + cell.y + 0.5) * 0.25;
          // Start close to the eye within the layer, even on horizontal
          // rays. A half coarse step could miss the first 75 m of cloud.
          float t = t0 + min(8.0, 0.5 * (t1 - t0));
          // Stagger the search across pixels after testing the entry
          // point. Uniform steps miss the same thin edge along whole rows.
          float searchOffset = coarse * (dither - 0.5);
          bool fine = false;
          int empty = 0;
          float resume = t0;
          for (int i = 0; i < 100; i++) {
            if (trans < 0.008 || t > t1) break;
            // (Smaller close up, larger far off.)
            float fineDt = min(coarse, 12.0 + t * 0.014);
            vec3 p = camPos + dir * t;
            float d = density(p, fine ? 1.0 : 0.5);
            if (d <= 0.001) {
              if (fine && ++empty >= 4 && t >= resume) fine = false; // out the other side
              t += fine ? fineDt : coarse + searchOffset;
              searchOffset = 0.0;
              continue;
            }
            if (!fine) {
              fine = true;
              empty = 0;
              // (Each pixel's small steps start a little differently.)
              // Do not switch back to coarse sampling before reaching the
              // original hit. Otherwise a long empty run can loop forever.
              resume = t;
              t = max(t0, t - coarse) + fineDt * dither;
              continue;
            }
            empty = 0;
            // Light reaching here from the sun: a few samples towards it.
            float tau = 0.0;
            // (Offset per pixel too, or the shading comes out in bands.)
            for (int j = 0; j < 5; j++) {
              float jj = float(j) + 0.45 + 0.4 * dither;
              float s = jj * jj * 20.0;
              tau += density(p + cloudSunDir * s, 0.0) * (jj * 40.0);
            }
            // (Plus light that has bounced around inside: it gets deeper in.)
            float sunT = exp(-tau * sigma * 0.9) + 0.3 * exp(-tau * sigma * 0.18);
            // Powder: the sunlit side's edges a touch darker (light only
            // scatters out once it's gone a little way in).
            float powder = 1.0 - exp(-d * 6.0);
            // Sky light: brighter higher in the cloud.
            float hh = clamp((p.y - base) / T, 0.0, 1.0);
            vec3 amb = mix(shadeColor * vec3(0.38, 0.43, 0.52), mix(shadeColor, lightColor, 0.46),
                           smoothstep(0.02, 0.76, hh));
            vec3 S = sunCol * sunT * phase * mix(1.0, powder, 0.5) * 2.2 + amb;
            float a = 1.0 - exp(-d * sigma * fineDt);
            light += trans * a * S;
            distW += trans * a * t;
            trans *= 1.0 - a;
            t += fineDt;
          }
          float alpha = 1.0 - trans;
          if (alpha < 0.003) { gl_FragColor = vec4(0.0); return; }
          vec3 c = light / alpha;
          c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))) * 0.9, grey);
          // Into the haze far off; through any mist on the way.
          float dist = distW / alpha;
          vec3 at = camPos + dir * dist;
          float far = length(at.xz - camPos.xz);
          c = mix(c, vfHazeLinear(dir, hazeColor), smoothstep(1000.0, 5500.0, far) * 0.9);
          alpha *= smoothstep(0.01, 0.12, cloudCover) * (1.0 - smoothstep(4000.0, 7000.0, far)) * mix(1.0, 0.8, night) * (1.0 - mistFade);
          if (fogMistA.x > 0.0 || fogMistA.z > 0.0) alpha *= exp(-vfAlong(camPos, at, hazeColor).x);
          // (Colour times opacity: where the picture is enlarged and blurred,
          // the clear pixels around a cloud add nothing - stored plain, their
          // black would rim its edges with a dark fringe.)
          // Store linear view depth with the same weight as colour.
          // Empty neighbours then contribute neither depth nor colour.
          cloudDepth = vec4(-normalize(v.xyz).z * dist * alpha, 0.0, 0.0, 0.0);
          gl_FragColor = vec4(c * alpha, alpha);
        }`,
      depthTest: false,
      depthWrite: false,
    }));

    // 3. Depth-test the cloud layer against opaque scenery and aircraft.
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.mesh = new Mesh(geo, new ShaderMaterial({
      uniforms: { tex: { value: this.rt.texture }, distances: { value: this.rt.textures[1] }, texel: { value: new Vector2(1, 1) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tex, distances;
        uniform mat4 projectionMatrix;
        uniform vec2 texel;
        varying vec2 vUv;
        void main() {
          vec4 c = vec4(0.0);
          float depth = 0.0;
          for (int i = 0; i < 4; i++) {
            vec2 uv = vUv + texel * (vec2(i % 2, i / 2) - 0.5);
            c += texture2D(tex, uv);
            depth += texture2D(distances, uv).r;
          }
          if (c.a < 0.012) discard;
          vec4 clip = projectionMatrix * vec4(0.0, 0.0, -depth / c.a, 1.0);
          gl_FragDepth = clamp(0.5 + 0.5 * clip.z / max(clip.w, 0.001), 0.0, 1.0);
          c *= 0.25;
          gl_FragColor = vec4(c.rgb / c.a, c.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -0.5; // (after the sky and cirrus)
    this.enabled = true;

    // 4. Sunbeams: looking towards the sun, the air below the clouds is
    // lit where the sun shines between them and darker in their shadows -
    // shafts fanning out from the clouds' own shapes. Along each line of
    // sight (up to the cloud base), how much of it the sun reaches through
    // the clouds. Soft, so at a quarter of the screen's width and height.
    this.raysRt = new WebGLRenderTarget(2, 2, { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, type: HalfFloatType });
    this.raysUniforms = { ...this.uniforms, godRays: { value: 1 } };
    this.raysPass = new FullScreenQuad(new ShaderMaterial({
      uniforms: this.raysUniforms,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        ${SHARED}
        uniform float godRays;
        void main() {
          vec4 v = invProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 dir = normalize((camWorld * vec4(v.xyz, 0.0)).xyz);
          float toSun = dot(dir, cloudSunDir);
          // (Only within ~60 degrees of the sun, where they show.)
          if (camPos.y >= cloudShape.x || toSun < 0.5 || cloudSunDir.y < 0.03) { gl_FragColor = vec4(0.0); return; }
          float phase = pow((toSun - 0.5) / 0.5, 1.5);
          float base = cloudShape.x, T = cloudShape.y;
          float tEnd = dir.y > 0.02 ? min((base - camPos.y) / dir.y, 6000.0) : 6000.0;
          if (tEnd <= 0.0) { gl_FragColor = vec4(0.0); return; }
          float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float sigma = 0.012 + 0.012 * cloudShape.w * 5.0;
          float slab = min(T / cloudSunDir.y, 2500.0);
          float vis = 0.0;
          for (int i = 0; i < 10; i++) {
            vec3 p = camPos + dir * tEnd * (float(i) + dither) / 10.0;
            // Up the sun's ray through the cloud layer: how much cloud.
            float s0 = max((base - p.y) / cloudSunDir.y, 0.0);
            float od = 0.0;
            for (int k = 0; k < 4; k++) {
              od += density(p + cloudSunDir * (s0 + slab * (float(k) + dither) / 4.0), 0.0);
            }
            vis += exp(-od * slab / 4.0 * sigma * 0.35);
          }
          vis /= 10.0;
          // Darker in the shadows, a touch brighter in the shafts (premultiplied:
          // the sky behind is dimmed by .a, then .rgb added).
          float k = godRays * cloudShadowStrength * phase * (1.0 - mistFade) * smoothstep(0.0, 100.0, base - camPos.y);
          gl_FragColor = vec4(lightColor * k * vis * 0.12, k * (1.0 - vis) * 0.4);
        }`,
      depthTest: false,
      depthWrite: false,
    }));
    const rgeo = new BufferGeometry();
    rgeo.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    rgeo.setAttribute('uv', new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.raysMesh = new Mesh(rgeo, new ShaderMaterial({
      uniforms: { tex: { value: this.raysRt.texture }, texel: { value: new Vector2(1, 1) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tex;
        uniform vec2 texel;
        varying vec2 vUv;
        void main() {
          // Blurred (3 x 3): smooths away the samples' pattern.
          vec4 c = vec4(0.0);
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(tex, vUv + texel * vec2(float(x), float(y)));
          c /= 9.0;
          if (c.a < 0.002 && max(c.r, max(c.g, c.b)) < 0.002) discard;
          gl_FragColor = c;
        }`,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
    }));
    this.raysMesh.frustumCulled = false;
    this.raysMesh.renderOrder = -0.6; // (over the sky, under the clouds)
    this.rays = !medium;
  }

  /** Draw the clouds for this frame (before the scene). */
  render(renderer, camera) {
    const show = this.enabled && this.layer.lowOn && (this.layer.cover ?? 0) > 0.01;
    this.mesh.visible = show;
    this.raysMesh.visible = show && this.rays &&
      camera.matrixWorld.elements[13] < cloudUniforms.cloudShape.value.x && cloudUniforms.cloudSunDir.value.y >= 0.03;
    if (!show) return;
    const prev = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const clearColor = renderer.getClearColor(this._clear ||= new Color());
    const clearAlpha = renderer.getClearAlpha();
    const camPos = this.uniforms.camPos.value.setFromMatrixPosition(camera.matrixWorld);
    renderer.autoClear = true;
    // The pattern map, every few frames, centred on the camera (on whole texels).
    // Keep mip levels through level 3 aligned as the map recentres.
    // A one-texel shift changes which cells get averaged at every level.
    const step = 8 * SPAN / MAP;
    const cx = Math.round(camPos.x / step) * step;
    const cz = Math.round(camPos.z / step) * step;
    const roll = cloudUniforms.cloudRoll.value;
    const type = this.layer.type;
    if (this.frame++ % 4 === 0 || cx !== this.mapCentre.x || cz !== this.mapCentre.y ||
        type !== this.mapType || roll.y !== this.rollX || roll.z !== this.rollZ) {
      this.mapType = type;
      this.rollX = roll.y;
      this.rollZ = roll.z;
      this.mapCentre.set(cx, cz);
      this.bakedOffset.copy(cloudUniforms.cloudOffset.value);
      renderer.setRenderTarget(this.map);
      this.mapPass.render(renderer);
    }
    // Bound both passes by pixel count even on ultrawide and portrait displays.
    const size = renderer.getSize(this._size ||= new Vector2());
    const pixels = Math.max(1, size.x * size.y);
    const scale = this.medium
      ? Math.min(1 / 3, 480 / size.x, Math.sqrt(480 * 270 / pixels))
      : Math.min(0.5, Math.sqrt(768 * 432 / pixels));
    const w = Math.max(64, Math.round(size.x * scale));
    const h = Math.max(64, Math.round(size.y * scale));
    if (this.rt.width !== w || this.rt.height !== h) {
      this.rt.setSize(w, h);
      this.mesh.material.uniforms.texel.value.set(1 / w, 1 / h);
    }
    const u = this.uniforms;
    u.invProj.value.copy(camera.projectionMatrixInverse);
    u.camWorld.value.copy(camera.matrixWorld);
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    this.pass.render(renderer);
    if (this.raysMesh.visible) {
      const rw = Math.max(32, Math.round(w / 2));
      const rh = Math.max(32, Math.round(h / 2));
      if (this.raysRt.width !== rw || this.raysRt.height !== rh) {
        this.raysRt.setSize(rw, rh);
        this.raysMesh.material.uniforms.texel.value.set(1 / rw, 1 / rh);
      }
      renderer.setRenderTarget(this.raysRt);
      renderer.clear();
      this.raysPass.render(renderer);
    }
    renderer.setRenderTarget(prev);
    renderer.setClearColor(clearColor, clearAlpha);
    renderer.autoClear = autoClear;
  }
}
