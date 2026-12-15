import { DataTexture, RGFormat, LinearFilter, Vector2 } from 'three';
import { crownOf } from '../sim/treeShapes.js';

// A camera-local map of blocked skylight. Red holds evergreen cover,
// green holds deciduous cover (also where leaf litter collects).
const SIZE = 256;
export const METRES = 128;
const SCALE = SIZE / METRES;
const CELL = 32;

export class Canopy {
  constructor() {
    this.origin = new Vector2();
    this.data = new Uint8Array(SIZE * SIZE * 2);
    this.texture = new DataTexture(this.data, SIZE, SIZE, RGFormat);
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  index(trees, bushes) {
    this.cells = new Map();
    const add = (plant, radius, channel) => {
      const { x, z } = plant;
      const key = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key).push({ x, z, radius, channel });
    };
    for (const t of trees) add(t, Math.min(CELL, crownOf(t).radius * 1.45), t.conifer ? 0 : 1);
    for (const b of bushes) add(b, Math.min(CELL, b.w * 1.25), 1);
  }

  draw(x, z) {
    const ox = x - METRES / 2, oz = z - METRES / 2;
    this.origin.set(ox, oz);
    this.data.fill(0);
    for (let a = Math.floor(ox / CELL) - 1; a <= Math.floor((ox + METRES) / CELL) + 1; a++) {
      for (let b = Math.floor(oz / CELL) - 1; b <= Math.floor((oz + METRES) / CELL) + 1; b++) {
        const list = this.cells.get(a + ',' + b);
        if (!list) continue;
        for (const plant of list) {
          const cx = (plant.x - ox) * SCALE - 0.5, cz = (plant.z - oz) * SCALE - 0.5;
          const r = plant.radius * SCALE;
          if (r <= 0) continue;
          for (let j = Math.max(0, Math.ceil(cz - r)); j <= Math.min(SIZE - 1, cz + r); j++) {
            for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(SIZE - 1, cx + r); i++) {
              const k = 1 - ((i - cx) ** 2 + (j - cz) ** 2) / (r * r);
              if (k <= 0) continue;
              const idx = (j * SIZE + i) * 2 + plant.channel;
              this.data[idx] = Math.max(this.data[idx], Math.round(255 * k * k));
            }
          }
        }
      }
    }
    this.texture.needsUpdate = true;
  }

  sample(x, z, channel) {
    const i = Math.floor((x - this.origin.x) * SCALE), j = Math.floor((z - this.origin.y) * SCALE);
    if (i < 0 || i >= SIZE || j < 0 || j >= SIZE) return 0;
    return this.data[(j * SIZE + i) * 2 + channel] / 255;
  }
}

export const canopy = new Canopy();
export const floorUniforms = {
  canopyMap: { value: canopy.texture },
  canopyOrigin: { value: canopy.origin },
  litter: { value: 0 },
  leafCover: { value: 1 },
};
