// A repeating height field for grass clumps and uneven soil. Bake the slopes
// once. Mip filtering averages both the relief and colour at grazing angles.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';

import { grassWindUniforms, GRASS_WIND_GLSL } from './grassWind.js';

export function turfMap(size = 256) {
  const heights = new Float32Array(size * size);
  let seed = 761;
  for (let n = 4; n <= size; n *= 2) {
    const lattice = Float32Array.from({ length: n * n }, () => {
      seed = seed * 16807 % 2147483647;
      return seed / 2147483647 - .5;
    });
    const sample = (x, y) => lattice[(y % n) * n + (x % n)];
    const smooth = t => t * t * (3 - 2 * t);
    const gain = (4 / n) ** .32;
    for (let j = 0; j < size; j++) {
      const y = j * n / size, b = Math.floor(y), v = smooth(y - b);
      for (let i = 0; i < size; i++) {
        const x = i * n / size, a = Math.floor(x), u = smooth(x - a);
        const lo = sample(a,b) * (1-u) + sample(a+1,b) * u;
        const hi = sample(a,b+1) * (1-u) + sample(a+1,b+1) * u;
        heights[j * size + i] += gain * (lo * (1-v) + hi * v);
      }
    }
  }
  const pixels = new Uint8ClampedArray(size * size * 4);
  const h = (x, y) => heights[((y + size) % size) * size + (x + size) % size];
  // Combine the slope across a blade and across its surrounding clump.
  // The wider differences retain shape as mipmaps average away fine detail.
  const slope = (x, y, dx, dy) => {
    const delta = r => h(x - dx*r, y - dy*r) - h(x + dx*r, y + dy*r);
    return 128 + 196 * delta(1) + 87 * delta(4) + 35 * delta(10);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = (y * size + x) * 4;
      pixels[k] = slope(x, y, 1, 0);
      pixels[k+1] = slope(x, y, 0, 1);
      pixels[k+2] = 128 + 133 * h(x,y);
      pixels[k+3] = 255;
    }
  }
  const map = new DataTexture(new Uint8Array(pixels.buffer), size, size);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

let relief;
export function addTurfRelief(material, strip = false) {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|turfRelief' + strip;
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    Object.assign(shader.uniforms, grassWindUniforms);
    shader.uniforms.turfRelief = { value: relief ??= turfMap() };
    const world = strip ? 'vCloudWorld' : 'vGroundWorld';
    // Placement in metres, continuous across the edge of a grass runway.
    // Surface normals affect the lighting only. Snow is applied afterwards.
    shader.fragmentShader = GRASS_WIND_GLSL + 'uniform sampler2D turfRelief;\n' + shader.fragmentShader.replace(
      '#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
      {
        vec2 xy = ${world}.xz;
        float dist = distance(cameraPosition, ${world});
        float fade = 1.0 - smoothstep(190.0, 420.0, dist);
        float amount = ${strip ? 'turf' : 'grassy'} * fade;
        // Bend the broad pattern in world space so it cannot form a visible
        // grid on a long final approach. Keep the small clumps undistorted.
        vec2 offset = 4.5 * sin(xy.yx * vec2(0.087, 0.071) + xy * 0.043);
        vec3 coarse = texture2D(turfRelief, (xy + offset) / 39.0).rgb - 0.502;
        vec3 fine = texture2D(turfRelief, vec2(xy.y, -xy.x) / 6.7).rgb - 0.502;
        float cut = ${strip ? '1.0' : 'mown'};
        float turfVariation = coarse.b * mix(1.2, 0.85, cut) + fine.b * 0.85;
        float dry = smoothstep(0.14, 0.65, turfVariation);
        diffuseColor.rgb *= mix(vec3(1.0), max(vec3(0.36),
          vec3(1.0) + turfVariation * vec3(0.64, 0.47, 0.32) + dry * vec3(0.19, 0.015, -0.14)), amount);
        vec2 slope = (coarse.rg * 0.72 + vec2(-fine.g, fine.r)) * amount * mix(1.16, 0.55, cut);
        // Tilt the lit tips downwind. Soil colour and roots stay fixed.
        // Let the texture carry the moving fronts beyond the last 3D tuft.
        float exposed = 1.0 - smoothstep(0.03, 0.62, max(uSnow,
          smoothstep(uSnowLine - 60.0, uSnowLine + 60.0, ${world}.y)));
        float moving = amount * exposed * (1.0 - smoothstep(32.0, 105.0, dist));
        if (moving > 0.0) {
          vec2 bend = grassBend(xy);
          slope += bend * moving * mix(0.56, 0.11, cut);
        }
        // A third, oblique layer resolves centimetre-scale blade ridges.
        // Explicit gradients keep mip selection stable at the fade boundary.
        mat2 rotate = mat2(0.8, 0.6, -0.6, 0.8);
        vec2 uv = rotate * xy / 1.65;
        vec2 du = dFdx(uv), dv = dFdy(uv);
        float close = amount * exposed * (1.0 - smoothstep(8.0, 28.0, dist));
        if (close > 0.0) {
          vec2 ridge = textureGrad(turfRelief, uv, du, dv).rg - 0.502;
          slope += transpose(rotate) * ridge * close * mix(1.48, 0.76, cut);
        }
        ${strip ? '' : `
        // Gravel and hardstanding get a finer, neutral relief.
        float grit = (1.0 - grassy) * fade;
        diffuseColor.rgb *= 1.0 + grit * (coarse.b * 0.15 + fine.b * 0.3);
        slope += vec2(-fine.g, fine.r) * grit * 0.32;`}
        // Project onto the terrain tangent plane, including sloping sites.
        vec3 tilt = mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y);
        normal = normalize(normal + tilt - normal * dot(tilt, normal));
      }`);
  };
  return material;
}
