// A repeating height field for grass clumps and uneven soil. Bake the slopes
// once. Mip filtering averages both the relief and colour at grazing angles.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';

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
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = (y * size + x) * 4;
      pixels[k] = 128 + 240 * (h(x-1,y) - h(x+1,y));
      pixels[k+1] = 128 + 240 * (h(x,y-1) - h(x,y+1));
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
    shader.uniforms.turfRelief = { value: relief ??= turfMap() };
    const world = strip ? 'vCloudWorld' : 'vGroundWorld';
    // Placement in metres, continuous across the edge of a grass runway.
    // Surface normals affect the lighting only. Snow is applied afterwards.
    shader.fragmentShader = 'uniform sampler2D turfRelief;\n' + shader.fragmentShader.replace(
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
        vec2 slope = (coarse.rg + vec2(-fine.g, fine.r)) * amount * mix(0.92, 0.52, cut);
        ${strip ? '' : `
        // Gravel and hardstanding get a finer, neutral relief.
        float grit = (1.0 - grassy) * fade;
        diffuseColor.rgb *= 1.0 + grit * (coarse.b * 0.15 + fine.b * 0.3);
        slope += vec2(-fine.g, fine.r) * grit * 0.32;`}
        normal = normalize(normal + mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y));
      }`);
  };
  return material;
}
