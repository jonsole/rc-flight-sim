import { launchNames, skiStrips } from './skiLaunch.js';

// Pilot coordinates in world metres, compass bearing in degrees.
// The first choice keeps each field's existing takeoff and wind rules.
export const launches = {
  home: {
    club: { name: 'Club runway' },
    lakeside: { name: 'Lakeside meadow', x: -44, z: -125, bearing: 90, mow: true },
    woodland: { name: 'West treeline', x: -163, z: -132, bearing: 180, mow: true },
  },
  waterbeach: {
    cricket: { name: 'Cricket pitch' },
    south: { name: 'South playing field', x: -10, z: 52, bearing: 90, mow: true },
    avenue: { name: 'Tree avenue', x: 8, z: -87, bearing: 180, mow: true },
  },
  impington: {
    centre: { name: 'Central trees' },
    west: { name: 'West playing field', x: -215, z: 20, bearing: 90, mow: true },
    east: { name: 'East playing field', x: 50, z: -100, bearing: 180, mow: true },
  },
  glocknerhof: {
    club: { name: 'Club flight line' },
    north: { name: 'North runway end', x: 10.6, z: -37.9, bearing: 169 },
    south: { name: 'South runway end', x: 45.9, z: 143.9, bearing: 349 },
  },
  bohinj: {
    lakeside: { name: 'Stara Fužina, by the lake' },
    bridge: { name: 'River meadow, by the bridge', x: 120, z: -215, bearing: 180, mow: true, hint: 'The church and the bridge are ahead to the right. Go round over the lake and fly through the arches from the water.' },
    village: { name: 'Ribčev Laz meadow', x: 270, z: 227, bearing: 180, mow: true },
  },
  dolomites: {
    bridge: { name: 'Bridge meadow', hint: 'Aim for the middle arch. Keep the wings level about 6 m above the lake.' },
    spruce: { name: 'Spruce hollow', x: -192, z: -196, bearing: 0, mow: true },
    shore: { name: 'East shore', x: 190, z: -250, bearing: 270, mow: true },
  },
  reiteralm: { gondola: { name: launchNames.gondola }, ...skiStrips },
};

export function launchOptions(field) {
  return Object.fromEntries(Object.entries(launches[field]).map(([id, site]) => [id, site.name]));
}

export function fieldStart(site, lane = 0, distance = 8) {
  const h = (90 - site.bearing) * Math.PI / 180;
  const x = site.x + Math.cos(h) * distance + Math.sin(h) * lane * 4;
  const z = site.z - Math.sin(h) * distance + Math.cos(h) * lane * 4;
  return { x, z, h };
}

// Mown lanes use the same short turf as the club runway. Compute bounds once.
export function fieldStrips(field) {
  return Object.values(launches[field] ?? {}).filter(s => s.mow).map(s => {
    const { x, z } = fieldStart(s, 0, 28);
    const across = s.bearing % 180 === 90;
    return { x, z, length: across ? 56 : 16, width: across ? 16 : 56 };
  });
}

export function selectedLaunch(field, settings, requested) {
  const choices = launches[field];
  const last = settings.fieldLaunches?.[field] ?? (field === 'reiteralm' ? settings.skiLaunch : null);
  return [requested, last].find(key => Object.hasOwn(choices, key)) ?? Object.keys(choices)[0];
}
