#!/usr/bin/env node
// AI flyers (src/ml/aiPilot.js) having a go at a challenge (src/game/courses.js)
// in the game's own world, without the browser: logs each flyer's progress
// (hoop by hoop, pass by pass), crashes and scores.
//
//   node ml/fly-challenge.js --challenge hoops --aircraft hobbyzone-aeroscout --minutes 10
//   node ml/fly-challenge.js --challenge limbo --aircraft mix --flyers 3 --level hard
//   node ml/fly-challenge.js --challenge pylons --field waterbeach --wind 5 --windDir 270
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setLocation } from '../src/sim/location.js';

const o = { challenge: 'hoops', level: 'normal', aircraft: 'hobbyzone-aeroscout', flyers: 1, minutes: 10, seed: 1, wind: 3, windDir: 270, field: 'home', trace: '', from: 0, quiet: false };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const k = argv[i].slice(2);
  if (!(k in o)) {
    console.error(`unknown option ${argv[i]}`);
    process.exit(1);
  }
  if (typeof o[k] === 'boolean') o[k] = true;
  else o[k] = typeof o[k] === 'number' ? Number(argv[++i]) : argv[++i];
}

if (o.field !== 'home') {
  const data = JSON.parse(readFileSync(fileURLToPath(new URL(`../src/locations/${o.field}.json`, import.meta.url)), 'utf8'));
  setLocation(o.field, data);
}
// Scenery edits for the field (as the game loads them), before anything is built.
const { LOCATION } = await import('../src/sim/location.js');
const { loadEdits } = await import('../src/sim/edits.js');
loadEdits(LOCATION.id, LOCATION.layout.edits);
const { physicsGround: ground, RUNWAY } = await import('../src/sim/terrain.js');
const { Obstacles } = await import('../src/sim/obstacles.js');
const { Wind } = await import('../src/sim/wind.js');
const { clubToWorld, pilotSpot } = await import('../src/sim/location.js');
const { AiPilot } = await import('../src/ml/aiPilot.js');
const { chooseStrip } = await import('../src/ml/fieldStrip.js');
const { findArena } = await import('../src/game/arena.js');
const { COURSES } = await import('../src/game/courses.js');
const { AiEntrants } = await import('../src/game/aiEntrants.js');
const { makeRng } = await import('./env.js');
const { getEntry, aircraftIds } = await import('./aircraft.js');

const DIR = fileURLToPath(new URL('../src/ml/policies/', import.meta.url));
const read = (name) => (existsSync(`${DIR}${name}.json`) ? JSON.parse(readFileSync(`${DIR}${name}.json`, 'utf8')) : null);
const skillsFor = (id) => ({ fly: read(id), takeoff: read(`${id}.takeoff`), land: read(`${id}.land`), taxi: read(`${id}.taxi`), aero: read(`${id}.aero`) });
const withPolicies = aircraftIds().filter((id) => read(id) && read(`${id}.takeoff`) && read(`${id}.land`));
const ids = o.aircraft === 'mix' ? Array.from({ length: o.flyers }, (_, i) => withPolicies[i % withPolicies.length]) : Array(o.flyers).fill(o.aircraft);

const Course = COURSES.find((C) => C.id === o.challenge);
if (!Course) {
  console.error(`--challenge: one of ${COURSES.map((C) => C.id).join(', ')}`);
  process.exit(1);
}

Math.random = makeRng(o.seed + 1000); // (the wind's gusts: the same run each time)
const obstacles = new Obstacles();
const wind = new Wind();
wind.setTrees(obstacles.trees);
wind.speed = o.wind;
wind.directionDeg = o.windDir;
const [cx, cz] = clubToWorld(RUNWAY.x, RUNWAY.z);
const [px, pz] = pilotSpot();
const strip = chooseStrip({ windFromDeg: o.windDir, windSpeed: o.wind, ground, obstacles, pilot: { x: px, z: pz } });
const field = { x: cx, z: cz, radius: 90, strip, pilot: { x: px, z: pz }, runway: { owner: null }, windSpeed: o.wind };
const rng = makeRng(o.seed);
const pilots = ids.map((id, i) => new AiPilot(getEntry(id).def, skillsFor(id), { ground, wind, obstacles }, field, rng, { id: `ai${i + 1}`, slot: i }));

const arena = findArena(obstacles, ground);
const { Group, Vector3, Quaternion } = await import('three');
// (Streamer planes: stand-in models, no drawing here.)
const droneTypes = ['buschtrottel-agro', 'hobbyzone-aeroscout', 'multiplex-easystar'].map((id) => ({ def: getEntry(id).def, createModel: () => ({ root: new Group(), update() {}, setPilotVisible() {} }) }));
const makeProxy = () => ({ position: new Vector3(), orientation: new Quaternion(), velocity: new Vector3() });
const env = { arena, ground, obstacles, level: o.level, minutes: 5, droneTypes, makeProxy };
// Balloons and streamers are shared (yours, chased by the AI flyers too): one
// course, moved on each step as the game does with yours (you: parked, out of the way).
const shared = Course.prototype.touch ? new Course({ ...env }) : null;
const you = { position: new Vector3(0, -50, 0), orientation: new Quaternion(), velocity: new Vector3(), held: true, onGround: true, crashed: false };
const entrants = new AiEntrants();
entrants.set(o.challenge, Course, env, pilots.map((pilot, i) => ({ id: `ai${i + 1}`, name: `AI ${i + 1}`, aircraft: ids[i], pilot })), shared);

const log = (...a) => o.quiet || console.log(...a);
if (o.challenge === 'spot' && strip) {
  const sp = entrants.list[0]?.course.spot;
  if (sp) log(`spot: ${strip.along(sp).toFixed(1)} along the AI strip (length ${strip.length}, aim ${strip.aimS.toFixed(1)}), ${strip.lateral(sp).toFixed(1)} to the side (width ${strip.width})`);
}
log(`${Course.title} (${o.level}) | ${ids.join(', ')} | arena r ${arena.r} m, ${arena.d.toFixed(0)} m from the pilot | wind ${o.wind} m/s from ${o.windDir}°`);
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const dt = 1 / 60;
const last = pilots.map(() => '');
const lastPhase = pilots.map(() => '');
const seen = pilots.map(() => 0);
const fWind = (p, out) => wind.at(p, 0, out);
const fFloor = (x, z) => ground.heightAt(x, z);
for (let t = 0; t < o.minutes * 60; t += dt) {
  wind.update(dt);
  for (const p of pilots) p.update(dt);
  // (Hoops: how far off the middle of the next one each flyer passes its plane.)
  if (o.challenge === 'hoops') {
    for (const e of entrants.list) {
      const h = e.course.hoops[e.course.next];
      const p = e.pilot.ac.position;
      if (h && e.hp) {
        const a = (e.hp.x - h.c.x) * h.n.x + (e.hp.z - h.c.z) * h.n.z;
        const b = (p.x - h.c.x) * h.n.x + (p.z - h.c.z) * h.n.z;
        if (a * b < 0) {
          const off = Math.abs(-(p.x - h.c.x) * h.n.z + (p.z - h.c.z) * h.n.x);
          if (off < 30) log(`${fmt(t)}  ${e.id}  through hoop ${e.course.next + 1}'s plane ${off.toFixed(1)} m to the side, ${(p.y - h.c.y).toFixed(1)} m ${p.y > h.c.y ? 'high' : 'low'} (radius ${e.course.radius})`);
        }
      }
      e.hp = (e.hp ?? p.clone()).copy(p);
    }
  }
  if (o.challenge === 'limbo') {
    for (const e of entrants.list) {
      const c = e.course;
      const p = e.pilot.ac.position;
      const al = (q) => (q.x - c.centre.x) * c.normal.x + (q.z - c.centre.z) * c.normal.z;
      if (e.lp && al(e.lp) * al(p) < 0 && e.pilot.phase === 'challenge') {
        const lat = -(p.x - c.centre.x) * c.normal.z + (p.z - c.centre.z) * c.normal.x;
        log(`${fmt(t)}  ${e.id}  bar plane: lat ${lat.toFixed(1)} (poles ±${c.width / 2}), ${(p.y - c.centre.y).toFixed(1)} m up (bar ${c.barHeight}), mode ${e.guide.mode}, in ${e.guide.inD?.toFixed(0)} out ${e.guide.outD?.toFixed(0)}`);
      }
      e.lp = (e.lp ?? p.clone()).copy(p);
    }
  }
  if (shared) {
    const { bodyShape } = await import('../src/game/geom.js');
    shared.env.me = you;
    shared.update({ dt, time: t, ac: you, pose: { p: you.position, q: you.orientation }, prev: you.position, span: 1, shape: bodyShape(1), sweep: 0, wind: fWind, floor: fFloor, say() {}, sfx() {}, sun: null, shade: 0 });
  }
  entrants.update(dt, fWind, fFloor);
  entrants.list.forEach((e, i) => {
    const ac = e.pilot.ac;
    const agl = ac.position.y - ground.heightAt(ac.position.x, ac.position.z);
    const line = e.pilot.phase === 'challenge' || e.scored ? entrants.lines()[i].now : '';
    if (line && line !== last[i]) log(`${fmt(t)}  ${e.id}  ${line}${e.scored ? '' : `   (agl ${agl.toFixed(1)}, ${ac.airspeed.toFixed(1)} m/s)`}`);
    last[i] = line;
    if (e.pilot.phase !== lastPhase[i] && ['challenge', 'takeoff', 'landing', 'downwind'].includes(e.pilot.phase)) log(`${fmt(t)}  ${e.id}  [${e.pilot.phase}]`);
    lastPhase[i] = e.pilot.phase;
    if (ac.crashed && seen[i] !== ac) {
      seen[i] = ac;
      log(`${fmt(t)}  ${e.id}  crash: ${ac.crashReason} in ${e.pilot.status} at ${agl.toFixed(1)} m up`);
    }
    if (o.trace === e.id && t >= o.from && Math.floor(t * 5) !== Math.floor((t - dt) * 5)) {
      const at = ac.attitude();
      const d = (r) => ((r * 180) / Math.PI).toFixed(0).padStart(4);
      const tg = e.pilot.target;
      const c = e.course;
      const ax = c.centre && c.normal ? ` | along ${((ac.position.x - c.centre.x) * c.normal.x + (ac.position.z - c.centre.z) * c.normal.z).toFixed(1)} lat ${(-(ac.position.x - c.centre.x) * c.normal.z + (ac.position.z - c.centre.z) * c.normal.x).toFixed(1)} (poles ±${(c.width / 2).toFixed(1)}) bar ${c.barHeight}` : '';
      const cm = e.pilot.pathCmd;
      const circ = cm?.circle ? ` circle ${cm.circle.x.toFixed(0)},${cm.circle.z.toFixed(0)} r ${cm.circle.r.toFixed(0)} turn ${cm.circle.turn} dist ${Math.hypot(ac.position.x - cm.circle.x, ac.position.z - cm.circle.z).toFixed(0)}` : '';
      const cmd = cm ? ` | ${cm.line ? 'line' : cm.circle ? 'circle' : 'point'} ${cm.id} y ${(cm.y - ground.heightAt(ac.position.x, ac.position.z)).toFixed(1)}${circ}` : '';
      log(`${fmt(t)}  ${e.pilot.status.padEnd(12)}${ax}${cmd} ${ac.position.x.toFixed(0).padStart(5)},${ac.position.z.toFixed(0).padStart(5)} agl ${agl.toFixed(1).padStart(5)} air ${ac.airspeed.toFixed(1)} pitch ${d(at.pitch)} roll ${d(at.roll)}  target dy ${(tg.y - ac.position.y).toFixed(1)}`);
    }
  });
}
console.log('');
for (const e of entrants.list) {
  console.log(`${e.id}  ${e.aircraft.padEnd(24)} tries ${e.tries}  crashes ${e.pilot.crashes}  best ${e.best?.text ?? '-'}  last ${e.last?.text ?? '-'}  now ${entrants.lines().find((x) => x.id === e.id)?.now}`);
}
