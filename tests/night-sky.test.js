import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { moonAt, phaseSign } from '../src/world/moon.js';
import { faintest, julianDay, planetsAt, readStars, siderealTime, skyDirection, skyMatrix, starColour, turned, universalTime } from '../src/world/nightSky.js';

const stars = readStars(JSON.parse(readFileSync('src/world/stars.json')));
const deg = 180 / Math.PI;
const between = (a, b) => Math.acos(Math.min(1, a.reduce((s, v, i) => s + v * b[i], 0))) * deg;
/** A direction in the game (x east, y up, z south) from a height and a bearing. */
const at = (alt, az) => [Math.cos(alt / deg) * Math.sin(az / deg), Math.sin(alt / deg), -Math.cos(alt / deg) * Math.cos(az / deg)];
// Worked out by astropy: [right ascension, declination, height, bearing] of
// each star, [height, bearing] of each planet.
const REF = [{"lat": 46.2781623, "lon": 13.8864723, "time": "2026-01-20T21:00:00", "jd": 2461061.375, "stars": {"Polaris": [37.9545, 89.2641, 46.733, 359.387], "Vega": [279.2347, 38.7837, -4.419, 351.96], "Betelgeuse": [88.7929, 7.4071, 51.133, 179.979], "Sirius": [101.2872, -16.7161, 25.982, 166.727], "Dubhe": [165.932, 61.751, 45.117, 41.083], "Antares": [247.3519, -26.432, -63.94, 47.99]}, "planets": {"Mercury": [-53.484, 299.903], "Venus": [-49.806, 297.346], "Mars": [-54.596, 303.682], "Jupiter": [60.626, 137.137], "Saturn": [-2.461, 268.275]}},
  {"lat": 52.2776499, "lon": 0.1923629, "time": "2026-08-12T22:30:00", "jd": 2461265.4375, "stars": {"Polaris": [37.9545, 89.2641, 52.084, 0.976], "Vega": [279.2347, 38.7837, 70.88, 232.996], "Betelgeuse": [88.7929, 7.4071, -25.073, 33.106], "Sirius": [101.2872, -16.7161, -51.872, 27.796], "Dubhe": [165.932, 61.751, 29.895, 336.248], "Antares": [247.3519, -26.432, -0.605, 224.319]}, "planets": {"Mercury": [-17.78, 351.171], "Venus": [-17.215, 287.253], "Mars": [-10.206, 25.842], "Jupiter": [-18.482, 346.898], "Saturn": [11.613, 99.704]}},
  {"lat": 47.3731495, "lon": 13.5924896, "time": "2030-03-05T03:15:00", "jd": 2462565.6354166665, "stars": {"Polaris": [37.9545, 89.2641, 46.767, 359.957], "Vega": [279.2347, 38.7837, 50.323, 81.97], "Betelgeuse": [88.7929, 7.4071, -22.873, 311.682], "Sirius": [101.2872, -16.7161, -34.84, 283.747], "Dubhe": [165.932, 61.751, 54.469, 315.507], "Antares": [247.3519, -26.432, 13.384, 159.337]}, "planets": {"Mercury": [-25.369, 75.831], "Venus": [-2.568, 112.417], "Mars": [-29.681, 49.348], "Jupiter": [23.475, 169.401], "Saturn": [-26.82, 356.997]}}];

describe('the night sky', () => {
  it('has the stars where they really are, for the place and the time', () => {
    for (const r of REF) {
      const m = skyMatrix(r.jd, r.lat, r.lon);
      for (const [name, [ra, dec, alt, az]] of Object.entries(r.stars)) {
        expect(between(turned(m, skyDirection(ra, dec)), at(alt, az)), `${name} ${r.time}`).toBeLessThan(0.05);
      }
    }
  });

  it('has the planets where they really are', () => {
    for (const r of REF) {
      const m = skyMatrix(r.jd, r.lat, r.lon);
      for (const p of planetsAt(r.jd)) {
        expect(between(turned(m, p.dir), at(...r.planets[p.name])), `${p.name} ${r.time}`).toBeLessThan(0.2);
        expect(p.mag, p.name).toBeGreaterThan(-5);
        expect(p.mag, p.name).toBeLessThan(6);
      }
    }
  });

  it('knows the time from the field\'s clock', () => {
    expect(julianDay(2026, 20, 21)).toBeCloseTo(2461061.375, 6);
    expect(universalTime(22, 20, 1, 2026)).toBe(21); // Slovenia in winter
    expect(universalTime(23.5, 224, 0, 2026)).toBe(22.5); // England in summer
    expect(siderealTime(2451545)).toBeCloseTo(280.4606, 3);
  });

  it('turns with the field\'s map, whose north can be a little off', () => {
    const [x, , z] = turned(skyMatrix(REF[0].jd, 46, 14, -5.88), turnedBack(skyMatrix(REF[0].jd, 46, 14), [0, 0, -1]));
    expect(Math.atan2(x, -z) * deg).toBeCloseTo(-5.88, 3); // (true north, on the map)
  });

  it('has all the stars the eye can see, brightest first', () => {
    expect(stars.count).toBeGreaterThan(8000);
    const find = (ra, dec) => {
      const d = skyDirection(ra, dec);
      let best = 0;
      for (let i = 0; i < stars.count; i++) if (between([...stars.dir.subarray(3 * i, 3 * i + 3)], d) < 0.1 && (!best || stars.mag[i] < stars.mag[best - 1])) best = i + 1;
      return best - 1;
    };
    expect(find(101.287, -16.716)).toBe(0); // Sirius
    expect(stars.mag[0]).toBeCloseTo(-1.46, 1);
    // The Plough's seven, and Orion's.
    for (const [ra, dec] of [[165.93, 61.75], [165.46, 56.38], [178.46, 53.69], [183.86, 57.03], [193.51, 55.96], [200.98, 54.93], [206.89, 49.31],
      [88.79, 7.41], [78.63, -8.2], [81.28, 6.35], [86.94, -9.67], [83.0, -0.3], [84.05, -1.2], [85.19, -1.94]]) {
      const i = find(ra, dec);
      expect(i, `${ra} ${dec}`).toBeGreaterThanOrEqual(0);
      expect(stars.mag[i]).toBeLessThan(3.5);
    }
    // Betelgeuse is orange, Rigel blue-white.
    const [red, blue] = [starColour(stars.bv[find(88.79, 7.41)]), starColour(stars.bv[find(78.63, -8.2)])];
    expect(red.r).toBeGreaterThan(red.b + 0.2);
    expect(blue.b).toBeGreaterThanOrEqual(blue.r);
  });

  it('comes out brightest first as it gets dark', () => {
    expect(faintest(5)).toBeLessThan(-5); // (none by day)
    let last = -10;
    for (let el = 0; el >= -20; el -= 0.5) {
      expect(faintest(el, 6.5)).toBeGreaterThanOrEqual(last);
      last = faintest(el, 6.5);
    }
    expect(last).toBe(6.5);
    expect(faintest(-30, 5.4)).toBe(5.4); // (a village's lights hide the faintest)
  });
});

// The same, for the Moon: [latitude, longitude, Julian day, height, bearing, how
// much is lit, which way its bright side faces (from straight up, clockwise)].
const MOON = [[46.2781623, 13.8864723, 2461044.375, 51.944, 109.101, 0.9955, 242.5],
  [52.2776499, 0.1923629, 2461273.3125, 8.645, 197.476, 0.5676, 92.1],
  [47.3731495, 13.5924896, 2462566.2604166665, 2.832, 274.097, 0.0223, 171.1],
  [52.2776499, 0.1923629, 2461731.4583333335, -12.743, 66.451, 0.3902, 214.3],
  [46.2781623, 13.8864723, 2461406.4791666665, -13.524, 96.745, 0.3733, 204.4],
  [46.2781623, 13.8864723, 2461937.8333333335, 31.834, 234.26, 0.4929, 327.5]];

describe('the moon', () => {
  it('is where it really is, lit as it really is, the right way round', () => {
    for (const [lat, lon, jd, alt, az, lit, side] of MOON) {
      const m = skyMatrix(jd, lat, lon);
      const moon = moonAt(jd, m.slice(3, 6));
      const dir = turned(m, moon.dir);
      expect(between(dir, at(alt, az)), `${jd}`).toBeLessThan(0.1);
      expect(moon.lit).toBeCloseTo(lit, 2);
      const sun = turned(m, moon.sun);
      const right = [-dir[2], 0, dir[0]].map((v) => v / Math.hypot(dir[0], dir[2])); // (dir x up)
      const up = [right[1] * dir[2] - right[2] * dir[1], right[2] * dir[0] - right[0] * dir[2], right[0] * dir[1] - right[1] * dir[0]];
      const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
      const got = Math.atan2(dot(sun, right), dot(sun, up)) * deg;
      expect(Math.abs(((got - side + 540) % 360) - 180), `${jd} ${got} ${side}`).toBeLessThan(1.5);
    }
  });

  it('goes through its phases', () => {
    const night = (day) => julianDay(2026, day, 22);
    expect(phaseSign(night(3))).toBe('🌕'); // 3 January 2026
    expect(phaseSign(night(18))).toBe('🌑');
    expect(phaseSign(night(26))).toBe('🌓');
    expect(phaseSign(night(10))).toBe('🌗');
    expect(moonAt(night(3)).light).toBeGreaterThan(0.85);
    expect(moonAt(night(18)).light).toBeLessThan(0.05);
    const half = moonAt(night(26)).light;
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.5);
  });
});

function turnedBack(m, [x, y, z]) {
  return [0, 1, 2].map((c) => m[c] * x + m[3 + c] * y + m[6 + c] * z);
}
