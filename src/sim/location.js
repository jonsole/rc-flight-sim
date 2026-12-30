import { flightLineMiddle } from './edits.js';

// Where you fly. The made-up club field is drawn from code; real sites come
// from a baked data file (tools/bake_location.py): LIDAR terrain, trees and
// buildings, and a ground colour map from OpenStreetMap (or an orthophoto).
//
// The site is picked before the simulation loads (src/boot.js) and stays for
// the session: switching reloads the page. Every module that lays out the
// world reads LOCATION when it is first used.
//
// Layout. World frame: pilot at the origin, +x east, -z north, metres.
// The club's own things are laid out in a "club frame" turned `angle` degrees
// (clockwise seen from above) about the pilot, so the runway runs along its x
// axis and the pilot faces its -z: runway, pilotPad, hut, container, gazebo,
// table, windsock and fence. Everything else is in the world frame.
//   angle               club frame turn from east, degrees (0: runway east-west)
//   runway, pilotPad    runway strip and gravel pad {x, z, length, width}; runway.style
//                       'mown' (striped grass), 'cricket' (a rolled cricket pitch) or
//                       'none' (just where take-offs start, on the field's grass)
//   field               the flying field: { x0, x1, z0, z1 } rectangle, { x, z, r } circle,
//                       or { poly: [[x, z], ...] }
//   mown                (optional) the short-cut areas on it, world frame:
//                       { oval: [x, z], rx, rz, p } rounded oval (p: 2 ellipse, lower more diamond,
//                       mown in rings), or { x0, x1, z0, z1 } rectangle (mown in stripes).
//                       club: true puts an oval in the club frame. Without a
//                       list the whole field is short grass.
//   trees               real sites: extra trees { at: [[x, z], ...], h, r, species? } (grown since the survey)
//   treeSpecies         real sites: areas of one kind of tree { x0, x1, z0, z1, species }
//                       (oak, ash, sycamore, birch, beech, horseChestnut: see
//                       src/world/species.js); elsewhere a natural mix
//   treeGrowth          real sites: areas whose trees have grown since the survey:
//                       { x0, x1, z0, z1, grow, minH } (world frame)
//   pilot               where you stand, world [x, z] (else the origin)
//   takeoff             where ground take-offs start, world { x, z, heading (degrees,
//                       0 north, 90 east) }, instead of along the runway into wind
//   flat                ground forced level to y = 0 here (rectangle), fading out over `fade` m
//   hut, container      club buildings (null for none)
//   gazebo, table, windsock, fence   (club frame; null for none)
//   cars                parked cars (world frame)
//   conifers            real sites: guess conifers from narrow crowns (false: all broadleaf)
//   treeBelts           real sites: tree lines grown since the LIDAR survey:
//                       { from, to, width, grow, minH, spacing } scales trees within
//                       width/2 of the line and fills gaps longer than `spacing`
//   fences              site fences: { path: [[x, z], ...] (or from/to), height,
//                       kind: 'chainlink' (concrete posts), 'panels' (temporary
//                       mesh panels on wooden posts) or 'net' (a tall safety net
//                       on steel poles) }
//   bushBelts           real sites: lines of tall bushes: { from, to, width, minH, maxH }
//   tents               big pyramid marquees (world frame): { x, z, r, wall, h, sides, colors }
//   noTrees             real sites: no trees or bushes within r of { x, z } (things the LIDAR
//                       took for trees, like a tent)
//   haze                how hazy the air is (1 lowland England; less: clearer)
//   snowLine            mountain sites: the snow line through the year, [[day, m above
//                       sea level, m lower facing north], ...] (src/world/snow.js)
//
// A real site's data can also carry `far` (the country round about, on a
// coarse grid: mountains) and `farGround` (its colour map); then the terrain
// covers that instead of fading into made-up country.

const HOME = {
  id: 'home',
  name: 'Country Flying Club',
  summary: 'A made-up club field in rolling country, with a lake.',
  layout: {
    darkSky: 5.6, // (the faintest star to be seen: nightSky.js)
    runway: { x: 0, z: -22, length: 180, width: 18 },
    pilotPad: { x: 0, z: 0.5, length: 6, width: 4 },
    field: { x: 0, z: -40, r: 260 },
    hut: { x: -24, z: 26, w: 10, d: 6, wall: 2.8, ridge: 4.3 },
    container: { x: -11.5, z: 27, l: 6.06, w: 2.44, h: 2.59 },
    cars: [
      { x: -43, z: 29, color: '#b8202a' },
      { x: -39.5, z: 29.4, color: '#c9ccd0' },
      { x: -36, z: 28.8, color: '#284f8f' },
    ],
    gazebo: { x: 12, z: 12, size: 3, h: 2.5 },
    table: { x: 6, z: 3 },
    windsock: { x: -35, z: -42, height: 5 },
    fence: { z: 6, x0: -100, x1: 100 },
    // A lake out beyond the runway to the north-east (src/sim/lake.js):
    // ~120 x 70 m, its water 45 cm below the field, 2.2 m deep in the middle.
    lake: { x: 95, z: -130, rx: 58, rz: 34, angle: 20, level: -0.45, depth: 2.2 },
    // Float planes (src/sim/water.js waterBase): you on the shore by the
    // jetty, the plane out on the water.
    water: { pilot: [73, -106], start: [88, -122] },
  },
};

const WATERBEACH = {
  id: 'waterbeach',
  name: 'Barrack Field',
  summary: 'A big grass field with a cricket pitch for a runway, trees and hedges all round.',
  // Its baked data: a JSON file, fetched with progress (src/ui/loading.js).
  dataUrl: () => import('../locations/waterbeach.json?url'),
  layout: {
    darkSky: 5.6,
    // Float planes fly from the big lake a kilometre west (src/sim/water.js waterBase).
    water: { pilot: [-741, -431], start: [-764, -441] },
    // The cricket pitch in the middle of the field is the runway: 28 m,
    // heading about 101°/281°, moved 20 m east along its line (its west end
    // was close under the curved row of trees). You stand where you did,
    // 10 m south of where its middle was. No pits, tables, fence or
    // windsock: just the field.
    angle: 11.19,
    runway: { x: 20, z: -10, length: 28.4, width: 3.05, style: 'cricket' },
    pilotPad: null,
    // The field: about 160 m east-west by 210 m north-south, long grass
    // except about 32 m round the pitch, and a mown rectangle south of it.
    field: { x0: -64.3, x1: 93.7, z0: -117.2, z1: 92.8 },
    flat: { x0: -64.3, x1: 93.7, z0: -117.2, z1: 92.8, fade: 40 },
    cells: [[512, 8], [1024, 16], [7040, 64]],
    mown: [
      { oval: [20, -10], rx: 14.2 + 32, rz: 1.5 + 32, p: 1.7, club: true },
      { x0: -16.7, x1: 62.7, z0: 40.9, z1: 85.5 },
    ],
    hut: null,
    container: null,
    cars: [],
    gazebo: null,
    table: null,
    windsock: null,
    fence: null,
    // The curved row of young trees just outside the curved fence west of
    // the pitch, grown since the survey.
    trees: [{
      at: [[-12.0, -87.3], [-12.3, -78.8], [-13.1, -69.8], [-14.6, -61.4], [-16.9, -52.7], [-20.7, -43.9], [-26.2, -36.0],
        [-32.3, -30.1], [-39.6, -24.5], [-46.7, -19.7], [-56.7, -17.3], [-65.9, -15.8], [-74.4, -15.9], [-83.5, -16.2],
        [-90.1, -17.5], [-98.4, -15.4], [-103.9, -12.0]],
      h: 12, r: 4.2,
    }],
    // Trees west and south of the field have grown since the survey too.
    treeGrowth: [
      { x0: -180, x1: -50, z0: -140, z1: 110, grow: 1.15, minH: 10 }, // west
      { x0: -50, x1: 140, z0: 80, z1: 190, grow: 1.15, minH: 10 }, // south
    ],
    // All deciduous round the field.
    conifers: false,
    // The east hedge's trees have grown a lot since the LIDAR (2022)...
    // (grow is on top of the LIDAR heights; ~1.4 in all with the tree finder's
    // height fix)
    treeBelts: [{ from: [113.8, -155.5], to: [92.8, 174.5], width: 22, grow: 1.15, minH: 10, spacing: 7 }],
    // ...and there is a 3 m chain-link fence behind them.
    fences: [
      { from: [118.8, -155.5], to: [97.8, 174.5], height: 3, kind: 'chainlink' },
      // Temporary panels in front of the north trees, to the east fence...
      { path: [[-16.2, -109.5], [-10, -108], [40, -108], [86, -108], [115.8, -108]], height: 2, kind: 'panels' },
      // ...and from its west end, round the old concrete hardstanding west of
      // the pitch under its curved row of trees (52.278638,0.192174 to
      // 52.278077,0.190781, traced off the map).
      {
        path: [[-16.2, -109.5], [-16.4, -89.2], [-17.0, -73.4], [-19.5, -59.7], [-22.5, -49.7], [-28.2, -40.3],
          [-37.4, -31.4], [-49.8, -23.0], [-65.7, -20.3], [-81.2, -20.4], [-91.0, -21.9], [-101.9, -19.2],
          [-107.4, -15.0], [-112.0, -10.8], [-109.6, -22.0], [-107.7, -31.6], [-109.3, -44.2]],
        height: 2,
        kind: 'panels',
      },
    ],
    // High bushes just behind the fence.
    bushBelts: [{ from: [122.8, -155.5], to: [101.8, 174.5], width: 5, minH: 3.5, maxH: 5 }],
  },
};

const IMPINGTON = {
  id: 'impington',
  name: 'High School Field',
  summary: 'A school sports field on the edge of a village, with houses and trees round it.',
  dataUrl: () => import('../locations/impington.json?url'),
  layout: {
    darkSky: 5.4,
    // Float planes fly from the long lake south of the village (src/sim/water.js waterBase).
    water: { pilot: [380, 978], start: [366, 946] },
    // You stand 5 m south of the big tree clump in the middle of the field,
    // looking south-east across it; the strip lies across your view, 25 m out.
    pilot: [-65, -3.75],
    angle: 135,
    cells: [[512, 8], [1024, 16], [7040, 64]],
    runway: { x: 43.3, z: 23.6, length: 80, width: 20, style: 'none' },
    // Taking off from the ground: 7 m in front of you, straight away from you.
    takeoff: { x: -60, z: 1.2, heading: 135 },
    pilotPad: null,
    // The college's playing field, as mapped in OpenStreetMap.
    field: {
      poly: [[-89.7, 19.1], [-39.9, -43.3], [-40.2, -47.7], [-62.9, -62.0], [8.3, -121.5], [11.5, -135.1], [11.4, -172.4],
        [123.3, -80.2], [67.4, 10.2], [21.2, 82.6], [-1.1, 90.3], [-25.8, 162.9], [-303.0, 2.2], [-271.0, -71.3],
        [-260.0, -81.5], [-246.8, -81.1], [-163.6, -29.1]],
    },
    hut: null,
    container: null,
    cars: [],
    gazebo: null,
    table: null,
    windsock: null,
    fence: null,
    conifers: false,
  },
};

const GLOCKNERHOF = {
  id: 'glocknerhof',
  name: 'Austrian Valley Flying Club',
  summary: 'A mown grass runway in an Austrian valley, with a river, a railway and mountains all round.',
  dataUrl: () => import('../locations/glocknerhof.json?url'),
  zone: 1, // (its clocks are an hour ahead of England's)
  layout: {
    darkSky: 6.1,
    // Float planes fly from the Drau, seen from its near bank (src/sim/water.js waterBase).
    water: { pilot: [1, 553], start: [2, 574] },
    // The 200 m mown grass runway runs along the valley floor between the
    // access road (west) and a maize field (east), about 11° west of
    // north-south like the road. You stand at the safety net in front of the
    // pits, near its north end, facing east across it. Laid out off the
    // basemap.at and Esri aerial photos.
    angle: 79,
    runway: { x: 61.5, z: -17.6, length: 200, width: 16 },
    pilotPad: null,
    // All mown, from the road to the maize.
    field: { poly: [[-25, -58], [69, -58], [70, 79], [80, 182], [19, 182]] },
    flat: { x0: -26, x1: 81, z0: -60, z1: 184, fade: 40 },
    // 8 m cells over the field, the river and the roads near it.
    cells: [[640, 8], [1008, 16], [7024, 32]],
    // The big green and white pyramid marquee at the south end of the pits
    // (the LIDAR took it for a tree).
    tents: [{ x: -4, z: 30, r: 7.5, wall: 0.18, h: 7.5, sides: 12, colors: ['#f9faf3', '#27aa58'], marquee: true }],
    noTrees: [{ x: -4, z: 30, r: 8 }],
    // The Drau valley's own conifers (no English park cedars or stone pines).
    coniferMix: [['spruce', 70], ['larch', 15], ['scotsPine', 15]],
    // Amenities across the road and nine assembly stations behind the net.
    // Locations estimated from https://glocknerhof.at/modellfliegen/flugplaetze/
    hut: { x: -49.5, z: 24, w: 7, d: 6, wall: 2.6, ridge: 4.2, cabin: true },
    container: null,
    gazebo: null,
    pits: {
      stations: Array.from({ length: 9 }, (_, i) => ({ x: -24 + 5 * i, z: 6.4 })),
      shade: { x: -35.5, z: 6, r: 3.8, h: 3.9 },
    },
    table: null,
    windsock: { x: -31, z: 3, height: 6 },
    fence: null,
    // Cars parked along the road behind the pits.
    cars: [
      { x: -20.6, z: -50, color: '#c9ccd0' },
      { x: -19.5, z: -44, color: '#1d1f22' },
      { x: -18.4, z: -38, color: '#284f8f' },
      { x: -17.3, z: -32, color: '#e8e8e4' },
      { x: -16.2, z: -26, color: '#7a7d80' },
      { x: -15.1, z: -20, color: '#b8202a' },
      { x: -13.0, z: -8, color: '#c9ccd0' },
    ],
    // The tall safety net between the pits and the flight line.
    fences: [{ from: [-7.9, -28], to: [1.8, 22], height: 5, kind: 'net' }],
    // Mountain meadows on the slopes above the valley (src/world/alpine.js).
    alpine: { from: 45 },
    // Clear mountain air: the peaks 5 km off stand out, not lost in haze.
    haze: 0.5,
    // The snow line through the year, south side of the eastern Alps:
    // [day of the year, metres above sea level, metres lower facing north
    // (higher facing south)]. The valley (590 m) lies white from about
    // mid-December to the end of February; south-facing slopes clear first
    // in the spring, north-facing ones hold it hundreds of metres lower into
    // May and June, and the last patches on the north faces of the peaks
    // (~2500 m) go in July. First snow on the tops in October.
    snowLine: [
      [1, 500, 100], [32, 470, 120], [60, 640, 200], [80, 950, 300], [105, 1400, 350], [135, 1850, 400],
      [160, 2250, 400], [185, 2650, 350], [205, 3200, 300], [280, 3200, 200], [295, 2100, 200],
      [320, 1450, 150], [340, 900, 120], [352, 560, 100],
    ],
  },
};

const REITERALM = {
  id: 'reiteralm',
  name: 'Ski Resort',
  summary: 'High in the Alps at the top of a gondola: take off down the meadow below the station, facing the mountains, with the gondola passing on your left. Pistes, chairlifts and huts all round. Snow from about late November to mid-April; green alpine meadow in the summer.',
  dataUrl: () => import('../locations/reiteralm.json?url'),
  zone: 1,
  layout: {
    darkSky: 6.4,
    // Down the meadow, a little east of north, between the gondola and the trees.
    angle: -82,
    // The strip, levelled out of the slope (a snow cat's work): 24 m below
    // the station, with the meadow falling away beyond it.
    flat: { x0: -14, x1: 18, z0: -34, z1: 9, fade: 34 },
    // 8 m cells where you fly, 16 and 32 m over the pistes, coarser far off.
    cells: [[512, 8], [1024, 16], [1600, 32], [7168, 64], [15360, 128]],
    runway: { x: 45, z: 0, length: 100, width: 26, style: 'none' },
    pilotPad: null, field: { x: 12, z: -40, r: 62 },
    hut: null, container: null, gazebo: null, table: null, fence: null, cars: [],
    windsock: { x: -8, z: -19, height: 5 },
    // A mountain wood: spruce, with larches (gold in October, bare in winter).
    coniferMix: [['spruce', 91], ['larch', 9]],
    // Mountain meadow from here up (m above the field; src/world/alpine.js).
    alpine: { from: -2000 },
    haze: .17,
    // The snow line through the year (as at the Glocknerhof), north side of
    // the Niedere Tauern: the field (1360 m) is white from about late
    // November to the middle of April, the valley (750 m) in midwinter.
    snowLine: [
      [1, 620, 110], [32, 560, 120], [60, 700, 200], [80, 960, 300], [105, 1360, 330], [135, 1850, 400],
      [160, 2250, 400], [185, 2650, 350], [205, 3200, 300], [270, 3200, 200], [290, 2200, 200],
      [312, 1700, 160], [325, 1380, 140], [336, 1130, 120], [352, 760, 110],
    ],
    // Snow made on the pistes: they stay white this much lower down.
    snowMade: 110,
  },
};

/** In the order they're listed; the first is the default. */
const DOLOMITES = {
  id: 'dolomites',
  name: 'Dolomites · Alpine Lake',
  hidden: true, // (left out for now: ?field=dolomites still opens it)
  summary: 'A fictional alpine lake between limestone towers. Fly north from the meadow through the middle arch of the stone viaduct.',
  layout: {
    dolomites: true, angle: -90, pilot: [0, 36], takeoff: { x: 0, z: 28, heading: 0 },
    runway: { x: -10, z: 0, length: 96, width: 16 },
    field: { x: 0, z: 0, r: 85 }, pilotPad: null, cars: [],
    windsock: { x: 0, z: -16, height: 5 },
    lake: { x: 0, z: -274, rx: 90, rz: 210, angle: 0, level: -1.1, depth: 10, alpine: true },
    water: { pilot: [135, -250], start: [80, -250] },
    cells: [[224, 4], [640, 8], [2400, 16], [3500, 44]],
    coniferMix: [['spruce', 80], ['larch', 20]],
    alpine: { from: -50 }, haze: .62,
    snowLine: [[1, 100, 70], [105, 540, 80], [180, 723, 75], [250, 700, 90], [330, 360, 90]],
  },
};

const BOHINJ = {
  id: 'bohinj', name: 'Lake Bohinj · Slovenia',
  dataUrl: () => import('../locations/bohinj.json?url'),
  zone: 1,
  summary: 'The real Lake Bohinj, under the Julian Alps. Take off from the hay meadows at Stara Fužina out over the water, or from the river meadow by St John the Baptist and fly through the twin arches of Janezov most.',
  layout: {
    darkSky: 6.5,
    // A strip mown across the hay meadows at Stara Fužina, out towards the lake.
    bohinj: true, pilot: [-230, -521], takeoff: { x: -238, z: -512, heading: 270 },
    runway: { x: -285, z: -512, length: 110, width: 16 },
    field: { x: -285, z: -512, r: 60 }, pilotPad: null, cars: [],
    windsock: { x: -250, z: -498, height: 5 },
    noTrees: [{ x: 28.5, z: -60.5, r: 3.5 }], // (the church's spire, as the laser saw it)
    // Levelled for take-offs: there, by the bridge and in the village (launch.js).
    levels: [
      { x0: -350, x1: -222, z0: -530, z1: -495, y: -1.1, fade: 26 },
      { x0: 110, x1: 130, z0: -222, z1: -156, y: -2.4, fade: 14 },
      { x0: 260, x1: 280, z0: 222, z1: 288, y: 6.2, fade: 18 },
    ],
    lake: { x:-1838, z:-375, rx:2460, rz:750, angle:0, level:-5, depth:12, alpine:true, bohinj:true },
    // (From the little beach by the bridge.)
    water: { pilot: [-6.5, 22.6], start: [-44, -9] },
    // m3/s in the Sava Bohinjka and the Mostnica: lively, with snow melting above.
    discharge: [30, 10],
    cells: [[96,4],[512,8],[1088,16],[1600,32],[7168,64],[15360,128]],
    coniferMix: [['spruce',92],['larch',8]],
    alpine: { from: -50 }, haze:.48,
    snowLine: [[1,210,90],[105,1020,100],[180,1820,120],[250,1600,90],[330,650,90]],
  },
};

export const LOCATIONS = [WATERBEACH, HOME, IMPINGTON, GLOCKNERHOF, REITERALM, DOLOMITES, BOHINJ];

/**
 * The fields to offer in the lists (start screen, menu): all but any marked
 * `hidden: true`, though the field you're at is always there (opened by its URL).
 */
export function listedLocations(current = null) {
  return LOCATIONS.filter((l) => !l.hidden || l.id === current);
}

export const LOCATION = { ...HOME, data: null };

export function findLocation(id) {
  return LOCATIONS.find((l) => l.id === id) || HOME;
}

/** Make `id` (with its baked data, if any) the site for this session. */
export function setLocation(id, data = null) {
  Object.assign(LOCATION, findLocation(id), { data });
}

/** The club frame's turn (radians); world = club turned this much from +x towards +z. */
export function clubAngle() {
  return ((LOCATION.layout.angle ?? 0) * Math.PI) / 180;
}

/** Club-frame point to world [x, z]. */
export function clubToWorld(cx, cz) {
  const a = clubAngle();
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [cx * c - cz * s, cx * s + cz * c];
}

/** World point to club frame [x, z]. */
export function worldToClub(x, z) {
  const a = clubAngle();
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c + z * s, -x * s + z * c];
}

/**
 * Where pilots stand (world x, z): the middle of the flight line set in the
 * editor, else the site's own spot (layout.pilot), else its origin. Your own pilot-position setting is added
 * to this.
 */
export function pilotSpot() {
  return flightLineMiddle() ?? LOCATION.layout.pilot ?? [0, 0];
}

/** Is (x, z) on short-cut grass? */
export function inMown(x, z) {
  const m = LOCATION.layout.mown;
  if (!m) return inField(x, z);
  return m.some((a) => {
    if (!a.oval) return x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1;
    const [px, pz] = a.club ? worldToClub(x, z) : [x, z];
    return ovalDist(a, px, pz) < 1;
  });
}

/** Rounded-oval "radius" of a point: < 1 inside. */
export function ovalDist(a, x, z) {
  const u = Math.abs(x - a.oval[0]) / a.rx;
  const v = Math.abs(z - a.oval[1]) / a.rz;
  return (u ** a.p + v ** a.p) ** (1 / a.p);
}

/** Is (x, z) on the club's flying field? */
export function inField(x, z) {
  const f = LOCATION.layout.field;
  if (f.poly) return inPolygon(f.poly, x, z);
  if (f.r !== undefined) return Math.hypot(x - f.x, z - f.z) < f.r;
  return x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1;
}

/** Point in polygon ([[x, z], ...]) by counting edge crossings. */
export function inPolygon(p, x, z) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * A site's baked data, downloaded with progress (0-1) reported; null for a
 * site with none.
 */
export async function loadSiteData(site, onProgress = () => {}) {
  if (!site.dataUrl) return null;
  const url = (await site.dataUrl()).default;
  const { fetchJsonWithProgress } = await import('../ui/loading.js');
  const sizes = typeof __SITE_SIZES__ === 'object' ? __SITE_SIZES__ : {};
  return fetchJsonWithProgress(url, onProgress, sizes[site.id] || 0);
}
