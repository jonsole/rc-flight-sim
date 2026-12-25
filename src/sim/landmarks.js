// Landmarks of a real site that aren't plain buildings (LOCATION.data
// .landmarks, from OpenStreetMap): what they are and how big, for the
// drawing (src/world/landmarks.js) and the collisions (obstacles.js).
import { Vector3 } from 'three';
import { LOCATION } from './location.js';
import { heightAt } from './terrain.js';

/** Impington Mill: tarred brick, a white boarded smock and an ogee cap, 14.9 m by the laser scan. */
export const MILL = { brick: 7.2, smock: 12.1, cap: 14.9, r0: 3.5, r1: 2.75, r2: 2.05, hub: 12.6, sail: 8.6 };
/**
 * Waterbeach Barracks' water tower: a flat-roofed steel tank on an open
 * girder frame. Its outline is from the map. Its height is from the laser
 * scan's tree finder, which took it for a 22 m tree; how deep the tank is and
 * where its columns (`legs`, across (x) and along (z)) stand are estimates.
 */
export const TOWER = { w: 15, d: 17, height: 23, tank: 17.6, legs: [[-6.4, -2.1, 2.1, 6.4], [-7.4, -2.5, 2.5, 7.4]], turn: -0.095 };
/** A point on the tower, turned as it stands. */
export const towerAt = (m, x, z) => {
  const [c, s] = [Math.cos(TOWER.turn), Math.sin(TOWER.turn)];
  return [m.x + x * c + z * s, m.z - x * s + z * c];
};
export const TANK = 2.6; // the sewage works' round tanks, above the ground (m)

export function landmarks() {
  return (LOCATION.data?.landmarks ?? []).map((m) => ({ ...m, y: heightAt(m.x, m.z) }));
}

/** The girders between the columns: level ones at each stage, and crosses in the outer faces. */
export const STAGES = [0.3, 6.4, 12.5, TOWER.tank - 0.4];
export function towerBraces() {
  const out = [];
  const [U, V] = TOWER.legs;
  const [u0, u1, v0, v1] = [U[0], U.at(-1), V[0], V.at(-1)];
  for (let k = 1; k < STAGES.length; k++) {
    const [low, high] = [STAGES[k - 1], STAGES[k]];
    for (const v of V) out.push([[u0, high, v], [u1, high, v]]);
    for (const u of U) out.push([[u, high, v0], [u, high, v1]]);
    for (const v of [v0, v1]) for (let i = 1; i < U.length; i++) out.push([[U[i - 1], low, v], [U[i], high, v]], [[U[i], low, v], [U[i - 1], high, v]]);
    for (const u of [u0, u1]) for (let i = 1; i < V.length; i++) out.push([[u, low, V[i - 1]], [u, high, V[i]]], [[u, low, V[i]], [u, high, V[i - 1]]]);
  }
  return out;
}

export function landmarkShapes(list) {
  const out = [];
  for (const m of list) {
    const { kind, x, y, z, r } = m;
    if (kind === 'windmill') {
      const name = 'the windmill';
      out.push({ type: 'cylinder', name, x, z, r: MILL.r0, y0: y - 1, y1: y + MILL.brick });
      out.push({ type: 'cylinder', name, x, z, r: MILL.r1, y0: y + MILL.brick, y1: y + MILL.smock });
      out.push({ type: 'cylinder', name, x, z, r: MILL.r2, y0: y + MILL.smock, y1: y + MILL.cap });
    } else if (kind === 'water_tower') {
      const { w, d, height, tank, legs } = TOWER;
      const name = 'the water tower';
      out.push({ type: 'box', name, min: [x - w / 2, y + tank, z - d / 2], max: [x + w / 2, y + height, z + d / 2] });
      const P = (u, h, v) => { const [px, pz] = towerAt(m, u, v); return new Vector3(px, y + h, pz); };
      for (const u of legs[0]) for (const v of legs[1]) out.push({ type: 'cable', name, a: P(u, -0.5, v), b: P(u, tank, v), r: 0.17 });
      for (const [a, b] of towerBraces()) out.push({ type: 'cable', name, a: P(...a), b: P(...b), r: 0.08 });
    } else out.push({ type: 'cylinder', name: 'a tank', x, z, r, y0: y - 1, y1: y + TANK });
  }
  return out;
}
