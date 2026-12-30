// Each field's own race (src/game/siteRun.js), set out in world metres
// (x east, z south). Per level: gates in order, each { x, z } with `h`, a
// ring's middle over the ground or water, and `r`, its radius; or a run down a
// piste. The way through a gate is along the course there. `loop` goes round
// and back to the start instead of out to the last gate and back.
import { LOCATION } from '../sim/location.js';

const LV = ['easy', 'normal', 'hard'];
/** The same course at every level, with rings of radius `r[level]`. */
const rings = (pts, r, more = {}) => Object.fromEntries(LV.map((l, i) => [l, { gates: pts.map(([x, z, h, o]) => ({ x, z, h, r: r[i], ...o })), ...more }]));
// Through either arch of the old bridge at Lake Bohinj, under its road.
const BRIDGE = { x: 0, z: 0, dx: 1, dz: 0, floor: -5, kind: 'under', wide: 38, top: 4.4, aim: -9 };

export const SITE_RUNS = {
  reiteralm: {
    title: 'Ski run race',
    about: 'Down a ski run to its turn gate and back up to the start, between the poles all the way. Knock a pole over and it costs 2 seconds. Hard goes to the middle of the long run to the valley; Easy and Normal turn sooner.',
    hint: 'Easy: 300 m down, wide gates. Normal: 640 m. Hard: 1.2 km, to the middle of the run, with narrow, low gates.',
    levels: {
      easy: { piste: 'Gleiming - Talabfahrt', from: 40, to: 0.12, every: 65, wide: 16, top: 13 },
      normal: { piste: 'Gleiming - Talabfahrt', from: 40, to: 0.26, every: 80, wide: 12, top: 10 },
      hard: { piste: 'Gleiming - Talabfahrt', from: 40, to: 0.5, every: 80, wide: 9, top: 7 },
    },
  },
  bohinj: {
    title: 'Bridge run',
    about: 'Out over the lake to the old stone bridge and back. On Normal and Hard you go through one of its arches, under the road, both ways.',
    hint: 'Easy: big rings, turning before the bridge. Normal: through an arch and on to a ring over the river. Hard: small rings, 300 m on down the river.',
    levels: {
      easy: { gates: [[-310, -500, 13], [-410, -420, 10], [-455, -300, 8], [-330, -165, 8], [-170, -80, 8], [-70, -20, 9]].map(([x, z, h]) => ({ x, z, h, r: 6 })) },
      normal: { gates: [[-310, -500, 11], [-410, -420, 9], [-455, -300, 6], [-330, -165, 6], [-170, -80, 6], [-70, -20, 4.5]].map(([x, z, h]) => ({ x, z, h, r: 4 })).concat([BRIDGE, { x: 101, z: -13, h: 6, r: 4 }]) },
      hard: { gates: [[-310, -500, 10], [-410, -420, 8], [-455, -300, 4], [-330, -165, 4], [-170, -80, 4], [-70, -20, 4]].map(([x, z, h]) => ({ x, z, h, r: 3 })).concat([BRIDGE, { x: 101, z: -13, h: 5, r: 3 }, { x: 195, z: -43, h: 5, r: 3 }, { x: 248, z: -81, h: 5, r: 3 }, { x: 306, z: -81, h: 5, r: 3 }]) },
    },
  },
  glocknerhof: {
    title: 'River run',
    about: 'Across the valley to the Drau, along it low over the water, and back the same way to the field.',
    hint: 'Easy: to the river and back, big rings. Normal: 300 m along the river. Hard: 600 m along it, small rings.',
    levels: {
      easy: { gates: [[60, 50, 14], [130, 220, 14], [125, 400, 14], [110, 500, 15], [108, 582, 10]].map(([x, z, h]) => ({ x, z, h, r: 6 })) },
      normal: { gates: [[60, 50, 12], [130, 220, 12], [125, 400, 13], [110, 495, 15], [120, 575, 11], [200, 570, 7], [300, 578, 6], [440, 595, 6]].map(([x, z, h]) => ({ x, z, h, r: 4 })) },
      hard: { gates: [[60, 50, 10], [130, 220, 10], [125, 400, 12], [110, 495, 14], [120, 575, 10], [200, 570, 6], [300, 578, 5], [440, 595, 4.5], [600, 602, 5], [740, 606, 4.5]].map(([x, z, h]) => ({ x, z, h, r: 3 })) },
    },
  },
  waterbeach: {
    title: 'Water tower race',
    about: 'Out over the barracks, round the old steel water tower and back to the field.',
    hint: 'Easy: big rings. Normal: smaller. Hard: smaller still.',
    levels: rings([[-30, -45, 12], [-150, 30, 16], [-250, 105, 17], [-338, 160, 18], [-290, 222, 18], [-225, 150, 17], [-110, 55, 13]], [6, 4, 3], { loop: true }),
  },
  impington: {
    title: 'Church race',
    about: 'Over the village to the church, round it and back to the school field.',
    hint: 'Easy: big rings. Normal: smaller. Hard: smaller still.',
    levels: rings([[0, -30, 10], [118, -80, 14], [172, -210, 19], [168, -325, 21], [125, -380, 21], [82, -325, 21], [92, -215, 22], [100, -110, 20], [50, -35, 12]], [6, 4, 3], { loop: true }),
  },
  home: {
    title: 'Lake loop',
    about: 'Once round the lake and back to the start.',
    hint: 'Easy: big rings. Normal: smaller. Hard: smaller still.',
    levels: rings([[40, -62, 8], [135, -60, 7], [188, -112, 11], [140, -184, 20], [50, -186, 13], [2, -125, 8]], [5, 3.5, 2.2], { loop: true }),
  },
};

/** The way along the course at each gate: from the one before to the one after. */
function along(gates, loop) {
  const n = gates.length;
  return gates.map((g, i) => {
    if (g.dx != null) return g;
    const a = gates[loop ? (i + n - 1) % n : Math.max(0, i - 1)];
    const b = gates[loop ? (i + 1) % n : Math.min(n - 1, i + 1)];
    return { ...g, dx: b.x - a.x, dz: b.z - a.z };
  });
}

/** Gates down a piste ([x, z, half width] every few metres), `every` metres, to `to` of its length. */
function pisteGates({ piste, from, to, every, wide, top }) {
  const { path } = LOCATION.data.ski.pistes.find((p) => p.name === piste);
  const s = [0];
  for (let i = 1; i < path.length; i++) s.push(s[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const at = (d) => {
    let i = 1;
    while (i < path.length - 1 && s[i] < d) i++;
    const k = Math.min(1, Math.max(0, (d - s[i - 1]) / (s[i] - s[i - 1])));
    return [0, 1].map((j) => path[i - 1][j] + (path[i][j] - path[i - 1][j]) * k);
  };
  const end = s.at(-1) * to;
  const n = Math.round((end - from) / every);
  return Array.from({ length: n + 1 }, (_, i) => {
    const d = from + ((end - from) * i) / n;
    const [x, z] = at(d);
    const [a, b] = [at(d - 8), at(d + 8)];
    return { kind: 'poles', x, z, dx: b[0] - a[0], dz: b[1] - a[1], wide, top };
  });
}

/** A field's gates at a level: { gates: [{ x, z, dx, dz, ... }], loop }. */
export function runGates(field, level) {
  const L = SITE_RUNS[field]?.levels;
  const c = L?.[level] ?? L?.normal;
  if (!c) return { gates: [], loop: false };
  return { gates: c.piste ? pisteGates(c) : along(c.gates, c.loop), loop: !!c.loop };
}
