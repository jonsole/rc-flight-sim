import { describe, expect, it, vi } from 'vitest';
import { DataUtils } from 'three';
import data from '../src/locations/reiteralm.json';

const sunAt = (elevation, azimuth) => {
  const [e, a] = [(elevation * Math.PI) / 180, (azimuth * Math.PI) / 180];
  return { x: Math.cos(e) * Math.sin(a), y: Math.sin(e), z: -Math.cos(e) * Math.cos(a), dot: () => 0 };
};

describe('hills in front of the sun', () => {
  it('a ridge throws a shadow as long as the sun is low', async () => {
    const { hillShadow } = await import('../src/world/hillShade.js');
    const n = 64;
    const h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) h[j * n + 40] = 100; // a wall, 100 m high
    const s = hillShadow(h, n, 10, sunAt(45, 90)); // (sun in the east, +x)
    expect(s[32 * n + 35]).toBeCloseTo(50, 0); // 50 m from it
    expect(s[32 * n + 25]).toBeLessThan(0); // out of its reach
    expect(s[32 * n + 45]).toBeLessThan(0); // in front of it
  });

  it('the mountains shade the ski resort where they stand in the way', async () => {
    vi.resetModules();
    const { setLocation } = await import('../src/sim/location.js');
    setLocation('reiteralm', data);
    const { gridSurfaceAt, TERRAIN_SIZE } = await import('../src/sim/terrain.js');
    const { hillUniforms, updateHillShade } = await import('../src/world/hillShade.js');
    let same = 0;
    let all = 0;
    let shaded = 0;
    for (const [el, az] of [[8, 220], [12, 215], [20, 170], [10, 135], [35, 180]]) {
      const sun = sunAt(el, az);
      updateHillShade(sun);
      const { data: map, width: N } = hillUniforms.hillMap.value.image;
      for (let k = 0; k < 160; k++) {
        const near = k % 2;
        const size = near ? 1 / hillUniforms.hillScale.value.y : TERRAIN_SIZE;
        const i = 60 + ((k * 7919) % (N - 120));
        const j = 60 + ((k * 104729) % (N - 120));
        const x = ((i + 0.5) / N - 0.5) * size;
        const z = ((j + 0.5) / N - 0.5) * size;
        const y = gridSurfaceAt(x, z);
        // March towards the sun over the ground itself.
        let clear = Infinity;
        const flat = Math.hypot(sun.x, sun.z);
        for (let d = 10; d < 15000; d += d < 1500 ? 5 : 20) {
          const [px, pz] = [x + (sun.x / flat) * d, z + (sun.z / flat) * d];
          if (Math.max(Math.abs(px), Math.abs(pz)) > TERRAIN_SIZE / 2 - 50) break;
          clear = Math.min(clear, y + (d * sun.y) / flat - gridSurfaceAt(px, pz));
        }
        if (Math.abs(clear) < (near ? 4 : 15)) continue; // (too close to call)
        all++;
        if (clear < 0) shaded++;
        if (clear < 0 === y - DataUtils.fromHalfFloat(map[2 * (j * N + i) + near]) < 0) same++;
      }
    }
    expect(all).toBeGreaterThan(400);
    expect(shaded).toBeGreaterThan(50);
    expect(same / all).toBeGreaterThan(0.95);
  });
});
