// Buildings at a real site, drawn as one mesh: walls round each footprint,
// and a flat roof or (small four-cornered ones) a pitched roof with gable
// ends. Shapes and heights come from src/sim/buildings.js, the same ones the
// collisions use.
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshLambertMaterial, ShapeUtils, Vector2, Color, DoubleSide } from 'three';

import { LOCATION } from '../sim/location.js';
import { addFacades, surface as S } from './facades.js';
import { buildingTrim } from './buildingDetails.js';
import { drawHotel } from './glocknerhof.js';
import { drawBarn, drawChalet, drawHayrack } from './chalet.js';
import { RoofPlanes, roofSeed } from './roofSnow.js';
import { occupied } from './nightLights.js';

const WALLS = {
  house: ['#ffe0cd', '#ffd799', '#e6c6a0', '#e1b7aa', '#fff6e0'],
  other: ['#f0e6ce', '#d0dedd', '#ffdda9', '#e7ded4'],
};
const ROOFS = {
  pitched: ['#765343', '#ae6045', '#515963', '#956045'],
  flat: ['#6d6d6a', '#7c7b76', '#5d5f60', '#8a8a86'],
};

/** @param {ReturnType<import('../sim/buildings.js').prepareBuilding>[]} buildings */
export function buildingsMesh(buildings, site = LOCATION.id, details) {
  const pos = [];
  const col = [];
  const bay = [], rise = [];
  const roofAt = []; // (roofSnow.js)
  const home = []; // (its lit windows: how likely, and which wall)
  let lived = 0, wallNo = 0;
  const planes = new RoofPlanes();
  let base, seedOf = 1;
  const c = new Color();
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const tint = new Color();
  const tri = (a, b, d, colour, layer = S.plain, uv = [0, 1, 1, 1, .5, 0], onRoof) => {
    pos.push(...a, ...b, ...d);
    rise.push(a[1] - base, b[1] - base, d[1] - base);
    for (let i = 0; i < 3; i++) roofAt.push(...(onRoof?.[i] ?? [0, 0, 0, 0]));
    for (let i = 0; i < 3; i++) home.push(lived, wallNo);
    tint.set(colour);
    for (let i = 0; i < 3; i++) {
      col.push(tint.r, tint.g, tint.b);
      bay.push(uv[i * 2], uv[i * 2 + 1], layer);
    }
  };
  // Bottom left, bottom right, top right, top left.
  // (A roof plane: its eaves along the bottom, its ridge along the top.)
  const quad = (a, b, d, e, colour, layer, u = 1, v = 1) => {
    wallNo = (wallNo + 0.618034) % 1;
    let ra, rb, rd, re;
    if (layer === S.tile || layer === S.seam) {
      const apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      const long = Math.max(apart(a, b), apart(d, e));
      const [left, right] = [apart(a, e), apart(b, d)];
      planes.slope(e, d, a, b, seedOf);
      ra = [0, left, left, seedOf];
      rb = [long, right, right, seedOf];
      rd = [long, 0, right, seedOf];
      re = [0, 0, left, seedOf];
    }
    tri(a, b, d, colour, layer, [0, v, u, v, u, 0], ra && [ra, rb, rd]);
    tri(a, d, e, colour, layer, [0, v, u, 0, 0, 0], ra && [ra, rd, re]);
  };
  const wallCol = new Color();
  const roofCol = new Color();
  for (const b of buildings) {
    base = b.y0;
    seedOf = roofSeed(b);
    lived = occupied(b);
    if (site === 'glocknerhof' && b.kind === 'hotel' && drawHotel(b, quad, tri, details)) continue;
    if (/^(chalet|station)$/.test(b.kind) && drawChalet(b, quad, tri, rnd)) continue;
    if (b.kind === 'hayrack' && drawHayrack(b, quad)) continue;
    if (site === 'bohinj' && b.kind === 'shed' && drawBarn(b, quad, tri, rnd)) continue;
    const span = Math.max(b.x1 - b.x0, b.z1 - b.z0);
    const shed = /industrial|warehouse|hangar|barn|shed|garage/.test(b.kind) ||
      (/commercial|yes/.test(b.kind) && span > 22 && b.ridge - b.y0 < 11);
    const house = !shed && (/house|residential|terrace|detached|semi|bungalow/.test(b.kind) ||
      (b.kind === 'yes' && (b.gable || span < 18)));
    wallCol.set(pick(house ? WALLS.house : WALLS.other)).multiplyScalar(0.92 + rnd() * 0.16);
    roofCol.set(pick(b.gable ? ROOFS.pitched : ROOFS.flat)).multiplyScalar(0.9 + rnd() * 0.2);
    const top = b.gable ? b.eave : b.ridge;
    const p = b.pts;
    const brick = house && !/^(glocknerhof|bohinj)$/.test(site) && rnd() < .68;
    const floors = shed ? 1 : Math.max(1, Math.round((top - b.y0) / (house ? 3 : 3.6)));
    details?.add(b, put => buildingTrim(b, house, shed, floors, put));
    const facade = shed ? S.metal : brick ? S.house : house ? S.render : S.office;
    const roof = b.gable ? S.tile : S.seam;
    // Narrow returns and service walls don't get a compressed row of windows.
    for (let i = 0; i < p.length; i++) {
      const [x0, z0] = p[i];
      const [x1, z1] = p[(i + 1) % p.length];
      // A little darker on alternate walls, so corners read.
      c.copy(wallCol).multiplyScalar(i % 2 ? 0.94 : 1);
      const length = Math.hypot(x1 - x0, z1 - z0);
      const bays = Math.max(1, Math.round(length / (shed ? 7 : 3.5)));
      const layer = length < 2 ? (brick ? S.brick : S.plain) : shed && length >= 5 && i % 2 === 0 ? S.loading : facade;
      const wallTop = b.gable ? top : top - .28;
      quad([x0, b.y0, z0], [x1, b.y0, z1], [x1, wallTop, z1], [x0, wallTop, z0], c, layer, bays, floors);
      if (!b.gable) quad([x0, wallTop, z0], [x1, wallTop, z1], [x1, top, z1], [x0, top, z0], roofCol);
    }
    if (b.gable) {
      // Start the ring on a long side: a-c long, c-d short.
      let [a, cc, d, e] = p;
      if (Math.hypot(cc[0] - a[0], cc[1] - a[1]) < Math.hypot(d[0] - cc[0], d[1] - cc[1])) [a, cc, d, e] = [cc, d, e, a];
      const mid = (u, v) => [(u[0] + v[0]) / 2, b.ridge, (u[1] + v[1]) / 2];
      const r1 = mid(cc, d);
      const r2 = mid(e, a);
      const at = (u) => [u[0], b.eave, u[1]];
      // Carry the two existing planes past the walls. Extend along the
      // actual rake so skew footprints still meet at the same ridge.
      const over = (u, ridge, other) => {
        const pitch = .32 / Math.max(.5, b.gable.halfW);
        const end = .26 / Math.max(1, 2*b.gable.halfL);
        return ridge.map((n, i) => n + (u[i]-n)*(1+pitch) + (n-other[i])*end);
      };
      const peak = (r, other) => r.map((n, i) => n + (n-other[i])*.26/Math.max(1, 2*b.gable.halfL));
      const left = peak(r2, r1), right = peak(r1, r2);
      quad(over(at(a),r2,r1), over(at(cc),r1,r2), right, left, roofCol, roof, b.gable.halfL, b.gable.halfW / 2);
      c.copy(roofCol).multiplyScalar(0.85);
      quad(over(at(d),r1,r2), over(at(e),r2,r1), left, right, c, roof, b.gable.halfL, b.gable.halfW / 2);
      // Match brick courses to the wall below, including the partial
      // storey up to the ridge. Project the apex onto the middle bay.
      const gableEnd = (left, right, ridge) => {
        const width = Math.hypot(right[0] - left[0], right[1] - left[1]);
        const bays = Math.max(1, Math.round(width / 3.5));
        const height = (b.ridge - b.eave) * floors / Math.max(0.1, b.eave - b.y0);
        tri(at(left), at(right), ridge, wallCol, brick ? S.brick : S.plain,
          [0, 0, bays, 0, bays / 2, -height]);
      };
      gableEnd(cc, d, r1);
      gableEnd(e, a, r2);
    } else {
      planes.flat(p, top, seedOf);
      const contour = p.map(([x, z]) => new Vector2(x, z));
      for (const [i, j, k] of ShapeUtils.triangulateShape(contour, [])) {
        tri([p[i][0], top, p[i][1]], [p[j][0], top, p[j][1]], [p[k][0], top, p[k][1]], roofCol, roof,
          [i, j, k].flatMap(n => [p[n][0] / 6, p[n][1] / 6]), [i, j, k].map(n => [p[n][0], p[n][1], -1, seedOf]));
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('bay', new Float32BufferAttribute(bay, 3));
  g.setAttribute('rise', new Float32BufferAttribute(rise, 1));
  g.setAttribute('roofAt', new Float32BufferAttribute(roofAt, 4));
  g.setAttribute('home', new Float32BufferAttribute(home, 2));
  g.computeVertexNormals();
  const m = new Mesh(g, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
  m.userData.roofs = planes;
  addFacades(m.material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
